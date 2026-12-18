"""Razorpay webhook hardening: fail-closed dedup, provider-confirmed authorized/pending. Offline."""
import importlib.util
import json
import os
import sys
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from botocore.exceptions import ClientError

os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
PATH = (Path(__file__).resolve().parents[3]
        / "amplify/functions/payments/razorpay-webhook/handler.py")
SPEC = importlib.util.spec_from_file_location("razorpay_webhook_handler_hardening", PATH)
wh = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = wh
SPEC.loader.exec_module(wh)

from lambda_utils import webhook_dedup  # noqa: E402
from lambda_utils.integrations import razorpay_verify  # noqa: E402


def _http(body):
    return {"requestContext": {"http": {"method": "POST"}}, "headers": {"x-razorpay-signature": "s"},
            "body": json.dumps(body), "isBase64Encoded": False}


PAYMENT_EVENT = {"event": "payment.authorized", "account_id": "acc_x",
                 "payload": {"payment": {"entity": {"id": "pay_A1", "status": "authorized",
                                                    "amount": 100}}}}


@pytest.fixture
def stored(monkeypatch):
    calls = []
    monkeypatch.setattr(wh, "_store_payment_record", lambda p, status, rid: calls.append((p, status)))
    return calls


# ---- dedup: degraded claims ------------------------------------------------------------------

def test_dedup_store_error_is_degraded(monkeypatch):
    table = MagicMock()
    table.put_item.side_effect = ClientError({"Error": {"Code": "ProvisionedThroughputExceededException"}},
                                             "PutItem")
    monkeypatch.setattr(webhook_dedup, "_table", lambda: table)
    lease = webhook_dedup.claim_event_lease("evt_1", source="razorpay")
    assert lease.claimed and lease.degraded


def test_bool_form_unchanged_on_store_error(monkeypatch):
    table = MagicMock()
    table.put_item.side_effect = RuntimeError("down")
    monkeypatch.setattr(webhook_dedup, "_table", lambda: table)
    assert webhook_dedup.claim_event_with_lease("evt_1") is True  # other callers still fail open


def test_real_claim_not_degraded(monkeypatch):
    monkeypatch.setattr(webhook_dedup, "_table", lambda: MagicMock())
    lease = webhook_dedup.claim_event_lease("evt_1")
    assert lease.claimed and not lease.degraded and lease.lease_expires_at


def test_missing_event_id_not_degraded():
    assert not webhook_dedup.claim_event_lease("").degraded


def test_claim_exception_in_handler_is_degraded(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("import or network failure")
    monkeypatch.setattr(webhook_dedup, "claim_event_lease", boom)
    lease = wh._claim_event("evt_1", "rid")
    assert lease.claimed and lease.degraded


def test_webhook_returns_500_and_does_no_work_when_dedup_unavailable(monkeypatch, stored):
    from lambda_utils.webhook_dedup import LEASE_CLAIMED, LeaseClaim
    monkeypatch.setattr(wh, "_verify_signature", lambda body, sig: True)
    monkeypatch.setattr(wh, "_claim_event", lambda eid, rid: LeaseClaim(LEASE_CLAIMED, degraded=True))
    handled = MagicMock()
    monkeypatch.setattr(wh, "_handle_payment_authorized", handled)
    monkeypatch.setattr(wh, "_log_webhook_event", MagicMock())
    response = wh.handler(_http(PAYMENT_EVENT), None)
    assert response["statusCode"] == 500
    handled.assert_not_called()


# ---- payment.authorized / payment.pending confirmed with Razorpay -----------------------------

def _entity(monkeypatch, status=None, error=None, pid="pay_A1"):
    def fetch(payment_id):
        if error:
            raise error
        return {"id": pid, "status": status, "amount": 100, "notes": {}}
    monkeypatch.setattr(razorpay_verify, "payment_entity", fetch)


def _event(status):
    return {"payment": {"entity": {"id": "pay_A1", "status": status, "amount": 999999,
                                   "notes": {"referenceId": "forged"}}}}


def test_authorized_stores_provider_record_not_body(monkeypatch, stored):
    _entity(monkeypatch, "authorized")
    wh._handle_payment_authorized(_event("authorized"), "rid")
    assert stored and stored[0][1] == "authorized" and stored[0][0]["amount"] == 100
    assert stored[0][0]["notes"] == {}


@pytest.mark.parametrize("provider", ["captured", "refunded", "failed", "created", ""])
def test_authorized_not_written_when_provider_disagrees(monkeypatch, stored, provider):
    _entity(monkeypatch, provider)
    wh._handle_payment_authorized(_event("authorized"), "rid")
    assert stored == []


@pytest.mark.parametrize("provider", ["authorized", "captured", "refunded", "failed", ""])
def test_late_pending_never_overwrites_later_state(monkeypatch, stored, provider):
    _entity(monkeypatch, provider)
    wh._handle_payment_pending(_event("pending"), "rid")
    assert stored == []


def test_pending_stored_while_provider_pre_authorisation(monkeypatch, stored):
    _entity(monkeypatch, "created")
    wh._handle_payment_pending(_event("pending"), "rid")
    assert stored and stored[0][1] == "pending"


def test_wrong_payment_id_from_provider_writes_nothing(monkeypatch, stored):
    _entity(monkeypatch, "authorized", pid="pay_OTHER")
    wh._handle_payment_authorized(_event("authorized"), "rid")
    assert stored == []


@pytest.mark.parametrize("fn", ["_handle_payment_authorized", "_handle_payment_pending"])
def test_provider_unreachable_raises_and_writes_nothing(monkeypatch, stored, fn):
    _entity(monkeypatch, error=TimeoutError("razorpay down"))
    with pytest.raises(RuntimeError):
        getattr(wh, fn)(_event("authorized"), "rid")
    assert stored == []
