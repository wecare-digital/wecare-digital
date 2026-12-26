"""Webhook gaps: dedup fails closed, authorized/pending read back from Razorpay, and a capture
whose invoice-paid write fails is not left half settled. Offline: no network, no AWS call.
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
SPEC = importlib.util.spec_from_file_location("razorpay_webhook_handler_gaps", PATH)
mod = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = mod
SPEC.loader.exec_module(mod)
from lambda_utils.integrations import razorpay_verify  # noqa: E402
def _payload(event, payment_id="pay_G1", status="authorized"):
    return {"event": event, "account_id": "acc_G", "created_at": 1,
            "payload": {"payment": {"entity": {"id": payment_id, "status": status,
                                               "order_id": "order_G1", "amount": 5000,
                                               "currency": "INR"}}}}
def _event(body):
    return {"headers": {"x-razorpay-signature": "sig"}, "body": json.dumps(body)}
@pytest.fixture
def stores(monkeypatch):
    saved = []
    monkeypatch.setattr(mod, "_store_payment_record",
                        lambda entity, status, request_id: saved.append((entity.get("id"), status, entity.get("marker"))))
    monkeypatch.setattr(mod, "_verify_signature", lambda body, sig: True)
    monkeypatch.setattr(mod, "_log_webhook_event", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_complete_event", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_release_event", lambda *a, **k: None)
    monkeypatch.setattr(mod, "_claim_event",
                        lambda *a, **k: type("L", (), {"claimed": True, "state": None,
                                                       "lease_expires_at": 0})())
    return saved
# ---- 1. dedup fails closed ----------------------------------------------------------------
@pytest.mark.parametrize("event_type,status", [("payment.captured", "captured"),
                                               ("payment.authorized", "authorized")])
def test_dedup_error_answers_500_and_processes_nothing(monkeypatch, event_type, status):
    import lambda_utils.webhook_dedup as dedup
    def boom(*a, **k):
        raise RuntimeError("dynamodb unavailable")
    monkeypatch.setattr(dedup, "claim_event_lease", boom)
    monkeypatch.setattr(mod, "_verify_signature", lambda body, sig: True)
    ran = []
    monkeypatch.setattr(mod, "_log_webhook_event", lambda *a, **k: ran.append("log"))
    monkeypatch.setattr(mod, "_handle_payment_captured", lambda *a, **k: ran.append("captured"))
    monkeypatch.setattr(mod, "_handle_payment_authorized", lambda *a, **k: ran.append("authorized"))
    resp = mod.handler(_event(_payload(event_type, status=status)), None)
    assert resp["statusCode"] == 500
    assert ran == []
def test_duplicate_is_still_acknowledged_not_500(monkeypatch, stores):
    monkeypatch.setattr(mod, "_claim_event",
                        lambda *a, **k: type("L", (), {"claimed": False, "state": "COMPLETED",
                                                       "lease_expires_at": 0})())
    resp = mod.handler(_event(_payload("payment.authorized")), None)
    assert resp["statusCode"] == 200
    assert stores == []
# ---- 2. authorized / pending are read back ------------------------------------------------
def test_authorized_stores_razorpays_record(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": "authorized", "marker": "from-api"})
    assert mod.handler(_event(_payload("payment.authorized")), None)["statusCode"] == 200
    assert stores == [("pay_G1", "authorized", "from-api")]
def test_pending_stores_razorpays_record(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": "pending", "marker": "from-api"})
    assert mod.handler(_event(_payload("payment.pending", status="pending")), None)["statusCode"] == 200
    assert stores == [("pay_G1", "pending", "from-api")]
@pytest.mark.parametrize("event_type", ["payment.authorized", "payment.pending"])
def test_late_event_cannot_overwrite_captured(monkeypatch, stores, event_type):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid, timeout=None: {"id": pid, "status": "captured"})
    assert mod.handler(_event(_payload(event_type)), None)["statusCode"] == 200
    assert stores == []
@pytest.mark.parametrize("event_type", ["payment.authorized", "payment.pending"])
def test_razorpay_unreachable_answers_500(monkeypatch, stores, event_type):
    def down(pid, timeout=None):
        raise TimeoutError("unreachable")
    monkeypatch.setattr(razorpay_verify, "payment_entity", down)
    assert mod.handler(_event(_payload(event_type)), None)["statusCode"] == 500
    assert stores == []
# ---- 3. a failed invoice-paid write after a captured ledger row is not swallowed ----------
class _BrokenInvoices:
    def query(self, **kwargs):
        raise RuntimeError("invoice table unavailable")
class _Dynamo:
    def Table(self, name):  # noqa: N802 - boto3 name
        return _BrokenInvoices()
def test_invoice_paid_storage_error_raises_in_strict_mode(monkeypatch):
    monkeypatch.setattr(mod, "dynamodb", _Dynamo())
    with pytest.raises(RuntimeError):
        mod._mark_invoice_paid_by_reference("WD1", "req", "pay_G1", strict=True)
def test_invoice_paid_storage_error_still_false_for_legacy_callers(monkeypatch):
    monkeypatch.setattr(mod, "dynamodb", _Dynamo())
    assert mod._mark_invoice_paid_by_reference("WD1", "req", "pay_G1") is False
def test_capture_with_failed_invoice_write_marks_pending_and_fails_delivery(monkeypatch):
    entity = {"id": "pay_G1", "status": "captured", "amount": 5000, "currency": "INR",
              "order_id": "order_G1", "notes": {"referenceId": "WD1"}}
    outcome = {"hasOrder": True, "outcome": "ORDER_CREATED", "paymentAttemptId": "att1",
               "verifiedPayment": entity}
    stored, pending = [], []
    monkeypatch.setattr(mod, "dynamodb", _Dynamo())
    monkeypatch.setattr(mod, "_create_order_for_captured_payment", lambda *a, **k: outcome)
    monkeypatch.setattr(mod, "_verified_capture_entity", lambda *a, **k: entity)
    monkeypatch.setattr(mod, "_store_payment_record", lambda e, s, r: stored.append(s))
    monkeypatch.setattr(mod, "_mark_post_capture_pending",
                        lambda attempt, ref, pid, step, rid: pending.append(step))
    ran = []
    monkeypatch.setattr(mod, "_post_payment_handler", lambda *a, **k: ran.append("receipt"))
    data = {"payment": {"entity": {"id": "pay_G1", "amount": 5000, "currency": "INR",
                                   "order_id": "order_G1", "notes": {"referenceId": "WD1"}}}}
    with pytest.raises(RuntimeError):
        mod._handle_payment_captured(data, "req")
    assert stored == ["captured"]
    assert pending == ["invoice"]
    assert ran == []


@pytest.mark.parametrize("age,interval", [(30, 60), (600, 300), (86400, 3600)])
def test_scheduled_capture_recheck_claim_cadence(age, interval):
    now = 200000
    writes = []
    class Table:
        def update_item(self, **kwargs):
            writes.append(kwargs)
    attempt = {"paymentAttemptId": "attempt-a", "status": "PAYMENT_PENDING",
               "createdAt": now - age}
    assert mod._claim_scheduled_capture_read(Table(), attempt, now)
    write = writes[0]
    assert write["UpdateExpression"] == "SET scheduledCaptureRecheckAt = :now"
    assert write["ExpressionAttributeValues"][":cutoff"] == now - interval
    assert "attribute_not_exists(paidAt)" in write["ConditionExpression"]


def test_scheduled_capture_recheck_rejects_concurrent_claim_and_read_outage():
    from botocore.exceptions import ClientError
    attempt = {"paymentAttemptId": "attempt-a", "status": "PAYMENT_PENDING", "createdAt": 10}
    class Contended:
        def update_item(self, **kwargs):
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
    class Unavailable:
        def update_item(self, **kwargs):
            raise RuntimeError("database unavailable")
    assert not mod._claim_scheduled_capture_read(Contended(), attempt, 40)
    with pytest.raises(RuntimeError):
        mod._claim_scheduled_capture_read(Unavailable(), attempt, 40)
