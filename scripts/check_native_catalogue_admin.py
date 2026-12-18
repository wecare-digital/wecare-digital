#!/usr/bin/env python3
"""Provider-free native catalogue write and price validation. No AWS writes or payment calls."""
import ast
import json
import re
import secrets
import string
import sys
from decimal import Decimal
from pathlib import Path
from typing import Any, Mapping
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "amplify/functions/shared"))
from lambda_utils.ecommerce import express_policy, unified_pricing, contribute_taxable
source = ROOT / "amplify/functions/ecommerce/native-catalog-admin/handler.py"
tree = ast.parse(source.read_text())
wanted = {"_text","_minor","_used_codes","_validate_variant","_exact_paise","_catalogue_check","_validate_catalogue_change"}
assign = {"SLUG","SKU","DISPLAY_SKU","SKU_ALPHABET","ORDER_ONLY_SLUGS","RETIRED_SLUGS"}
nodes = [n for n in tree.body if (isinstance(n, ast.FunctionDef) and n.name in wanted) or
         (isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id in assign for t in n.targets))]
exec(compile(ast.Module(body=nodes,type_ignores=[]),str(source),"exec"),globals())
taken={"p1234567"}
v=_validate_variant({"priceMinor":89900,"label":"Standard"},taken)
assert DISPLAY_SKU.fullmatch(v["sku"]) and v["sku"].casefold() in taken and v["expressPaise"]==4900
for bad in ("P1234567","Z1234567","invalid","legacy-uuid"):
    try:_validate_variant({"sku":bad,"priceMinor":100},taken)
    except ValueError:pass
    else:raise AssertionError("invalid new SKU accepted: "+bad)
plan=json.loads((ROOT/"scripts/catalogue_display_sku_migration.json").read_text())
aliases={x["canonicalSku"]:x["displaySku"] for x in plan}
manifest=json.loads((ROOT/"scripts/shop_express_register_20261207.json").read_text())["items"]
rows=[]
for x in manifest:
    variant={"sku":x["variantId"],"priceMinor":x["basePricePaise"],"expressPaise":x["expressPaise"]}
    if x["variantId"] in aliases:variant["displaySku"]=aliases[x["variantId"]]
    rows.append({"id":x["productId"],"slug":x["slug"],"title":x["slug"],"status":"active","currency":"INR",
                 "websiteEnabled":x["slug"] not in ORDER_ONLY_SLUGS|RETIRED_SLUGS,
                 "metaEnabled":False,"canonicalPath":"/orders/" if x["slug"] in ORDER_ONLY_SLUGS else "/shop/"+x["slug"]+"/",
                 "variants":[variant]})
report=_catalogue_check(rows)
assert report["ok"], report["issues"]
assert report["productCount"]==report["variantCount"]==len(report["priceCards"])==30
cards={c["slug"]:c for c in report["priceCards"]}
assert cards["elsewhere-trip"]["totalPayablePaise"]==113710
assert cards["contribute"]["totalPayablePaise"]==30000
assert cards["subscribe"]["totalPayablePaise"]==8067
assert cards["subscribe"]["availability"]=="guarded"
sub=next(r for r in rows if r["slug"]=="subscribe")
for flag in ("websiteEnabled","metaEnabled"):
    assert not _catalogue_check([dict(sub,**{flag:True})])["ok"]
assert cards["shipments-track"]["totalPayablePaise"]==0
assert cards["vault"]["totalPayablePaise"]==10968
assert cards["niji-setu"]["availability"]=="retired"
approved=ast.parse((ROOT/"scripts/check_shop_unified_pricing.py").read_text())
pairs=ast.literal_eval(next(n.value for n in approved.body if isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id=="APPROVED_PAIRS" for t in n.targets)))
parts=("itemSubtotalPaise","supplyGstPaise","delightPaise","expressPaise","convenienceFeePaise","convenienceGstPaise","totalPayablePaise")
assert sorted(tuple(c[k] for k in parts) for c in report["priceCards"])==sorted(tuple(p[1:]) for p in pairs)
for change in (
    {**rows[0],"id":"native:duplicate","slug":"duplicate"},
    {**rows[0],"variants":[{**rows[0]["variants"][0],"expressPaise":1}]},
    {**rows[0],"status":"archived"},
):
    try:_validate_catalogue_change(rows,change)
    except ValueError:pass
    else:raise AssertionError("invalid catalogue change accepted")
archive={**rows[0],"status":"archived","websiteEnabled":False,"metaEnabled":False}
_validate_catalogue_change(rows,archive)
assert 'updates["websiteEnabled"] = False' in source.read_text()
assert 'updates["metaEnabled"] = False' in source.read_text()
print("PASS: automatic SKU assignment, reserved reference namespace, global collision check, archive withdrawal and all 30 owner-approved price cards")

draft_plan=json.loads((ROOT/"scripts/catalogue_drafts_20261207.json").read_text())["products"]
draft_rows=[{"id":d["productId"],"slug":d["slug"],"title":d["title"],"status":"draft","currency":"INR","websiteEnabled":False,"metaEnabled":False,"canonicalPath":d["canonicalPath"],"variants":[{"sku":d["sku"],"priceMinor":d["basePricePaise"],"expressPaise":4900}]} for d in draft_plan]
draft_report=_catalogue_check(rows+draft_rows)
assert draft_report["ok"],draft_report["issues"]
assert len(draft_report["priceCards"])==38
assert sum(c["availability"]=="draft" for c in draft_report["priceCards"])==8
assert next(c for c in draft_report["priceCards"] if c["slug"]=="elsewhere-flight")["totalPayablePaise"]==113710

# Public information stays free; registered commercial drafts now have a staff-only price preview.
discovery=json.loads((ROOT/"src/content/bharatSearchCatalogue.json").read_text())
assert len(discovery)==8
discovery_rows=[{"id":"native:bharat-search-"+d["pageId"],"slug":"bharat-search-"+d["pageId"],"title":d["pageId"],"status":"draft","currency":"INR","priceMinor":d["priceMinor"],"websiteEnabled":False,"metaEnabled":False,"canonicalPath":"/bharat-search/"+d["pageId"]+"/","variants":[{"sku":d["sku"],"priceMinor":d["priceMinor"],"expressPaise":4900}]} for d in discovery]
with_discovery=_catalogue_check(rows+draft_rows+discovery_rows)
assert with_discovery["ok"],with_discovery["issues"]
assert with_discovery["productCount"]==46 and with_discovery["variantCount"]==46
discovery_cards=[c for c in with_discovery["priceCards"] if c["slug"].startswith("bharat-search-")]
assert len(discovery_cards)==8
assert all(c["availability"]=="draft" and c["catalogPricePaise"]==4900 for c in discovery_cards)
assert [c for c in with_discovery["priceCards"] if not c["slug"].startswith("bharat-search-")]==draft_report["priceCards"]
