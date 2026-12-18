"""Live catalogue slug parity: every Shop product slug the site renders must be priced live.

Why: on 18 Dec 2026 three slug renames (file-assist -> case-submission,
sehat -> elsewhere-arogya-yatra, vayulok -> atmos-nano-climate) merged in code
while the live ProductsTable rows kept the old slugs. The buy boxes look up
`shopPrices[<slug>]` from GET /api/ecommerce/service-prices, so those three
products showed "price unavailable" on production until the rows were updated.
Nothing in CI can see this, because the catalogue lives in DynamoDB.

Read-only. One public GET; no AWS credentials. Run by scripts/auto_release.py
after every release round (successful Amplify build, 15-minute reconcile and the
daily run), and locally:  python3 scripts/check_live_catalogue_slug_parity.py
Exit 1 and print the missing slugs when any site slug is not priced live.
"""
from __future__ import annotations

import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SHOP_PRODUCTS = ROOT / "src/content/shopProducts.ts"
PRICES_URL = "https://wecare.digital/api/ecommerce/service-prices"


def site_slugs(text: str) -> set[str]:
    return set(re.findall(r"slug:\s*'([a-z0-9-]+)'", text))


def live_slugs(url: str = PRICES_URL, timeout: int = 20) -> set[str]:
    req = urllib.request.Request(url, headers={"Accept": "application/json",
                                               "Origin": "https://wecare.digital",
                                               "User-Agent": "wecare-release-parity"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https URL
        payload = json.load(resp)
    shop = payload.get("shopPrices") or {}
    return {slug for slug, row in shop.items() if isinstance(row, dict) and row.get("available")}


def missing(site: set[str], live: set[str]) -> list[str]:
    return sorted(site - live)


def main() -> int:
    site = site_slugs(SHOP_PRODUCTS.read_text(encoding="utf-8"))
    if not site:
        print("catalogue slug parity: no slugs parsed from shopProducts.ts", file=sys.stderr)
        return 1
    gap = missing(site, live_slugs())
    if gap:
        print("catalogue slug parity FAILED: site slugs not priced live (update ProductsTable "
              "slug with a conditional UpdateItem): " + ", ".join(gap))
        return 1
    print(f"catalogue slug parity OK: {len(site)} site slugs priced live")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
