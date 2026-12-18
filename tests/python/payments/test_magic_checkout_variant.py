"""Magic Checkout: order marker, resumed-attempt variant, browser options. Offline."""
import importlib.util
import json
import pathlib
import re
from types import SimpleNamespace
from unittest.mock import MagicMock

import pytest

from lambda_utils.ecommerce import magic_checkout
from lambda_utils.integrations import razorpay_orders as ro

ROOT = pathlib.Path(__file__).resolve().parents[3]


@pytest.fixture(scope="module")
def handler():
    path = ROOT / "amplify/functions/ecommerce/checkout/handler.py"
    spec = importlib.util.spec_from_file_location("checkout_handler_magic", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


IDENTITY = SimpleNamespace(customer_id="cust-1")
FIELDS = {"sku": "P1", "variant_id": "V1", "name": "Item", "description": "d",
          "image_url": "https://wecare.digital/x.svg"}


def _creator(line, create):
    return magic_checkout.MagicOrderCreator(create, line, ro.magic_order_fields,
                                            ro.RazorpayCreateNotStarted)


def test_magic_order_notes_carry_marker_without_pii():
    create = MagicMock(return_value={"id": "order_1"})
    _creator(FIELDS, create)(amount_paise=5000, receipt="R",
                             notes={"paymentAttemptId": "a", "customerId": "c"})
    notes = create.call_args.kwargs["notes"]
    assert notes == {"paymentAttemptId": "a", "customerId": "c", "checkout_variant": "magic"}


def test_magic_marker_works_with_no_notes():
    create = MagicMock(return_value={"id": "order_1"})
    _creator(FIELDS, create)(amount_paise=5000, receipt="R")
    assert create.call_args.kwargs["notes"] == {"checkout_variant": "magic"}


def test_standard_order_notes_are_untouched():
    create = MagicMock(return_value={"id": "order_1"})
    _creator(None, create)(amount_paise=5000, receipt="R", notes={"a": "b"})
    assert create.call_args.kwargs == {"amount_paise": 5000, "receipt": "R", "notes": {"a": "b"}}
    create = MagicMock(return_value={"id": "order_1"})
    _creator({"sku": ""}, create)(amount_paise=5000, receipt="R", notes={"a": "b"})  # fallback
    assert create.call_args.kwargs["notes"] == {"a": "b"}


def test_stored_variant_only_for_exact_magic():
    assert magic_checkout.stored_variant({"checkoutVariant": "magic"}) == "magic"
    for bad in ({}, None, "magic", {"checkoutVariant": "Magic"}, {"checkoutVariant": ""}):
        assert magic_checkout.stored_variant(bad) == ""


def _table(handler, monkeypatch, item=None, error=None):
    table = MagicMock()
    if error:
        table.get_item.side_effect = error
        table.update_item.side_effect = error
    else:
        table.get_item.return_value = {"Item": item} if item is not None else {}
    monkeypatch.setattr(handler, "_attempts_table", lambda: table)
    return table


def test_resumed_attempt_reads_magic_variant_from_stored_attempt(handler, monkeypatch):
    table = _table(handler, monkeypatch, {"customerId": "cust-1", "checkoutVariant": "magic"})
    assert handler._stored_checkout_variant("WD-PAY-1", IDENTITY) == "magic"
    assert table.get_item.call_args.kwargs["Key"] == {"paymentAttemptId": "WD-PAY-1"}


def test_resumed_standard_attempt_has_no_variant(handler, monkeypatch):
    _table(handler, monkeypatch, {"customerId": "cust-1"})
    assert handler._stored_checkout_variant("WD-PAY-1", IDENTITY) == ""


def test_other_customers_attempt_is_ignored(handler, monkeypatch):
    _table(handler, monkeypatch, {"customerId": "someone-else", "checkoutVariant": "magic"})
    assert handler._stored_checkout_variant("WD-PAY-1", IDENTITY) == ""


def test_read_failure_falls_back_to_standard_without_raising(handler, monkeypatch):
    _table(handler, monkeypatch, error=RuntimeError("down"))
    assert handler._stored_checkout_variant("WD-PAY-1", IDENTITY) == ""
    handler._stamp_checkout_variant("WD-PAY-1", IDENTITY)  # must not raise


def test_stamp_is_owner_and_unpaid_conditional(handler, monkeypatch):
    table = _table(handler, monkeypatch)
    handler._stamp_checkout_variant("WD-PAY-1", IDENTITY)
    kwargs = table.update_item.call_args.kwargs
    assert kwargs["ExpressionAttributeValues"][":variant"] == "magic"
    assert kwargs["ExpressionAttributeValues"][":owner"] == "cust-1"
    assert "attribute_not_exists(paidAt)" in kwargs["ConditionExpression"]


def test_prepare_response_wires_stamp_and_stored_variant(handler):
    src = (ROOT / "amplify/functions/ecommerce/checkout/handler.py").read_text()
    assert "_stamp_checkout_variant(prepared.payment_attempt_id, identity)" in src
    assert "_stored_checkout_variant(prepared.payment_attempt_id, identity)" in src
    assert 'payload["checkoutVariant"] = variant' in src


TS = (ROOT / "src/lib/razorpayCheckout.ts").read_text()


def test_magic_options_hide_coupons_in_type_and_value():
    assert re.search(r"show_coupons\?: boolean", TS)
    assert "{ one_click_checkout: true, show_coupons: false }" in TS
    assert "checkoutVariant === 'magic' ?" in TS and ": {}" in TS  # Standard adds nothing


def test_magic_path_loads_documented_script_and_standard_is_unchanged():
    assert "https://checkout.razorpay.com/v1/magic-checkout.js" in TS
    assert "const RAZORPAY_SDK = 'https://checkout.razorpay.com/v1/checkout.js';" in TS
    cart = (ROOT / "src/components/cart/CartPage.tsx").read_text()
    assert "loadRazorpaySdk( data.checkoutVariant )" in cart
    assert "checkout.razorpay.com" in (ROOT / "customHttp.yml").read_text()
