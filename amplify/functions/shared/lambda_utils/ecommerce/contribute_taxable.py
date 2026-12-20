"""Contribute uses the same base-plus-charges policy as other paid products."""
from __future__ import annotations

from lambda_utils.ecommerce import unified_pricing, express_policy

ITEM_BASE_PAISE = 30000
EXPRESS_PAISE = express_policy.CONTRIBUTE_EXPRESS_PAISE
SUPPLY_GST_BPS = unified_pricing.SUPPLY_GST_BPS
POLICY = "contribute-base-plus-charges-v2"
TOTAL_PAYABLE_PAISE = 41307


def breakdown(catalog_price_paise: int) -> dict:
    """Validate the live SKU and reconcile the amount approved for staff requests."""
    if type(catalog_price_paise) is not int or catalog_price_paise != ITEM_BASE_PAISE:
        raise ValueError("Contribute requires a 30000 paise base")
    terms = unified_pricing.price_components(catalog_price_paise, express_paise=EXPRESS_PAISE)
    if terms["totalPayablePaise"] != TOTAL_PAYABLE_PAISE:
        raise ValueError("Contribute checkout terms changed, review before sending")
    return dict(terms, catalogBasePaise=catalog_price_paise)
