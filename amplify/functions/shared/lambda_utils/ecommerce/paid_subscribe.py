"""One-time paid website Subscribe: existing verified checkout, distinct catalogue SKU."""
from decimal import Decimal

PRODUCT_ID = "native:subscribe"
SKU = "SUB7Q4M2"
VERSION = "subscribe-v1"
PRICE_PAISE = 2500
TOTAL_PAISE = 8067


def _whole(value):
    return (type(value) is int or isinstance(value, Decimal)
            and value.is_finite() and value == value.to_integral_value())


def identifies(product, variant):
    return str(product or "").strip().lower() == PRODUCT_ID or str(variant or "").strip().upper() == SKU


def selected(lines):
    if not isinstance(lines, list):
        return False
    for line in lines:
        if not isinstance(line, dict):
            continue
        ref = line.get("catalogReference")
        ref = ref if isinstance(ref, dict) else {}
        options = ref.get("options")
        options = options if isinstance(options, dict) else {}
        if identifies(ref.get("catalogItemId") or line.get("productId"),
                      options.get("variantId") or line.get("variantId")):
            return True
    return False


def valid_selection(lines):
    return lines == [{"catalogReference": {"catalogItemId": PRODUCT_ID, "options": {"variantId": SKU}}, "quantity": 1}] and type(lines[0]["quantity"]) is int


def valid_catalog(row):
    if (not isinstance(row, dict) or row.get("id") != PRODUCT_ID or row.get("slug") != "subscribe"
            or row.get("status") != "active" or row.get("currency") != "INR"
            or row.get("websiteEnabled") is not False or row.get("metaEnabled") is not False
            or not _whole(row.get("priceMinor")) or row["priceMinor"] != PRICE_PAISE):
        return False
    variants = row.get("variants")
    if not isinstance(variants, list) or len(variants) != 1 or not isinstance(variants[0], dict):
        return False
    v = variants[0]
    return (v.get("sku") == SKU and _whole(v.get("priceMinor")) and v["priceMinor"] == PRICE_PAISE
            and _whole(v.get("expressPaise")) and v["expressPaise"] == 4900)


def valid_capture(attempt, snapshot, captured):
    if not isinstance(snapshot, dict) or attempt.get("subscriptionVersion") != VERSION:
        return False
    if (not _whole(captured) or captured != TOTAL_PAISE or not _whole(attempt.get("amountPaise"))
            or attempt["amountPaise"] != captured or attempt.get("currency") != "INR"
            or not attempt.get("customerId") or not attempt.get("contactId")
            or snapshot.get("customer") != attempt.get("customerId")):
        return False
    meta = snapshot.get("pricingMetadata")
    items = snapshot.get("items")
    if (not isinstance(meta, dict) or meta.get("subscriptionVersion") != VERSION
            or not isinstance(items, list) or len(items) != 1 or not isinstance(items[0], dict)):
        return False
    line = items[0]
    if (line.get("productId") != PRODUCT_ID or line.get("variantId") != SKU
            or not _whole(line.get("quantity")) or line["quantity"] != 1
            or not _whole(line.get("unitPricePaise")) or line["unitPricePaise"] != PRICE_PAISE):
        return False
    if bool(attempt.get("linkedOrderId")) != bool(attempt.get("linkedOrderNumber")):
        return False
    return all(meta.get(key) == attempt.get(key) for key in ("linkedOrderId", "linkedOrderNumber"))
