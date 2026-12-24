import base64
import json
import sys
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pytest

FUNC_DIR = Path(__file__).resolve().parents[3] / "amplify" / "functions" / "integrations" / "google-mcp"
sys.path.insert(0, str(FUNC_DIR))

import gm_aws  # noqa: E402
import gm_common  # noqa: E402
import gm_google  # noqa: E402
import handler  # noqa: E402

GOOGLE_SECRET = "GOCSPX-super-secret-value"
GOOGLE_REFRESH = "1//google-refresh-token-value"
GOOGLE_ACCESS = "ya29.google-access-token-value"
OWNER = "owner@example.com"
REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect"
VERIFIER = "v" * 64


class Cond(Exception):
    response = {"Error": {"Code": "ConditionalCheckFailedException"}}


class FakeTable:
    def __init__(self):
        self.items = {}

    def put_item(self, Item):
        self.items[Item["pk"]] = dict(Item)

    def get_item(self, Key):
        it = self.items.get(Key["pk"])
        return {"Item": dict(it)} if it else {}

    def delete_item(self, Key, ReturnValues=None):
        old = self.items.pop(Key["pk"], None)
        return {"Attributes": old} if old and ReturnValues == "ALL_OLD" else {}

    def update_item(self, Key, ConditionExpression=None, **kw):
        it = self.items.get(Key["pk"])
        if it is None or it.get("used") is not False:
            raise Cond()
        it["used"] = True
        it["usedAt"] = kw["ExpressionAttributeValues"][":at"]


class FakeKms:
    def encrypt(self, KeyId, Plaintext, EncryptionContext):
        assert EncryptionContext["purpose"] == "google-refresh-token"
        return {"CiphertextBlob": b"ENC:" + Plaintext}

    def decrypt(self, CiphertextBlob, EncryptionContext):
        return {"Plaintext": CiphertextBlob[4:]}


class FakeSecrets:
    def get_secret_value(self, SecretId):
        if "ads" in SecretId:
            return {"SecretString": json.dumps({"developer_token": "devtok", "login_customer_id": "123-456-7890"})}
        return {"SecretString": json.dumps({"client_secret": GOOGLE_SECRET})}


class Net:
    """Stub for gm_common.http_request."""

    def __init__(self):
        self.calls = []
        self.userinfo = {"email": OWNER, "email_verified": True, "sub": "sub-owner-1"}
        self.code_scope = " ".join(["openid", "email", *gm_common.REQUIRED_DATA_SCOPES, gm_common.TAGMANAGER_READ_SCOPE])
        self.refresh_ok = True

    def __call__(self, method, url, headers=None, body=None, timeout=10, **kw):
        self.calls.append((method, url, headers or {}, body))
        if url == gm_common.GOOGLE_TOKEN_URL:
            form = parse_qs((body or b"").decode())
            if form["grant_type"] == ["authorization_code"]:
                return 200, json.dumps({"access_token": GOOGLE_ACCESS, "refresh_token": GOOGLE_REFRESH,
                                        "scope": self.code_scope, "expires_in": 3600}).encode()
            if not self.refresh_ok:
                return 400, b'{"error":"invalid_grant"}'
            return 200, json.dumps({"access_token": GOOGLE_ACCESS, "expires_in": 3600}).encode()
        if url == gm_common.GOOGLE_USERINFO_URL:
            return 200, json.dumps(self.userinfo).encode()
        return 200, json.dumps({"ok": True, "url": url}).encode()


@pytest.fixture(autouse=True)
def env(monkeypatch):
    for k, v in {"OWNER_EMAILS": OWNER, "GOOGLE_CLIENT_ID": "cid.apps.googleusercontent.com",
                 "GOOGLE_REDIRECT_URI": gm_common.PUBLIC_BASE + "/oauth/callback"}.items():
        monkeypatch.setenv(k, v)


@pytest.fixture(autouse=True)
def _fresh_hub_cache():
    import gm_hub
    gm_hub.reset_cache()
    yield
    gm_hub.reset_cache()
@pytest.fixture
def table():
    t = FakeTable()
    gm_aws.set_clients(table=t, kms=FakeKms(), secrets=FakeSecrets())
    gm_google.reset_cache()
    return t


@pytest.fixture
def net(monkeypatch, table):
    n = Net()
    monkeypatch.setattr(gm_common, "http_request", n)
    return n


def call(method, path, *, query=None, body=None, headers=None, form=None, raw_prefix=""):
    """Invoke the handler. `raw_prefix` (e.g. "/prod") is put in front of rawPath only, the way
    API Gateway delivers it behind the custom domain; routeKey stays unprefixed."""
    from urllib.parse import urlencode
    if form is not None:
        body = urlencode(form)
    elif isinstance(body, (dict, list)):
        body = json.dumps(body)
    ev = {"rawPath": raw_prefix + path, "routeKey": f"{method} {path}", "headers": headers or {},
          "queryStringParameters": query, "body": body,
          "requestContext": {"http": {"method": method}}}
    return handler.lambda_handler(ev, None)


def s256(v):
    import hashlib
    return base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b"=").decode()


def register_client():
    r = call("POST", "/integrations/google/oauth/register", body={"redirect_uris": [REDIRECT]})
    assert r["statusCode"] == 201
    return json.loads(r["body"])["client_id"]


def auth_query(client_id, **over):
    q = {"client_id": client_id, "redirect_uri": REDIRECT, "response_type": "code",
         "code_challenge": s256(VERIFIER), "code_challenge_method": "S256", "state": "cstate"}
    q.update(over)
    return {k: v for k, v in q.items() if v is not None}


def qs(location):
    return {k: v[0] for k, v in parse_qs(urlparse(location).query).items()}


def full_flow(net_stub):
    """Run register→authorize→callback→token; returns (client_id, token_json)."""
    cid = register_client()
    r = call("GET", "/integrations/google/oauth/authorize", query=auth_query(cid))
    assert r["statusCode"] == 302, r
    gstate = qs(r["headers"]["Location"])["state"]
    r = call("GET", "/integrations/google/oauth/callback", query={"state": gstate, "code": "gcode"})
    assert r["statusCode"] == 302, r
    code = qs(r["headers"]["Location"])["code"]
    r = call("POST", "/integrations/google/oauth/token", form={
        "grant_type": "authorization_code", "client_id": cid, "code": code,
        "redirect_uri": REDIRECT, "code_verifier": VERIFIER})
    assert r["statusCode"] == 200, r
    return cid, json.loads(r["body"])


def rpc(token, method, params=None, rid=1, headers=None):
    h = {"authorization": "Bearer " + token}
    h.update(headers or {})
    msg = {"jsonrpc": "2.0", "method": method}
    if rid is not None:
        msg["id"] = rid
    if params is not None:
        msg["params"] = params
    return call("POST", "/integrations/google/mcp", body=msg, headers=h)
