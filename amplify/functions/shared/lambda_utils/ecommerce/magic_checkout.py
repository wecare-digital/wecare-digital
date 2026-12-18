"""Razorpay Magic Checkout for the website cart: eligibility and the order-creator wrapper.

Server-authoritative and fail-closed
------------------------------------
Magic Checkout is used for a website cart purchase only when ALL of these hold, decided here on
the server for every prepare (the browser never decides):

* `WEBSITE_MAGIC_CHECKOUT_ENABLED` is exactly ``"true"``. Unset, empty, ``"True"``, ``"1"`` or any
  other value is OFF. Read per call, so a Lambda configuration change takes effect on the next
  request with no frontend rebuild.
* The frozen snapshot has exactly one line, quantity 1, and its `productId` is listed in
  `WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS` (comma separated). Empty list = nothing eligible.

What Magic changes, and what it does not
----------------------------------------
Only the Razorpay order payload gains the documented `line_items_total` + `line_items`, and the
browser is told to pass `one_click_checkout: true`. The order is ONE line priced at the exact
amount `prepare_checkout` is about to charge (GST, Express, Delight and the convenience fee are
already inside it), so `line_items_total == amount` always and every existing amount check
(verify-callback, webhook, reconciliation) still compares against the same frozen quote.
Payment attempt, WD-PAY reference, snapshot hash, binding and settlement are untouched:
`checkoutMode` stays `WEBSITE_RAZORPAY_STANDARD`, which `finalization.py` relies on.

Fallback: if the Magic line cannot be built or validated, the order is created as Standard (no
request has been sent at that point, so this can never create a second payable order).
"""
from __future__ import annotations

import json
import logging
import os
from typing import Any, Callable, Dict, List, Optional

logger = logging.getLogger(__name__)

FLAG = "WEBSITE_MAGIC_CHECKOUT_ENABLED"
PRODUCTS = "WEBSITE_MAGIC_CHECKOUT_PRODUCT_IDS"
VARIANT_MAGIC = "magic"
#: Razorpay order `notes` key written ONLY on Magic orders (no PII), and the attempt attribute
#: that remembers the variant so a resumed request key reopens with the same options.
NOTE_KEY = "checkout_variant"
ATTEMPT_ATTR = "checkoutVariant"
#: Public brand mark; Razorpay documents `image_url` as mandatory for line items.
IMAGE_URL = "https://wecare.digital/get/o/stream/media/m/wecaredigital-192-v1.svg"
DESCRIPTION = "WECARE.DIGITAL order, price includes GST and fees"


def enabled() -> bool:
    return os.environ.get(FLAG, "") == "true"


def eligible_products() -> frozenset:
    raw = os.environ.get(PRODUCTS, "")
    return frozenset(p.strip() for p in raw.split(",") if p.strip())


def magic_line(snapshot: Any, invoice_lines: Optional[Dict[str, Any]]) -> Optional[Dict[str, str]]:
    """The non-price fields of the single Magic line, or None when this cart is not eligible.

    Never raises: eligibility is an optimisation and must never refuse a Standard checkout.
    """
    try:
        return _magic_line(snapshot, invoice_lines)
    except Exception as error:  # noqa: BLE001
        logger.warning(json.dumps({"event": "magic_checkout_eligibility_error",
                                   "error": type(error).__name__}))
        return None


def _magic_line(snapshot: Any, invoice_lines: Optional[Dict[str, Any]]) -> Optional[Dict[str, str]]:
    if not enabled():
        return None
    allowed = eligible_products()
    if not allowed:
        return None
    frozen = getattr(snapshot, "frozen_data", None)
    items = frozen.get("items") if isinstance(frozen, dict) else None
    if not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict):
        return None
    item = items[0]
    product_id = str(item.get("productId") or "").strip()
    if product_id not in allowed or int(item.get("quantity") or 0) != 1:
        return None
    name = ""
    lines = (invoice_lines or {}).get("lines") if isinstance(invoice_lines, dict) else None
    if isinstance(lines, list) and lines and isinstance(lines[0], dict):
        name = str(lines[0].get("name") or "").strip()
    return {
        "sku": product_id[:64],
        "variant_id": (str(item.get("variantId") or "").strip() or product_id)[:64],
        "name": (name or "WECARE.DIGITAL item")[:120],
        "description": DESCRIPTION,
        "image_url": IMAGE_URL,
    }


class MagicOrderCreator:
    """Wraps `razorpay_orders.create_order` with the same keyword signature.

    `variant` is ``"magic"`` only after THIS request created a Magic order successfully. A resumed
    attempt (no create call) reports no variant here; the handler then reads the variant stored
    on the attempt (`stored_variant`) so the browser still opens Magic options.
    """

    def __init__(self, create_order: Callable[..., Dict[str, Any]],
                 line: Optional[Dict[str, str]], build_fields: Callable[..., Dict[str, Any]],
                 not_started: type):
        self._create = create_order
        self._line = line
        self._build_fields = build_fields
        self._not_started = not_started
        self.variant = ""

    def __call__(self, *, amount_paise: int, receipt: str,
                 notes: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        items: Optional[List[Dict[str, Any]]] = None
        if self._line is not None:
            candidate = [dict(self._line, price=amount_paise, offer_price=amount_paise, quantity=1)]
            try:
                self._build_fields(candidate, amount_paise)  # local validation, nothing sent
                items = candidate
            except self._not_started:
                logger.warning(json.dumps({"event": "magic_checkout_fallback_standard",
                                           "reason": "line_invalid"}))
        if items is None:
            return self._create(amount_paise=amount_paise, receipt=receipt, notes=notes)
        # Marker for the webhook: Standard orders carry no such key, so their payload is unchanged.
        marked = dict(notes or {}, **{NOTE_KEY: VARIANT_MAGIC})
        order = self._create(amount_paise=amount_paise, receipt=receipt, notes=marked,
                             magic_line_items=items)
        self.variant = VARIANT_MAGIC
        logger.info(json.dumps({"event": "magic_checkout_order_created", "receipt": receipt[:40]}))
        return order

def stored_variant(attempt: Any) -> str:
    """``"magic"`` when the stored attempt row records a Magic order, else ``""``. Never raises."""
    if isinstance(attempt, dict) and attempt.get(ATTEMPT_ATTR) == VARIANT_MAGIC:
        return VARIANT_MAGIC
    return ""
