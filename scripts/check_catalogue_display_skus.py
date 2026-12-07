#!/usr/bin/env python3
"""Provider-free catalogue identity and display SKU regression checks."""
import json
import re
from pathlib import Path
from generate_shop_listings import ProjectionError, validate_catalogue_skus, snapshot_order_key, build

ROOT = Path(__file__).resolve().parents[1]
plan = json.loads((ROOT / "scripts/catalogue_display_sku_migration.json").read_text())
assert len(plan) == 5 and len({x["displaySku"] for x in plan}) == 5

def row(product, sku, alias=None, status="active"):
    variant = {"sku": sku, "priceMinor": 100}
    if alias is not None:
        variant["displaySku"] = alias
    return {"id": product, "status": status, "variants": [variant]}

rows = [row(x["productId"], x["canonicalSku"], x["displaySku"]) for x in plan]
validate_catalogue_skus(rows + [row("native:other", "GOS7K4M2")])
for bad in (
    [row("native:old", "legacy-long-id")],
    [row("native:old", "legacy-long-id", "bad")],
    [row("native:bad", "Z1234567")],
    [row("native:bad", "legacy-id", "Z1234567")],
    rows + [row("native:other", plan[0]["displaySku"])],
    rows + [row("native:other", plan[0]["canonicalSku"], "NEW12345")],
    [row("native:first", "LEGACY-LONG", "AAA12345"), row("native:second", "AAA12345", "BBB12345")],
):
    try:
        validate_catalogue_skus(bad)
    except ProjectionError:
        pass
    else:
        raise AssertionError("Invalid catalogue accepted")
source = (ROOT / "src/content/shopProducts.ts").read_text()
entries = re.findall(r"\{ slug:'([^']+)'.*?sku:'([^']+)'(?:, displaySku:'([^']+)')?, href:", source)
assert entries, "No catalogue records parsed"
effective = [alias or sku for _, sku, alias in entries]
assert all(re.fullmatch(r"[A-Z0-9]{8}", code) for code in effective)
assert len(effective) == len(set(effective))
for x in plan:
    if not x["slug"].startswith("commerce-test-"):
        assert (x["slug"], x["canonicalSku"], x["displaySku"]) in entries
assert "listing.displaySku || listing.sku" in (ROOT / "src/components/ShopListingView.tsx").read_text()
print("PASS: eight-character display SKUs, collision guards, canonical identities preserved")

assert sorted(["contribute","future-z","grahak-os","future-a"], key=snapshot_order_key) == ["grahak-os","future-a","future-z","contribute"]
try:
    build([{"id":"test-order","slug":"submit-request","status":"active","websiteEnabled":True,"variants":[{"sku":"ORDTEST1","priceMinor":100}]}])
except ProjectionError as exc:
    assert "Orders-only services" in str(exc), str(exc)
else:
    raise AssertionError("Orders-only service unexpectedly enabled for public publication")
print("PASS: future publication order is automatic; Orders-only publication stays blocked")
