"""Customer alerts: Sinch SMS (text) + Sinch RCS (rich card), independently, per event.

All provider and AWS calls are faked. Nothing here sends a message or touches AWS.
"""

from __future__ import annotations

import io
import json
import sys
from pathlib import Path

import pytest
from botocore.exceptions import ClientError

SHARED = Path(__file__).resolve().parents[3] / "amplify" / "functions" / "shared"
if str(SHARED) not in sys.path:
    sys.path.insert(0, str(SHARED))

from lambda_utils.notifications import alerts, sinch_sms  # noqa: E402

PHONE = "+919812345678"
NOW = 1_800_000_000

SSM_VALUE = json.dumps({
    "schemaVersion": 1,
    "smsRegion": "ap-south-1",
    "senderId": "WCDIGI",
    "originationIdentity": "arn:aws:sms-voice:ap-south-1:775261844268:sender-id/WCDIGI/IN",
    "entityId": "1701179454998928358",
    "messageType": "TRANSACTIONAL",
    "templates": {
        "Alert": {"templateId": "1777179463224608235",
                  "body": "Thank you for contacting WECARE.DIGITAL! Submit your service request at "
                          "https://wecare.digital. Our team will review and respond if needed."},
        "AlertWA": {"templateId": "1777179461096551225",
                    "body": "An important update about your order or request has been sent to "
                            "your registered WhatsApp. Please check and respond if needed."
                            "\n \n \nWECARE.DIGITAL"},
    },
})


# ── fakes ────────────────────────────────────────────────────────────────────


def _cond_fail():
    return ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "Op")


class FakeTable:
    """Understands exactly the condition expressions alerts.AlertStore uses."""

    def __init__(self):
        self.items = {}
        self.fail = False

    def _check(self):
        if self.fail:
            raise ClientError({"Error": {"Code": "ProvisionedThroughputExceededException"}}, "Op")

    def put_item(self, Item, ConditionExpression, ExpressionAttributeNames=None,
                 ExpressionAttributeValues=None):
        self._check()
        key = Item["eventId"]
        cur = self.items.get(key)
        if ConditionExpression == "attribute_not_exists(eventId)":
            if cur is not None:
                raise _cond_fail()
        else:  # cooldown
            v = ExpressionAttributeValues
            if cur is not None and cur.get("owner") != v[":o"] and cur["cooldownUntil"] >= v[":n"]:
                raise _cond_fail()
        self.items[key] = dict(Item)

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues,
                    ConditionExpression=None, ExpressionAttributeNames=None):
        self._check()
        key = Key["eventId"]
        cur = self.items.get(key)
        v = ExpressionAttributeValues
        if ConditionExpression == "processingStatus = :r":
            if cur is None or cur.get("processingStatus") != v[":r"]:
                raise _cond_fail()
            cur.update(processingStatus=v[":c"], leaseUntil=v[":l"], updatedAt=v[":n"])
            cur["attempts"] = cur.get("attempts", 0) + 1
            return
        names = ExpressionAttributeNames or {}
        cur = self.items.setdefault(key, {"eventId": key})
        for part in UpdateExpression[len("SET "):].split(", "):
            name, val = part.split(" = ")
            cur[names.get(name, name)] = v[val]

    def get_item(self, Key, ConsistentRead=False):
        self._check()
        item = self.items.get(Key["eventId"])
        return {"Item": dict(item)} if item else {}

    def delete_item(self, Key, ConditionExpression, ExpressionAttributeNames,
                    ExpressionAttributeValues):
        cur = self.items.get(Key["eventId"])
        if cur and cur.get("owner") == ExpressionAttributeValues[":o"]:
            del self.items[Key["eventId"]]


class FakeSSM:
    def __init__(self, value=SSM_VALUE, error=None):
        self.value, self.error, self.calls = value, error, 0

    def get_parameter(self, Name):
        self.calls += 1
        assert Name == "/wecare/config/sms-dlt-india"
        if self.error:
            raise ClientError({"Error": {"Code": self.error}}, "GetParameter")
        return {"Parameter": {"Value": self.value, "Version": 1}}


class FakeTransport:
    def __init__(self, *outcomes):
        self.outcomes = list(outcomes) or [{"status": "ACCEPTED", "providerMessageId": "sms-1"}]
        self.requests = []

    def __call__(self, request):
        self.requests.append(request)
        out = self.outcomes.pop(0) if len(self.outcomes) > 1 else self.outcomes[0]
        if isinstance(out, Exception):
            raise out
        return out


class FakeLambda:
    """rcs-send:live (RequestResponse) and the worker (Event)."""

    def __init__(self, *rcs_responses):
        self.rcs = list(rcs_responses) or [(200, {"success": True, "messageId": "rcs-1"})]
        self.calls = []

    def invoke(self, FunctionName, InvocationType, Payload):
        self.calls.append({"fn": FunctionName, "type": InvocationType,
                           "payload": json.loads(Payload)})
        if InvocationType == "Event":
            return {"StatusCode": 202}
        request = json.loads(json.loads(Payload)["body"])
        if request["action"] == "templates":
            inventory = [{"name": name, "type": "rich_card", "status": "approved", "component": component}
                         for name, component in alerts.RCS_SUCCESSOR_REFERENCE.items()]
            return {"Payload": io.BytesIO(json.dumps({"statusCode": 200,
                "body": json.dumps({"templates": inventory})}).encode())}
        out = self.rcs.pop(0) if len(self.rcs) > 1 else self.rcs[0]
        if isinstance(out, Exception):
            raise out
        status, body = out
        return {"Payload": io.BytesIO(json.dumps({"statusCode": status,
                                                  "body": json.dumps(body)}).encode())}

    def rcs_sends(self):
        return [c for c in self.calls if c["fn"] == "wecare-rcs-send:live"
                and json.loads(c["payload"]["body"]).get("action") == "send"]


class FakeContacts:
    """contact_store.lookup reads get_item by id, then the phone-index Query."""

    def __init__(self, contact=None, fail=False):
        self.contact, self.fail = contact, fail

    def get_item(self, **kw):
        if self.fail:
            raise ClientError({"Error": {"Code": "InternalServerError"}}, "GetItem")
        return {"Item": self.contact} if self.contact else {}

    def query(self, **kw):
        if self.fail:
            raise ClientError({"Error": {"Code": "InternalServerError"}}, "Query")
        return {"Items": [self.contact] if self.contact else []}


@pytest.fixture(autouse=True)
def _env(monkeypatch):
    for k in ("NOTIF_ALERT_RCS_TEMPLATE_INBOUND", "NOTIF_ALERT_RCS_TEMPLATE_WA_UPDATE",
              "NOTIF_ALERT_REQUIRE_OPT_IN", "NOTIF_ALERT_COOLDOWN_SECONDS_INBOUND",
              "NOTIF_ALERT_COOLDOWN_SECONDS_WA_UPDATE", "SINCH_SMS_CHAIN_ID"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("NOTIF_ALERT_PRODUCER_ENABLED", "true")
    monkeypatch.setenv("NOTIF_ALERT_SMS_ENABLED", "true")
    monkeypatch.setenv("NOTIF_ALERT_RCS_ENABLED", "true")
    monkeypatch.setenv("NOTIF_ALERT_RCS_HEADER_APPROVED", "true")
    monkeypatch.setenv("NOTIF_ALERT_RCS_TEMPLATE_INBOUND", "wecareivralert_v2")
    monkeypatch.setenv("NOTIF_ALERT_RCS_TEMPLATE_WA_UPDATE", "smsalert_v2")
    monkeypatch.setattr(alerts, "_record_sms", lambda *a, **kw: None)
    alerts._config_cache.update(value=None, at=0.0)


class Harness:
    def __init__(self, *, transport=None, lam=None, ssm=None, contacts=None, ready=True):
        self.table = FakeTable()
        self.store = alerts.AlertStore(self.table)
        self.transport = transport or FakeTransport()
        self.adapter = sinch_sms.SinchSmsAdapter(self.transport if ready else None)
        self.lam = lam or FakeLambda()
        self.ssm = ssm or FakeSSM()
        self.contacts = contacts or FakeContacts({"id": "wa919812345678", "phone": PHONE,
            "consentLedger": [
                {"channel": channel, "state": "OPTED_IN", "source": "WEB_FORM",
                 "at": NOW - 10, "purpose": "SERVICE", "reference": "test"}
                for channel in ("SMS", "RCS")
            ]})

    def run(self, alert, now=NOW):
        return alerts.process_alert(alert, ssm_client=self.ssm, sms_adapter=self.adapter,
                                    lambda_client=self.lam, store=self.store,
                                    contacts_table=self.contacts, now=now)


def alert(intent=alerts.INTENT_INBOUND, source=alerts.SOURCE_WHATSAPP_CALL,
          event_id="wacid.ABC", phone=PHONE):
    return {"intent": intent, "source": source, "sourceEventId": event_id, "phone": phone,
            "callId": event_id if "call" in source else ""}


# ── event types and template selection ───────────────────────────────────────


@pytest.mark.parametrize("source", [alerts.SOURCE_WHATSAPP_CALL, alerts.SOURCE_PLIVO_CALL,
                                    alerts.SOURCE_WHATSAPP_MESSAGE, alerts.SOURCE_RCS_INBOUND])
def test_incoming_events_send_alert_sms_and_wecareivralert_card(source):
    h = Harness()
    out = h.run(alert(source=source))
    assert out["channels"]["sms"]["status"] == "ACCEPTED"
    assert out["channels"]["rcs"]["status"] == "ACCEPTED"
    (req,) = h.transport.requests
    assert req["templateId"] == "1777179463224608235"
    assert req["senderId"] == "WCDIGI" and req["entityId"] == "1701179454998928358"
    assert req["chainId"] == "1715471547870811008"
    (rcs,) = h.lam.rcs_sends()
    body = json.loads(rcs["payload"]["body"])
    assert body["metadata"].startswith("service-alert:")
    assert {k: v for k, v in body.items() if k != "metadata"} == {
        "action": "send", "phoneNumber": PHONE, "template": "wecareivralert_v2", "language": "en"}


def test_whatsapp_update_sends_alertwa_sms_and_smsalert_card():
    h = Harness()
    out = h.run(alert(alerts.INTENT_WA_UPDATE, alerts.SOURCE_WHATSAPP_UPDATE, "wamid.1"))
    assert out["channels"]["sms"]["status"] == "ACCEPTED"
    assert h.transport.requests[0]["templateId"] == "1777179461096551225"
    assert json.loads(h.lam.rcs_sends()[0]["payload"]["body"])["template"] == "smsalert_v2"


def test_intent_and_source_must_match():
    h = Harness()
    out = h.run(alert(alerts.INTENT_WA_UPDATE, alerts.SOURCE_WHATSAPP_CALL))
    assert out == {"status": "SKIPPED", "reason": "unknown_intent_or_source"}
    assert not h.transport.requests and not h.lam.calls


def test_rcs_successor_template_switch_by_env(monkeypatch):
    monkeypatch.setenv("NOTIF_ALERT_RCS_TEMPLATE_INBOUND", "wecareivralert_v2")
    h = Harness()
    h.run(alert())
    assert json.loads(h.lam.rcs_sends()[0]["payload"]["body"])["template"] == "wecareivralert_v2"


# ── exact text, text-only SMS ────────────────────────────────────────────────


def test_alertwa_body_preserves_lf_and_spaces_exactly():
    body = alerts.APPROVED_SMS_REFERENCE["templates"]["AlertWA"]["body"]
    assert "\\n" not in body
    assert body.endswith("needed.\n \n \nWECARE.DIGITAL")
    assert body.count("\n") == 3
    h = Harness()
    h.run(alert(alerts.INTENT_WA_UPDATE, alerts.SOURCE_WHATSAPP_UPDATE, "wamid.2"))
    assert h.transport.requests[0]["body"] == body


def test_alert_body_is_byte_identical_to_ssm():
    h = Harness()
    h.run(alert())
    expected = json.loads(SSM_VALUE)["templates"]["Alert"]["body"]
    assert h.transport.requests[0]["body"] == expected


def test_sms_request_is_text_only():
    h = Harness()
    h.run(alert())
    req = h.transport.requests[0]
    assert req["type"] == "text"
    assert set(req) == {"destination", "senderId", "entityId", "templateId", "chainId",
                        "body", "type", "clientMessageId"}
    assert "rcs-header.png" not in json.dumps(req)


@pytest.mark.parametrize("mutate", [
    lambda d: d["templates"]["AlertWA"].update(body=d["templates"]["AlertWA"]["body"].replace("\n \n", "\n\n")),
    lambda d: d["templates"]["Alert"].update(body=d["templates"]["Alert"]["body"] + " "),
    lambda d: d["templates"]["Alert"].update(templateId="1"),
    lambda d: d.update(senderId="WDBEEP"),
    lambda d: d.update(entityId="1201161991108627443"),
])
def test_config_mismatch_refuses_sms_but_rcs_still_sends(mutate):
    raw = json.loads(SSM_VALUE)
    mutate(raw)
    h = Harness(ssm=FakeSSM(json.dumps(raw)))
    out = h.run(alert())
    assert out["channels"]["sms"] == {"status": "SKIPPED", "reason": "config_invalid"}
    assert out["channels"]["rcs"]["status"] == "ACCEPTED"
    assert not h.transport.requests


# ── duplicates, cooldown, idempotency ────────────────────────────────────────


def test_duplicate_webhook_sends_once_per_channel():
    h = Harness()
    h.run(alert())
    out = h.run(alert(), now=NOW + 5)
    assert out["channels"]["sms"] == {"status": "SKIPPED", "reason": "duplicate"}
    assert out["channels"]["rcs"] == {"status": "SKIPPED", "reason": "duplicate"}
    assert len(h.transport.requests) == 1 and len(h.lam.rcs_sends()) == 1


def test_second_event_within_cooldown_is_suppressed_then_allowed_after():
    h = Harness()
    h.run(alert(event_id="call-1"))
    out = h.run(alert(event_id="call-2"), now=NOW + 60)
    assert out["channels"]["sms"]["reason"] == "cooldown"
    assert out["channels"]["rcs"]["reason"] == "cooldown"
    out = h.run(alert(event_id="call-3"), now=NOW + 86401)
    assert out["channels"]["sms"]["status"] == "ACCEPTED"
    assert len(h.transport.requests) == 2


def test_distinct_intents_have_separate_cooldowns():
    h = Harness()
    h.run(alert())
    out = h.run(alert(alerts.INTENT_WA_UPDATE, alerts.SOURCE_WHATSAPP_UPDATE, "wamid.3"))
    assert out["channels"]["sms"]["status"] == "ACCEPTED"
    assert [r["templateId"] for r in h.transport.requests] == ["1777179463224608235",
                                                               "1777179461096551225"]


def test_stale_claim_goes_to_reconciliation_not_resend():
    h = Harness()
    a = alert()
    key = alerts.claim_key({**a, "phone": PHONE}, "sms", "Alert")
    h.table.items[key] = {"eventId": key, "processingStatus": "CLAIMED", "leaseUntil": NOW - 1}
    out = h.run(a)
    assert out["channels"]["sms"]["status"] == "RECONCILIATION_REQUIRED"
    assert not h.transport.requests
    assert h.table.items[key]["processingStatus"] == "RECONCILIATION_REQUIRED"


def test_claim_records_ids_and_acceptance_is_not_delivery():
    h = Harness()
    h.run(alert())
    rows = [v for k, v in h.table.items.items() if k.startswith("alert:")]
    sms = next(r for r in rows if r["channel"] == "sms")
    rcs = next(r for r in rows if r["channel"] == "rcs")
    assert sms["processingStatus"] == "ACCEPTED" and sms["providerMessageId"] == "sms-1"
    assert sms["deliveryStatus"] == "UNKNOWN_NO_RECEIPTS"
    assert sms["templateId"] == "1777179463224608235" and sms["callId"] == "wacid.ABC"
    assert rcs["providerMessageId"] == "rcs-1" and rcs["deliveryStatus"] == "PENDING_RECEIPT"
    assert PHONE not in json.dumps(rows)  # masked and hashed only


# ── failures, retries, partial failure ───────────────────────────────────────


def test_sms_throttle_retries_only_sms_and_never_resends_rcs():
    h = Harness(transport=FakeTransport({"status": "RETRYABLE", "errorCode": "THROTTLED"},
                                        {"status": "ACCEPTED", "providerMessageId": "sms-2"}))
    with pytest.raises(alerts.AlertRetryable):
        h.run(alert())
    assert len(h.lam.rcs_sends()) == 1
    out = h.run(alert(), now=NOW + 30)          # Lambda async retry
    assert out["channels"]["sms"]["status"] == "ACCEPTED"
    assert out["channels"]["rcs"] == {"status": "SKIPPED", "reason": "duplicate"}
    assert len(h.transport.requests) == 2 and len(h.lam.rcs_sends()) == 1


def test_sms_timeout_is_reconciliation_and_not_retried():
    h = Harness(transport=FakeTransport(TimeoutError("read timed out")))
    out = h.run(alert())
    assert out["channels"]["sms"]["status"] == "RECONCILIATION_REQUIRED"
    out = h.run(alert(), now=NOW + 30)
    assert out["channels"]["sms"]["reason"] == "duplicate"
    assert len(h.transport.requests) == 1


def test_permanent_sms_failure_releases_cooldown_and_rcs_independent():
    h = Harness(transport=FakeTransport({"status": "FAILED", "errorCode": "INVALID_TEMPLATE"}))
    out = h.run(alert())
    assert out["channels"]["sms"]["status"] == "FAILED"
    assert out["channels"]["rcs"]["status"] == "ACCEPTED"
    ckey = alerts.cooldown_key(alerts.INTENT_INBOUND, "sms", PHONE)
    assert ckey not in h.table.items


@pytest.mark.parametrize("response,expected", [
    ((429, {"error": "rate"}), "RETRYABLE"),
    ((503, {"error": "busy"}), "RECONCILIATION_REQUIRED"),
    ((200, {"success": True}), "RECONCILIATION_REQUIRED"),
    ((500, {"error": "Failed to authenticate with Sinch RCS"}), "RETRYABLE"),
    ((500, {"error": "The read operation timed out"}), "RECONCILIATION_REQUIRED"),
    ((400, {"error": "bad template"}), "FAILED"),
])
def test_rcs_error_classification(response, expected):
    h = Harness(lam=FakeLambda(response))
    if expected == "RETRYABLE":
        with pytest.raises(alerts.AlertRetryable):
            h.run(alert())
    else:
        assert h.run(alert())["channels"]["rcs"]["status"] == expected
    assert len(h.transport.requests) == 1  # SMS unaffected


def test_claim_store_outage_is_retryable_without_sending():
    h = Harness()
    h.table.fail = True
    with pytest.raises(alerts.AlertRetryable):
        h.run(alert())
    assert not h.transport.requests and not h.lam.rcs_sends()


# ── eligibility: phone, region, consent, config, flags, readiness ────────────


@pytest.mark.parametrize("phone,reason", [
    ("", "invalid_phone"), ("abc", "invalid_phone"),
    ("+14155550123", "non_india_destination"), ("+9198123", "non_india_destination"),
    ("+6581234567", "non_india_destination"),
])
def test_invalid_and_non_indian_numbers_are_skipped(phone, reason):
    h = Harness()
    assert h.run(alert(phone=phone)) == {"status": "SKIPPED", "reason": reason}
    assert not h.transport.requests and not h.lam.calls


def test_bare_ten_digit_indian_number_is_normalized():
    h = Harness()
    h.run(alert(phone="9812345678"))
    assert h.transport.requests[0]["destination"] == PHONE


def _contact(channel, state, purpose="SERVICE"):
    return {"id": "wa919812345678", "phone": PHONE, "consentLedger": [
        {"channel": channel, "state": state, "source": "CUSTOMER_REQUEST", "at": NOW - 10,
         "purpose": purpose}]}


def test_sms_opt_out_blocks_sms_only():
    contact = _contact("SMS", "OPTED_OUT", "MARKETING")
    contact["consentLedger"] += _contact("RCS", "OPTED_IN")["consentLedger"]
    h = Harness(contacts=FakeContacts(contact))
    out = h.run(alert())
    assert out["channels"]["sms"] == {"status": "SKIPPED", "reason": "opted_out"}
    assert out["channels"]["rcs"]["status"] == "ACCEPTED"
    assert not any(k.startswith("alert:v1:INBOUND_CONTACT:sms") for k in h.table.items)


def test_missing_consent_allowed_by_default():
    h = Harness(contacts=FakeContacts())
    out = h.run(alert())
    assert out["channels"]["sms"]["status"] == "ACCEPTED"
    assert out["channels"]["rcs"]["status"] == "ACCEPTED"


def test_opted_out_still_blocked_in_implicit_mode():
    h = Harness(contacts=FakeContacts(_contact("SMS", "OPTED_OUT")))
    out = h.run(alert())
    assert out["channels"]["sms"]["reason"] == "opted_out"


def test_missing_consent_blocks_in_explicit_mode(monkeypatch):
    monkeypatch.setenv("NOTIF_ALERT_CONSENT_MODE", "explicit")
    h = Harness(contacts=FakeContacts())
    out = h.run(alert())
    assert out["channels"]["sms"]["reason"] == "no_consent"
    assert out["channels"]["rcs"]["reason"] == "no_consent"


def test_unrecognised_consent_mode_is_explicit(monkeypatch):
    monkeypatch.setenv("NOTIF_ALERT_CONSENT_MODE", "bogus")
    assert alerts.consent_verdict(PHONE, "sms", contacts_table=FakeContacts(), now=NOW) == "no_consent"


@pytest.mark.parametrize("mode", ["implicit", "explicit"])
def test_opted_in_allowed_in_both_modes(monkeypatch, mode):
    monkeypatch.setenv("NOTIF_ALERT_CONSENT_MODE", mode)
    c = FakeContacts(_contact("SMS", "OPTED_IN"))
    assert alerts.consent_verdict(PHONE, "sms", contacts_table=c, now=NOW) == ""


@pytest.mark.parametrize("mode", ["implicit", "explicit"])
def test_store_error_fails_closed_in_both_modes(monkeypatch, mode):
    monkeypatch.setenv("NOTIF_ALERT_CONSENT_MODE", mode)
    c = FakeContacts(fail=True)
    assert alerts.consent_verdict(PHONE, "sms", contacts_table=c, now=NOW) == "consent_unverifiable"


def test_unreadable_consent_fails_closed():
    h = Harness(contacts=FakeContacts(fail=True))
    out = h.run(alert())
    assert out["channels"]["sms"]["reason"] == "consent_unverifiable"
    assert not h.transport.requests and not h.lam.rcs_sends()


def test_missing_configuration_parameter_skips_sms():
    h = Harness(ssm=FakeSSM(error="ParameterNotFound"))
    out = h.run(alert())
    assert out["channels"]["sms"] == {"status": "SKIPPED", "reason": "config_invalid"}
    assert out["channels"]["rcs"]["status"] == "ACCEPTED"


def test_transient_configuration_error_is_retryable():
    h = Harness(ssm=FakeSSM(error="ThrottlingException"))
    with pytest.raises(alerts.AlertRetryable):
        h.run(alert())


def test_sms_adapter_not_ready_takes_no_claim_or_cooldown():
    h = Harness(ready=False)
    out = h.run(alert())
    assert out["channels"]["sms"] == {"status": "NOT_READY",
                                      "reason": "SINCH_SMS_NOT_CONFIGURED"}
    assert out["channels"]["rcs"]["status"] == "ACCEPTED"
    assert not any(":sms:" in k for k in h.table.items)


def test_default_adapter_refuses_every_send():
    out = sinch_sms.default_adapter().send({"body": "x"})
    assert out == {"status": "NOT_READY", "providerMessageId": "",
                   "errorCode": "SINCH_SMS_NOT_CONFIGURED"}


@pytest.mark.parametrize("flag", ["NOTIF_ALERT_SMS_ENABLED", "NOTIF_ALERT_RCS_ENABLED"])
def test_channel_flags_are_independent(monkeypatch, flag):
    monkeypatch.setenv(flag, "false")
    h = Harness()
    out = h.run(alert())
    assert list(out["channels"]) == (["rcs"] if "SMS" in flag else ["sms"])


def test_all_channel_flags_off_is_disabled(monkeypatch):
    monkeypatch.setenv("NOTIF_ALERT_SMS_ENABLED", "")
    monkeypatch.setenv("NOTIF_ALERT_RCS_ENABLED", "TRUE ")
    monkeypatch.setenv("NOTIF_ALERT_RCS_ENABLED", "yes")
    assert Harness().run(alert()) == {"status": "SKIPPED", "reason": "feature_disabled"}


# ── producer ──────────────────────────────────────────────────────────────────


def test_producer_queues_async_to_worker_with_stable_ids():
    lam = FakeLambda()
    out = alerts.request_alert(alerts.INTENT_INBOUND, "919812345678",
                               source=alerts.SOURCE_PLIVO_CALL, source_event_id="uuid-1",
                               call_id="uuid-1", lambda_client=lam)
    assert out == {"queued": True, "reason": "queued"}
    (call,) = lam.calls
    assert call["fn"] == "wecare-notification-worker:live" and call["type"] == "Event"
    assert call["payload"]["action"] == "alert"
    assert call["payload"]["alert"]["phone"] == PHONE
    assert call["payload"]["alert"]["sourceEventId"] == "uuid-1"


@pytest.mark.parametrize("kwargs,reason", [
    ({"phone": "+14155550123"}, "non_india_destination"),
    ({"phone": ""}, "invalid_phone"),
    ({"source_event_id": ""}, "missing_source_event_id"),
    ({"phone": "+919903300044"}, "business_number"),
])
def test_producer_refusals(kwargs, reason):
    args = {"phone": PHONE, "source_event_id": "e1"}
    args.update(kwargs)
    lam = FakeLambda()
    out = alerts.request_alert(alerts.INTENT_INBOUND, args["phone"],
                               source=alerts.SOURCE_WHATSAPP_CALL,
                               source_event_id=args["source_event_id"], lambda_client=lam)
    assert out == {"queued": False, "reason": reason}
    assert not lam.calls


def test_producer_disabled_flag(monkeypatch):
    monkeypatch.setenv("NOTIF_ALERT_PRODUCER_ENABLED", "false")
    lam = FakeLambda()
    assert alerts.request_alert(alerts.INTENT_INBOUND, PHONE, source=alerts.SOURCE_PLIVO_CALL,
                                source_event_id="u", lambda_client=lam)["reason"] == "producer_disabled"
    assert not lam.calls


def test_producer_never_raises_on_invoke_failure():
    class Boom:
        def invoke(self, **kw):
            raise ClientError({"Error": {"Code": "TooManyRequestsException"}}, "Invoke")
    out = alerts.request_alert(alerts.INTENT_INBOUND, PHONE, source=alerts.SOURCE_PLIVO_CALL,
                               source_event_id="u", lambda_client=Boom())
    assert out == {"queued": False, "reason": "enqueue_failed"}


# ── qualification (loop prevention) ──────────────────────────────────────────


@pytest.mark.parametrize("msg_type,ok", [
    ("text", True), ("image", True), ("audio", True), ("interactive", True),
    ("system", False), ("reaction", False), ("revoke", False), ("unsupported", False),
    ("request_welcome", False), ("order", False),
])
def test_whatsapp_message_types(msg_type, ok):
    assert alerts.qualifies_whatsapp_message(msg_type, {}) is ok


@pytest.mark.parametrize("msg,ok", [
    ({"text_message": {"text": "hi"}}, True),
    ({"postback_data": "wecareivralert"}, False),
    ({"postback_data": "smsalert"}, False),
    ({"suggestion_response": {"postback_data": "smsalert_v2"}}, False),
    ({"postback_data": "something_else"}, True),
    ({}, False),
])
def test_rcs_inbound_ignores_own_card_postbacks(msg, ok):
    assert alerts.qualifies_rcs_inbound(msg) is ok


def _resp(status=200, mode="LIVE", sent="sent", wamid="wamid.X"):
    return {"statusCode": status, "body": json.dumps({"mode": mode, "status": sent,
                                                      "whatsappMessageId": wamid})}


@pytest.mark.parametrize("kwargs,expected", [
    ({"order_status": "shipped", "response": _resp()}, "wamid.X"),
    ({"order_status": "completed", "response": _resp()}, "wamid.X"),
    ({"order_status": "processing", "response": _resp()}, ""),       # automatic at capture
    ({"order_status": "pending", "response": _resp()}, ""),
    ({"notification_intent": "service_update", "response": _resp()}, "wamid.X"),
    ({"response": _resp()}, ""),                                     # unrelated send
    ({"order_status": "shipped", "response": _resp(status=500)}, ""),  # failed send
    ({"order_status": "shipped", "response": _resp(mode="DRY_RUN")}, ""),
    ({"order_status": "shipped", "response": _resp(wamid="")}, ""),
])
def test_wa_update_qualification(kwargs, expected):
    assert alerts.qualifies_wa_update(**kwargs) == expected


# ── existing AWS SMS routing (regression) ────────────────────────────────────


class _RecordingClient:
    def __init__(self, region):
        self.region, self.params = region, None

    def send_text_message(self, **params):
        self.params = params
        return {"MessageId": f"m-{self.region}"}


def test_aws_india_route_uses_mumbai_and_wcdigi(monkeypatch):
    from lambda_utils.comms import dlt, sms
    clients = {}
    monkeypatch.setattr(sms, "_client", lambda r: clients.setdefault(r, _RecordingClient(r)))
    res = sms.AwsSmsProvider().send_sms(PHONE, "x", dlt_template_key="Alert", dry_run=True)
    assert res.success and res.route.region == "ap-south-1"
    p = clients["ap-south-1"].params
    assert p["OriginationIdentity"] == "arn:aws:sms-voice:ap-south-1:775261844268:sender-id/WCDIGI/IN"
    assert p["DestinationCountryParameters"] == {"IN_ENTITY_ID": "1701179454998928358",
                                                 "IN_TEMPLATE_ID": "1777179463224608235"}
    assert p["DryRun"] is True
    assert "WDBEEP" not in json.dumps(vars(dlt), default=str)


def test_aws_us_toll_free_route_unchanged(monkeypatch):
    from lambda_utils.comms import sms
    clients = {}
    monkeypatch.setattr(sms, "_client", lambda r: clients.setdefault(r, _RecordingClient(r)))
    res = sms.AwsSmsProvider().send_sms("+14155550123", "hello")
    assert res.success and res.route.region == "us-east-1"
    p = clients["us-east-1"].params
    assert p["OriginationIdentity"] == "+18444891209"
    assert "DestinationCountryParameters" not in p


def test_old_dlt_keys_are_gone_and_refused():
    from lambda_utils.comms import dlt
    assert dlt.known_keys() == ["Alert", "AlertWA"]
    assert not dlt.resolve("ivr-default", allow_registry=False).ok
    assert dlt.resolve("", allow_registry=False).template_id == "1777179463224608235"

def test_rcs_header_gate_refuses_old_template(monkeypatch):
    monkeypatch.setenv("NOTIF_ALERT_RCS_TEMPLATE_INBOUND", "wecareivralert")
    h = Harness()
    assert h.run(alert())["channels"]["rcs"]["reason"] == "RCS_SUCCESSOR_UNVERIFIED"
    assert not h.lam.rcs_sends()

def test_rcs_live_approval_readback_required(monkeypatch):
    monkeypatch.setattr(alerts, "rcs_approval_verified", lambda *a: False)
    h = Harness()
    assert h.run(alert())["channels"]["rcs"]["reason"] == "RCS_SUCCESSOR_UNVERIFIED"
    assert not h.lam.rcs_sends()
    assert not any(k.startswith("alert:v1:INBOUND_CONTACT:rcs:") for k in h.table.items)

def test_claim_key_unchanged_by_template_version():
    event = alert()
    assert alerts.claim_key(event, "rcs", "wecareivralert") == alerts.claim_key(event, "rcs", "wecareivralert_v2")

def test_stop_commands_do_not_trigger_alert():
    assert not alerts.qualifies_whatsapp_message("text", {"text": {"body": "STOP!"}})
    assert not alerts.qualifies_rcs_inbound({"text_message": {"text": "unsubscribe"}})

def test_worker_own_number_refused():
    h = Harness()
    assert h.run(alert(phone="+919330994400"))["reason"] == "business_number"
    assert not h.transport.requests and not h.lam.calls

def test_sms_missing_provider_id_not_accepted():
    adapter = sinch_sms.SinchSmsAdapter(lambda req: {"status": "ACCEPTED"})
    assert adapter.send({})["status"] == "RECONCILIATION_REQUIRED"


def test_sms_carries_stable_client_message_id_from_claim_key():
    h = Harness()
    a = alert()
    h.run(a)
    key = alerts.claim_key({**a, "phone": PHONE}, "sms", "Alert")
    assert h.transport.requests[0]["clientMessageId"] == sinch_sms.client_message_id(key)
