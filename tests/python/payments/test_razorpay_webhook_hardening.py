"""Webhook hardening: dedup fails closed; authorized/pending are confirmed with Razorpay.

Offline: no network, no secret, no AWS call.
"""
import importlib.util
import json
import os
import sys
from pathlib import Path

import pytest

os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
os.environ.setdefault("AWS_REGION", "us-east-1")

PATH = (Path(__file__).resolve().parents[3]
        / "amplify/functions/payments/razorpay-webhook/handler.py")
SPEC = importlib.util.spec_from_file_location("razorpay_webhook_handler_hardening", PATH)
mod = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = mod
SPEC.loader.exec_module(mod)

from lambda_utils.integrations import razorpay_verify  # noqa: E402


def _payload(event, payment_id="pay_T1", status="authorized"):
    return {"event": event, "account_id": "acc_T", "created_at": 1,
            "payload": {"payment": {"entity": {"id": payment_id, "status": status,
                                               "order_id": "order_T1", "amount": 5000,
                                               "currency": "INR"}}}}


def _event(body):
    return {"headers": {"x-razorpay-signature": "sig"}, "body": json.dumps(body)}


@pytest.fixture
def stores(monkeypatch):
    saved = []
    monkeypatch.setattr(mod, "_store_payment_record",
                        lambda entity, status, request_id: saved.append((entity.get("id"), status)))
    monkeypatch.setattr(mod, "_verify_signature", lambda body, sig: True)
    monkeypatch.setattr(mod, "_log_webhook_event", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_complete_event", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_release_event", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_claim_event",
                        lambda *a, **k: type("L", (), {"claimed": True, "state": None,
                                                       "lease_expires_at": 0})())
    return saved


# ---- dedup fails closed -------------------------------------------------------------------
import urllib.error  # noqa: E402
from botocore.exceptions import ClientError  # noqa: E402
import lambda_utils.webhook_dedup as dedup  # noqa: E402
def _client_error(code, op="PutItem"):
    return ClientError({"Error": {"Code": code, "Message": "x"}}, op)
class _Table:
    """Stands in for the DynamoDB Table: only the table layer is faked, dedup logic is real."""
    def __init__(self, put=None, get=None):
        self.put, self.get, self.puts = put, get, 0
    def put_item(self, **kw):
        self.puts += 1
        if self.put is not None:
            raise self.put
    def get_item(self, **kw):
        if self.get is not None:
            raise self.get
        return {"Item": {}}
    def update_item(self, **kw):
        return {}
@pytest.fixture
def real_claim(monkeypatch):
    """Real _claim_event + real claim_event_lease; only the signature check is bypassed."""
    handled = []
    monkeypatch.setattr(mod, "_verify_signature", lambda body, sig: True)
    monkeypatch.setattr(mod, "_log_webhook_event", lambda *a, **k: handled.append("log"))
    monkeypatch.setattr(mod, "_handle_payment_captured", lambda *a, **k: handled.append("captured"))
    monkeypatch.setattr(mod, "_release_event", lambda *a, **k: None)
    return handled
FAILURES = [
    ("throttled", {"put": _client_error("ProvisionedThroughputExceededException")}),
    ("missing_table", {"put": _client_error("ResourceNotFoundException")}),
    ("get_item_fails", {"put": _client_error("ConditionalCheckFailedException"),
                        "get": _client_error("ProvisionedThroughputExceededException", "GetItem")}),
    ("non_client_error", {"put": RuntimeError("boom")}),
]
@pytest.mark.parametrize("name,kw", FAILURES, ids=[f[0] for f in FAILURES])
def test_dedup_table_failure_answers_500_and_processes_nothing(monkeypatch, real_claim, name, kw):
    monkeypatch.setattr(dedup, "_table", lambda: _Table(**kw))
    resp = mod.handler(_event(_payload("payment.captured", status="captured")), None)
    assert resp["statusCode"] == 500
    assert real_claim == []  # not even the audit log: nothing processed
@pytest.mark.parametrize("name,kw", FAILURES, ids=[f[0] for f in FAILURES])
def test_lease_claim_fail_closed_raises_dedup_unavailable(monkeypatch, name, kw):
    monkeypatch.setattr(dedup, "_table", lambda: _Table(**kw))
    with pytest.raises(dedup.DedupUnavailable):
        dedup.claim_event_lease("evt_1", source="razorpay", fail_closed=True)
@pytest.mark.parametrize("name,kw", FAILURES, ids=[f[0] for f in FAILURES])
def test_other_callers_keep_failing_open(monkeypatch, name, kw):
    monkeypatch.setattr(dedup, "_table", lambda: _Table(**kw))
    assert dedup.claim_event_lease("evt_1", source="plivo").claimed is True
    assert dedup.claim_event_with_lease("evt_1", source="plivo") is True
def test_salvage_write_failure_fails_closed(monkeypatch):
    class T(_Table):
        def __init__(self):
            super().__init__()
            self.n = 0
        def put_item(self, **kw):
            self.n += 1
            raise _client_error("ConditionalCheckFailedException" if self.n == 1
                                else "ProvisionedThroughputExceededException")
        def get_item(self, **kw):
            return {"Item": {"leaseExpiresAt": 1}}
    def fresh():
        t = T()
        monkeypatch.setattr(dedup, "_table", lambda: t)
    fresh()
    with pytest.raises(dedup.DedupUnavailable):
        dedup.claim_event_lease("evt_1", fail_closed=True)
    fresh()
    assert dedup.claim_event_lease("evt_1").claimed is True
def test_duplicate_is_still_a_duplicate_when_fail_closed(monkeypatch):
    class T(_Table):
        def put_item(self, **kw):
            raise _client_error("ConditionalCheckFailedException")
        def get_item(self, **kw):
            return {"Item": {"completedAt": 5}}
    monkeypatch.setattr(dedup, "_table", lambda: T())
    assert dedup.claim_event_lease("evt_1", fail_closed=True).state == dedup.LEASE_COMPLETED
def test_healthy_table_claims_when_fail_closed(monkeypatch):
    monkeypatch.setattr(dedup, "_table", lambda: _Table())
    assert dedup.claim_event_lease("evt_1", fail_closed=True).claimed is True
def test_webhook_claims_with_fail_closed(monkeypatch):
    seen = {}
    def fake(event_id, **kw):
        seen.update(kw)
        return dedup.LeaseClaim(dedup.LEASE_CLAIMED, 1)
    monkeypatch.setattr(dedup, "claim_event_lease", fake)
    mod._claim_event("evt_1", "req")
    assert seen.get("fail_closed") is True
def test_event_without_key_is_still_processed(monkeypatch):
    assert mod._claim_event("", "req") is None
    assert dedup.claim_event_lease("", fail_closed=True).claimed is True
# ---- authorized / pending are confirmed with Razorpay --------------------------------------

def test_authorized_stores_provider_entity_not_event_body(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": "authorized", "amount": 5000})
    resp = mod.handler(_event(_payload("payment.authorized")), None)
    assert resp["statusCode"] == 200
    assert stores == [("pay_T1", "authorized")]


def test_authorized_not_stored_when_provider_says_captured(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": "captured"})
    resp = mod.handler(_event(_payload("payment.authorized")), None)
    assert resp["statusCode"] == 200
    assert stores == []  # never regress a captured ledger row


def test_authorized_forged_event_is_not_recorded(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": "failed"})
    mod.handler(_event(_payload("payment.authorized")), None)
    assert stores == []


def test_authorized_provider_outage_answers_500_and_stores_nothing(monkeypatch, stores):
    def down(pid, timeout=None):
        raise TimeoutError("razorpay unreachable")

    monkeypatch.setattr(razorpay_verify, "payment_entity", down)
    resp = mod.handler(_event(_payload("payment.authorized")), None)
    assert resp["statusCode"] == 500
    assert stores == []


@pytest.mark.parametrize("provider_status", ["pending", "created"])
def test_pending_stored_for_in_flight_statuses(monkeypatch, stores, provider_status):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": provider_status})
    resp = mod.handler(_event(_payload("payment.pending", status="pending")), None)
    assert resp["statusCode"] == 200
    assert stores == [("pay_T1", "pending")]


def test_pending_not_stored_when_provider_says_captured(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": "captured"})
    mod.handler(_event(_payload("payment.pending", status="pending")), None)
    assert stores == []


def test_authorized_without_payment_id_does_nothing(monkeypatch, stores):
    called = []
    monkeypatch.setattr(razorpay_verify, "payment_entity", lambda pid, timeout=None: called.append(pid) or {})
    body = _payload("payment.authorized")
    body["payload"]["payment"]["entity"]["id"] = ""
    mod.handler(_event(body), None)
    assert called == [] and stores == []

# ---- readback HTTP status handling ----------------------------------------------------------
def _unavailable(status):
    return razorpay_verify.RazorpayUnavailable("x", status=status)
@pytest.mark.parametrize("event,pstatus", [("payment.authorized", "authorized"),
                                           ("payment.pending", "pending")])
@pytest.mark.parametrize("status", [None, 429, 500, 502, 503])
def test_readback_retryable_errors_answer_500(monkeypatch, stores, event, pstatus, status):
    def fail(pid, timeout=None):
        raise _unavailable(status)
    monkeypatch.setattr(razorpay_verify, "payment_entity", fail)
    assert mod.handler(_event(_payload(event, status=pstatus)), None)["statusCode"] == 500
    assert stores == []
@pytest.mark.parametrize("event,pstatus", [("payment.authorized", "authorized"),
                                           ("payment.pending", "pending")])
@pytest.mark.parametrize("status", [400, 401, 403, 404])
def test_readback_rejected_4xx_answers_200_writes_nothing(monkeypatch, stores, caplog,
                                                          event, pstatus, status):
    def fail(pid, timeout=None):
        raise _unavailable(status)
    monkeypatch.setattr(razorpay_verify, "payment_entity", fail)
    with caplog.at_level("WARNING"):
        resp = mod.handler(_event(_payload(event, status=pstatus)), None)
    assert resp["statusCode"] == 200
    assert stores == []
    assert "RAZORPAY_READBACK_REJECTED" in caplog.text and "pay_T1" in caplog.text
def test_readback_uses_short_timeout(monkeypatch, stores):
    seen = {}
    def ok(pid, timeout=None):
        seen["t"] = timeout
        return {"id": pid, "status": "authorized"}
    monkeypatch.setattr(razorpay_verify, "payment_entity", ok)
    mod.handler(_event(_payload("payment.authorized")), None)
    assert seen["t"] == razorpay_verify.WEBHOOK_READBACK_TIMEOUT_SECONDS <= 5
def test_get_carries_http_status_and_timeout(monkeypatch):
    monkeypatch.setattr(razorpay_verify, "_credentials",
                        lambda: {"key_id": "k", "key_secret": "s"})
    calls = []
    def opener(req, timeout=None):
        calls.append(timeout)
        raise urllib.error.HTTPError(req.full_url, 404, "nf", {}, None)
    monkeypatch.setattr(razorpay_verify.urllib.request, "urlopen", opener)
    with pytest.raises(razorpay_verify.RazorpayUnavailable) as ei:
        razorpay_verify.payment_entity("pay_X", timeout=4)
    assert ei.value.status == 404 and "s" not in str(ei.value).replace("status", "")
    assert calls == [4]
    with pytest.raises(razorpay_verify.RazorpayUnavailable):
        razorpay_verify.payment_entity("pay_X")
    assert calls[-1] == razorpay_verify.TIMEOUT_SECONDS
def test_get_network_errors_have_no_status(monkeypatch):
    monkeypatch.setattr(razorpay_verify, "_credentials",
                        lambda: {"key_id": "k", "key_secret": "s"})
    for exc in (urllib.error.URLError("x"), TimeoutError("t")):
        def opener(req, timeout=None, exc=exc):
            raise exc
        monkeypatch.setattr(razorpay_verify.urllib.request, "urlopen", opener)
        with pytest.raises(razorpay_verify.RazorpayUnavailable) as ei:
            razorpay_verify.payment_entity("pay_X")
        assert ei.value.status is None
# ---- Magic Checkout order events -------------------------------------------------------------
def _order_event(event, method=None):
    order = {"id": "order_M1", "status": "created"}
    if method:
        order["payment_method"] = method
    return {"event": event, "account_id": "acc_T", "created_at": 1,
            "payload": {"order": {"entity": order}}}
@pytest.mark.parametrize("event", ["order.placed", "order.expired"])
def test_magic_order_events_return_200_and_write_nothing(monkeypatch, stores, caplog, event):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda *a, **k: pytest.fail("no readback expected"))
    with caplog.at_level("INFO"):
        resp = mod.handler(_event(_order_event(event, "upi")), None)
    assert resp["statusCode"] == 200
    assert stores == []
    assert ("razorpay_order_placed_ignored" if event == "order.placed"
            else "razorpay_order_expired") in caplog.text
    assert "unhandled" not in caplog.text
def test_order_placed_cod_is_alerted(monkeypatch, stores, caplog):
    with caplog.at_level("WARNING"):
        resp = mod.handler(_event(_order_event("order.placed", "cod")), None)
    assert resp["statusCode"] == 200 and stores == []
    assert "RAZORPAY_ORDER_PLACED_COD" in caplog.text
