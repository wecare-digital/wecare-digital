"""Sinch India Push GET API transport for alert SMS. All provider calls are mocked."""

from __future__ import annotations

import io
import json
import socket
import sys
import urllib.error
import urllib.parse
from pathlib import Path

import pytest

SHARED = Path(__file__).resolve().parents[3] / "amplify" / "functions" / "shared"
if str(SHARED) not in sys.path:
    sys.path.insert(0, str(SHARED))

from lambda_utils.notifications import alerts, sinch_sms  # noqa: E402

CREDS = {"appid": "app1", "userId": "app1", "pass": "p@ss&word=1"}
TEMPLATES = alerts.APPROVED_SMS_REFERENCE["templates"]


def _request(key="AlertWA"):
    tpl = TEMPLATES[key]
    req = sinch_sms.build_request(destination_e164="+919812345678", sender_id="WCDIGI",
                                  entity_id="1701179454998928358", template_id=tpl["templateId"],
                                  chain_id="1715471547870811008", body=tpl["body"])
    req["clientMessageId"] = sinch_sms.client_message_id("alert:v1:key")
    return req


class _Resp:
    def __init__(self, status, raw):
        self.status, self._raw = status, raw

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


@pytest.fixture(autouse=True)
def _reset(monkeypatch):
    sinch_sms._credential_cache.clear()
    sinch_sms._get_credential_cache.clear()
    for name in ("SINCH_SMS_TRANSPORT_ENABLED", "SINCH_SMS_OAUTH_DLT_VERIFIED",
                 "SINCH_SMS_GET_API_ENABLED"):
        monkeypatch.delenv(name, raising=False)


@pytest.mark.parametrize("key", ["Alert", "AlertWA"])
def test_get_url_matches_the_delivered_request(key):
    opener = Opener(_Resp(200, b"app1-1796041863849-8764-0401"))
    out = sinch_sms.get_transport(CREDS, opener=opener)(_request(key))
    assert out == {"status": "ACCEPTED", "providerMessageId": "app1-1796041863849-8764-0401",
                   "errorCode": ""}
    (req,) = opener.calls
    assert req.get_method() == "GET" and req.data is None
    base, _, query = req.full_url.partition("?")
    assert base == "https://jumbo.aclgateway.com/servlet/com.aclwireless.pushconnectivity.listeners.TextListener"
    params = dict(urllib.parse.parse_qsl(query, keep_blank_values=True))
    assert params == {
        "appid": "app1", "userId": "app1", "pass": "p@ss&word=1", "contenttype": "1",
        "from": "WCDIGI", "to": "919812345678", "text": TEMPLATES[key]["body"],
        "alert": "1", "selfid": "true", "intflag": "false",
        "dpi": "1701179454998928358", "dtm": TEMPLATES[key]["templateId"], "tc": "3",
    }
    if key == "AlertWA":
        assert params["text"].endswith("needed.\n \n \nWECARE.DIGITAL")
    assert len(req.full_url) <= 1024


@pytest.mark.parametrize("status,raw,expected,code", [
    (200, b"wecarealt-1796041863849-8764-0401", "ACCEPTED", ""),
    (200, b"wecarealt-1796041863849-8764-0401\r\n", "ACCEPTED", ""),
    (200, b"-10", "FAILED", "SINCH_-10"),          # authentication failed
    (200, b"-6", "FAILED", "SINCH_-6"),            # MSISDN missing
    (200, b"-18", "FAILED", "SINCH_-18"),          # CLI not registered
    (200, b"-12", "RECONCILIATION_REQUIRED", "SINCH_-12_REPEATED_MSGID"),
    (200, b"", "RECONCILIATION_REQUIRED", "UNEXPECTED_RESPONSE"),
    (200, b"<html>Request Rejected</html>", "RECONCILIATION_REQUIRED", "UNEXPECTED_RESPONSE"),
    (429, b"", "RETRYABLE", "HTTP_429"),
    (503, b"", "RECONCILIATION_REQUIRED", "HTTP_503"),
    (302, b"", "RECONCILIATION_REQUIRED", "HTTP_302"),
    (403, b"", "FAILED", "HTTP_403"),
])
def test_response_classification(status, raw, expected, code):
    out = sinch_sms.classify_get_response(status, raw)
    assert (out["status"], out["errorCode"]) == (expected, code)


def test_timeout_is_reconciliation_not_retry():
    send = sinch_sms.get_transport(CREDS, opener=Opener(urllib.error.URLError(socket.timeout("t"))))
    assert send(_request())["status"] == "RECONCILIATION_REQUIRED"
    send = sinch_sms.get_transport(CREDS, opener=Opener(TimeoutError()))
    assert send(_request())["status"] == "RECONCILIATION_REQUIRED"


def test_connection_refused_is_retryable():
    send = sinch_sms.get_transport(CREDS, opener=Opener(urllib.error.URLError(ConnectionRefusedError())))
    assert send(_request())["status"] == "RETRYABLE"


def test_http_error_is_classified_and_never_echoes_the_password():
    err = urllib.error.HTTPError(sinch_sms.GET_URL, 503, "busy", {}, io.BytesIO(b""))
    out = sinch_sms.get_transport(CREDS, opener=Opener(err))(_request())
    assert out["status"] == "RECONCILIATION_REQUIRED"
    assert CREDS["pass"] not in json.dumps(out)


def test_oversized_request_refused_without_network():
    opener = Opener(_Resp(200, b"r-1-2-3"))
    req = _request()
    req["body"] = "x" * 1100
    assert sinch_sms.get_transport(CREDS, opener=opener)(req)["errorCode"] == "INVALID_SMS_REQUEST"
    assert opener.calls == []


class _Secrets:
    def __init__(self, data=None, fail=False):
        self.data, self.fail = data, fail

    def get_secret_value(self, SecretId):
        assert SecretId == "wecare/sinch/sms"
        if self.fail:
            raise RuntimeError("ResourceNotFoundException")
        return {"SecretString": json.dumps(self.data)}


def test_get_credentials_from_existing_secret_shape():
    secret = {"appid": "wecarealt", "userId": "wecarealt", "pass": "pw",
              "enterprise": "WECARE DIGITAL ALERT - WECAREALT", "oauth_host": "jumbo.aclgateway.com"}
    assert sinch_sms.load_get_credentials(_Secrets(secret)) == {
        "appid": "wecarealt", "userId": "wecarealt", "pass": "pw"}


def test_user_id_defaults_to_app_id():
    assert sinch_sms.load_get_credentials(_Secrets({"appid": "a1", "pass": "pw"}))["userId"] == "a1"


@pytest.mark.parametrize("secret", [
    {"appid": "a1"},                                   # no password
    {"appid": "a1", "pass": "pw\r\nX: y"},             # header/line injection
    {"appid": "a b", "pass": "pw"},                    # unsafe account id
    {"appid": "a1", "app_id": "a2", "pass": "pw"},     # conflicting ids
])
def test_incomplete_or_unsafe_secret_refused(secret):
    assert sinch_sms.load_get_credentials(_Secrets(secret)) == {}


def test_secret_failure_is_not_cached():
    assert sinch_sms.load_get_credentials(_Secrets(fail=True)) == {}
    assert sinch_sms.load_get_credentials(_Secrets({"appid": "a1", "pass": "pw"}))


def test_adapter_needs_both_flags(monkeypatch):
    secret = _Secrets({"appid": "a1", "pass": "pw"})
    monkeypatch.setenv("SINCH_SMS_GET_API_ENABLED", "true")
    assert not sinch_sms.default_adapter(secret).ready        # master switch off
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    assert sinch_sms.default_adapter(secret).ready
    monkeypatch.setenv("SINCH_SMS_GET_API_ENABLED", "false")
    sinch_sms._get_credential_cache.clear()
    assert not sinch_sms.default_adapter(secret).ready        # password alone is not OAuth


def test_adapter_not_ready_when_get_secret_incomplete(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    monkeypatch.setenv("SINCH_SMS_GET_API_ENABLED", "true")
    assert not sinch_sms.default_adapter(_Secrets({"appid": "a1"})).ready


def test_adapter_sends_through_get(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    monkeypatch.setenv("SINCH_SMS_GET_API_ENABLED", "true")
    calls = []

    def fake_transport(credentials, **_kw):
        calls.append(credentials)
        return lambda request: {"status": "ACCEPTED", "providerMessageId": "a1-1-2-3",
                                "errorCode": ""}

    monkeypatch.setattr(sinch_sms, "get_transport", fake_transport)
    adapter = sinch_sms.default_adapter(_Secrets({"appid": "a1", "pass": "pw"}))
    assert adapter.send(_request())["status"] == "ACCEPTED"
    assert calls == [{"appid": "a1", "userId": "a1", "pass": "pw"}]
