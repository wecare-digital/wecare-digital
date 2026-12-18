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

Runtime fee guard
-----------------
Magic Checkout can add `shipping_fee` / `cod_fee` to an order, which would make the customer pay
more than the reviewed total. After a Magic create, the order Razorpay returned (or, when the
create response omits the fields, ``GET /v1/orders/{id}``, tried twice) must show
``amount == expected``, ``line_items_total == amount`` and ``shipping_fee`` / ``cod_fee`` 0 or
absent. On any refusal, definite or unreadable, the refused order is never returned, bound or shown
to the browser, and the SAME request creates one Standard order (no line items) for the same
receipt and continues the normal flow with it, variant Standard. The refused order is unpaid and
unreachable by the customer, so the customer never holds two payable orders. Because the create
has already been sent and the customer slot is at POST_STARTED, raising here would leave a slot with
no attempt row that nothing reclaims; falling back in-request is what keeps the slot usable.
Receipt recovery lists every order for the receipt, skips refused Magic orders and binds the
Standard one (`GuardedOrderLookup`).
After a verified capture, `capture_customer_details` copies Razorpay's collected shipping address
onto the website order row. It is best-effort and never blocks settlement.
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
#: Public brand mark; Razorpay documents `image_url` as mandatory for line items.
#: The only PNG brand mark is served from the media CDN and is not under public/, so the SVG stays.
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


def _int(value: Any) -> Optional[int]:
    return value if isinstance(value, int) and not isinstance(value, bool) else None
def fee_guard_reason(order: Any, expected_paise: int) -> str:
    """Why `order` is not safe to show as a Magic order, or "" when it is. Pure.
    Reasons ending in `_missing` mean the field was absent (a fetch may supply it); any other
    reason is a present value that disagrees and is final.
    """
    if not isinstance(order, dict):
        return "order_unreadable"
    amount = order.get("amount")
    if amount is None:
        return "amount_missing"
    if _int(amount) != expected_paise:
        return "amount_mismatch"
    total = order.get("line_items_total")
    if total is None:
        return "line_items_total_missing"
    if _int(total) != amount:
        return "line_items_total_mismatch"
    for field in ("shipping_fee", "cod_fee"):
        fee = order.get(field)
        if fee not in (None, 0) or isinstance(fee, bool):
            return field + "_nonzero"
    return ""
def check_order(order: Dict[str, Any], expected_paise: int,
                fetch_order: Optional[Callable[[str], Dict[str, Any]]]) -> str:
    """`fee_guard_reason` on the order, falling back to one authoritative GET when fields are absent."""
    reason = fee_guard_reason(order, expected_paise)
    if not reason.endswith("_missing"):
        return reason
    order_id = str(order.get("id") or "") if isinstance(order, dict) else ""
    if fetch_order is None or not order_id:
        return reason
    try:
        fetched = fetch_order(order_id)
    except Exception as error:  # noqa: BLE001 - fail closed on any readback fault
        logger.warning(json.dumps({"event": "magic_checkout_fee_guard_fetch_failed",
                                   "error": type(error).__name__}))
        return "fetch_unavailable"
    if not isinstance(fetched, dict) or str(fetched.get("id") or "") != order_id:
        return "fetch_unexpected_order"
    return fee_guard_reason(fetched, expected_paise)
_UNKNOWN_REASONS = frozenset({"fetch_unavailable", "fetch_unexpected_order", "order_unreadable"})
def is_magic_order(order: Any) -> bool:
    """True when the order record shows Magic content. Razorpay lists `line_items_total: 0` and
    empty `line_items` on Standard orders, so key presence alone says nothing."""
    if not isinstance(order, dict):
        return False
    if order.get("line_items") or order.get("line_items_total"):
        return True
    return any(order.get(f) not in (None, 0) for f in ("shipping_fee", "cod_fee"))
def _log_refused(order: Any, reason: str, expected_paise: int) -> None:
    # Order id, reason and amounts only. No customer detail is read or logged.
    order_id = str(order.get("id") or "")[:40] if isinstance(order, dict) else ""
    logger.error(json.dumps({
        "event": "magic_checkout_fee_guard_refused", "alert": "MAGIC_FEE_GUARD_REFUSED",
        "reason": reason, "orderId": order_id, "expectedPaise": expected_paise}))
class MagicOrderCreator:
    """Wraps `razorpay_orders.create_order` with the same keyword signature.

    `variant` is ``"magic"`` only after THIS request created a Magic order successfully. A resumed
    attempt (no create call) reports no variant and the browser opens Standard options, which
    Razorpay accepts for either order type.
    """

    def __init__(self, create_order: Callable[..., Dict[str, Any]],
                 line: Optional[Dict[str, str]], build_fields: Callable[..., Dict[str, Any]],
                 not_started: type,
                 fetch_order: Optional[Callable[[str], Dict[str, Any]]] = None):
        self._fetch_order = fetch_order
        #: Ids of orders the fee guard refused; `GuardedOrderLookup` never lets them be bound.
        self.refused_order_ids: set = set()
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
        order = self._create(amount_paise=amount_paise, receipt=receipt, notes=notes,
                             magic_line_items=items)
        reason = check_order(order, amount_paise, self._fetch_order)
        if reason in _UNKNOWN_REASONS or reason.endswith("_missing"):
            reason = check_order(order, amount_paise, self._fetch_order)  # one more readback
        if reason:
            _log_refused(order, reason, amount_paise)
            self.refused_order_ids.add(str(order.get("id") or "")
                                       if isinstance(order, dict) else "")
            logger.warning(json.dumps({"event": "magic_checkout_fallback_standard",
                                       "reason": reason}))
            # Never returned or bound. The refused order is unpaid and never shown to the browser.
            return self._create(amount_paise=amount_paise, receipt=receipt, notes=notes)
        self.variant = VARIANT_MAGIC
        logger.info(json.dumps({"event": "magic_checkout_order_created", "receipt": receipt[:40]}))
        return order

class GuardedOrderLookup:
    """Wraps `find_order_by_receipt` so recovery and resume can never bind an unsafe Magic order.
    A landed Magic order the fee guard refused is skipped. When `find_all` is given, every order for
    the receipt is considered, so the Standard fallback order is found even if a refused Magic order
    shares the receipt. The guard applies only to orders that show Magic content (`is_magic_order`);
    a Standard order is never refused. A valid landed Magic order sets `creator.variant`, so a
    recovered attempt persists and reports ``checkoutVariant``.
    """
    def __init__(self, find_order_by_receipt: Callable[[str], Optional[Dict[str, Any]]],
                 creator: MagicOrderCreator, expected_paise: int,
                 fetch_order: Optional[Callable[[str], Dict[str, Any]]], eligible: bool,
                 find_all: Optional[Callable[[str], List[Dict[str, Any]]]] = None):
        self._find = find_order_by_receipt
        self._find_all = find_all
        self._creator = creator
        self._expected = int(expected_paise)
        self._fetch = fetch_order
        self._eligible = eligible
    def __call__(self, receipt: str) -> Optional[Dict[str, Any]]:
        if self._find_all is not None:
            candidates = list(self._find_all(receipt) or [])
        else:
            found = self._find(receipt)
            candidates = [found] if found else []
        for order in candidates:
            if self._accept(order):
                return order
        return None
    def _accept(self, order: Dict[str, Any]) -> bool:
        order_id = str(order.get("id") or "")
        if order_id in self._creator.refused_order_ids:
            return False
        listed_magic = is_magic_order(order)
        if not listed_magic and not self._eligible:
            return True  # a Standard order for a cart that was never Magic: unchanged
        source = order
        if not listed_magic and any(k in order for k in ("line_items_total", "line_items")):
            return True  # the listing itself shows empty line items and no fees: Standard
        if not listed_magic:
            # Eligible cart, and the receipt lookup does not say whether this is a Magic order.
            try:
                source = self._fetch(order_id) if self._fetch else None
            except Exception:  # noqa: BLE001
                source = None
            if not isinstance(source, dict) or str(source.get("id") or "") != order_id:
                _log_refused(order, "fetch_unavailable", self._expected)
                return False
            if not is_magic_order(source):
                return True  # confirmed Standard (the line was invalid or this is the fallback)
        reason = check_order(source, self._expected, self._fetch)
        if reason:
            _log_refused(order, reason, self._expected)
            self._creator.refused_order_ids.add(order_id)
            return False
        self._creator.variant = VARIANT_MAGIC
        return True
_ADDRESS_MAX_FIELDS = 24
_ADDRESS_MAX_LEN = 300
def _clean_map(value: Any) -> Dict[str, Any]:
    """A DynamoDB-safe flat string map: no floats, no nesting, bounded."""
    out: Dict[str, Any] = {}
    if not isinstance(value, dict):
        return out
    for key, item in list(value.items())[:_ADDRESS_MAX_FIELDS]:
        if isinstance(item, bool) or item is None or isinstance(item, (dict, list)):
            continue
        text = str(item).strip()
        if text:
            out[str(key)[:48]] = text[:_ADDRESS_MAX_LEN]
    return out
def capture_customer_details(*, orders_table: Any, order_id: str, provider_order_id: str,
                             fetch_order: Callable[[str], Dict[str, Any]]) -> bool:
    """Copy Razorpay's `customer_details` for a paid Magic order onto the website order row.
    Writes `shippingAddress` and, when present, `shippingContact` (contact / email / name).
    Never raises and never logs the values: a failure is a warning with an alert key and
    settlement is unaffected. Returns True only when something was written.
    """
    try:
        if not order_id or not provider_order_id:
            return False
        fetched = fetch_order(provider_order_id)
        if not isinstance(fetched, dict) or str(fetched.get("id") or "") != provider_order_id:
            raise ValueError("unexpected order")
        details = fetched.get("customer_details")
        details = details if isinstance(details, dict) else {}
        address = _clean_map(details.get("shipping_address"))
        contact = _clean_map({k: details.get(k) for k in ("contact", "email", "name")})
        if not address and not contact:
            return False
        values, sets = {}, []
        if address:
            sets.append("shippingAddress = :a")
            values[":a"] = address
        if contact:
            sets.append("shippingContact = :c")
            values[":c"] = contact
        orders_table.update_item(
            Key={"orderId": order_id},
            UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression="attribute_exists(orderId)",
            ExpressionAttributeValues=values)
        logger.info(json.dumps({"event": "magic_checkout_address_captured",
                                "hasAddress": bool(address), "hasContact": bool(contact)}))
        return True
    except Exception as error:  # noqa: BLE001 - never block or fail settlement
        logger.warning(json.dumps({"event": "magic_checkout_address_capture_failed",
                                   "alert": "MAGIC_ADDRESS_CAPTURE_FAILED",
                                   "error": type(error).__name__}))
        return False
