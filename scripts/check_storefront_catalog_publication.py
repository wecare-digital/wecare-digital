#!/usr/bin/env python3
"""Provider-free test of single-item master-validated WhatsApp publication."""
from decimal import Decimal
from pathlib import Path
import sys
root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root / "amplify/functions/shared"))
sys.path.insert(0, str(root / "amplify/functions/messaging/whatsapp-business-api"))
from flows import storefront_catalog as s
from lambda_utils.ecommerce import meta_catalog_sync as m
from flows import catalog_lifecycle as life

ID = "native:example"
SKU = "ABCD1234"
KEY = m.retailer_id(ID, SKU)
IMAGE = s.IMAGE_BASE + "approved-example-4096.png"
BASE = dict(id=ID,status="active",metaEnabled=True,websiteEnabled=False,currency="INR",
            catalogImageKey=s.IMAGE_PREFIX+"approved-example-4096.png",
            variants=[dict(sku=SKU,priceMinor=Decimal(12345))])
class Table:
    def __init__(self,row=BASE): self.row=row
    def get_item(self, **kw):
        assert kw == {"Key":{"id":ID},"ConsistentRead":True}
        return {"Item":self.row}

def graph(items=(), linked=True, broken=False):
    def read(edge, **kw):
        assert "method" not in kw or kw["method"] == "GET"
        if edge == life.WABA_EDGE:
            return {"data":[{"id":s.CATALOG_ID}]} if linked else {"data":[]}
        assert edge == s.CATALOG_ID+"/products"
        return {"error":"unavailable"} if broken else {"data":list(items)}
    return read

body = dict(catalogId=s.CATALOG_ID,retailerId=KEY,price="123.45",imageUrl=IMAGE)
assert s.prepare_create(body,Table(),graph()) == (s.CATALOG_ID,KEY,12345,IMAGE)
assert s.prepare_create(dict(body,imageUrl=""),Table(),graph())[-1] == IMAGE

def denied(fn, code):
    try: fn()
    except s.PublicationRefused as exc:
        assert str(exc)==code, (str(exc),code)
    else: raise AssertionError(code)

for change, code in [
    (dict(catalogId="999"),"WRONG_CATALOG"),
    (dict(price="123.46"),"MASTER_PRICE_CHANGED"),
    (dict(price="123.451"),"INVALID_PRICE"),
    (dict(price="NaN"),"INVALID_PRICE"),
    (dict(price=True),"INVALID_PRICE"),
    (dict(currency="USD"),"INDEPENDENT_PRICE_NOT_ALLOWED"),
    (dict(salePrice=100),"INDEPENDENT_PRICE_NOT_ALLOWED"),
    (dict(imageUrl="https://elsewhere.invalid/p.png"),"APPROVED_IMAGE_REQUIRED"),
    (dict(retailerId="wrong"),"MASTER_ID_REQUIRED"),
]:
    denied(lambda: s.prepare_create(dict(body,**change),Table(),graph()),code)
for row, code in [
    (dict(BASE,metaEnabled=False),"WHATSAPP_PUBLICATION_NOT_ENABLED"),
    (dict(BASE,status="draft"),"WHATSAPP_PUBLICATION_NOT_ENABLED"),
    (dict(BASE,catalogImageKey=""),"APPROVED_IMAGE_REQUIRED"),
    (dict(BASE,variants=[]),"MASTER_VARIANT_INVALID"),
    (dict(BASE,variants=[dict(sku=SKU,priceMinor=123.45)]),"MASTER_PRICE_INVALID"),
    (dict(BASE,variants=BASE["variants"]*2),"MASTER_VARIANT_INVALID"),
]:
    denied(lambda: s.prepare_create(body,Table(row),graph()),code)
item={"id":"42","retailer_id":KEY}
denied(lambda:s.prepare_create(body,Table(),graph([item])),"CATALOG_ITEM_ALREADY_EXISTS")
denied(lambda:s.prepare_create(body,Table(),graph(linked=False)),"CATALOG_CONNECTION_NOT_VERIFIED")
denied(lambda:s.prepare_create(body,Table(),graph(broken=True)),"CATALOG_INVENTORY_NOT_VERIFIED")
assert s.prepare_update("42",{"price":"123.45","imageUrl":IMAGE},Table(),graph([item])) == item
denied(lambda:s.prepare_update("999",{},Table(),graph([item])),"CATALOG_ITEM_NOT_VERIFIED")
denied(lambda:s.prepare_update("42",{"price":"123.46"},Table(),graph([item])),"MASTER_PRICE_CHANGED")
assert s.prepare_update("42",{"availability":"out of stock"},Table(dict(BASE,metaEnabled=False)),graph([item])) == item
print("Master catalogue publication guard: canonical identity, exact integer price, approved image, separate intent, live linkage, duplicate and cross-asset refusals passed.")
