"""Sinch India OAuth v12 candidate DLT envelope. All provider calls are mocked."""

from __future__ import annotations

import io
import json
import socket
import sys
import urllib.error
from pathlib import Path

import pytest

SHARED = Path(__file__).resolve().parents[3] / "amplify" / "functions" / "shared"
if str(SHARED) not in sys.path:
    sys.path.insert(0, str(SHARED))

from lambda_utils.notifications import alerts, sinch_sms  # noqa: E402

CREDS = {"appid": "app1", "oauth_host": "jumbo.aclgateway.com", "oauth_token": "test-token"}
ALERTWA = alerts.APPROVED_SMS_REFERENCE["templates"]["AlertWA"]


def _request(body=ALERTWA["body"], template_id=ALERTWA["templateId"]):
    req = sinch_sms.build_request(destination_e164="+919812345678", sender_id="WCDIGI",
                                  entity_id="1701179454998928358", template_id=template_id,
                                  chain_id="1715471547870811008", body=body)
    req["clientMessageId"] = sinch_sms.client_message_id("alert:v1:key")
    return req


class _Resp:
    def __init__(self, status, payload):
        self.status, self._raw = status, json.dumps(payload).encode()

    def read(self):
        return self._raw

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


class Opener:
    def __init__(self, outcome):
        self.outcome, self.calls = outcome, []

    def __call__(self, req, timeout):
        self.calls.append(req)
        if isinstance(self.outcome, BaseException):
            raise self.outcome
        return self.outcome


def test_payload_matches_proposed_oauth_multi_json_contract():
    p = sinch_sms.build_oauth_payload(_request(), CREDS)
    assert p == {
        "appid": "app1", "contenttype": "1", "alert": "1", "selfid": "true",
        "intflag": "false", "dpi": "1701179454998928358", "msgid": p["msgid"],
        "messages": [{"id": "1", "from": "WCDIGI", "to": "919812345678",
                      "dtm": "1777179461096551225", "tc": "3", "msg": ALERTWA["body"]}],
    }
    assert p["msgid"].startswith("wc-") and len(p["msgid"]) == 43
    assert "userId" not in p and "pass" not in p and "oauth_token" not in p


@pytest.mark.parametrize("key", ["Alert", "AlertWA"])
def test_wire_body_preserves_approved_text_and_has_no_media(key):
    template = alerts.APPROVED_SMS_REFERENCE["templates"][key]
    opener = Opener(_Resp(200, {"respid": "app1-1-2-3", "accepted": "true", "msgid": ""}))
    out = sinch_sms.oauth_transport(CREDS, opener=opener)(_request(template["body"], template["templateId"]))
    assert out == {"status": "ACCEPTED", "providerMessageId": "app1-1-2-3", "errorCode": ""}
    (req,) = opener.calls
    assert req.full_url == "https://jumbo.aclgateway.com/v12/enterprises/messages.json"
    assert req.get_method() == "POST"
    assert req.get_header("Content-type") == "application/json"
    assert req.get_header("Authorization") == "Bearer test-token"
    sent = json.loads(req.data.decode("utf-8"))
    assert sent["messages"][0]["msg"] == template["body"]
    assert sent["messages"][0]["dtm"] == template["templateId"]
    if key == "AlertWA":
        assert sent["messages"][0]["msg"].endswith("needed.\n \n \nWECARE.DIGITAL")
    assert set(sent["messages"][0]) == {"id", "from", "to", "dtm", "tc", "msg"}
    assert "pass" not in sent and "userId" not in sent


def test_missing_stable_id_refuses_without_network():
    opener = Opener(_Resp(200, {"respid": "r1", "accepted": "true"}))
    req = _request()
    req.pop("clientMessageId")
    assert sinch_sms.oauth_transport(CREDS, opener=opener)(req)["status"] == "FAILED"
    assert opener.calls == []


def test_msgid_is_stable_per_claim_key():
    assert sinch_sms.client_message_id("k1") == sinch_sms.client_message_id("k1")
    assert sinch_sms.client_message_id("k1") != sinch_sms.client_message_id("k2")


@pytest.mark.parametrize("status,body,expected", [
    (200, {"respid": "r1", "accepted": "true"}, "ACCEPTED"),
    (200, {"respid": "r1", "accepted": True}, "ACCEPTED"),
    (200, {"accepted": "true"}, "RECONCILIATION_REQUIRED"),          # no respid
    (200, {"accepted": "false", "error": "-1"}, "FAILED"),           # bad credentials
    (200, {"accepted": "false", "error": "-18"}, "FAILED"),          # CLI not registered
    (200, {"accepted": "false", "error": "-12"}, "RECONCILIATION_REQUIRED"),  # repeated msgid
    (429, {}, "RETRYABLE"),
    (503, {}, "RECONCILIATION_REQUIRED"),
    (500, {}, "RECONCILIATION_REQUIRED"),
    (400, {"accepted": "false"}, "FAILED"),
    (200, "not-json", "RECONCILIATION_REQUIRED"),
])
def test_response_classification(status, body, expected):
    assert sinch_sms.classify_oauth_response(status, body)["status"] == expected


def test_timeout_is_reconciliation_not_retry():
    send = sinch_sms.oauth_transport(CREDS, opener=Opener(urllib.error.URLError(socket.timeout("timed out"))))
    assert send(_request())["status"] == "RECONCILIATION_REQUIRED"
    send = sinch_sms.oauth_transport(CREDS, opener=Opener(TimeoutError()))
    assert send(_request())["status"] == "RECONCILIATION_REQUIRED"


def test_connection_refused_is_retryable():
    send = sinch_sms.oauth_transport(CREDS, opener=Opener(urllib.error.URLError(ConnectionRefusedError())))
    assert send(_request())["status"] == "RETRYABLE"


def test_http_error_body_is_classified():
    err = urllib.error.HTTPError(sinch_sms.OAUTH_URL, 503, "busy", {}, io.BytesIO(b"{}"))
    assert sinch_sms.oauth_transport(CREDS, opener=Opener(err))(_request())["status"] == "RECONCILIATION_REQUIRED"


class _Secrets:
    def __init__(self, data=None, fail=False):
        self.data, self.fail = data, fail

    def get_secret_value(self, SecretId):
        assert SecretId == "wecare/sinch/sms"
        if self.fail:
            raise RuntimeError("ResourceNotFoundException")
        return {"SecretString": json.dumps(self.data)}


@pytest.fixture(autouse=True)
def _reset(monkeypatch):
    sinch_sms._credential_cache.clear()
    monkeypatch.delenv("SINCH_SMS_TRANSPORT_ENABLED", raising=False)
    monkeypatch.delenv("SINCH_SMS_OAUTH_DLT_VERIFIED", raising=False)


def test_adapter_not_ready_without_flag_even_with_secret():
    assert not sinch_sms.default_adapter(_Secrets(CREDS)).ready


def test_adapter_not_ready_when_secret_missing_or_incomplete(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    monkeypatch.setenv("SINCH_SMS_OAUTH_DLT_VERIFIED", "true")
    assert not sinch_sms.default_adapter(_Secrets(fail=True)).ready
    sinch_sms._credential_cache.clear()
    assert not sinch_sms.default_adapter(_Secrets({"appid": "a", "userId": "u"})).ready


def test_adapter_ready_with_verified_schema_and_complete_secret(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    assert not sinch_sms.default_adapter(_Secrets(CREDS)).ready
    monkeypatch.setenv("SINCH_SMS_OAUTH_DLT_VERIFIED", "true")
    assert sinch_sms.default_adapter(_Secrets(CREDS)).ready


def test_password_only_never_falls_back(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    monkeypatch.setenv("SINCH_SMS_OAUTH_DLT_VERIFIED", "true")
    assert not sinch_sms.default_adapter(_Secrets({"appid": "a", "userId": "u", "pass": "p"})).ready


@pytest.mark.parametrize("override", [{"oauth_host": "example.invalid"},
                                      {"oauth_token": "bad\r\nheader"},
                                      {"app_id": "different-app"}])
def test_invalid_credential_refused(override):
    assert sinch_sms.load_credentials(_Secrets({**CREDS, **override})) == {}


def test_existing_app_id_alias_and_bearer_prefix():
    assert sinch_sms.load_credentials(_Secrets({"app_id": "app1",
                                                "oauth_token": "Bearer test-token"})) == CREDS


def test_uncertain_connection_reset_requires_reconciliation():
    send = sinch_sms.oauth_transport(CREDS, opener=Opener(urllib.error.URLError(ConnectionResetError())))
    assert send(_request())["status"] == "RECONCILIATION_REQUIRED"


def test_redirect_is_not_accepted():
    assert sinch_sms.classify_oauth_response(302, {})["status"] == "RECONCILIATION_REQUIRED"
