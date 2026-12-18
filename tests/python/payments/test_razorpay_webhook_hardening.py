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

def _failing_table(monkeypatch, *, on="put_item"):
    """Replace the REAL dedup table client: the call raises a boto ClientError, as DynamoDB does."""
    import lambda_utils.webhook_dedup as dedup
    from botocore.exceptions import ClientError
    class _Table:
        def put_item(self, **kwargs):
            if on == "put_item":
                raise ClientError({"Error": {"Code": "InternalServerError", "Message": "x"}}, "PutItem")
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        def get_item(self, **kwargs):
            raise ClientError({"Error": {"Code": "InternalServerError", "Message": "x"}}, "GetItem")
    monkeypatch.setattr(dedup, "_table", lambda: _Table())
@pytest.mark.parametrize("on", ["put_item", "get_item"])
def test_dedup_failure_raises_instead_of_processing(monkeypatch, on):
    _failing_table(monkeypatch, on=on)
    with pytest.raises(RuntimeError):
        mod._claim_event("pay_T1:payment.captured", "req")
@pytest.mark.parametrize("on", ["put_item", "get_item"])
def test_dedup_failure_answers_500_and_processes_nothing(monkeypatch, stores, on):
    monkeypatch.undo()  # restore the real _claim_event and signature path, then re-patch narrowly
    monkeypatch.setattr(mod, "_verify_signature", lambda body, sig: True)
    _failing_table(monkeypatch, on=on)
    handled = []
    monkeypatch.setattr(mod, "_handle_payment_captured", lambda *a, **k: handled.append(1))
    resp = mod.handler(_event(_payload("payment.captured", status="captured")), None)
    assert resp["statusCode"] == 500
    assert handled == []
def test_other_dedup_callers_still_fail_open(monkeypatch):
    import lambda_utils.webhook_dedup as dedup
    _failing_table(monkeypatch)
    assert dedup.claim_event_lease("evt-1").claimed is True
    assert dedup.claim_event("evt-1") is True
def test_event_without_key_is_still_processed(monkeypatch):
    assert mod._claim_event("", "req") is None


# ---- authorized / pending are confirmed with Razorpay --------------------------------------

def test_authorized_stores_provider_entity_not_event_body(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid: {"id": pid, "status": "authorized", "amount": 5000})
    resp = mod.handler(_event(_payload("payment.authorized")), None)
    assert resp["statusCode"] == 200
    assert stores == [("pay_T1", "authorized")]


def test_authorized_not_stored_when_provider_says_captured(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid: {"id": pid, "status": "captured"})
    resp = mod.handler(_event(_payload("payment.authorized")), None)
    assert resp["statusCode"] == 200
    assert stores == []  # never regress a captured ledger row


def test_authorized_forged_event_is_not_recorded(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid: {"id": pid, "status": "failed"})
    mod.handler(_event(_payload("payment.authorized")), None)
    assert stores == []


def test_authorized_provider_outage_answers_500_and_stores_nothing(monkeypatch, stores):
    def down(pid):
        raise TimeoutError("razorpay unreachable")

    monkeypatch.setattr(razorpay_verify, "payment_entity", down)
    resp = mod.handler(_event(_payload("payment.authorized")), None)
    assert resp["statusCode"] == 500
    assert stores == []


@pytest.mark.parametrize("provider_status", ["pending", "created"])
def test_pending_stored_for_in_flight_statuses(monkeypatch, stores, provider_status):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid: {"id": pid, "status": provider_status})
    resp = mod.handler(_event(_payload("payment.pending", status="pending")), None)
    assert resp["statusCode"] == 200
    assert stores == [("pay_T1", "pending")]


def test_pending_not_stored_when_provider_says_captured(monkeypatch, stores):
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid: {"id": pid, "status": "captured"})
    mod.handler(_event(_payload("payment.pending", status="pending")), None)
    assert stores == []


def test_authorized_without_payment_id_does_nothing(monkeypatch, stores):
    called = []
    monkeypatch.setattr(razorpay_verify, "payment_entity", lambda pid: called.append(pid) or {})
    body = _payload("payment.authorized")
    body["payload"]["payment"]["entity"]["id"] = ""
    mod.handler(_event(body), None)
    assert called == [] and stores == []
