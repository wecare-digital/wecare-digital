#!/usr/bin/env python3
"""Read-only commerce and discovery catalogue reconciliation; never writes or charges.

Exit 0 means catalogue rows and publication flags reconcile, not that payment
cutover, live checkout acceptance or legal sign-off are complete. Exit 1 means
the observed register differs. This check intentionally excludes the two
hidden commerce QA rows from the customer register. Run with AWS credentials:
    python scripts/audit_catalogue_live_release.py
"""
import json
from pathlib import Path

import boto3
from boto3.dynamodb.types import TypeDeserializer

ROOT = Path(__file__).resolve().parents[1]
TABLE = "stack-wecare-digital-ProductsTable"
REGION = "us-east-1"
ACCOUNT = "775261844268"
# Owner decision 2026-12-18: these former drafts are live, purchasable paid products.
# Their rows must be active and website-enabled; Meta publication stays off.
FORMER_DRAFT_SLUGS = frozenset({
    "atmos-mattercount", "elsewhere-flight", "elsewhere-rail", "elsewhere-cruise",
    "niji-setu-parichay", "niji-setu-khata", "udyam-bids", "get-kosh",
})
TARGETS = ("wecare-checkout", "wecare-commerce", "wecare-invoice-engine", "wecare-native-catalog-admin")

def load(path):
    return json.loads((ROOT / path).read_text())

def reconcile(menu, registered, drafts, rows, discovery=()):
    by_id = {row["id"]: row for row in rows}
    issues = []
    report = []
    for item in registered:
        slug = item["slug"]
        row = by_id.get(item["productId"], {})
        variants = row.get("variants", [])
        v = variants[0] if len(variants) == 1 else {}
        errors = []
        if row.get("slug") != slug or v.get("sku") != item["variantId"]:
            errors.append("identity/variant mismatch")
        if v.get("priceMinor") != item["basePricePaise"]:
            errors.append("catalogue price mismatch")
        if row.get("priceMinor") != item["basePricePaise"]:
            errors.append("parent catalogue price mismatch")
        if v.get("expressPaise") != item["expressPaise"]:
            errors.append("Express mismatch")
        if row.get("status") != "active" and slug != "niji-setu":
            errors.append("registered status mismatch")
        if slug in FORMER_DRAFT_SLUGS and (row.get("websiteEnabled") is not True or row.get("metaEnabled") is not False):
            errors.append("former draft must be purchasable on the website and unpublished on Meta")
        if slug == "niji-setu" and (row.get("websiteEnabled") is not False or row.get("metaEnabled") is not False):
            errors.append("retired identity is published")
        if slug == "subscribe" and (row.get("websiteEnabled") is not False or row.get("metaEnabled") is not False):
            errors.append("Subscribe must remain order-only")
        if slug == "shipments-track" and (row.get("websiteEnabled") is not False or row.get("metaEnabled") is not False):
            errors.append("free tracking must not be a published paid SKU")
        report.append({"slug": slug, "expectedExpressPaise": item["expressPaise"],
                       "actualExpressPaise": v.get("expressPaise"), "issues": errors})
        issues.extend(f"{slug}: {error}" for error in errors)
    for item in drafts:
        slug = item["slug"]
        row = by_id.get(item["productId"], {})
        variants = row.get("variants", [])
        v = variants[0] if len(variants) == 1 else {}
        errors = []
        if (row.get("slug") != slug or row.get("canonicalPath") != item["canonicalPath"]
                or v.get("sku") != item["sku"]):
            errors.append("draft identity/variant mismatch")
        if row.get("priceMinor") != item["basePricePaise"] or v.get("priceMinor") != item["basePricePaise"] or v.get("expressPaise") != 4900:
            errors.append("draft price mismatch")
        if row.get("status") != "draft" or row.get("websiteEnabled") is not False or row.get("metaEnabled") is not False:
            errors.append("draft publication mismatch")
        report.append({"slug": slug, "expectedExpressPaise": 4900,
                       "actualExpressPaise": v.get("expressPaise"), "issues": errors})
        issues.extend(f"{slug}: {error}" for error in errors)
    discovery_ids = set()
    for item in discovery:
        page = item["pageId"]
        slug = "bharat-search-" + page
        pid = "native:" + slug
        row = by_id.get(pid, {})
        variants = row.get("variants", [])
        v = variants[0] if len(variants) == 1 else {}
        errors = []
        if pid in discovery_ids:
            errors.append("duplicate discovery identity")
        discovery_ids.add(pid)
        if (row.get("slug") != slug or row.get("canonicalPath") != "/bharat-search/" + page + "/"
                or v.get("sku") != item["sku"]):
            errors.append("discovery identity/variant mismatch")
        if row.get("priceMinor") != item["priceMinor"] or v.get("priceMinor") != item["priceMinor"] or v.get("expressPaise") != 4900:
            errors.append("paid item price metadata mismatch")
        if row.get("status") != "active" or row.get("websiteEnabled") is not True or row.get("metaEnabled") is not False:
            errors.append("discovery commerce publication mismatch")
        report.append({"slug": slug, "status": "discovery paid item", "issues": errors})
        issues.extend(f"{slug}: {error}" for error in errors)
    expected_ids = {item["productId"] for item in [*registered, *drafts]} | discovery_ids
    guides = load("src/content/visaProducts.json")
    if len(guides) != 250 or len({g["sku"] for g in guides}) != 250:
        issues.append("Visa manifest count or SKU conflict")
    for g in guides:
        expected_ids.add(g["productId"])
        row = by_id.get(g["productId"], {})
        variants = row.get("variants", [])
        v = variants[0] if len(variants) == 1 else {}
        if (row.get("slug") != g["slug"] or row.get("canonicalPath") != g["path"]
                or row.get("status") != "active" or row.get("websiteEnabled") is not True
                or row.get("metaEnabled") is not False or row.get("currency") != "INR"
                or v.get("sku") != g["sku"] or v.get("id") != g["sku"]
                or row.get("priceMinor") != 89900 or v.get("priceMinor") != 89900
                or v.get("expressPaise") != 4900):
            issues.append(g["slug"] + ": visa identity, availability or price mismatch")
    qa_ids = {"native:commerce-test-1", "native:commerce-test-2"}
    for row in rows:
        if row["id"] in qa_ids:
            if row.get("websiteEnabled") is not False or row.get("metaEnabled") is not False:
                issues.append(f'{row["id"]}: QA identity is published')
        elif row["id"] not in expected_ids:
            issues.append(f'{row.get("slug", row["id"])}: unregistered catalogue row')
    registered_slugs = {item["slug"] for item in registered}
    draft_slugs = {item["slug"] for item in drafts}
    nonpayment = [item for item in menu if item["slug"] not in registered_slugs | draft_slugs]
    if len(menu) != 41 or len(registered) != 38 or len(drafts) != 0 or len(nonpayment) != 3:
        issues.append("approved menu/register/draft counts differ")
    if any(item["status"] != "free" or item["totalPayablePaise"] != 0 for item in nonpayment):
        issues.append("unregistered menu action is not free")
    return {"visaGuides": len(guides), "menuEntries": len(menu), "registeredRows": len(registered),
            "draftRows": len(drafts), "freeMenuOnlyActions": len(nonpayment),
            "discoveryRows": len(discovery_ids), "totalMenuEntries": len(menu) + len(discovery_ids),
            "observedTableRows": len(rows), "rows": report, "issues": issues,
            "catalogueReconciled": not issues}

def main():
    session = boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"] != ACCOUNT:
        raise SystemExit("Wrong AWS account")
    ddb = session.client("dynamodb")
    decode = TypeDeserializer()
    scan = {"TableName": TABLE, "ConsistentRead": True}
    rows = []
    while True:
        page = ddb.scan(**scan)
        rows.extend({key: decode.deserialize(value) for key, value in item.items()}
                    for item in page.get("Items", []))
        if not page.get("LastEvaluatedKey"):
            break
        scan["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    result = reconcile(load("src/content/cataloguePricing20261207.json"),
                       load("scripts/shop_express_register_20261207.json")["items"],
                       load("scripts/catalogue_drafts_20261207.json")["products"], rows,
                       load("src/content/bharatSearchCatalogue.json"))
    lam = session.client("lambda")
    aliases = {}
    for name in TARGETS:
        live = lam.get_function_configuration(FunctionName=name, Qualifier="live")
        aliases[name] = {key: live.get(key) for key in ("Version", "CodeSha256", "State")}
    result["observedAliases"] = aliases
    result["checkoutCommerceHashMatch"] = aliases[TARGETS[0]]["CodeSha256"] == aliases[TARGETS[1]]["CodeSha256"]
    # Observed hashes are evidence, never independently reviewed release hashes.
    result["paymentCutoverVerified"] = False
    print(json.dumps(result, indent=2, default=str))
    return 0 if result["catalogueReconciled"] and result["checkoutCommerceHashMatch"] and all(a["State"] == "Active" for a in aliases.values()) else 1

if __name__ == "__main__":
    raise SystemExit(main())
