"""Sinch Push v3 SMS adapter: payload, outcome mapping, gates, secrecy. No network."""
import json
import logging
import os
import socket
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "amplify" / "functions" / "shared"))

from lambda_utils.notifications import alerts, sinch_sms  # noqa: E402

PHONE = "+919812345678"
SECRET = {"appid": "APP123", "userId": "USR456", "pass": "s3cr3t-PW", "subappid": "SUB1"}
AWA = alerts.APPROVED_SMS_REFERENCE["templates"]["AlertWA"]
ALERT = alerts.APPROVED_SMS_REFERENCE["templates"]["Alert"]


class FakeSecrets:
    def __init__(self, value=SECRET, error=None):
        self.value, self.error, self.calls = value, error, 0

    def get_secret_value(self, SecretId):
        assert SecretId == "wecare/sinch/sms"
        self.calls += 1
        if self.error:
            raise self.error
        return {"SecretString": json.dumps(self.value)}


class FakePost:
    def __init__(self, status=200, body='{"respid":"APP-1-2","accepted":"true","msgid":""}',
                 exc=None):
        self.status, self.body, self.exc, self.calls = status, body, exc, []

    def __call__(self, url, data, timeout):
        self.calls.append({"url": url, "payload": json.loads(data), "raw": data,
                           "timeout": timeout})
        if self.exc:
            raise self.exc
        return self.status, self.body


@pytest.fixture(autouse=True)
def verified(monkeypatch):
    monkeypatch.setenv("SINCH_SMS_CONTRACT_VERIFIED", "true")


@pytest.fixture
def alerts_env(monkeypatch):
    import test_alerts
    test_alerts._env.__wrapped__(monkeypatch) if hasattr(test_alerts._env, "__wrapped__") else None


def request(template=ALERT, tid="1777179463224608235", key="alert:v1:X", **kw):
    r = sinch_sms.build_request(
        destination_e164=PHONE, sender_id="WCDIGI", entity_id="1701179454998928358",
        template_id=tid, chain_id="1715471547870811008", body=template["body"], **kw)
    return {**r, "messageKey": key}


def adapter(post=None, secrets=None):
    post = post or FakePost()
    return sinch_sms.SinchSmsAdapter(
        sinch_sms.PushTransport(secrets_client=secrets or FakeSecrets(), post=post)), post


def test_payload_fields_and_values():
    a, post = adapter()
    out = a.send(request())
    assert out == {"status": "ACCEPTED", "providerMessageId": "APP-1-2", "errorCode": ""}
    call = post.calls[0]
    assert call["url"] == "https://push3.aclgateway.com/v1/enterprises/messages.json"
    assert call["timeout"] == 15
    p = call["payload"]
    msgid = p.pop("msgid")
    assert len(msgid) <= 100 and msgid.isalnum() and msgid == sinch_sms.message_id("alert:v1:X")
    assert p == {"appid": "APP123", "userId": "USR456", "pass": "s3cr3t-PW", "subappid": "SUB1",
                 "contenttype": "1", "from": "WCDIGI", "to": "919812345678", "alert": "1",
                 "selfid": "true", "intflag": "false", "dpi": "1701179454998928358",
                 "dtm": "1777179463224608235", "tc": "3", "text": ALERT["body"]}
    assert all(isinstance(v, str) for v in p.values())
    assert "chain" not in json.dumps(p).lower()


def test_subappid_omitted_when_absent_and_tc_configurable():
    secret = {k: v for k, v in SECRET.items() if k != "subappid"}
    a, post = adapter(secrets=FakeSecrets(secret))
    a.send(request(template_category="1"))
    assert "subappid" not in post.calls[0]["payload"] and post.calls[0]["payload"]["tc"] == "1"


def test_alertwa_lf_and_spaces_survive_json():
    a, post = adapter()
    a.send(request(AWA, "1777179461096551225"))
    text = post.calls[0]["payload"]["text"]
    assert text == AWA["body"] and text.endswith("needed.\n \n \nWECARE.DIGITAL")
    assert b"\\n \\n \\nWECARE.DIGITAL" in post.calls[0]["raw"]


@pytest.mark.parametrize("accepted", ['"true"', "true", '"TRUE"'])
def test_success_accepted_string_or_bool(accepted):
    a, _ = adapter(FakePost(body='{"respid":"R-9","accepted":%s,"msgid":""}' % accepted))
    assert a.send(request())["providerMessageId"] == "R-9"


@pytest.mark.parametrize("code", sorted(set(sinch_sms.REJECTIONS) - {"-12"}))
def test_rejection_codes_are_permanent(code):
    a, _ = adapter(FakePost(body=json.dumps({"accepted": "false", "msgid": "", "error": code})))
    assert a.send(request()) == {"status": "FAILED", "providerMessageId": "",
                                 "errorCode": f"SINCH_{code}"}


def test_repeated_message_id_reconciles():
    a, _ = adapter(FakePost(body='{"accepted":"false","msgid":"","error":"-12"}'))
    out = a.send(request())
    assert out["status"] == "RECONCILIATION_REQUIRED" and out["errorCode"] == "SINCH_-12"


def test_unknown_rejection_is_failed():
    a, _ = adapter(FakePost(body='{"accepted":"false","msgid":"","error":"-999"}'))
    assert a.send(request())["status"] == "FAILED"


@pytest.mark.parametrize("exc", [socket.timeout("t"), ConnectionResetError("r"), OSError("x")])
def test_timeout_and_reset_reconcile(exc):
    a, _ = adapter(FakePost(exc=exc))
    assert a.send(request())["status"] == "RECONCILIATION_REQUIRED"


@pytest.mark.parametrize("status,expected", [
    (500, "RECONCILIATION_REQUIRED"), (502, "RECONCILIATION_REQUIRED"),
    (504, "RECONCILIATION_REQUIRED"), (429, "RETRYABLE"), (503, "RETRYABLE"),
    (400, "FAILED"), (401, "FAILED"), (404, "FAILED")])
def test_http_status_mapping(status, expected):
    a, _ = adapter(FakePost(status=status, body="gateway page"))
    assert a.send(request())["status"] == expected


def test_unreadable_200_and_missing_respid_reconcile():
    for body in ("<html>", '{"accepted":"true","msgid":""}', "[]"):
        a, _ = adapter(FakePost(body=body))
        assert a.send(request())["status"] == "RECONCILIATION_REQUIRED"


@pytest.mark.parametrize("secret", [
    None, {"appid": "A", "userId": "U"}, {"appid": "A", "pass": "P"}, {"appid": "", "userId": "U", "pass": "P"}, []])
def test_missing_secret_or_fields_refuse_without_http(secret):
    secrets = FakeSecrets(secret) if secret is not None else FakeSecrets(error=KeyError("x"))
    a, post = adapter(secrets=secrets)
    assert not a.ready and a.not_ready_reason == "SINCH_SMS_NOT_CONFIGURED"
    assert a.send(request()) == {"status": "NOT_READY", "providerMessageId": "",
                                 "errorCode": "SINCH_SMS_NOT_CONFIGURED"}
    assert post.calls == []


def test_verified_flag_off_refuses_without_http_or_secret_read(monkeypatch):
    monkeypatch.delenv("SINCH_SMS_CONTRACT_VERIFIED")
    secrets = FakeSecrets()
    a, post = adapter(secrets=secrets)
    assert a.send(request())["errorCode"] == "SINCH_SMS_CONTRACT_UNVERIFIED"
    assert post.calls == [] and secrets.calls == 0
    monkeypatch.setenv("SINCH_SMS_CONTRACT_VERIFIED", "yes")
    assert not adapter()[0].ready


def test_default_adapter_off_by_default(monkeypatch):
    monkeypatch.delenv("SINCH_SMS_CONTRACT_VERIFIED")
    assert sinch_sms.default_adapter().not_ready_reason == "SINCH_SMS_CONTRACT_UNVERIFIED"


@pytest.mark.parametrize("dest", ["+14155550100", "+9198123456", "919812345678", "+9198123456789", ""])
def test_non_india_refused(dest):
    with pytest.raises(sinch_sms.SmsRequestError):
        sinch_sms.build_request(destination_e164=dest, sender_id="WCDIGI",
                                entity_id="1701179454998928358", template_id="1777179463224608235",
                                chain_id="1715471547870811008", body="x")
    a, post = adapter()
    bad = {**request(), "destination": dest}
    assert a.send(bad)["status"] == "FAILED" and post.calls == []


def test_invalid_template_category_refused():
    with pytest.raises(sinch_sms.SmsRequestError):
        request(template_category="9")


def test_secret_values_never_logged(caplog):
    caplog.set_level(logging.DEBUG)
    for secrets in (FakeSecrets(), FakeSecrets({"appid": "APP123", "userId": "USR456",
                                                "pass": " "}),
                    FakeSecrets(error=RuntimeError("boom s3cr3t-PW"))):
        a, _ = adapter(FakePost(body='{"accepted":"false","error":"-10"}'), secrets)
        a.send(request())
    text = caplog.text + json.dumps([r.__dict__ for r in caplog.records], default=str)
    for value in ("APP123", "USR456", "s3cr3t-PW", "SUB1"):
        assert value not in text


def test_message_id_is_bounded_and_stable():
    long_key = "alert:v1:" + "x/ y" * 200
    assert len(sinch_sms.message_id(long_key)) <= 100
    assert sinch_sms.message_id(long_key) == sinch_sms.message_id(long_key)


def test_end_to_end_process_alert_sends_with_claim_key(monkeypatch, alerts_env):
    from test_alerts import Harness, alert  # reuse the in-memory harness
    h = Harness()
    post = FakePost()
    h.adapter = sinch_sms.SinchSmsAdapter(
        sinch_sms.PushTransport(secrets_client=FakeSecrets(), post=post))
    out = h.run(alert())
    assert out["channels"]["sms"]["providerMessageId"] == "APP-1-2"
    key = alerts.claim_key({**alert(), "phone": PHONE}, "sms", "Alert")
    assert post.calls[0]["payload"]["msgid"] == sinch_sms.message_id(key)


def test_sms_flag_off_means_no_send(monkeypatch, alerts_env):
    from test_alerts import Harness, alert
    monkeypatch.setenv("NOTIF_ALERT_SMS_ENABLED", "false")
    h = Harness()
    post = FakePost()
    h.adapter = sinch_sms.SinchSmsAdapter(
        sinch_sms.PushTransport(secrets_client=FakeSecrets(), post=post))
    out = h.run(alert())
    assert "sms" not in out["channels"] and post.calls == []


def test_parse_dlr():
    ok = sinch_sms.parse_dlr({"msg_id": "m", "mobile_no": "9198", "rqst_ack_id": "R-1",
                              "sms_delv_status": "delivered", "remarks": "D"})
    assert ok["status"] == "DELIVERED" and ok["providerMessageId"] == "R-1" and ok["errorCode"] == ""
    bad = sinch_sms.parse_dlr({"rqst_ack_id": "R-2", "sms_delv_status": "failed",
                               "remarks": "ACL_149"})
    assert bad["status"] == "FAILED" and bad["errorCode"] == "ACL_149"
    assert sinch_sms.parse_dlr(None)["status"] == "PENDING"
