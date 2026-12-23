"""Dastavez legal-AI pilot: authentication and quota behaviour, offline (no AWS, no network)."""
import base64
import importlib.util
import json
import time
import types
import uuid
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from botocore.exceptions import ClientError

ROOT = Path(__file__).resolve().parents[3]
# The deployed artifact is not a file in the tree: scripts/dastavez_pilot/stack.py renders
# customer_auth + reference_ids + handler into the CloudFormation inline ZipFile. Test that rendering,
# so the test covers what Lambda runs (it is byte-identical to the live code, verified 2026-12-24).
_stack = importlib.util.spec_from_file_location("dastavez_stack", ROOT / "scripts/dastavez_pilot/stack.py")
stack = importlib.util.module_from_spec(_stack)
_stack.loader.exec_module(stack)
mod = types.ModuleType("dastavez_legal_ai")
exec(compile(stack.code(), "dastavez_index.py", "exec"), mod.__dict__)

STAFF_ISS = "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_cSx0RHCIR"
SUB = str(uuid.uuid4())


def _jwt(**over):
    claims = {"iss": mod.CUSTOMER_POOL_ISSUER, "client_id": mod.CUSTOMER_APP_CLIENT_ID,
              "token_use": "access", "exp": int(time.time()) + 600, "sub": SUB}
    claims.update(over)
    enc = lambda d: base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()
    return f"{enc({'alg': 'RS256'})}.{enc(claims)}.sig"


def _event(token=None, body=None, method="POST"):
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    body = json.dumps(body if body is not None else _valid_body())
    return {"requestContext": {"http": {"method": method}}, "headers": headers, "body": body}


def _valid_body(action="summary"):
    return {"action": action, "text": "Clause 1: payment within 30 days.", "requestId": str(uuid.uuid4()),
            "choices": ["Termination"] if action == "clauses" else [], "consent": "us-sonnet-4-6-v1"}


@pytest.fixture
def aws(monkeypatch):
    cognito = MagicMock()
    cognito.get_user.return_value = {"Username": "x", "UserAttributes": [
        {"Name": "sub", "Value": SUB}, {"Name": "phone_number", "Value": "+910000000000"}]}
    monkeypatch.setattr(mod, "_client", lambda: cognito)
    db, bedrock = MagicMock(), MagicMock()
    bedrock.converse.return_value = {
        "output": {"message": {"content": [{"text": "Summary."}]}}, "stopReason": "end_turn",
        "usage": {"inputTokens": 10, "outputTokens": 5}}

    def client(name, **_):
        return {"dynamodb": db, "bedrock-runtime": bedrock}[name]
    monkeypatch.setattr(mod.boto3, "client", client)
    monkeypatch.setenv("USAGE_TABLE", "usage-test")
    return type("A", (), {"cognito": cognito, "db": db, "bedrock": bedrock})


def _status(resp):
    return resp["statusCode"], json.loads(resp["body"])


def _no_side_effects(aws):
    assert not aws.db.transact_write_items.called and not aws.bedrock.converse.called


def test_no_token_is_401(aws):
    assert _status(mod.handler(_event(), None)) == (401, {"error": "signin"})
    _no_side_effects(aws)
    assert not aws.cognito.get_user.called


@pytest.mark.parametrize("token", ["junk", "a.b.c", "", "Bearer"])
def test_junk_token_is_401_without_calling_cognito(aws, token):
    assert mod.handler(_event(token), None)["statusCode"] == 401
    assert not aws.cognito.get_user.called
    _no_side_effects(aws)


def test_staff_pool_token_is_refused(aws):
    """A staff-role token is valid in Cognito but is not a customer session."""
    tok = _jwt(iss=STAFF_ISS, client_id="staffclient")
    assert _status(mod.handler(_event(tok), None)) == (401, {"error": "signin"})
    assert not aws.cognito.get_user.called
    _no_side_effects(aws)


def test_staff_issuer_is_refused_even_if_the_screen_is_bypassed(aws, monkeypatch):
    monkeypatch.setattr(mod, "_plausible_access_token", lambda *_a, **_k: True)
    assert mod.handler(_event(_jwt(iss=STAFF_ISS)), None)["statusCode"] == 401
    assert aws.cognito.get_user.called  # GetUser alone is not enough: the issuer pin refuses
    _no_side_effects(aws)


@pytest.mark.parametrize("over", [{"exp": 1}, {"token_use": "id"}, {"client_id": "other"}])
def test_expired_id_or_foreign_client_tokens_are_refused(aws, over):
    assert mod.handler(_event(_jwt(**over)), None)["statusCode"] == 401
    _no_side_effects(aws)


def test_revoked_token_rejected_by_cognito_is_401(aws):
    aws.cognito.get_user.side_effect = RuntimeError("NotAuthorizedException")
    assert mod.handler(_event(_jwt()), None)["statusCode"] == 401
    _no_side_effects(aws)


def test_non_uuid_subject_is_refused(aws):
    aws.cognito.get_user.return_value = {"UserAttributes": [{"Name": "sub", "Value": "not-a-uuid"}]}
    assert mod.handler(_event(_jwt()), None)["statusCode"] == 401
    _no_side_effects(aws)


def test_valid_customer_gets_a_summary_and_usage_is_reserved(aws):
    status, body = _status(mod.handler(_event(_jwt()), None))
    assert status == 200 and body["text"] == "Summary."
    assert aws.db.transact_write_items.called and aws.bedrock.converse.called
    assert aws.bedrock.converse.call_args.kwargs["modelId"] == "us.anthropic.claude-sonnet-4-6"


def test_daily_cap_is_409_and_never_reaches_bedrock(aws):
    aws.db.transact_write_items.side_effect = ClientError(
        {"Error": {"Code": "TransactionCanceledException", "Message": "cap"}}, "TransactWriteItems")
    assert _status(mod.handler(_event(_jwt()), None)) == (409, {"error": "not_admitted"})
    assert not aws.bedrock.converse.called


def test_invalid_body_or_method_is_400_and_oversize_413(aws):
    bad = _valid_body()
    bad["extra"] = 1
    assert mod.handler(_event(_jwt(), bad), None)["statusCode"] == 400
    assert mod.handler(_event(_jwt(), method="GET"), None)["statusCode"] == 400
    big = _event(_jwt())
    big["body"] = "x" * 24001
    assert mod.handler(big, None)["statusCode"] == 413
    _no_side_effects(aws)



def test_live_alias_template_routes_through_immutable_version_and_default_is_unchanged():
    default = stack.template()["Resources"]
    assert "Live" not in default
    assert default["Integration"]["Properties"]["IntegrationUri"] == {"Fn::GetAtt": ["Draft", "Arn"]}
    aliased = stack.template(live_alias=True)["Resources"]
    assert aliased["Live"]["Properties"]["Name"] == "live"
    assert aliased["Integration"]["Properties"]["IntegrationUri"] == {"Ref": "Live"}
    assert aliased["Invoke"]["Properties"]["FunctionName"] == {"Ref": "Live"}
    assert any(k.startswith("Version") for k in aliased)
