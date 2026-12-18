"""Magic Checkout webhook gaps: permanent 4xx readback, unexpected charges, contact/address
storage, and Magic order lifecycle events. Offline: no network, no secret, no AWS call.
"""
import importlib.util
import json
import logging
import os
import sys
from pathlib import Path

import pytest

os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
os.environ.setdefault("AWS_REGION", "us-east-1")
PATH = (Path(__file__).resolve().parents[3]
        / "amplify/functions/payments/razorpay-webhook/handler.py")
SPEC = importlib.util.spec_from_file_location("razorpay_webhook_handler_magic_gaps", PATH)
mod = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = mod
SPEC.loader.exec_module(mod)

from lambda_utils.ecommerce import magic_checkout  # noqa: E402
from lambda_utils.integrations import razorpay_verify  # noqa: E402


def _unavailable(status):
    return razorpay_verify.RazorpayUnavailable(f"Razorpay returned HTTP {status}", status=status)


def _payload(event, payment_id="pay_M1", status="authorized"):
    return {"event": event, "account_id": "acc_M", "created_at": 1,
            "payload": {"payment": {"entity": {"id": payment_id, "status": status,
                                               "order_id": "order_M1", "amount": 5000,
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


# ---- (4) permanent vs transient provider errors on authorized / pending ---------------------
@pytest.mark.parametrize("event_type,status", [("payment.authorized", "authorized"),
                                               ("payment.pending", "pending")])
@pytest.mark.parametrize("code", [400, 404])
def test_permanent_4xx_readback_is_acknowledged_with_reason(monkeypatch, stores, event_type,
                                                            status, code):
    def gone(pid):
        raise _unavailable(code)
    monkeypatch.setattr(razorpay_verify, "payment_entity", gone)
    resp = mod.handler(_event(_payload(event_type, status=status)), None)
    assert resp["statusCode"] == 200
    assert json.loads(resp["body"])["reason"] == mod.PERMANENT_READBACK_REASON
    assert stores == []


@pytest.mark.parametrize("error", [_unavailable(500), _unavailable(503), _unavailable(429),
                                   _unavailable(401), _unavailable(None),
                                   razorpay_verify.RazorpayUnavailable("Razorpay unreachable")])
def test_transient_errors_still_answer_500(monkeypatch, stores, error):
    def fail(pid):
        raise error
    monkeypatch.setattr(razorpay_verify, "payment_entity", fail)
    assert mod.handler(_event(_payload("payment.authorized")), None)["statusCode"] == 500
    assert mod.handler(_event(_payload("payment.pending", status="pending")), None)["statusCode"] == 500
    assert stores == []


def test_permanent_flag_is_narrow():
    assert [c for c in (400, 401, 403, 404, 408, 422, 429, 500, 502)
            if _unavailable(c).permanent] == [400, 404, 422]


def test_captured_permanent_4xx_marks_nothing_paid(monkeypatch, stores):
    """A permanent 4xx on the capture readback never settles: the capture is quarantined."""
    def gone(pid):
        raise _unavailable(404)
    monkeypatch.setattr(razorpay_verify, "payment_entity", gone)
    monkeypatch.setattr(razorpay_verify, "order_entity",
                        lambda oid: {"id": oid, "amount": 5000})
    quarantined, paid = [], []
    monkeypatch.setattr(mod, "_create_order_for_captured_payment",
                        lambda *a, **k: {"outcome": "PROVIDER_UNAVAILABLE", "hasOrder": False})
    monkeypatch.setattr(mod, "_quarantine_unverified_capture",
                        lambda *a, **k: quarantined.append(a[1]))
    monkeypatch.setattr(mod, "_mark_invoice_paid_by_reference", lambda *a, **k: paid.append(a))
    monkeypatch.setattr(mod, "_verified_legacy_invoice", lambda *a, **k: "")
    body = _payload("payment.captured", status="captured")
    body["payload"]["payment"]["entity"]["notes"] = {"referenceId": "WD1"}
    resp = mod.handler(_event(body), None)
    assert resp["statusCode"] == 200
    assert quarantined == ["pay_M1"] and paid == [] and stores == []


# ---- (2) unexpected charges on a Magic order ------------------------------------------------
def _magic_order(**over):
    order = {"id": "order_M1", "amount": 5000, "currency": "INR", "line_items_total": 5000,
             "shipping_fee": 0, "cod_fee": 0, "promotions": [],
             "customer_details": {"name": "A Buyer", "email": "b@example.com",
                                  "contact": "+919999900000",
                                  "shipping_address": {"line1": "1 Road", "city": "Pune",
                                                       "state": "MH", "zipcode": "411001",
                                                       "country": "in", "junk": "x"}}}
    order.update(over)
    return order


def _paid(**over):
    entity = {"id": "pay_M1", "status": "captured", "amount": 5000, "currency": "INR",
              "order_id": "order_M1", "contact": "+919999900000", "email": "b@example.com"}
    entity.update(over)
    return entity


@pytest.mark.parametrize("order_over,pay_over,field", [
    ({"shipping_fee": 4900}, {}, "order.shipping_fee"),
    ({"cod_fee": 5000}, {}, "order.cod_fee"),
    ({"promotions": [{"code": "SAVE10", "value": 500}]}, {}, "order.promotions"),
    ({"coupon_discount": 500}, {}, "order.coupon_discount"),
    ({}, {"shipping_fee": 100}, "payment.shipping_fee"),
    ({}, {"amount": 5100}, "payment.amount!=line_items_total"),
    ({"amount": 4500}, {}, "order.amount!=line_items_total"),
    ({"shipping_fee": "abc"}, {}, "order.shipping_fee"),
])
def test_magic_unexpected_charges_are_held_not_paid(monkeypatch, caplog, order_over, pay_over, field):
    monkeypatch.setattr(razorpay_verify, "order_entity", lambda oid: _magic_order(**order_over))
    monkeypatch.setattr(razorpay_verify, "payment_entity", lambda pid: _paid(**pay_over))
    created, quarantined = [], []
    monkeypatch.setattr(mod, "_create_order_for_captured_payment",
                        lambda *a, **k: created.append(1) or {"hasOrder": True})
    monkeypatch.setattr(mod, "_quarantine_unverified_capture",
                        lambda ref, pid, outcome, rid: quarantined.append((pid, outcome["outcome"])))
    data = {"payment": {"entity": {"id": "pay_M1", "amount": 5000, "currency": "INR",
                                   "order_id": "order_M1", "notes": {"referenceId": "WD1"}}}}
    with caplog.at_level(logging.ERROR):
        mod._handle_payment_captured(data, "req")
    assert created == []
    assert quarantined == [("pay_M1", mod.MAGIC_UNEXPECTED_CHARGES)]
    line = next(r.getMessage() for r in caplog.records
                if magic_checkout.UNEXPECTED_CHARGES_EVENT in r.getMessage())
    assert field in json.loads(line)["fields"]
    assert "Pune" not in caplog.text and "9999900000" not in caplog.text


def test_clean_magic_order_proceeds_and_customer_details_travel_to_the_record(monkeypatch):
    monkeypatch.setattr(razorpay_verify, "order_entity", lambda oid: _magic_order())
    monkeypatch.setattr(razorpay_verify, "payment_entity", lambda pid: _paid())
    clear, customer = mod._magic_capture_gate("pay_M1", "order_M1", "WD1", "req")
    assert clear is True
    assert customer["name"] == "A Buyer" and customer["contact"] == "+919999900000"
    assert customer["shippingAddress"] == {"line1": "1 Road", "city": "Pune", "state": "MH",
                                           "zipcode": "411001", "country": "in"}


def test_standard_order_is_untouched(monkeypatch):
    monkeypatch.setattr(razorpay_verify, "order_entity",
                        lambda oid: {"id": oid, "amount": 5000, "shipping_fee": 900})
    monkeypatch.setattr(razorpay_verify, "payment_entity",
                        lambda pid: pytest.fail("a standard order needs no payment readback"))
    assert mod._magic_capture_gate("pay_M1", "order_M1", "WD1", "req") == (True, {})


def test_transient_order_readback_raises_for_retry(monkeypatch):
    def down(oid):
        raise _unavailable(503)
    monkeypatch.setattr(razorpay_verify, "order_entity", down)
    with pytest.raises(razorpay_verify.RazorpayUnavailable):
        mod._magic_capture_gate("pay_M1", "order_M1", "WD1", "req")


def test_permanent_order_readback_quarantines(monkeypatch):
    def gone(oid):
        raise _unavailable(404)
    monkeypatch.setattr(razorpay_verify, "order_entity", gone)
    quarantined = []
    monkeypatch.setattr(mod, "_quarantine_unverified_capture",
                        lambda ref, pid, outcome, rid: quarantined.append(outcome["outcome"]))
    assert mod._magic_capture_gate("pay_M1", "order_M1", "WD1", "req") == (False, {})
    assert quarantined == [mod.MAGIC_ORDER_UNREADABLE]


def test_unexpected_charges_pure_function():
    assert magic_checkout.unexpected_charges(_magic_order(), _paid()) == []
    assert magic_checkout.unexpected_charges({"amount": 1, "shipping_fee": 5}, _paid()) == []


# ---- (5) contact / address persisted on the payment record ----------------------------------
class _Table:
    def __init__(self):
        self.items = []

    def put_item(self, **kwargs):
        self.items.append(kwargs["Item"])


class _Dynamo:
    def __init__(self):
        self.table = _Table()

    def Table(self, name):  # noqa: N802
        return self.table


def test_store_payment_record_keeps_magic_customer_details_and_logs_none(monkeypatch, caplog):
    dynamo = _Dynamo()
    monkeypatch.setattr(mod, "dynamodb", dynamo)
    customer = magic_checkout.contact_details(_magic_order(), _paid())
    with caplog.at_level(logging.INFO):
        mod._store_payment_record(mod._with_magic_customer(_paid(), customer), "captured", "req")
    stored = json.loads(dynamo.table.items[0]["customerDetails"])
    assert stored["shippingAddress"]["city"] == "Pune"
    assert "_magicCustomer" not in dynamo.table.items[0]
    assert "Pune" not in caplog.text and "1 Road" not in caplog.text


def test_standard_payment_record_has_no_customer_details(monkeypatch):
    dynamo = _Dynamo()
    monkeypatch.setattr(mod, "dynamodb", dynamo)
    mod._store_payment_record(_paid(), "captured", "req")
    assert "customerDetails" not in dynamo.table.items[0]


def test_contact_details_trims_and_whitelists():
    order = _magic_order()
    order["customer_details"]["shipping_address"]["line1"] = "x" * 500
    got = magic_checkout.contact_details(order, _paid())
    assert len(got["shippingAddress"]["line1"]) == 200
    assert "junk" not in got["shippingAddress"]
    assert magic_checkout.contact_details({}, {}) == {}


# ---- (11) Magic order lifecycle events ------------------------------------------------------
@pytest.mark.parametrize("event_type", sorted(magic_checkout.MAGIC_ORDER_EVENTS))
def test_magic_order_events_are_acknowledged_and_never_settle(monkeypatch, stores, caplog,
                                                              event_type):
    for name in ("_handle_payment_captured", "_create_order_for_captured_payment",
                 "_mark_invoice_paid_by_reference"):
        monkeypatch.setattr(mod, name, lambda *a, **k: pytest.fail("must not settle"))
    body = {"event": event_type, "account_id": "acc_M", "created_at": 1,
            "payload": {"order": {"entity": {
                "id": "order_M1", "status": "paid", "amount": 5000,
                "customer_details": {"contact": "+919999900000",
                                     "shipping_address": {"city": "Pune"}}}}}}
    with caplog.at_level(logging.INFO):
        resp = mod.handler(_event(body), None)
    assert resp["statusCode"] == 200
    assert stores == []
    assert "Pune" not in caplog.text and "9999900000" not in caplog.text
    assert any('"magic_order_event"' in r.getMessage() for r in caplog.records)
