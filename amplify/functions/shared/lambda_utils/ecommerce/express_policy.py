"""WECARE Shop Express policy, in integer paise.

A customer basket pays ONE Express amount, not one amount per line:
* Every paid customer checkout: ₹49, including Contribute, Vault and Submit Request.
* Contribute retains its exact ₹300 gross contract.
* Shipment Track: free nonpayment action; never enters paid checkout.
* Checkout isolation remains tied to identity, not fee tiers.
The unlisted commerce verification SKUs are internal QA, not customer items.

Customer payment amounts are now calculated by unified_pricing.py using
these shared Express constants. The older with_standard_express helper is
retained only for compatible legacy clients; it is NOT the customer checkout
calculation and must not be wired back into the new GST-exclusive quote.
Neither a browser price nor a display string can change the money.
"""
from __future__ import annotations

from collections.abc import Mapping, Sequence
from decimal import Decimal
from typing import Any

STANDARD_EXPRESS_PAISE = 4_900
CONTRIBUTE_EXPRESS_PAISE = STANDARD_EXPRESS_PAISE
SUBMIT_REQUEST_EXPRESS_PAISE = STANDARD_EXPRESS_PAISE
SUBMIT_REQUEST_PRODUCT_ID = "f829697a-b1db-5c4e-bfce-51d1487278a7"
SUBMIT_REQUEST_VARIANT_ID = "RSR7M2P9"
VAULT_EXPRESS_PAISE = STANDARD_EXPRESS_PAISE
SHIPMENT_TRACK_PRODUCT_ID = "f45dec5c-5bcc-5fca-9c50-5f63b57554d2"
SHIPMENT_TRACK_VARIANT_ID = "SHT8M5P3"
VAULT_PRODUCT_ID = "d4cfc6e8-10b3-5c47-94c8-3c69f4c03907"
VAULT_VARIANT_ID = "RVT6K4Q8"
CONTRIBUTE_PRODUCT_ID = "24fa0f39-330b-5365-b7eb-9caf27ad37f1"
CONTRIBUTE_VARIANT_ID = "CNT5Q2M8"
STANDARD_EXPRESS_POLICY = "shop-express-49-2026-12-07"

# Internal verification only; absent from all public shop and Meta catalog lists.
INTERNAL_QA_PRODUCT_ID = "native:commerce-test-2"
INTERNAL_QA_VARIANT_ID = "WCTEST2R26"
INTERNAL_QA_ONE_PRODUCT_ID = "native:commerce-test-1"
INTERNAL_QA_ONE_VARIANT_ID = "WCTEST1R26"
INTERNAL_QA_VARIANTS = {
    INTERNAL_QA_PRODUCT_ID: INTERNAL_QA_VARIANT_ID,
    INTERNAL_QA_ONE_PRODUCT_ID: INTERNAL_QA_ONE_VARIANT_ID,
}


def is_internal_qa_cart(canonical: Sequence[tuple[str, str, int]]) -> bool:
    """Only explicitly allowlisted standalone QA items use the existing QA pricing."""
    if len(canonical) != 1:
        return False
    product, variant, quantity = canonical[0]
    return (
        product in INTERNAL_QA_VARIANTS
        and INTERNAL_QA_VARIANTS[product] == variant
        and (product != INTERNAL_QA_ONE_PRODUCT_ID or quantity == 1)
    )



def expected_express_paise(product_id: object, variant_id: object) -> int:
    """Rate for a ProductsTable product/variant, never a buyer-supplied price.

    Stable SKU identity is validated against the product id so a newly introduced
    Vault or Contribute variant cannot silently inherit the Rs49 default.
    """
    product = str(product_id or "").strip().lower()
    variant = str(variant_id or "").strip()
    from . import paid_subscribe
    if paid_subscribe.identifies(product, variant):
        if product != paid_subscribe.PRODUCT_ID or variant != paid_subscribe.SKU:
            raise ValueError('SUBSCRIBE_VARIANT_POLICY_UNVERIFIED')
        return STANDARD_EXPRESS_PAISE
    if product == SHIPMENT_TRACK_PRODUCT_ID or variant == SHIPMENT_TRACK_VARIANT_ID:
        if product != SHIPMENT_TRACK_PRODUCT_ID or variant != SHIPMENT_TRACK_VARIANT_ID:
            raise ValueError("SHIPMENT_TRACK_VARIANT_POLICY_UNVERIFIED")
        return 0
    if product == SUBMIT_REQUEST_PRODUCT_ID or variant == SUBMIT_REQUEST_VARIANT_ID:
        if product != SUBMIT_REQUEST_PRODUCT_ID or variant != SUBMIT_REQUEST_VARIANT_ID:
            raise ValueError("SUBMIT_REQUEST_VARIANT_POLICY_UNVERIFIED")
        return SUBMIT_REQUEST_EXPRESS_PAISE
    if product == VAULT_PRODUCT_ID:
        if variant != VAULT_VARIANT_ID:
            raise ValueError("VAULT_VARIANT_POLICY_UNVERIFIED")
        return VAULT_EXPRESS_PAISE
    if product == CONTRIBUTE_PRODUCT_ID:
        if variant != CONTRIBUTE_VARIANT_ID:
            raise ValueError("CONTRIBUTE_VARIANT_POLICY_UNVERIFIED")
        return CONTRIBUTE_EXPRESS_PAISE
    if product in INTERNAL_QA_VARIANTS:
        if variant != INTERNAL_QA_VARIANTS[product]:
            raise ValueError("INTERNAL_QA_VARIANT_UNVERIFIED")
        return 0
    return STANDARD_EXPRESS_PAISE


def verified_registered_fee(raw: Any, expected: int) -> int:
    """Require backend ProductsTable registry and policy to agree exactly."""
    if isinstance(raw, Decimal):
        if not raw.is_finite() or raw != raw.to_integral_value():
            raise ValueError("EXPRESS_REGISTER_NON_INTEGER")
        raw = int(raw)
    if type(raw) is not int or raw != expected:
        raise ValueError("EXPRESS_REGISTER_MISSING_OR_MISMATCH")
    return raw


def frozen_customer_cart_express_paise(items: Sequence[Mapping[str, Any]]) -> int:
    """One per *checkout*, not quantity or line. Vault is kept separate.

    Each line was read from ProductsTable; no browser amount is accepted.
    Vault and Submit Request retain their original separate-checkout rules
    even when the uniform fee is identical for every paid item.
    """
    if not items:
        raise ValueError("EXPRESS_CART_EMPTY")
    fees = set()
    products = set()
    for item in items:
        if not isinstance(item, Mapping):
            raise ValueError("EXPRESS_INVALID_LINE")
        product = str(item.get("productId") or "").strip().lower()
        products.add(product)
        expected = expected_express_paise(product, item.get("variantId"))
        if str(item.get("productId") or "").strip().lower() == SHIPMENT_TRACK_PRODUCT_ID:
            raise ValueError("SHIPMENT_TRACK_FREE_NONPAYMENT_ONLY")
        if expected == 0 or str(item.get("productId") or "").strip().lower() == CONTRIBUTE_PRODUCT_ID:
            raise ValueError("EXPRESS_SEPARATE_CONTRIBUTE_OR_QA_REQUIRED")
        fees.add(verified_registered_fee(item.get("expressPaise"), expected))
    if len(fees) != 1 or (VAULT_PRODUCT_ID in products and len(products) != 1):
        raise ValueError("EXPRESS_MIXED_VAULT_CART_NOT_ALLOWED")
    if SUBMIT_REQUEST_PRODUCT_ID in products and (len(items) != 1 or items[0].get("quantity") != 1):
        raise ValueError("SUBMIT_REQUEST_SEPARATE_CHECKOUT_REQUIRED")
    from . import paid_subscribe
    if paid_subscribe.PRODUCT_ID in products and (len(items) != 1 or items[0].get('quantity') != 1):
        raise ValueError('SUBSCRIBE_SEPARATE_CHECKOUT_REQUIRED')
    return next(iter(fees))


def with_standard_express(base: Any) -> Any:
    """Freeze one ₹49 Express charge into a server-priced ordinary cart.

    The input quote already includes the correct existing catalog/discount policy.
    The shipping resolver is currently free; refuse a future nonzero shipment
    rather than quietly double-charge or replace a real delivery amount.
    Rebuild the immutable quote/snapshot so Razorpay, Meta and invoice readback
    all observe the SAME exact payable amount, not a UI-only surcharge.
    """
    from lambda_utils.ecommerce import checkout_pricing

    frozen = base.frozen_data
    if not isinstance(frozen, Mapping):
        raise checkout_pricing.PricingError("missing frozen cart")
    original_delivery = frozen.get("delivery")
    if (not isinstance(original_delivery, Mapping)
            or type(original_delivery.get("paise")) is not int
            or original_delivery["paise"] != 0):
        raise checkout_pricing.PricingError("unexpected existing delivery in Express quote")
    original_quote = base.quote
    if original_quote.currency != "INR":
        raise checkout_pricing.PricingError("Express requires INR")

    collection = (
        original_quote.collection_before_convenience_paise + STANDARD_EXPRESS_PAISE
    )
    priced = checkout_pricing.compute_quote(
        collection, currency=original_quote.currency,
        buyer_gstin=original_quote.buyer_gstin,
        intra_state=original_quote.convenience_gst_split.intra_state,
    )
    return checkout_pricing.build_snapshot(
        customer_id=base.customer_id,
        cart_id=base.cart_id,
        cart_revision=base.cart_revision,
        quote=priced,
        created_at=base.created_at,
        ttl_seconds=base.expires_at - base.created_at,
        site=frozen.get("site"),
        items=frozen.get("items"),
        address=frozen.get("address"),
        delivery={"paise": STANDARD_EXPRESS_PAISE, "optionId": "express"},
        pricing_metadata={
            "policy": STANDARD_EXPRESS_POLICY,
            "expressPaise": STANDARD_EXPRESS_PAISE,
        },
    )


__all__ = [
    "CONTRIBUTE_EXPRESS_PAISE", "VAULT_EXPRESS_PAISE", "STANDARD_EXPRESS_PAISE",
    "SUBMIT_REQUEST_EXPRESS_PAISE", "SUBMIT_REQUEST_PRODUCT_ID", "SUBMIT_REQUEST_VARIANT_ID",
    "VAULT_PRODUCT_ID", "VAULT_VARIANT_ID", "CONTRIBUTE_PRODUCT_ID",
    "CONTRIBUTE_VARIANT_ID", "STANDARD_EXPRESS_POLICY", "INTERNAL_QA_PRODUCT_ID",
    "INTERNAL_QA_VARIANT_ID", "INTERNAL_QA_ONE_PRODUCT_ID",
    "INTERNAL_QA_ONE_VARIANT_ID", "INTERNAL_QA_VARIANTS", "is_internal_qa_cart", "expected_express_paise",
    "verified_registered_fee", "frozen_customer_cart_express_paise",
    "with_standard_express",
]
