"""Which Razorpay checkout UI the website cart presents. Presentation only.

`WEBSITE_CUSTOM_CHECKOUT_ENABLED` is read per request (a Lambda configuration change takes effect
without a rebuild) and has exactly two enabling values; anything else, including unset, keeps the
Standard modal:

* ``"true"``: every website cart gets Custom Checkout (general activation, owner approval needed).
* ``"qa"``: only the internal one-rupee QA cart (`express_policy.is_internal_qa_cart`) gets Custom
  Checkout. Ordinary customers stay on Standard, so the owner's controlled live test needs no
  general activation. Decided from the server-side canonical cart, never from a browser flag.

Order creation, amounts, verify-callback and webhook settlement do not depend on this value:
Custom Checkout returns the same razorpay_payment_id / order_id / signature.
"""
import os
from typing import Any, Optional

FLAG = "WEBSITE_CUSTOM_CHECKOUT_ENABLED"
CUSTOM = "custom"


def _canonical(line_items: Any) -> Optional[list]:
    """(product, variant, quantity) triples from website lineItems, or None if not well formed."""
    if not isinstance(line_items, list) or not line_items:
        return None
    merged: dict = {}
    for item in line_items:
        if not isinstance(item, dict):
            return None
        ref = item.get("catalogReference")
        ref = ref if isinstance(ref, dict) else {}
        options = ref.get("options")
        options = options if isinstance(options, dict) else {}
        product = str(ref.get("catalogItemId") or item.get("productId") or "").strip()
        variant = str(options.get("variantId") or item.get("variantId") or "").strip()
        quantity = item.get("quantity")
        if not product or not variant or type(quantity) is not int or quantity < 1:
            return None
        merged[(product, variant)] = merged.get((product, variant), 0) + quantity
    return sorted((p, v, q) for (p, v), q in merged.items())


def checkout_ui(line_items: Any = None) -> str:
    """``"custom"`` when enabled for this cart, else ``""`` (Standard). Fails closed."""
    mode = os.environ.get(FLAG, "")
    if mode == "true":
        return CUSTOM
    if mode == "qa":
        canonical = _canonical(line_items)
        if canonical is None:
            return ""
        from . import express_policy
        return CUSTOM if express_policy.is_internal_qa_cart(canonical) else ""
    return ""
