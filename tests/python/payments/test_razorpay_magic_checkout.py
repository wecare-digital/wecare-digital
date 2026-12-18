"""Razorpay Magic Checkout: order payload, eligibility, fallback. Offline, no network, no secret."""
import importlib.util
import json
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from lambda_utils.ecommerce import magic_checkout
from lambda_utils.integrations import razorpay_orders as ro

KEY = {"key_id": "rzp_live_TESTONLY", "key_secret": "not-a-real-secret"}


@pytest.fixture
def sent(monkeypatch):
    calls = []
    monkeypatch.setattr(ro, "_credentials", lambda: dict(KEY))

    class Resp:
        def __init__(self, body):
            self.body = body

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return json.dumps({"id": "order_T1", "amount": self.body["amount"],
                               "status": "created"}).encode()

    def urlopen(request, timeout):
        body = json.loads(request.data.decode())
        calls.append(body)
        return Resp(body)

    monkeypatch.setattr(ro.urllib.request, "urlopen", urlopen)
    return calls


def line(**over):
    base = {"sku": "P1", "variant_id": "V1", "name": "Item", "description": "d",
            "image_url": "https://wecare.digital/x.svg", "price": 5000, "offer_price": 5000,
            "quantity": 1}
    base.update(over)
    return base


def test_standard_payload_unchanged(sent):
    ro.create_order(amount_paise=5000, receipt="WD-PAY-1", notes={"a": "b"})
    assert sent[0] == {"amount": 5000, "currency": "INR", "receipt": "WD-PAY-1",
                       "partial_payment": False, "notes": {"a": "b"}}


def test_magic_payload_has_documented_fields(sent):
    ro.create_order(amount_paise=5000, receipt="WD-PAY-1", magic_line_items=[line()])
    body = sent[0]
    assert body["line_items_total"] == 5000 == body["amount"]
    assert body["partial_payment"] is False
    assert body["line_items"][0]["sku"] == "P1" and body["line_items"][0]["quantity"] == 1


@pytest.mark.parametrize("items", [
    [line(offer_price=4000)],                     # amount manipulation: total != amount
    [line(price=4000, offer_price=5000)],         # offer above price
    [line(quantity=0)], [line(quantity=True)], [line(price="5000")],
    [line(sku="")], [line(image_url="")], [], "x", [1],
])
def test_invalid_magic_lines_never_send(sent, items):
    with pytest.raises(ro.RazorpayCreateNotStarted):
        ro.create_order(amount_paise=5000, receipt="WD-PAY-1", magic_line_items=items)
    assert sent == []


def test_not_started_is_unavailable_subclass():
    assert issubclass(ro.RazorpayCreateNotStarted, ro.RazorpayUnavailable)


def snap(product="P1", qty=1, n=1):
    return SimpleNamespace(frozen_data={"items": [
        {"productId": product, "variantId": "V1", "quantity": qty, "unitPricePaise": 100}] * n})


INVOICE = {"lines": [{"name": "Partner Merchandise"}]}


@pytest.mark.parametrize("flag", [None, "", "false", "True", "1", "yes", " true"])
def test_flag_fails_closed(monkeypatch, flag):
    if flag is None:
        monkeypatch.delenv(magic_checkout.FLAG, raising=False)
    else:
        monkeypatch.setenv(magic_checkout.FLAG, flag)
    monkeypatch.setenv(magic_checkout.PRODUCTS, "P1")
    assert magic_checkout.magic_line(snap(), INVOICE) is None


def test_eligible_when_flag_and_allowlist(monkeypatch):
    monkeypatch.setenv(magic_checkout.FLAG, "true")
    monkeypatch.setenv(magic_checkout.PRODUCTS, "P0, P1")
    got = magic_checkout.magic_line(snap(), INVOICE)
    assert got["sku"] == "P1" and got["variant_id"] == "V1" and got["name"] == "Partner Merchandise"
    assert "price" not in got  # prices are never taken from here


@pytest.mark.parametrize("s", [snap(product="P9"), snap(qty=2), snap(n=2),
                               SimpleNamespace(frozen_data=None), SimpleNamespace(),
                               SimpleNamespace(frozen_data={"items": [{"quantity": "x"}]})])
def test_ineligible_or_malformed_snapshot(monkeypatch, s):
    monkeypatch.setenv(magic_checkout.FLAG, "true")
    monkeypatch.setenv(magic_checkout.PRODUCTS, "P1")
    assert magic_checkout.magic_line(s, INVOICE) is None


def test_empty_allowlist_means_nothing_eligible(monkeypatch):
    monkeypatch.setenv(magic_checkout.FLAG, "true")
    monkeypatch.delenv(magic_checkout.PRODUCTS, raising=False)
    assert magic_checkout.magic_line(snap(), INVOICE) is None


def _good_order(paise=7000, **over):
    order = {"id": "order_X", "key_id": "rzp_live_x", "amount": paise,
             "line_items_total": paise, "shipping_fee": 0, "cod_fee": 0}
    order.update(over)
    return order
def _creator(line_fields, create=None, fetch_order=None):
    create = create or MagicMock(side_effect=lambda **kw: _good_order(kw["amount_paise"]))
    c = magic_checkout.MagicOrderCreator(create, line_fields, ro.magic_order_fields,
                                         ro.RazorpayCreateNotStarted, fetch_order=fetch_order)
    return c, create


def test_creator_standard_when_not_eligible():
    c, create = _creator(None)
    c(amount_paise=7000, receipt="R", notes={})
    assert "magic_line_items" not in create.call_args.kwargs and c.variant == ""


def test_creator_prices_line_from_charged_amount():
    fields = {k: v for k, v in line().items() if k not in ("price", "offer_price", "quantity")}
    c, create = _creator(fields)
    c(amount_paise=7123, receipt="R", notes={})
    items = create.call_args.kwargs["magic_line_items"]
    assert items[0]["price"] == items[0]["offer_price"] == 7123 and items[0]["quantity"] == 1
    assert c.variant == "magic"


def test_creator_falls_back_to_standard_on_bad_line():
    c, create = _creator({"sku": "", "variant_id": "", "name": "", "description": "",
                          "image_url": ""})
    c(amount_paise=7000, receipt="R", notes={})
    assert "magic_line_items" not in create.call_args.kwargs and c.variant == ""


def test_creator_ambiguous_failure_propagates_and_reports_no_variant():
    fields = {k: v for k, v in line().items() if k not in ("price", "offer_price", "quantity")}
    c, _ = _creator(fields, create=MagicMock(side_effect=ro.RazorpayUnavailable("timeout")))
    with pytest.raises(ro.RazorpayUnavailable):
        c(amount_paise=7000, receipt="R", notes={})
    assert c.variant == ""  # never tell the browser 'magic' for an unconfirmed order

# ── runtime fee guard ──────────────────────────────────────────────────────────
FIELDS = {k: v for k, v in line().items() if k not in ("price", "offer_price", "quantity")}
@pytest.mark.parametrize("over,reason", [
    ({"amount": 7100}, "amount_mismatch"),
    ({"line_items_total": 6900}, "line_items_total_mismatch"),
    ({"shipping_fee": 4900}, "shipping_fee_nonzero"),
    ({"cod_fee": 5000}, "cod_fee_nonzero"),
])
def test_fee_guard_refuses_and_never_creates_a_second_order(over, reason, caplog):
    create = MagicMock(return_value=_good_order(7000, **over))
    c, _ = _creator(FIELDS, create=create)
    with caplog.at_level("ERROR"):
        with pytest.raises(magic_checkout.MagicFeeGuardRefused) as refused:
            c(amount_paise=7000, receipt="WD-PAY-1", notes={})
    assert refused.value.reason == reason
    assert create.call_count == 1               # no retry, no Standard fallback order
    assert c.variant == ""                      # the browser is never told 'magic'
    assert c.refused_order_ids == {"order_X"}
    event = json.loads(next(r.message for r in caplog.records
                            if "magic_checkout_fee_guard_refused" in r.message))
    assert event["reason"] == reason and event["orderId"] == "order_X"
    assert not isinstance(refused.value, ro.RazorpayCreateNotStarted)  # slot stays fenced


def test_fee_guard_accepts_absent_or_zero_fees():
    for fees in ({}, {"shipping_fee": 0}, {"cod_fee": None}):
        order = {"id": "order_X", "key_id": "k", "amount": 7000, "line_items_total": 7000, **fees}
        c, _ = _creator(FIELDS, create=MagicMock(return_value=order))
        assert c(amount_paise=7000, receipt="R", notes={}) is order and c.variant == "magic"


def test_fee_guard_fetches_when_create_response_omits_fields():
    create = MagicMock(return_value={"id": "order_X", "key_id": "k"})
    fetch = MagicMock(return_value=_good_order(7000))
    c, _ = _creator(FIELDS, create=create, fetch_order=fetch)
    c(amount_paise=7000, receipt="R", notes={})
    fetch.assert_called_once_with("order_X")
    assert c.variant == "magic"


@pytest.mark.parametrize("fetch", [
    MagicMock(return_value=_good_order(7000, shipping_fee=100)),
    MagicMock(return_value=_good_order(7000, id="order_OTHER")),
    MagicMock(side_effect=ro.RazorpayUnavailable("down")),
    None,
])
def test_fee_guard_fails_closed_when_fields_cannot_be_confirmed(fetch):
    create = MagicMock(return_value={"id": "order_X", "key_id": "k"})
    c, _ = _creator(FIELDS, create=create, fetch_order=fetch)
    with pytest.raises(magic_checkout.MagicFeeGuardRefused):
        c(amount_paise=7000, receipt="R", notes={})
    assert create.call_count == 1 and c.variant == ""


def test_receipt_lookup_never_returns_a_refused_order():
    create = MagicMock(return_value=_good_order(7000, cod_fee=5000))
    c, _ = _creator(FIELDS, create=create)
    with pytest.raises(magic_checkout.MagicFeeGuardRefused):
        c(amount_paise=7000, receipt="R", notes={})
    lookup = magic_checkout.GuardedOrderLookup(
        lambda receipt: _good_order(7000), c, 7000, None, eligible=True)
    assert lookup("R") is None                  # same id as the refused order
    assert c.variant == ""


def test_receipt_lookup_rechecks_a_landed_magic_order_in_a_new_request():
    c, _ = _creator(FIELDS)
    bad = magic_checkout.GuardedOrderLookup(
        lambda r: _good_order(7000, shipping_fee=1), c, 7000, None, eligible=True)
    assert bad("R") is None and c.refused_order_ids == {"order_X"}


def test_receipt_lookup_recovers_magic_variant_for_a_valid_landed_order():
    c, _ = _creator(FIELDS)
    lookup = magic_checkout.GuardedOrderLookup(
        lambda r: _good_order(7000), c, 7000, None, eligible=True)
    assert lookup("R")["id"] == "order_X" and c.variant == "magic"


def test_receipt_lookup_leaves_standard_orders_alone():
    c, _ = _creator(None)
    standard = {"id": "order_S", "amount": 7000, "key_id": "k"}
    lookup = magic_checkout.GuardedOrderLookup(lambda r: standard, c, 7000, None, eligible=False)
    assert lookup("R") is standard and c.variant == ""
    fetch = MagicMock(return_value=dict(standard))      # eligible cart, Standard fallback order
    lookup = magic_checkout.GuardedOrderLookup(lambda r: standard, c, 7000, fetch, eligible=True)
    assert lookup("R") is standard and c.variant == ""
    fetch = MagicMock(side_effect=ro.RazorpayUnavailable("x"))   # cannot tell: refuse
    lookup = magic_checkout.GuardedOrderLookup(lambda r: standard, c, 7000, fetch, eligible=True)
    assert lookup("R") is None


def test_fetch_order_reads_one_order_and_checks_the_id(monkeypatch):
    monkeypatch.setattr(ro, "_credentials", lambda: dict(KEY))
    seen = []
    class Resp:
        def __init__(self, body): self.body = body
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return json.dumps(self.body).encode()
    answer = {"id": "order_A", "amount": 5}
    def urlopen(request, timeout):
        seen.append((request.get_method(), request.full_url))
        return Resp(answer)
    monkeypatch.setattr(ro.urllib.request, "urlopen", urlopen)
    assert ro.fetch_order("order_A")["amount"] == 5
    assert seen == [("GET", ro.ORDERS_ENDPOINT + "/order_A")]
    answer["id"] = "order_B"
    with pytest.raises(ro.RazorpayUnavailable):
        ro.fetch_order("order_A")


# ── address capture ────────────────────────────────────────────────────────────
class Orders:
    def __init__(self, fail=None):
        self.calls, self.fail = [], fail
    def update_item(self, **kw):
        if self.fail:
            raise self.fail
        self.calls.append(kw)


ADDRESS = {"line1": "12 Example Road", "city": "Pune", "zipcode": "411001", "state": "MH",
           "country": "in", "tag": None, "latitude": 1.5}
SECRET_LINE = "12 Example Road"


def _details(**over):
    d = {"id": "order_X", "customer_details": {
        "shipping_address": dict(ADDRESS), "contact": "+919999999999",
        "email": "a@example.com"}}
    d.update(over)
    return d


def test_address_is_stored_on_the_order_row():
    orders = Orders()
    ok = magic_checkout.capture_customer_details(
        orders_table=orders, order_id="WD-1", provider_order_id="order_X",
        fetch_order=lambda oid: _details())
    assert ok is True
    call = orders.calls[0]
    assert call["Key"] == {"orderId": "WD-1"}
    assert "attribute_exists(orderId)" in call["ConditionExpression"]
    address = call["ExpressionAttributeValues"][":a"]
    assert address["line1"] == SECRET_LINE and "tag" not in address
    assert all(isinstance(v, str) for v in address.values())   # DynamoDB rejects float
    assert call["ExpressionAttributeValues"][":c"] == {"contact": "+919999999999",
                                                       "email": "a@example.com"}
    assert "shippingAddress" in call["UpdateExpression"] and "shippingContact" in call["UpdateExpression"]


@pytest.mark.parametrize("fetch,table", [
    (MagicMock(side_effect=ro.RazorpayUnavailable("down")), Orders()),
    (lambda oid: _details(), Orders(fail=RuntimeError("ddb"))),
    (lambda oid: _details(id="order_OTHER"), Orders()),
    (lambda oid: "garbage", Orders()),
])
def test_address_capture_never_raises_and_never_logs_the_address(fetch, table, caplog):
    with caplog.at_level("INFO"):
        ok = magic_checkout.capture_customer_details(
            orders_table=table, order_id="WD-1", provider_order_id="order_X", fetch_order=fetch)
    assert ok is False
    warning = [r for r in caplog.records if "magic_checkout_address_capture_failed" in r.message]
    assert warning and json.loads(warning[0].message)["alert"] == "MAGIC_ADDRESS_CAPTURE_FAILED"
    text = " ".join(r.getMessage() for r in caplog.records)
    assert SECRET_LINE not in text and "411001" not in text and "example.com" not in text


def test_address_capture_skips_when_razorpay_has_no_details(caplog):
    orders = Orders()
    ok = magic_checkout.capture_customer_details(
        orders_table=orders, order_id="WD-1", provider_order_id="order_X",
        fetch_order=lambda oid: {"id": "order_X"})
    assert ok is False and orders.calls == []


def test_success_log_carries_no_customer_data(caplog):
    with caplog.at_level("INFO"):
        magic_checkout.capture_customer_details(
            orders_table=Orders(), order_id="WD-1", provider_order_id="order_X",
            fetch_order=lambda oid: _details())
    text = " ".join(r.getMessage() for r in caplog.records)
    assert SECRET_LINE not in text and "411001" not in text and "9999" not in text


# ── checkoutVariant on the attempt, and on resume ─────────────────────────────
def test_variant_is_set_only_after_a_guarded_magic_create():
    c, _ = _creator(FIELDS)
    assert c.variant == ""
    c(amount_paise=7000, receipt="R", notes={})
    assert c.variant == "magic"   # the handler's reserve_attempt reads this into checkoutVariant


CHECKOUT = Path(__file__).resolve().parents[3] / "amplify" / "functions" / "ecommerce" / "checkout"


@pytest.fixture
def checkout(monkeypatch):
    monkeypatch.syspath_prepend(str(CHECKOUT))
    spec = importlib.util.spec_from_file_location("checkout_handler_magic_under_test",
                                                  CHECKOUT / "handler.py")
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except Exception as exc:  # noqa: BLE001
        pytest.skip("checkout handler unavailable: " + repr(exc))
    return module


class Attempts:
    def __init__(self, row):
        self.row = row
    def get_item(self, **kw):
        return {"Item": self.row}


@pytest.mark.parametrize("row,expected", [
    ({"checkoutVariant": "magic", "providerOrderId": "order_X"}, "magic"),
    ({"checkoutVariant": "magic", "providerOrderId": "order_OTHER"}, ""),
    ({"providerOrderId": "order_X"}, ""),
])
def test_resumed_prepare_returns_the_stored_variant(checkout, monkeypatch, row, expected):
    monkeypatch.setattr(checkout, "_attempts_table", lambda: Attempts(row))
    prepared = SimpleNamespace(payment_attempt_id="A1", gateway_order_id="order_X")
    assert checkout._stored_checkout_variant(prepared) == expected


def test_stored_variant_read_failure_falls_back_to_standard(checkout, monkeypatch):
    def boom():
        raise RuntimeError("ddb")
    monkeypatch.setattr(checkout, "_attempts_table", boom)
    prepared = SimpleNamespace(payment_attempt_id="A1", gateway_order_id="order_X")
    assert checkout._stored_checkout_variant(prepared) == ""
