"""A pending website order created under the retired Magic Checkout is never resumed.

Razorpay renders the Magic one-click UI for any order that carries line items, so a pending
attempt whose order was created before #3564 must not be re-opened. After a provider readback
proves the order has no payment, its account slot is released and a fresh Standard order may be
created. A pending attempt created after the retirement keeps the existing one-live-payment
exclusion. No AWS or Razorpay call is made: tables and the provider readback are fakes.
"""
import importlib.util
import json
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace

import pytest

ROOT = Path(__file__).resolve().parents[3]
CHECKOUT = ROOT / "amplify" / "functions" / "ecommerce" / "checkout"
OWNER = "cust-owner-1"
AID = "01a2897b-2b02-7aa1-acc6-c61f3c28f259"
ORDER = "order_UDXM0Q2HEXSH0R"
KEY = "rk-1"
MAGIC_ERA_CREATED_AT = 1797602881   # 18 Dec 2026 14:08Z, before the retirement
POST_RETIREMENT_CREATED_AT = 1797700000


def _ensure_boto3_stub():
    try:
        import boto3  # noqa: F401
        return
    except ImportError:
        pass
    from unittest.mock import MagicMock
    boto3 = ModuleType("boto3")
    boto3.resource = MagicMock()
    boto3.client = MagicMock()
    dynamodb = ModuleType("boto3.dynamodb")
    dynamodb.__path__ = []
    conditions = ModuleType("boto3.dynamodb.conditions")
    conditions.Key = MagicMock()
    conditions.Attr = MagicMock()
    types = ModuleType("boto3.dynamodb.types")
    types.TypeDeserializer = MagicMock()
    types.TypeSerializer = MagicMock()
    sys.modules.update({"boto3": boto3, "boto3.dynamodb": dynamodb,
                        "boto3.dynamodb.conditions": conditions,
                        "boto3.dynamodb.types": types})


@pytest.fixture
def checkout(monkeypatch):
    _ensure_boto3_stub()
    monkeypatch.syspath_prepend(str(CHECKOUT))
    spec = importlib.util.spec_from_file_location("checkout_handler_magic_era", CHECKOUT / "handler.py")
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except Exception as exc:  # noqa: BLE001 - dependencies missing in a bare environment
        pytest.skip("checkout handler unavailable: " + repr(exc))
    return module


class FakeTable:
    """get/put/update by key. Conditions are not evaluated; the tests assert the writes."""

    def __init__(self, key_name, rows=()):
        self.key_name = key_name
        self.rows = {row[key_name]: dict(row) for row in rows}
        self.updates = []
        self.puts = []

    def get_item(self, Key, **_):
        row = self.rows.get(Key[self.key_name])
        return {"Item": dict(row)} if row else {}

    def put_item(self, Item, **kwargs):
        self.puts.append((Item, kwargs))
        self.rows[Item[self.key_name]] = dict(Item)

    def update_item(self, Key, UpdateExpression, ExpressionAttributeNames=None,
                    ExpressionAttributeValues=None, **kwargs):
        self.updates.append({"Key": Key, "UpdateExpression": UpdateExpression,
                             "ExpressionAttributeNames": ExpressionAttributeNames,
                             "ExpressionAttributeValues": ExpressionAttributeValues, **kwargs})
        assert UpdateExpression == "SET #superseded = :now"
        name = ExpressionAttributeNames["#superseded"]
        self.rows[Key[self.key_name]][name] = ExpressionAttributeValues[":now"]


def _attempt(created_at, **extra):
    return {"paymentAttemptId": AID, "customerId": OWNER,
            "checkoutMode": "WEBSITE_RAZORPAY_STANDARD", "status": "PAYMENT_PENDING",
            "providerOrderId": ORDER, "referenceId": "WD-PAY-4TXVSAKJV40NA4",
            "amountPaise": 100, "razorpayChargedPaise": 100, "currency": "INR",
            "channel": "website", "createdAt": created_at, **extra}


def _world(checkout, monkeypatch, attempt, readback_state="retry"):
    slot = checkout.customer_checkout_slot
    keys = FakeTable("orderId", [{
        "orderId": slot.PREFIX + OWNER, "kind": slot.KIND, "customerId": OWNER,
        "paymentAttemptId": AID, "requestKey": KEY, "phase": slot.POST_STARTED}])
    attempts = FakeTable("paymentAttemptId", [attempt])
    binding = {"customerId": OWNER, "paymentAttemptId": AID,
               "referenceId": attempt["referenceId"], "requestKey": KEY,
               "gatewayOrderId": ORDER, "currency": "INR", "amountPaise": 100,
               "accountKeyId": "rzp_live_x", "accountMode": "live"}
    monkeypatch.setattr(checkout.order_keys, "resolve_gateway_order",
                        lambda table, gateway: dict(binding) if gateway == ORDER else None)
    monkeypatch.setattr(checkout.razorpay_orders, "public_key_id", lambda: "rzp_live_x")
    monkeypatch.setattr(checkout.razorpay_orders, "account_mode", lambda key: "live")
    readbacks = []

    def readback(order_id, amount):
        readbacks.append((order_id, amount))
        return {"state": readback_state}
    monkeypatch.setattr(checkout.razorpay_verify, "website_order_recovery", readback)
    return keys, attempts, readbacks


IDENTITY = SimpleNamespace(customer_id=OWNER, phone="+919999999999",
                           owns=lambda owner: owner == OWNER)


def _fresh_acquire(checkout, keys, attempts):
    return checkout.customer_checkout_slot.acquire(
        keys, attempts, customer_id=OWNER, request_key="rk-new", attempt_id="new-attempt",
        now=POST_RETIREMENT_CREATED_AT + 10, fresh=True)


def test_retirement_constant_is_the_magic_removal_merge(checkout):
    import datetime
    assert checkout.MAGIC_CHECKOUT_RETIRED_AT == 1797604626
    assert datetime.datetime.fromtimestamp(
        checkout.MAGIC_CHECKOUT_RETIRED_AT, datetime.timezone.utc).isoformat() \
        == "2026-12-18T14:37:06+00:00"


def test_magic_era_pending_attempt_is_superseded_not_resumed(checkout, monkeypatch):
    keys, attempts, readbacks = _world(checkout, monkeypatch, _attempt(MAGIC_ERA_CREATED_AT))
    # Before: the slot holds the Magic-era attempt and refuses a new order.
    assert _fresh_acquire(checkout, keys, attempts).allowed is False

    assert checkout._supersede_magic_era_attempt(IDENTITY, keys, attempts) == AID
    assert readbacks == [(ORDER, 100)]
    row = attempts.rows[AID]
    # Nothing that could hide a capture: status, binding and amounts are untouched.
    assert row["status"] == "PAYMENT_PENDING" and row["providerOrderId"] == ORDER
    assert row[checkout.customer_checkout_slot.MAGIC_SUPERSEDED] > 0
    condition = attempts.updates[0]["ConditionExpression"]
    for guard in ("attribute_not_exists(paidAt)", "attribute_not_exists(verifiedProviderPaymentId)",
                  "attribute_not_exists(verifiedCapturedPaise)", "#status = :pending"):
        assert guard in condition

    # The slot no longer reports it as active, and a fresh Standard order may be reserved.
    assert checkout.customer_checkout_slot.active(
        keys, attempts, customer_id=OWNER, now=POST_RETIREMENT_CREATED_AT) == ({}, {})
    assert _fresh_acquire(checkout, keys, attempts).allowed is True


def test_magic_era_order_is_never_reopened_by_resume_checkout(checkout, monkeypatch):
    keys, attempts, readbacks = _world(checkout, monkeypatch, _attempt(MAGIC_ERA_CREATED_AT))
    monkeypatch.setattr(checkout, "_keys_table", lambda: keys)
    monkeypatch.setattr(checkout, "_attempts_table", lambda: attempts)
    monkeypatch.setattr(checkout, "INITIATION_ENABLED", True)
    monkeypatch.setattr(checkout, "_attempt_receipt", lambda attempt: {"items": [1]})
    response = checkout._resume_checkout(
        IDENTITY, {"action": "resume-checkout", "paymentAttemptId": AID}, "https://wecare.digital")
    body = json.loads(response["body"])
    assert body == {"status": "CHECKOUT_AMBIGUOUS"}
    assert "options" not in body and readbacks == []


def test_stored_magic_marker_wins_over_created_at(checkout):
    late_magic = _attempt(POST_RETIREMENT_CREATED_AT, checkoutVariant="magic")
    assert checkout._magic_era_attempt(late_magic) is True
    assert checkout._magic_era_attempt(_attempt(POST_RETIREMENT_CREATED_AT)) is False
    assert checkout._magic_era_attempt(_attempt(MAGIC_ERA_CREATED_AT)) is True
    assert checkout._magic_era_attempt(_attempt(MAGIC_ERA_CREATED_AT, singleOrderService=True)) is False


def test_post_retirement_pending_attempt_is_still_resumed(checkout, monkeypatch):
    keys, attempts, readbacks = _world(checkout, monkeypatch, _attempt(POST_RETIREMENT_CREATED_AT))
    assert checkout._supersede_magic_era_attempt(IDENTITY, keys, attempts) == ""
    assert readbacks == [] and attempts.updates == []
    # Double-charge protection unchanged: the slot still names it and refuses a second order.
    row, current = checkout.customer_checkout_slot.active(
        keys, attempts, customer_id=OWNER, now=POST_RETIREMENT_CREATED_AT + 10)
    assert current["paymentAttemptId"] == AID
    decision = _fresh_acquire(checkout, keys, attempts)
    assert decision.allowed is False and decision.reason == "ACTIVE"
    # And it is still resumable through the explicit resume binding.
    assert checkout._resume_binding(keys, row, current) is not None


@pytest.mark.parametrize("state", ["pending", "captured"])
def test_magic_era_attempt_kept_when_readback_does_not_prove_unpaid(checkout, monkeypatch, state):
    keys, attempts, _ = _world(checkout, monkeypatch, _attempt(MAGIC_ERA_CREATED_AT), state)
    assert checkout._supersede_magic_era_attempt(IDENTITY, keys, attempts) == ""
    assert attempts.updates == []
    assert _fresh_acquire(checkout, keys, attempts).allowed is False


def test_readback_outage_keeps_the_slot(checkout, monkeypatch):
    keys, attempts, _ = _world(checkout, monkeypatch, _attempt(MAGIC_ERA_CREATED_AT))

    def outage(order_id, amount):
        raise RuntimeError("provider unavailable")
    monkeypatch.setattr(checkout.razorpay_verify, "website_order_recovery", outage)
    assert checkout._supersede_magic_era_attempt(IDENTITY, keys, attempts) == ""
    assert _fresh_acquire(checkout, keys, attempts).allowed is False


@pytest.mark.parametrize("marker, status, replaced", [
    (POST_RETIREMENT_CREATED_AT, "PAYMENT_PENDING", True),
    (0, "PAYMENT_PENDING", False),
    (-1, "PAYMENT_PENDING", False),
    (None, "PAYMENT_PENDING", False),
    (POST_RETIREMENT_CREATED_AT, "PAYMENT_PAID", False),
])
def test_status_distinguishes_replaced_link_from_payment_outcome(
        checkout, monkeypatch, marker, status, replaced):
    attempt = _attempt(MAGIC_ERA_CREATED_AT, status=status)
    if marker is not None:
        attempt[checkout.customer_checkout_slot.MAGIC_SUPERSEDED] = marker
    keys, attempts, _ = _world(checkout, monkeypatch, attempt)
    monkeypatch.setattr(checkout, "_keys_table", lambda: keys)
    monkeypatch.setattr(checkout, "_attempts_table", lambda: attempts)
    monkeypatch.setattr(checkout, "_finalize_from_claim", lambda *_: False)
    monkeypatch.setattr(checkout, "_automatic_website_capture", lambda *_: False)
    response = checkout._status(IDENTITY, {"paymentAttemptId": AID}, "https://wecare.digital")
    entry = json.loads(response["body"])["attempt"]
    assert (entry.get("checkoutReplaced") is True) == replaced
    assert entry["status"] == status
    assert entry["paymentState"] == ("FINALIZING" if status == "PAYMENT_PAID" else "VERIFYING")
    assert not entry.get("resumeAvailable")
    assert not attempts.updates
