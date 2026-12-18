"""Razorpay Magic Checkout: order payload, eligibility, fallback. Offline, no network, no secret."""
import json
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


def _creator(line_fields, create=None):
    create = create or MagicMock(return_value={"id": "order_X", "key_id": "rzp_live_x"})
    c = magic_checkout.MagicOrderCreator(create, line_fields, ro.magic_order_fields,
                                         ro.RazorpayCreateNotStarted)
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
