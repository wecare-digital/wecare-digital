"""Offline regression checks for paid request history and invoice selection."""
from decimal import Decimal
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest

from lambda_utils.ecommerce import f004_paid_activities as activity_view
from lambda_utils.ecommerce import f004_customer_view as customer_view
from lambda_utils.ecommerce import order_keys, payment_attempt
from lambda_utils.ecommerce import website_submit_request as f004


OWNER = "customer-a"
OID = "order-a"
NUMBER = "WD-ORD-ABC12345"
REF = "WD-PAY-ABC12345"
REF2 = "WD-PAY-DEF12345"
SID = "WD-SR-ABCDEF12"
STAMP = 1750000000
PARENT = "WD-PAY-XYZ12345"
AID = "attempt-a"


class Table:
    def __init__(self, rows):
        self.rows = rows

    def get_item(self, *, Key, **kwargs):
        assert kwargs.get("ConsistentRead") is True
        return {"Item": self.rows.get(next(iter(Key.values())), {})}


def activity(ref=REF, aid=AID, **changes):
    return dict({"activityType": "REQUEST_SERVICE", "serviceCode": "SUBMIT_REQUEST",
                 "flowCapability": "submit_request", "sku": "RSR7M2P9",
                 "referenceId": ref, "paymentAttemptId": aid,
                 "providerPaymentId": "pay_test", "currency": "INR",
                 "amountPaise": Decimal("4900"), "paidAt": Decimal(STAMP),
                 "flowSubmissionId": SID, "flowStatus": "COMPLETED"}, **changes)


def parent(*rows, owner=OWNER, members=None):
    return {"orderId": OID, "orderNumber": NUMBER, "customerId": owner,
            "referenceId": PARENT, "createdAt": STAMP,
            "serviceActivities": list(rows),
            "serviceActivityPaymentIds": members if members is not None else
            [row["paymentAttemptId"] for row in rows]}


def saved():
    return {"submissionId": SID, "channel": f004.flow_completion.CHANNEL_WEBSITE,
            "flowToken": f"website:f004:{AID}", "customerId": OWNER,
            "orderId": OID, "orderNumber": NUMBER, "paymentAttemptId": AID,
            "status": "open", "createdAt": STAMP}


def test_paid_projection_has_distinct_receipts_and_no_private_data():
    rows = activity_view.payments(parent(
        activity(note="private"), activity(REF2, "attempt-b", amountPaise=5500)))
    assert [r["referenceId"] for r in rows] == [REF2, REF]
    assert [r["amountPaise"] for r in rows] == [5500, 4900]
    assert all("note" not in row and "providerPaymentId" not in row for row in rows)


@pytest.mark.parametrize("changes", [
    {"providerPaymentId": ""}, {"amountPaise": True},
    {"amountPaise": Decimal("4.9")}, {"amountPaise": 0},
    {"sku": "WRONG"}, {"currency": "USD"}, {"paidAt": 0},
    {"referenceId": "wrong"}, {"serviceCode": "OTHER"},
])
def test_invalid_payment_never_becomes_history(changes):
    assert activity_view.payments(parent(activity(**changes))) == []


def test_membership_and_duplicate_references_fail_closed():
    assert activity_view.payments(parent(activity(), members=[])) == []
    assert activity_view.payments(parent(activity(), activity(REF, "attempt-b"))) == []


def test_paid_activity_cannot_alias_original_invoice_or_reuse_attempt():
    assert activity_view.payments(parent(activity(PARENT))) == []
    assert activity_view.payments(parent(activity(REF), activity(REF2, AID))) == []


@pytest.mark.parametrize("terminal", [
    payment_attempt.PAYMENT_FAILED, payment_attempt.PAYMENT_EXPIRED,
    payment_attempt.PAYMENT_CANCELLED,
])
def test_local_expiry_does_not_release_a_website_gateway_order(terminal):
    attempt = dict(paid_attempt(), status=terminal, websiteSubmissionId="",
                   checkoutMode="WEBSITE_RAZORPAY_STANDARD", providerOrderId="order_test",
                   paymentRequestExpiresAt=1)
    current = state(attempt)
    assert current["state"] == "pending" and not f004.can_start(current)
    # Even a contradictory refusal flag cannot release a bound provider order.
    assert not f004.can_start(state(attempt, sendRefused=True))


def test_unpaid_refusal_is_immediate_and_has_no_request_receipt():
    current = state(sendRefused=True)
    assert current["state"] == "failed" and f004.can_start(current)
    assert "resumeAvailable" not in current and "canSubmitAnother" not in current


def test_history_is_owner_bound():
    keys = Table({order_keys.ORDER_NUMBER_PREFIX + NUMBER: {"orderIdRef": OID}})
    submissions = Table({SID: saved()})
    orders = Table({OID: parent(activity())})
    responses, paid = customer_view.history(keys, orders, submissions, OWNER, [NUMBER])
    assert responses[NUMBER][0]["reference"] == SID
    assert paid[NUMBER][0]["referenceId"] == REF
    assert customer_view.history(keys, orders, submissions, "customer-b", [NUMBER]) == ({}, {})


def state(attempt=None, submission=None, **pointer_changes):
    pointer = dict({"kind": f004.VERSION, "customerId": OWNER,
                    "selectedOrderId": OID, "selectedOrderNumber": NUMBER,
                    "requestKey": "key-a", "paymentAttemptId": AID}, **pointer_changes)
    keys = Table({f004._pointer_id(OID): pointer})
    attempts = Table({AID: attempt} if attempt else {})
    submissions = Table({SID: submission} if submission else {})
    return f004.state(keys, attempts, orders=Table({}), submissions=submissions,
                      owner=OWNER, order_id=OID, number=NUMBER)


def paid_attempt():
    return {"websiteForm": f004.VERSION, "customerId": OWNER,
            "selectedOrderId": OID, "selectedOrderNumber": NUMBER,
            "websiteRequestKey": "key-a", "paymentAttemptId": AID,
            "singleOrderService": True, "serviceCode": f004.SERVICE,
            "status": payment_attempt.PAYMENT_PAID, "websiteSubmissionId": SID}


def test_open_paid_request_does_not_block_another_request():
    current = state(paid_attempt(), saved())
    assert current["state"] == "received" and f004.can_start(current)


def test_completed_receipt_uses_verified_attempt_amount():
    current = state(dict(paid_attempt(), amountPaise=4900), saved(), amountPaise=1)
    assert current["state"] == "received"
    assert current["amountPaise"] == 4900
    assert "amountPaise" not in state(paid_attempt(), saved(), amountPaise=4900)


def test_capture_without_durable_owned_submission_stays_locked():
    for row in (None, dict(saved(), customerId="customer-b")):
        current = state(paid_attempt(), row)
        assert current["state"] == "saving" and not f004.can_start(current)


def test_ambiguous_attempt_stays_locked_and_definitive_refusal_unlocks():
    current = state()
    assert current["state"] == "pending" and not f004.can_start(current)
    current = state(sendRefused=True)
    assert current["state"] == "failed" and f004.can_start(current)


@pytest.fixture
def invoice_handler():
    root = Path(__file__).resolve().parents[3]
    path = root / "amplify/functions/ecommerce/customer-invoice/handler.py"
    spec = spec_from_file_location("f004_invoice_handler", path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_invoice_selection_validates_exact_owned_parent(invoice_handler, monkeypatch):
    h = invoice_handler
    row = parent(activity())
    monkeypatch.setattr(h, "_table", lambda _: Table({OID: row}))
    assert h._owned_service_reference(row, OWNER, PARENT, STAMP, REF)
    assert not h._owned_service_reference(row, "customer-b", PARENT, STAMP, REF)
    assert not h._owned_service_reference(row, OWNER, PARENT, STAMP, REF2)
    assert not h._owned_service_reference(row, OWNER, PARENT, STAMP + 1, REF)
    row["serviceActivityPaymentIds"] = []
    assert not h._owned_service_reference(row, OWNER, PARENT, STAMP, REF)


def test_invoice_lookup_refuses_duplicate_or_unmatched_refs(invoice_handler, monkeypatch):
    h = invoice_handler

    class Invoices:
        def query(self, **kwargs):
            assert kwargs["Limit"] == 2
            return {"Items": self.rows}

    t = Invoices()
    monkeypatch.setattr(h, "_table", lambda _: t)
    t.rows = [{"invoiceId": "invoice-a", "referenceId": REF}]
    assert h._invoice_id(REF) == "invoice-a"
    t.rows.append({"invoiceId": "invoice-b", "referenceId": REF})
    assert h._invoice_id(REF) == ""
    t.rows = [{"invoiceId": "invoice-a", "referenceId": REF2}]
    assert h._invoice_id(REF) == ""


def test_invoice_body_keeps_original_compatibility(invoice_handler):
    body = {"referenceId": PARENT, "createdAt": STAMP, "format": "png"}
    assert invoice_handler._validated(body) == ((PARENT, STAMP, "png", ""), None)
    assert invoice_handler._validated(dict(body, serviceReferenceId=REF)) == (
        (PARENT, STAMP, "png", REF), None)
    assert invoice_handler._validated(dict(body, serviceReferenceId=PARENT))[0] is None
    assert invoice_handler._validated(dict(body, serviceReferenceId="other"))[0] is None
