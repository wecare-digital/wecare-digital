"""Which Razorpay checkout UI the website cart presents. Presentation only.

`WEBSITE_CUSTOM_CHECKOUT_ENABLED` must be exactly ``"true"`` (read per request, so a Lambda
configuration change takes effect without a rebuild); anything else, including unset, keeps the
Standard modal. Order creation, amounts, verify-callback and webhook settlement do not depend on
this value: Custom Checkout returns the same razorpay_payment_id / order_id / signature.
"""
import os

FLAG = "WEBSITE_CUSTOM_CHECKOUT_ENABLED"
CUSTOM = "custom"


def checkout_ui() -> str:
    """``"custom"`` when enabled, else ``""`` (Standard)."""
    return CUSTOM if os.environ.get(FLAG, "") == "true" else ""
