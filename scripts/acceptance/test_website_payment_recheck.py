"""Automatic readback is capture-only: no replacement order or expiry from a negative read."""
from copy import deepcopy
from decimal import Decimal

from botocore.exceptions import ClientError
import pytest

from lambda_utils.ecommerce import payment_attempt, website_checkout, website_payment_recheck as recheck


class Attempts:
    def __init__(self, row):
        self.row = deepcopy(row)
        self.writes = 0

    def update_item(self, *, Key, UpdateExpression, ConditionExpression,
                    ExpressionAttributeNames, ExpressionAttributeValues):
        assert Key == {"paymentAttemptId": self.row["paymentAttemptId"]}
        assert UpdateExpression == "SET websiteProviderRecheckAt = :now"
        assert ExpressionAttributeNames == {"#status": "status"}
        v = ExpressionAttributeValues
        fields = {"customerId": ":owner", "providerOrderId": ":gateway",
                  "referenceId": ":reference", "amountPaise": ":amount",
                  "checkoutMode": ":mode", "status": ":pending"}
        for attr, param in fields.items():
            assert (("#status" if attr == "status" else attr) + " = " + param) in ConditionExpression
        for field in ("paidAt", "verifiedProviderPaymentId", "verifiedCapturedPaise"):
            assert "attribute_not_exists(" + field + ")" in ConditionExpression
        assert "websiteProviderRecheckAt <= :cutoff" in ConditionExpression
        if (any(self.row.get(attr) != v[param] for attr, param in fields.items())
                or any(k in self.row for k in ("paidAt", "verifiedProviderPaymentId", "verifiedCapturedPaise"))
                or self.row.get("websiteProviderRecheckAt", 0) > v[":cutoff"]):
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        self.row["websiteProviderRecheckAt"] = v[":now"]
        self.writes += 1


def fixture():
    row = {"paymentAttemptId": "attempt-a", "customerId": "owner-a",
           "providerOrderId": "order_fixture", "referenceId": "WD-PAY-FIXTURE",
           "checkoutMode": website_checkout.CHECKOUT_MODE_WEBSITE,
           "status": payment_attempt.PAYMENT_PENDING, "amountPaise": Decimal(30000), "currency": "INR"}
    binding = {"paymentAttemptId": row["paymentAttemptId"], "customerId": row["customerId"],
               "gatewayOrderId": row["providerOrderId"], "referenceId": row["referenceId"],
               "amountPaise": row["amountPaise"], "currency": "INR",
               "accountKeyId": "rzp_test_fixture", "accountMode": "test"}
    return row, binding


def runner(row, binding, store, outcome, **changes):
    calls = []
    def read(gateway, amount):
        assert gateway == "order_fixture" and amount == 30000
        calls.append("read")
        return outcome

    def settle(attempt, result):
        assert attempt["paymentAttemptId"] == "attempt-a"
        assert result.payment_attempt_id == "attempt-a"
        assert result.gateway_order_id == "order_fixture"
        assert result.payment_id == "pay_fixture"
        assert result.amount_paise == 30000 and result.currency == "INR"
        calls.append("settle")
        return True

    args = dict(attempts=store, owner="owner-a", attempt=row, binding=binding,
                now=1000, active_key=lambda: "rzp_test_fixture",
                account_mode=lambda key: "test", read_capture=read, settle=settle)
    args.update(changes)
    return recheck.reconcile(**args), calls


@pytest.mark.parametrize("state", ["retry", "pending", "expired", "unknown"])
def test_no_capture_never_expires_or_releases(state):
    row, binding = fixture()
    store = Attempts(row)
    result, calls = runner(row, binding, store, {"state": state})
    assert result == "unconfirmed" and calls == ["read"]
    assert store.row["status"] == payment_attempt.PAYMENT_PENDING
    assert set(store.row) == set(row) | {"websiteProviderRecheckAt"}


def test_capture_only_after_exact_binding_and_amount():
    row, binding = fixture()
    store = Attempts(row)
    outcome = {"state": "captured", "paymentId": "pay_fixture", "amountPaise": 30000, "currency": "INR"}
    assert runner(row, binding, store, outcome) == ("captured", ["read", "settle"])
    assert runner(row, binding, store, outcome, now=1029) == ("recent", [])
    assert runner(row, binding, store, outcome, now=1030) == ("captured", ["read", "settle"])


@pytest.mark.parametrize("change", [{"customerId": "other"}, {"gatewayOrderId": "order_other"},
                                    {"amountPaise": 1}, {"currency": "USD"}, {"referenceId": "other"}])
def test_mismatched_binding_never_reads(change):
    row, binding = fixture()
    store = Attempts(row)
    assert runner(row, dict(binding, **change), store, {}) == ("review", [])
    assert store.writes == 0


def test_wrong_merchant_never_reads():
    row, binding = fixture()
    assert runner(row, binding, Attempts(row), {}, active_key=lambda: "rzp_live_other") == ("review", [])


def test_capture_race_refuses_recheck():
    row, binding = fixture()
    store = Attempts(dict(row, status=payment_attempt.PAYMENT_PAID, paidAt=999))
    assert runner(row, binding, store, {}) == ("recent", [])


@pytest.mark.parametrize("change", [{"paymentId": "bad"}, {"amountPaise": 29999},
                                    {"amountPaise": True}, {"currency": "USD"}])
def test_inconsistent_capture_is_not_settled(change):
    row, binding = fixture()
    outcome = dict({"state": "captured", "paymentId": "pay_fixture", "amountPaise": 30000, "currency": "INR"}, **change)
    assert runner(row, binding, Attempts(row), outcome) == ("review", ["read"])
