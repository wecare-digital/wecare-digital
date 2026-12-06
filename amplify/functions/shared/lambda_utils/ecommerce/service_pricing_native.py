"""AWS-native service-page pricing for `GET /ecommerce/service-prices`.

The AWS-native catalog IS the price authority, so this reads each service variant's
`priceMinor` directly from `ProductsTable` — no cart and no third-party call. The
checkout handler serves its result as:

    {"currency": "INR", "prices": {slug: {"available": True, "paise": int}
                                         | {"available": False}}}

Guarantees:
  - integer paise only (never float), via `positive_paise`,
  - FAIL CLOSED PER SLUG: a slug whose price cannot be resolved is
    `{"available": False}` with NO `paise` key — never a zero, stale, or fallback,
  - one slug failing leaves the others priced.

The lookup is injected (`product_reader`) so this is unit-testable offline and the
module reads no secret and holds no boto3 client.
"""
from __future__ import annotations

import json
import logging
from typing import Any, Callable, Dict, Mapping, Optional

from lambda_utils import template_media, whatsapp_templates
from lambda_utils.ecommerce import blog_contribution, contribute_taxable, express_policy, service_requests, unified_pricing
from lambda_utils.ecommerce.money import positive_paise

logger = logging.getLogger(__name__)

SERVICE_CURRENCY = service_requests.SERVICE_CURRENCY
# A separate catalog product, NOT a sixth request-service kind. Viewing an
# owned order's shipment tracking remains distinct from buying this SKU.
SHIPMENT_TRACK_SKU = "SHT8M5P3"

#: A reader taking a service variant id and returning its ProductsTable price row, e.g.
#: {"priceMinor": 9900, "currency": "INR", "status": "active"} — or None if absent.
ProductReader = Callable[[str], Optional[Mapping[str, Any]]]


def _variant_paise(row: Optional[Mapping[str, Any]]) -> int:
    """The variant's price as positive integer paise, or raise. A missing,
    inactive, non-positive or non-INR price is a refusal, not a zero."""
    if not isinstance(row, Mapping):
        raise ValueError("service variant not found in catalog")
    if str(row.get("status") or "active") != "active":
        raise ValueError("service variant is not active")
    if str(row.get("currency") or SERVICE_CURRENCY) != SERVICE_CURRENCY:
        raise ValueError("service variant is not priced in INR")
    value = row.get("priceMinor")
    from decimal import Decimal
    if isinstance(value, Decimal):
        # DynamoDB numbers arrive as Decimal; never truncate fractional paise
        # (e.g. Decimal("8497.9") -> 8497 would silently undercharge).
        if not value.is_finite() or value != value.to_integral_value():
            raise ValueError("service variant priceMinor must be integer paise")
        value = int(value)
    return positive_paise(value)


def _request_express(kind: str) -> int:
    if kind == service_requests.SUBMIT_REQUEST:
        return express_policy.SUBMIT_REQUEST_EXPRESS_PAISE
    if kind == service_requests.VAULT:
        return express_policy.VAULT_EXPRESS_PAISE
    return express_policy.STANDARD_EXPRESS_PAISE


def _collect_breakdown(kind: str, item_subtotal_paise: int) -> Optional[Dict[str, int]]:
    """Public preview from the SAME unified checkout calculator, for all five services.

    ProductsTable remains the base-price authority; no price is hard-coded.
    Contribute has its own exact Rs300 gross contract and is not a request service.
    """
    if kind not in service_requests.SERVICE_KIND_BY_VARIANT.values():
        return None
    express = _request_express(kind)
    return unified_pricing.price_components(item_subtotal_paise, express_paise=express)



def _contribution_breakdown(catalog_gross_paise: int) -> Dict[str, int]:
    """Exact 30000-paise Contribute quote under its own taxable policy.

    This preserves Contribute's separate Rs15 Express and exact gross target
    rather than applying the Rs45 customer-service policy. Product catalog stores the gross 30000 paise while the mandatory
    native payment lines transparently reconcile back to that same total.
    A missing/drifting price fails closed instead of silently repricing.
    """
    return contribute_taxable.breakdown(catalog_gross_paise)


def _payment_templates(kind: str) -> Optional[Dict[str, Any]]:
    """Read-only preview of the approved, shared native payment template.

    All FIVE single-order service payments share their Meta PAY/ORDER_STATUS
    template, the same approved image header and item thumbnail, and one
    receipt template. After that the service-specific paid Flow/secure-download
    action is DIFFERENT. This merely describes the registered names; actual
    sends remain governed by the stored paid intent and outbound sender.
    """
    deliveries = {
        service_requests.SUBMIT_REQUEST: whatsapp_templates.SUBMIT_REQUEST_FLOW,
        service_requests.REQUEST_AMENDMENT: whatsapp_templates.REQUEST_AMENDMENT_FLOW,
        service_requests.DROP_DOCS: whatsapp_templates.DROP_DOCS_FLOW,
        service_requests.VAULT: whatsapp_templates.DOWNLOAD,
        service_requests.REQUEST_PICKUP: whatsapp_templates.REQUEST_PICKUP_FLOW,
    }
    delivery = deliveries.get(kind)
    # Contribute uses the same native payment and receipt templates, but has
    # no service-fulfilment/delivery Flow of its own.
    if delivery is None and kind != "contribute":
        return None
    delivery_name = delivery.name if delivery is not None else ""
    # Lookups from the SAME approved-name registry the payment sender and
    # invoice engine use. These ids are display/audit metadata, NOT Meta
    # approval status, customer-supplied pay parameters or new send choices.
    # The live sender still checks provider approval before any money-path
    # WhatsApp send. Exposing IDs here makes the read-only Vault workspace
    # display the real backend mapping, not duplicate editable browser strings.
    ids = whatsapp_templates.APPROVED_TEMPLATE_IDS
    template_ids = {
        "nativePay": ids.get(whatsapp_templates.PAY.name, ""),
        "orderStatus": ids.get(whatsapp_templates.ORDER_STATUS.name, ""),
        "receipt": ids.get(whatsapp_templates.INVOICE.name, ""),
        "delivery": ids.get(delivery_name, "") if delivery_name else "",
    }
    return {
        "nativePay": whatsapp_templates.PAY.name,
        "orderStatus": whatsapp_templates.ORDER_STATUS.name,
        "orderStatusStates": ["processing", "completed"],
        "delivery": delivery_name,
        "receipt": whatsapp_templates.INVOICE.name,
        "templateIds": template_ids,
        "headerImage": template_media.PAYMENT_TEMPLATE_HEADER,
        "itemThumbnail": template_media.DEFAULT_ORDER_ITEM_THUMBNAIL,
    }

def resolve_shop_rows(rows) -> Dict[str, Any]:
    """Live public prices for approved website listings, never internal or disabled items."""
    result: Dict[str, Any] = {}
    duplicates = set()
    for product in rows:
        if (not isinstance(product, Mapping) or product.get("status") != "active"
                or product.get("websiteEnabled") is not True or product.get("currency") != "INR"
                or str(product.get("id") or "").startswith("native:commerce-test-")):
            continue
        slug = product.get("slug")
        variants = product.get("variants")
        if (not isinstance(slug, str) or not slug or not isinstance(variants, list)
                or len(variants) != 1 or not isinstance(variants[0], Mapping)):
            continue
        if slug in result:
            duplicates.add(slug)
            continue
        variant = variants[0]
        sku = str(variant.get("sku") or variant.get("id") or "")
        try:
            price = _variant_paise({"status": product["status"], "currency": product["currency"],
                                    "priceMinor": variant.get("priceMinor")})
            express = express_policy.expected_express_paise(product.get("id"), sku)
            express_policy.verified_registered_fee(variant.get("expressPaise"), express)
            if express == 0 or not sku:
                continue
            breakdown = (contribute_taxable.breakdown(price) if product.get("id") == express_policy.CONTRIBUTE_PRODUCT_ID
                         else unified_pricing.price_components(price, express_paise=express))
            result[slug] = {"available": True, "paise": price, "sku": sku, "breakdown": breakdown}
        except Exception:
            result[slug] = {"available": False}
    for slug in duplicates:
        result[slug] = {"available": False}
    return result

def resolve_all(product_reader: ProductReader) -> Dict[str, Any]:
    """Every public service slug's native price. No warm-sandbox cache here: a
    DynamoDB point read per slug is cheap and avoids serving a stale price across a
    price edit."""
    prices: Dict[str, Dict[str, Any]] = {}
    for slug, kind in service_requests.SERVICE_KIND_BY_SLUG.items():
        variant = service_requests.SERVICE_VARIANT_BY_KIND.get(kind, "")
        try:
            stored = product_reader(variant)
            paise = _variant_paise(stored)
            expected = _request_express(kind)
            express_policy.verified_registered_fee(
                stored.get("expressPaise") if isinstance(stored, Mapping) else None, expected)
            row: Dict[str, Any] = {"available": True, "paise": paise}
            breakdown = _collect_breakdown(kind, paise)
            if breakdown is not None:
                row["breakdown"] = breakdown
            templates = _payment_templates(kind)
            if templates is not None:
                row["templates"] = templates
            prices[slug] = row
        except Exception as error:  # noqa: BLE001 - one slug must not blank the others
            logger.warning(json.dumps({"event": "service_price_unavailable_native",
                                       "slug": slug, "error": type(error).__name__}))
            prices[slug] = {"available": False}
    # Shipment Track is a free, authenticated order action, never a payable cart.
    try:
        stored = product_reader(SHIPMENT_TRACK_SKU)
        if (not isinstance(stored, Mapping)
                or stored.get("status") != "active"
                or stored.get("currency") != "INR"):
            raise ValueError("free tracking SKU not available")
        express_policy.verified_registered_fee(stored.get("priceMinor"), 0)
        express_policy.verified_registered_fee(stored.get("expressPaise"), 0)
        prices["shipments-track"] = {
            "available": True, "paise": 0, "free": True,
            "breakdown": {
                "itemSubtotalPaise": 0, "supplyGstPaise": 0, "supplyGstBps": 1800,
                "delightPaise": 0, "expressPaise": 0,
                "collectionBeforeConveniencePaise": 0, "convenienceFeePaise": 0,
                "convenienceGstPaise": 0, "convenienceGstBps": 1800,
                "totalPayablePaise": 0,
            },
        }
    except Exception as error:  # noqa: BLE001 - one product must not blank other prices
        logger.warning(json.dumps({"event": "shipment_track_price_unavailable_native",
                                   "error": type(error).__name__}))
        prices["shipments-track"] = {"available": False}

    # Contribute is not a request service, but Workspace needs the same anonymous,
    # server-authoritative price read. Keep it as a separate row rather than adding it to
    # SERVICE_KIND_BY_SLUG, because it has no service fulfilment / Meta Flow contract.
    contribution_variants = sorted(blog_contribution.CONTRIBUTION_VARIANT_IDS)
    # This code path may be published only after Finance/tax approval; every
    # actual quote still requires one current 30000-paise authoritative variant.
    if len(contribution_variants) == 1:
        variant = contribution_variants[0]
        try:
            stored = product_reader(variant)
            paise = _variant_paise(stored)
            express_policy.verified_registered_fee(
                stored.get("expressPaise") if isinstance(stored, Mapping) else None,
                express_policy.CONTRIBUTE_EXPRESS_PAISE)
            prices["contribute"] = {
                "available": True,
                "paise": paise,
                "breakdown": _contribution_breakdown(paise),
                "templates": _payment_templates("contribute"),
            }
        except Exception as error:  # noqa: BLE001 - fail closed like service rows
            logger.warning(json.dumps({"event": "contribution_price_unavailable_native",
                                       "error": type(error).__name__}))
            prices["contribute"] = {"available": False}
    else:
        prices["contribute"] = {"available": False}

    return {"currency": SERVICE_CURRENCY, "prices": prices}


__all__ = ["SERVICE_CURRENCY", "SHIPMENT_TRACK_SKU", "_collect_breakdown", "_contribution_breakdown", "_payment_templates", "resolve_all"]
