#!/usr/bin/env python3
"""Conditional, atomic ProductsTable Express cutover. Dry-run by default.

Requires a coordinated payment release. Never run against the old live code:
it rejects new fees. Apply requires the exact reviewed new checkout, commerce,
invoice-engine and native-admin live Lambda code hashes. Do not substitute
the old alias hashes. Existing orders, captured payments and issued invoices
are untouched. Draft products are never enabled for publication here.
"""
import argparse
import base64
import json
from datetime import datetime,timezone
from pathlib import Path
import boto3
from boto3.dynamodb.types import TypeSerializer,TypeDeserializer
ROOT=Path(__file__).resolve().parents[1]
TABLE="stack-wecare-digital-ProductsTable"
ACCOUNT="775261844268"
REGION="us-east-1"
TARGETS=("wecare-checkout","wecare-commerce","wecare-invoice-engine","wecare-native-catalog-admin")
def load(name):return json.loads((ROOT/"scripts"/name).read_text())
def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply",action="store_true")
    parser.add_argument("--release-hashes",type=Path,help="Reviewed release JSON: {functionName: base64 CodeSha256}")
    args=parser.parse_args()
    session=boto3.Session(region_name=REGION)
    if session.client("sts").get_caller_identity()["Account"]!=ACCOUNT:raise SystemExit("Wrong AWS account")
    ddb=session.client("dynamodb")
    ser=TypeSerializer();de=TypeDeserializer()
    def encode(row):return {k:ser.serialize(v) for k,v in row.items()}
    rows=[]
    scan={"TableName":TABLE,"ConsistentRead":True}
    while True:
        page=ddb.scan(**scan)
        rows.extend({k:de.deserialize(v) for k,v in item.items()} for item in page.get("Items",[]))
        if not page.get("LastEvaluatedKey"):break
        scan["ExclusiveStartKey"]=page["LastEvaluatedKey"]
    by_id={r["id"]:r for r in rows}
    old={x["productId"]:x for x in load("shop_express_register_20261102.json")["items"]}
    new=load("shop_express_register_20261207.json")["items"]
    draft_plan=load("catalogue_drafts_20261207.json")["products"]
    now=datetime.now(timezone.utc).isoformat()
    writes=[]
    for item in new:
        if item["productId"] not in old:continue  # registered after the 2026-12-07 cutover (former drafts); never rewritten here
        row=by_id[item["productId"]]
        before=old[item["productId"]]
        variants=row["variants"]
        if row["slug"]!=item["slug"] or len(variants)!=1:raise SystemExit("Product identity drift: "+item["slug"])
        v=variants[0]
        if v["sku"]!=item["variantId"] or v["priceMinor"]!=item["basePricePaise"]:raise SystemExit("Price or variant drift: "+item["slug"])
        if v.get("expressPaise")==item["expressPaise"]:continue
        if v.get("expressPaise")!=before["expressPaise"]:raise SystemExit("Unexpected Express registry: "+item["slug"])
        writes.append({"Update":{"TableName":TABLE,"Key":encode({"id":row["id"]}),"UpdateExpression":"SET variants[0].expressPaise=:fee, updatedAt=:now","ConditionExpression":"variants=:old AND updatedAt=:updated","ExpressionAttributeValues":encode({":fee":item["expressPaise"],":now":now,":old":variants,":updated":row["updatedAt"]})}})
    codes={str(v.get(k)).casefold() for row in rows for v in row.get("variants",[]) for k in ("sku","displaySku","id") if v.get(k)}
    for draft in draft_plan:
        pid=draft["productId"]
        if pid in by_id:
            r=by_id[pid]
            if r.get("slug")!=draft["slug"] or r.get("status")!="draft" or r.get("websiteEnabled") is not False or r.get("metaEnabled") is not False or r.get("canonicalPath")!=draft["canonicalPath"] or len(r.get("variants",[]))!=1:raise SystemExit("Draft drift: "+draft["slug"])
            v=r["variants"][0]
            if v.get("sku")!=draft["sku"] or v.get("priceMinor")!=draft["basePricePaise"] or v.get("expressPaise")!=4900:raise SystemExit("Draft price/SKU drift: "+draft["slug"])
            continue
        if draft["sku"].casefold() in codes or any(r.get("slug")==draft["slug"] for r in rows):raise SystemExit("Draft identity conflict: "+draft["slug"])
        codes.add(draft["sku"].casefold())
        row={"id":pid,"slug":draft["slug"],"title":draft["title"],"canonicalPath":draft["canonicalPath"],"status":"draft","currency":"INR","priceMinor":draft["basePricePaise"],"variants":[{"sku":draft["sku"],"label":"Standard","priceMinor":draft["basePricePaise"],"expressPaise":4900}],"websiteEnabled":False,"metaEnabled":False,"descriptionHtml":draft["description"],"tagline":draft["description"],"catalogImageKey":"","imageRefs":[],"categories":[],"createdAt":now,"updatedAt":now,"lastEditedBy":"approved-catalogue-20261207"}
        writes.append({"Put":{"TableName":TABLE,"Item":encode(row),"ConditionExpression":"attribute_not_exists(id)"}})
    print(json.dumps({"feeUpdates":sum("Update" in x for x in writes),"draftCreates":sum("Put" in x for x in writes),"apply":args.apply}))
    if not args.apply or not writes:return
    if args.release_hashes is None:raise SystemExit("Apply requires exact reviewed release hashes")
    hashes=json.loads(args.release_hashes.read_text())
    if set(hashes)!=set(TARGETS):raise SystemExit("Expected all four reviewed Lambda hashes")
    lam=session.client("lambda")
    for name in TARGETS:
        if not isinstance(hashes[name],str) or len(base64.b64decode(hashes[name],validate=True))!=32:raise SystemExit("Invalid code hash: "+name)
        live=lam.get_function_configuration(FunctionName=name,Qualifier="live")
        if live["CodeSha256"]!=hashes[name] or live.get("State")!="Active":raise SystemExit("Reviewed code not live: "+name)
    if hashes["wecare-checkout"]!=hashes["wecare-commerce"]:raise SystemExit("Checkout/commerce code mismatch")
    # No per-row partial cutover: every conditional check succeeds or none writes.
    ddb.transact_write_items(TransactItems=writes)
    for item in new:
        r=ddb.get_item(TableName=TABLE,Key=encode({"id":item["productId"]}),ConsistentRead=True)["Item"]
        actual=de.deserialize(r["variants"]) if "variants" in r else None
        if not actual or actual[0]["expressPaise"]!=item["expressPaise"]:raise SystemExit("Readback mismatch: "+item["slug"])
    print("Express register applied and read back. Run live service-price and checkout acceptance checks before reopening payment initiation.")
if __name__=="__main__":main()
