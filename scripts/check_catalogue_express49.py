#!/usr/bin/env python3
"""Provider-free owner-approved pricing and draft-publication checks."""
import json
import sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/"amplify/functions/shared"))
from lambda_utils.ecommerce import unified_pricing, contribute_taxable, express_policy
def load(path):return json.loads((ROOT/path).read_text())
rows=load("src/content/cataloguePricing20261207.json")
drafts=load("scripts/catalogue_drafts_20261207.json")["products"]
registry=load("scripts/shop_express_register_20261207.json")["items"]
presets=load("src/content/invoicePresets.json")
assert len(rows)==41 and len({r["sku"] for r in rows})==41
assert rows[-1]["slug"]=="contribute"
slugs=[r["slug"] for r in rows]
assert slugs.index("elsewhere-flight")==slugs.index("elsewhere-trip")+1
assert len(drafts)==8 and all(d["status"]=="draft" and d["websiteEnabled"] is False and d["metaEnabled"] is False for d in drafts)
assert len(registry)==30 and all(r["expressPaise"]==express_policy.expected_express_paise(r["productId"],r["variantId"]) for r in registry)
parts=("supplyGstPaise","delightPaise","expressPaise","convenienceFeePaise","convenienceGstPaise","totalPayablePaise")
for r in rows:
    if r["status"]=="free":
        assert r["basePaise"]==0 and all(r[k]==0 for k in parts)
        continue
    assert r["expressPaise"]==4900
    quote=contribute_taxable.breakdown(30000) if r["slug"]=="contribute" else unified_pricing.price_components(r["basePaise"])
    assert r["basePaise"]==quote["itemSubtotalPaise"] and all(r[k]==quote[k] for k in parts),r
    if r["fixedPresetId"]:
        p=next(p for p in presets if p["id"]==r["fixedPresetId"])
        assert all(p[k]==r[k] for k in (*parts,"basePaise"))
for d in drafts:
    r=next(r for r in rows if r["slug"]==d["slug"])
    assert r["status"]=="draft" and r["fixedPresetId"] is None and r["sku"]==d["sku"] and r["basePaise"]==d["basePricePaise"]
print("PASS: all 41 catalogue entries reconcile, eight drafts remain unpublished, ₹49 Express and ₹300 Contribute")

from lambda_utils.ecommerce import paid_subscribe as sub
assert unified_pricing.price_components(sub.PRICE_PAISE)["totalPayablePaise"] == sub.TOTAL_PAISE
line={"catalogReference":{"catalogItemId":sub.PRODUCT_ID,"options":{"variantId":sub.SKU}},"quantity":1}
assert sub.selected([line]) and sub.valid_selection([line])
assert not sub.valid_selection([dict(line,quantity=True)]) and not sub.valid_selection([line,line])
row={"id":sub.PRODUCT_ID,"slug":"subscribe","status":"active","currency":"INR","websiteEnabled":False,"metaEnabled":False,"priceMinor":2500,"variants":[{"sku":sub.SKU,"priceMinor":2500,"expressPaise":4900}]}
assert sub.valid_catalog(row) and not sub.valid_catalog(dict(row,websiteEnabled=True)) and not sub.valid_catalog(dict(row,priceMinor=1))
attempt={"subscriptionVersion":sub.VERSION,"customerId":"synthetic","contactId":"synthetic-contact","amountPaise":8067,"currency":"INR","linkedOrderId":"synthetic-order","linkedOrderNumber":"WD-ORD-TEST2345"}
snapshot={"customer":"synthetic","items":[{"productId":sub.PRODUCT_ID,"variantId":sub.SKU,"quantity":1,"unitPricePaise":2500}],"pricingMetadata":{"subscriptionVersion":sub.VERSION,"linkedOrderId":"synthetic-order","linkedOrderNumber":"WD-ORD-TEST2345"}}
assert sub.valid_capture(attempt,snapshot,8067) and not sub.valid_capture(attempt,snapshot,8066)
assert not sub.valid_capture(dict(attempt,linkedOrderId="foreign"),snapshot,8067)
assert not sub.valid_capture(dict(attempt,customerId="foreign"),snapshot,8067)
