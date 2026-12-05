#!/usr/bin/env python3
"""Provider-free release regression for the restored website auth Lambda.

The real entry point, protocol, KMS-context handling and cookie validation run.
Only AWS services and atomic storage are simulated. No network or real OTPs.
"""
import base64
import io
import json
import os
from pathlib import Path
import sys
import time
import unittest
from urllib.parse import urlencode, urlsplit, parse_qs

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "amplify/functions/auth/customer-web-auth"))
import index
import customer_oauth_authorize as authorize
import customer_oauth_web as web
import customer_oauth_store as store
import customer_oauth_config as config

ORIGIN = "https://wecare.digital"

class MemoryStore:
    def __init__(self):
        self.rows = {}
    def get(self, key):
        row = self.rows.get(key)
        return dict(row) if row and row["absoluteExpiresAt"] > int(time.time()) else None
    def put(self, row):
        key = row["sidHash"]
        if key in self.rows:
            raise AssertionError("Duplicate pending state")
        self.rows[key] = dict(row)
    def take(self, key):
        row = self.get(key)
        if row:
            del self.rows[key]
        return row

class KMS:
    def __init__(self):
        self.rows = {}
    def encrypt(self, KeyId, Plaintext, EncryptionContext):
        cipher = str(len(self.rows)).encode()
        self.rows[cipher] = (KeyId, bytes(Plaintext), dict(EncryptionContext))
        return {"CiphertextBlob": cipher}
    def decrypt(self, KeyId, CiphertextBlob, EncryptionContext):
        key, plaintext, context = self.rows[CiphertextBlob]
        if KeyId != key or context != EncryptionContext:
            raise AssertionError("Wrong encryption context")
        return {"Plaintext": plaintext}

class Provider:
    def __init__(self):
        self.calls = []
        self.unknown = False
        self.correct = True
        self.subject = "synthetic-owner"
        self.cookie = "wd_csid=" + "s"*43 + "; Secure; HttpOnly; SameSite=Lax; Path=/; Max-Age=1800"
    def initiate_auth(self, ClientId, AuthFlow, AuthParameters):
        assert ClientId == config.CUSTOMER_CLIENT and AuthFlow == "CUSTOM_AUTH"
        self.calls.append(("start", AuthParameters["USERNAME"]))
        if self.unknown:
            return {"ChallengeParameters": {"registered": "false"}}
        return {"ChallengeName": "CUSTOM_CHALLENGE", "Session": "synthetic-session"}
    def respond_to_auth_challenge(self, ClientId, ChallengeName, Session, ChallengeResponses):
        assert ClientId == config.CUSTOMER_CLIENT and ChallengeName == "CUSTOM_CHALLENGE"
        self.calls.append(("answer", ChallengeResponses["USERNAME"]))
        if not self.correct:
            return {"Session": "next-synthetic-session"}
        payload = {"iss": f"https://cognito-idp.us-east-1.amazonaws.com/{config.CUSTOMER_POOL}",
                   "client_id": config.CUSTOMER_CLIENT, "token_use": "access", "sub": self.subject}
        token = "header." + base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=") + ".synthetic"
        return {"AuthenticationResult": {"AccessToken": token, "RefreshToken": "synthetic-refresh"}}
    def get_user(self, AccessToken):
        return {"UserAttributes": [{"Name": "sub", "Value": "synthetic-owner"}]}
    def invoke(self, FunctionName, InvocationType, Payload):
        assert InvocationType == "RequestResponse"
        req = json.loads(Payload)
        body = json.loads(req["body"])
        self.calls.append(("invoke", FunctionName, body.get("action")))
        if FunctionName == "wecare-customer-registration:live":
            if body["action"] == "verify":
                self.unknown = False
            reply = {"statusCode": 200, "body": "{}"}
        elif FunctionName == "wecare-customer-session:live":
            assert body["action"] == "exchange" and body["persistent"] is True
            assert body["refreshToken"] == "synthetic-refresh"
            assert req["headers"]["authorization"].startswith("Bearer ")
            reply = {"statusCode": 200, "cookies": [self.cookie], "body": json.dumps({
                "csrfToken": "synthetic-session-csrf", "expiresAt": 1900000000000})}
        elif FunctionName == "wecare-customer-profile:live":
            reply = {"statusCode": 200, "body": "{}"}
        else:
            raise AssertionError("Unexpected provider call")
        return {"Payload": io.BytesIO(json.dumps(reply).encode())}

def event(path, method="GET", query="", form=None, cookie="", origin=ORIGIN):
    return {"rawPath": path, "rawQueryString": query,
            "requestContext": {"http": {"method": method, "sourceIp": "192.0.2.1"}},
            "headers": {"origin": origin, "content-type": "application/x-www-form-urlencoded"},
            "cookies": [cookie] if cookie else [],
            "body": urlencode(form) if form is not None else ""}

def body(response):
    return json.loads(response["body"])

class WebsiteAuth(unittest.TestCase):
    def setUp(self):
        self.storage = MemoryStore()
        self.provider = Provider()
        self.old_clients = config._CLIENTS.copy()
        self.old_store = (store.STORE, web.STORE, authorize.STORE)
        self.old_env = {key: os.environ.get(key) for key in (
            "CUSTOMER_COMMERCE_ORIGIN", "CUSTOMER_AUTH_ORIGIN", "CUSTOMER_OAUTH_CLIENTS",
            "CUSTOMER_SESSION_KMS_KEY_ID", "CUSTOMER_REGISTRATION_ENABLED")}
        os.environ.update(CUSTOMER_COMMERCE_ORIGIN="https://auth.example.invalid",
                          CUSTOMER_AUTH_ORIGIN=ORIGIN, CUSTOMER_OAUTH_CLIENTS="[]",
                          CUSTOMER_SESSION_KMS_KEY_ID="synthetic-key", CUSTOMER_REGISTRATION_ENABLED="true")
        config._CLIENTS.clear()
        config._CLIENTS.update({"kms": KMS(), "lambda": self.provider, "cognito-idp": self.provider})
        store.STORE = web.STORE = authorize.STORE = self.storage
    def tearDown(self):
        config._CLIENTS.clear()
        config._CLIENTS.update(self.old_clients)
        store.STORE, web.STORE, authorize.STORE = self.old_store
        for key, value in self.old_env.items():
            if value is None:
                os.environ.pop(key, None)
            else:
                os.environ[key] = value
    def route(self, e):
        return index.handler(e, None)
    def begin(self, dest="/orders/"):
        response = self.route(event("/auth/state", query=urlencode({"return": dest})))
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(response["headers"]["Cache-Control"], "no-store")
        self.assertEqual(response["headers"]["Pragma"], "no-cache")
        data = body(response)
        self.assertEqual(data["phase"], "phone")
        self.assertTrue(data["website"] and data["csrf"])
        cookie = response["cookies"][0]
        for attr in ("Secure", "HttpOnly", "SameSite=Lax", "Path=/"):
            self.assertIn(attr, cookie)
        self.assertNotIn("Domain=", cookie)
        return data, cookie.split(";")[0]
    def post(self, step, cookie, origin=ORIGIN, **values):
        return self.route(event("/auth/step", "POST", cookie=cookie, origin=origin, form={
            "csrf": step["csrf"], "_flow": "website", "_return": step["returnPath"], **values}))
    def assert_recovery(self, result, target):
        self.assertEqual(result["statusCode"], 200)
        redirect = urlsplit(body(result)["redirect"])
        self.assertIn(redirect.path, ("/auth", "/auth/"))
        self.assertFalse(redirect.netloc or redirect.scheme)
        self.assertEqual(parse_qs(redirect.query)["return"], [target])
    def code(self, dest="/orders/"):
        step, cookie = self.begin(dest)
        code = body(self.post(step, cookie, country="+91", phone="9000000000"))
        self.assertEqual(code["phase"], "code")
        self.assertNotEqual(step["csrf"], code["csrf"])
        return step, code, cookie
    def test_initialize_without_otp(self):
        for dest in ("/orders/", "/checkout/", "/vault/"):
            data, _ = self.begin(dest)
            self.assertEqual(data["returnPath"], dest)
        self.assertFalse(self.provider.calls)
    def test_return_and_retired_routes(self):
        self.assertEqual(self.begin("https://evil.invalid/")[0]["returnPath"], "/")
        self.assertEqual(body(self.route(event("/auth/state", query="return=/orders/&utm_source=qa")))["returnPath"], "/orders/")
        self.assertEqual(self.route(event("/auth/state", query="return=/orders/&return=/checkout/"))["statusCode"], 400)
        self.assertEqual(self.route(event("/auth/state", query="client_id=retired"))["statusCode"], 400)
        for path, method in (("/mcp", "GET"), ("/oauth/token", "POST"), ("/oauth/authorize", "GET"), ("/auth/step", "GET")):
            self.assertEqual(self.route(event(path, method))["statusCode"], 404)
        self.assertFalse(self.provider.calls)
    def test_origin_and_csrf(self):
        step, cookie = self.begin()
        self.assertIn(self.post(step, cookie, origin="https://evil.invalid", country="+91", phone="9000000000")["statusCode"], (400, 403))
        self.assert_recovery(self.post({**step, "csrf": "bad"}, cookie, country="+91", phone="9000000000"), "/orders/")
        self.assertFalse(self.provider.calls)
    def test_registered_and_replay(self):
        step, code, cookie = self.code("/checkout/")
        self.assert_recovery(self.post(step, cookie, country="+91", phone="9000000000"), "/checkout/")
        self.assertEqual(self.provider.calls, [("start", "+919000000000")])
        self.provider.correct = False
        retry = body(self.post(code, cookie, code="000000"))
        self.assertEqual(retry["phase"], "code")
        self.assertNotEqual(retry["csrf"], code["csrf"])
        self.provider.correct = True
        result = self.post(retry, cookie, code="123456", _return="/orders/")
        self.assertEqual(body(result)["redirect"], "/checkout/")
        self.assertTrue(any(c.startswith("wd_csid=") for c in result["cookies"]))
        self.assertTrue(any(c.startswith("wc_customer_session_hint=") for c in result["cookies"]))
        self.assertNotIn("AccessToken", result["body"])
    def test_refresh_resend_edit_expiry(self):
        _, code, cookie = self.code()
        resumed = body(self.route(event("/auth/state", query="return=/orders/", cookie=cookie)))
        self.assertEqual(resumed["phase"], "code")
        self.assertNotEqual(resumed["csrf"], code["csrf"])
        resent = body(self.post(resumed, cookie, action="resend"))
        self.assertEqual(resent["outcome"], "code_sent")
        edited = body(self.post(resent, cookie, action="edit_phone"))
        self.assertEqual(edited["phase"], "phone")
        for row in self.storage.rows.values():
            row["absoluteExpiresAt"] = 0
        self.assert_recovery(self.post(edited, cookie, country="+91", phone="9000000000"), "/orders/")
        self.assertEqual(len(self.provider.calls), 2)
    def test_registration_requires_second_challenge(self):
        step, cookie = self.begin("/vault/")
        self.provider.unknown = True
        registration = body(self.post(step, cookie, country="+91", phone="9000000000"))
        self.assertEqual(registration["phase"], "registration")
        code = body(self.post(registration, cookie, code="123456"))
        self.assertEqual(code["phase"], "code")
        self.assertFalse(any(c[1] == "wecare-customer-session:live" for c in self.provider.calls))
        self.assertEqual(body(self.post(code, cookie, code="123456"))["redirect"], "/vault/")
    def test_invalid_number_no_send(self):
        step, cookie = self.begin()
        result = body(self.post(step, cookie, country="+91", phone="123"))
        self.assertEqual(result["phase"], "phone")
        self.assertFalse(self.provider.calls)
    def test_bad_session_cookie_refused(self):
        for cookie in ("wd_csid="+"s"*43+"; Domain=wecare.digital; Path=/; HttpOnly; Secure; SameSite=Lax",
                       "wd_csid=short; Path=/; HttpOnly; Secure; SameSite=Lax",
                       "other="+"s"*43+"; Path=/; HttpOnly; Secure; SameSite=Lax"):
            _, code, token = self.code()
            self.provider.cookie = cookie
            result = self.post(code, token, code="123456")
            self.assertIn(result["statusCode"], (400, 503))
            self.assertNotIn("cookies", result)
    def test_subject_mismatch_refused(self):
        _, code, token = self.code()
        self.provider.subject = "wrong-owner"
        result = self.post(code, token, code="123456")
        self.assertEqual(result["statusCode"], 400)
        self.assertNotIn("cookies", result)
        self.assertFalse(any(c[1] == "wecare-customer-session:live" for c in self.provider.calls))

if __name__ == "__main__":
    unittest.main(verbosity=2)
