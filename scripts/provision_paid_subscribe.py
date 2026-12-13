#!/usr/bin/env python3
"""Register the hidden Subscribe SKU through the existing admin API. Dry run by default."""
import argparse
import json
import os
from urllib.parse import quote
from seed_native_catalog import http_json, CREATE_PATH, DEFAULT_API_BASE
PRODUCT = "native:subscribe"
SKU = "SUB7Q4M2"
PAYLOAD = {"title":"Subscribe","slug":"subscribe","currency":"INR","canonicalPath":"/orders/",
           "websiteEnabled":False,"metaEnabled":False,
           "variants":[{"sku":SKU,"label":"Standard","priceMinor":2500}]}

def check(row):
    variants = row.get("variants") or []
    if (row.get("id") != PRODUCT or row.get("slug") != "subscribe" or row.get("currency") != "INR"
            or row.get("websiteEnabled") is not False or row.get("metaEnabled") is not False
            or row.get("priceMinor") != 2500 or len(variants) != 1 or variants[0].get("sku") != SKU
            or variants[0].get("priceMinor") != 2500):
        raise SystemExit("Refused: catalogue identity, price or publication differs")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--apply",action="store_true")
    args=parser.parse_args()
    if not args.apply:
        print(json.dumps({"product":PRODUCT,"create":PAYLOAD,"activate":{"status":"active","websiteEnabled":False,"metaEnabled":False}},indent=2))
        return
    token=os.environ.get("WECARE_STAFF_ACCESS_TOKEN")
    if not token:
        raise SystemExit("Authenticated administrator access required")
    root=DEFAULT_API_BASE+CREATE_PATH
    target=root+"/"+quote(PRODUCT,safe="")
    status,data=http_json("GET",target,token,None)
    if status==404:
        status,data=http_json("POST",root,token,PAYLOAD)
    if status not in (200,201):
        raise SystemExit("Catalogue read/create refused: HTTP "+str(status))
    row=data.get("product") or {}
    check(row)
    if row.get("status")=="draft":
        stamp=row.get("updatedAt")
        if not stamp:
            raise SystemExit("Missing version")
        status,_=http_json("PATCH",target,token,{"expectedUpdatedAt":stamp,"status":"active","websiteEnabled":False,"metaEnabled":False})
        if status!=200:
            raise SystemExit("Activation refused: HTTP "+str(status))
    elif row.get("status")!="active":
        raise SystemExit("Archived or unknown state; no automatic reactivation")
    status,data=http_json("GET",target,token,None)
    row=data.get("product") or {}
    check(row)
    if status!=200 or row.get("status")!="active":
        raise SystemExit("Activation readback unavailable")
    status, catalogue = http_json("GET",root,token,None)
    report = catalogue.get("catalogueCheck") or {}
    cards = [x for x in report.get("priceCards",[]) if x.get("productId")==PRODUCT and x.get("variantId")==SKU]
    if (status!=200 or report.get("ok") is not True or len(cards)!=1
            or cards[0].get("catalogPricePaise")!=2500 or cards[0].get("expressPaise")!=4900
            or cards[0].get("totalPayablePaise")!=8067 or cards[0].get("availability")!="guarded"):
        raise SystemExit("Authoritative catalogue price card unavailable or changed")
    print("Verified order-only Subscribe: 2500 paise + unified charges; both publication channels off")

if __name__=="__main__":
    main()
