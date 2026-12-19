"""Razorpay Custom Checkout UI flag: server-decided, fail closed."""
import pytest

from lambda_utils.ecommerce import checkout_ui


@pytest.mark.parametrize("value", [None, "", "false", "True", "TRUE", "1", "yes", " true", "true "])
def test_anything_but_exact_true_is_standard(monkeypatch, value):
    if value is None:
        monkeypatch.delenv(checkout_ui.FLAG, raising=False)
    else:
        monkeypatch.setenv(checkout_ui.FLAG, value)
    assert checkout_ui.checkout_ui() == ""


def test_exact_true_selects_custom(monkeypatch):
    monkeypatch.setenv(checkout_ui.FLAG, "true")
    assert checkout_ui.checkout_ui() == "custom"


def _line(product, variant, quantity=1):
    return {"catalogReference": {"catalogItemId": product, "options": {"variantId": variant}},
            "quantity": quantity}


QA = _line("native:commerce-test-1", "WCTEST1R26")
SHOP = _line("d4cfc6e8-10b3-5c47-94c8-3c69f4c03907", "RVT6K4Q8")


def test_qa_mode_enables_custom_only_for_the_internal_qa_cart(monkeypatch):
    monkeypatch.setenv(checkout_ui.FLAG, "qa")
    assert checkout_ui.checkout_ui([QA]) == "custom"
    assert checkout_ui.checkout_ui([SHOP]) == ""


@pytest.mark.parametrize("cart", [
    None, [], "x", [QA, SHOP], [QA, QA], [_line("native:commerce-test-1", "OTHER")],
    [_line("native:commerce-test-1", "WCTEST1R26", 2)], [{"quantity": 1}], [None],
    [_line("native:commerce-test-1", "WCTEST1R26", True)],
])
def test_qa_mode_fails_closed_for_everything_else(monkeypatch, cart):
    monkeypatch.setenv(checkout_ui.FLAG, "qa")
    assert checkout_ui.checkout_ui(cart) == ""


@pytest.mark.parametrize("value", [None, "", "QA", " qa", "false"])
def test_qa_cart_stays_standard_unless_flag_is_exactly_qa(monkeypatch, value):
    if value is None:
        monkeypatch.delenv(checkout_ui.FLAG, raising=False)
    else:
        monkeypatch.setenv(checkout_ui.FLAG, value)
    assert checkout_ui.checkout_ui([QA]) == ""


def test_true_still_enables_every_cart(monkeypatch):
    monkeypatch.setenv(checkout_ui.FLAG, "true")
    assert checkout_ui.checkout_ui([SHOP]) == "custom"
    assert checkout_ui.checkout_ui() == "custom"
