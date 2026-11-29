"""Sinch India Push API (v3.7, Single JSON) transport. No network: urlopen is faked."""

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

CREDS = {"appid": "app1", "userId": "user1", "pass": "p@ss", "subappid": ""}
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


def test_payload_matches_push_single_json_contract():
    p = sinch_sms.build_push_payload(_request(), CREDS)
    assert p == {
        "appid": "app1", "userId": "user1", "pass": "p@ss", "contenttype": "1",
        "from": "WCDIGI", "to": "919812345678", "alert": "1", "selfid": "true",
        "intflag": "false", "dpi": "1701179454998928358", "dtm": "1777179461096551225",
        "tc": "3", "text": ALERTWA["body"], "msgid": p["msgid"],
    }
    assert p["msgid"].startswith("wc-") and len(p["msgid"]) <= 100


def test_wire_body_preserves_lf_and_spaces_and_has_no_media():
    opener = Opener(_Resp(200, {"respid": "app1-1-2-3", "accepted": "true", "msgid": ""}))
    out = sinch_sms.push_transport(CREDS, opener=opener)(_request())
    assert out == {"status": "ACCEPTED", "providerMessageId": "app1-1-2-3", "errorCode": ""}
    (req,) = opener.calls
    assert req.full_url == "https://push3.aclgateway.com/v1/enterprises/messages.json"
    assert req.get_method() == "POST"
    assert req.get_header("Content-type") == "application/json"
    sent = json.loads(req.data.decode("utf-8"))
    assert sent["text"] == ALERTWA["body"]
    assert sent["text"].endswith("needed.\n \n \nWECARE.DIGITAL")
    for forbidden in ("media", "url", "image", "rcs-header"):
        assert forbidden not in json.dumps({k: v for k, v in sent.items() if k != "text"})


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
    (503, {}, "RETRYABLE"),
    (500, {}, "RECONCILIATION_REQUIRED"),
    (400, {"accepted": "false"}, "FAILED"),
    (200, "not-json", "RECONCILIATION_REQUIRED"),
])
def test_response_classification(status, body, expected):
    assert sinch_sms.classify_push_response(status, body)["status"] == expected


def test_timeout_is_reconciliation_not_retry():
    send = sinch_sms.push_transport(CREDS, opener=Opener(urllib.error.URLError(socket.timeout("timed out"))))
    assert send(_request())["status"] == "RECONCILIATION_REQUIRED"
    send = sinch_sms.push_transport(CREDS, opener=Opener(TimeoutError()))
    assert send(_request())["status"] == "RECONCILIATION_REQUIRED"


def test_connection_refused_is_retryable():
    send = sinch_sms.push_transport(CREDS, opener=Opener(urllib.error.URLError(ConnectionRefusedError())))
    assert send(_request())["status"] == "RETRYABLE"


def test_http_error_body_is_classified():
    err = urllib.error.HTTPError(sinch_sms.PUSH_URL, 503, "busy", {}, io.BytesIO(b"{}"))
    assert sinch_sms.push_transport(CREDS, opener=Opener(err))(_request())["status"] == "RETRYABLE"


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


def test_adapter_not_ready_without_flag_even_with_secret():
    assert not sinch_sms.default_adapter(_Secrets(CREDS)).ready


def test_adapter_not_ready_when_secret_missing_or_incomplete(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    assert not sinch_sms.default_adapter(_Secrets(fail=True)).ready
    sinch_sms._credential_cache.clear()
    assert not sinch_sms.default_adapter(_Secrets({"appid": "a", "userId": "u"})).ready


def test_adapter_ready_with_flag_and_complete_secret(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_TRANSPORT_ENABLED", "true")
    assert sinch_sms.default_adapter(_Secrets(CREDS)).ready
