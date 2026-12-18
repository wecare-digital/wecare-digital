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
