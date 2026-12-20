#!/usr/bin/env python3
"""Generate the website Shop listing (`src/content/shopProducts.ts`) from ProductsTable.

PURPOSE
-------
The /shop/ listing and the Meta / WhatsApp catalog must publish the same five fields for every
product: title, description, INR price, catalog image URL and canonical website link. Meta gets
them from `wecare-meta-catalog-sync`, which projects ProductsTable rows through
`lambda_utils/ecommerce/meta_catalog_sync.desired_items`. This script runs THAT SAME FUNCTION over
the same rows and writes the result as the website release snapshot, so the two channels cannot
drift through a hand-edited copy list. It is the only writer of `src/content/shopProducts.ts`.

AUTHORITY
---------
Read-only. The input is a DynamoDB JSON scan of ProductsTable (the catalog authority); this
script makes no network call and never writes ProductsTable, S3 or Meta. Product edits belong to
the authenticated native catalog admin; this only re-projects what is already there.

    aws dynamodb scan --table-name stack-wecare-digital-ProductsTable \
        --region us-east-1 --output json > /tmp/products-scan.json
    python3 scripts/generate_shop_listings.py --scan-json /tmp/products-scan.json          # write
    python3 scripts/generate_shop_listings.py --scan-json /tmp/products-scan.json --check  # gate

FAIL-CLOSED RULES
-----------------
* Only rows with `status == "active"` and `websiteEnabled is True` are listed.
* Active variants must have distinct eight-character effective display SKUs. Preserve the
  canonical variant SKU used by checkout, Meta and historical orders. A separate displaySku
  is required only when the canonical SKU is not eight uppercase alphanumeric characters.
* One variant per listed product: a listing card shows one SKU and one price, and multi-variant
  products (for example historical Merchandise sizes) need an explicit owner reconciliation.
* Artwork must use a canonical `secure/d/public/catalog-deploy/catalog/products/` key delivered
  through `/api/catalog-media/<same filename>`. An imageless product is listed only when it is
  explicitly kept off the image shelf (`OFF_SHELF_SLUGS`).
* The website menu determines the visible shelf, not this metadata snapshot's order.
  Newly eligible products need no manual ordering entry; preserve existing canonical SKU,
  price, approved artwork and retired-service publication guards.
"""
from __future__ import annotations

import argparse
import difflib
import importlib.util
import json
import re
import sys
from decimal import Decimal
from pathlib import Path
from types import ModuleType
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "src" / "content" / "shopProducts.ts"
DISPLAY_OUTPUT = ROOT / "src" / "content" / "shopCatalogueDisplay.json"
PROJECTION_MODULE = (
    ROOT / "amplify" / "functions" / "shared" / "lambda_utils" / "ecommerce" / "meta_catalog_sync.py"
)

ORIGIN = "https://wecare.digital"
CANONICAL_IMAGE_PREFIX = "secure/d/public/catalog-deploy/catalog/products/"
CATALOG_MEDIA_BASE = f"{ORIGIN}/api/catalog-media/"

#: Stable historical snapshot serialization order only, not the visible Shop order.
SHELF_ORDER: tuple[str, ...] = (
    "hilos", "atmos-nano-climate", "elsewhere-arogya-yatra",
    "elsewhere-visa", "elsewhere-trip", "elsewhere-activities",
    "expo-week",
    "dastavez-registration",
    "guided-resolution", "case-submission", "paperwork",
    "aastha-vidhi", "aastha-samagri", "aastha-panchang",
    "anew", "hunar-kaushal", "hunar-prastuti",
    "merchandise", "kiosk",
    "contribute",
)

# Current Aastha identities must use the approved public paths and names.
AASTHA_PUBLIC_ROUTES: dict[str, tuple[str, str]] = {
    "aastha-vidhi": ("/aastha/vidhi/", "Aastha · Vidhi"),
    "aastha-samagri": ("/aastha/samagri/", "Aastha · Samagri"),
    "aastha-panchang": ("/aastha/panchang/", "Panchang"),
}

#: Live, purchasable rows kept off the horizontal image rail (owner rule: Contribute).
#:
#: Owner decision 2026-12-18 ("all will be paid products"): the 16 former draft products
#: below are live, purchasable paid products at their registered ProductsTable prices and
#: SKUs, but no approved catalogue artwork exists for them yet. They stay purchasable from
#: their own page and are kept off the image shelf. Once approved artwork is supplied
#: (catalogImageKey under CANONICAL_IMAGE_PREFIX), remove the slug from this set and the
#: product moves onto the shelf.
OFF_SHELF_SLUGS: frozenset[str] = frozenset({
    "contribute",
    "elsewhere-flight", "elsewhere-rail", "elsewhere-cruise",
    "atmos-mattercount", "get-kosh", "udyam-bids",
    "niji-setu-parichay", "niji-setu-khata",
    "bharat-search-economy", "bharat-search-geography", "bharat-search-indices",
    "bharat-search-ip", "bharat-search-jan-suvidha", "bharat-search-registry",
    "bharat-search-statistics", "bharat-search-yojana",
})

# Retired website product pages are excluded from publication, without deleting their
# underlying product IDs or existing customer orders.
RETIRED_PUBLIC_SLUGS: frozenset[str] = frozenset({"niji-setu", "dastavez-drafting", "dastavez-legal-reference"})

# These remain active paid-service identities for Orders, not standalone pages.
# Re-enabling websiteEnabled alone must fail publication rather than recreate
# an old Shop entry, regardless of snapshot serialization order.
# Keep the defensive Orders URL mapping for any reviewed future migration.
ORDER_HUB_SERVICE_SLUGS: frozenset[str] = frozenset({
    "submit-request", "request-amendment", "drop-docs", "vault",
    "shipments-track", "request-pickup",
})

HEADER = """/** Generated Shop publication projection from the live ProductsTable catalog fields.
 *
 * DO NOT EDIT BY HAND. Regenerate with scripts/generate_shop_listings.py, which runs the same
 * ProductsTable projection wecare-meta-catalog-sync publishes to Meta, so title, description,
 * INR price and canonical page link stay identical on both channels. Keep this file
 * as the website-side release snapshot only; the Shop is image-free, so no catalog artwork
 * ships here or on individual product/detail/service pages.
 */
export interface ShopListing {
  slug: string;
  name: string;
  blurb: string;
  /** Canonical variant SKU: never replace with a display alias in purchase requests. */
  sku?: string;
  /** Optional ProductsTable displaySku, for legacy variant identifiers. */
  displaySku?: string;
  href: string;
  formattedPrice?: string;
  /** Defaults to true. False keeps a live product and route off the horizontal /shop/ rail. */
  showOnShopShelf?: boolean;
  source: 'product' | 'catalogue';
}

export const SHOP_LISTINGS: ShopListing[] = [
"""

FOOTER = """];

"""


class ProjectionError(ValueError):
    """A ProductsTable row cannot be published on the Shop listing as it stands."""


def load_projection() -> ModuleType:
    """Load the pure Meta projection module by path.

    Importing it through the `lambda_utils` package would pull in Lambda runtime dependencies
    (boto3) that a build machine may not have; the module itself only uses the standard library.
    It is registered in `sys.modules` before execution because its dataclass resolves its own
    module there.
    """
    spec = importlib.util.spec_from_file_location("meta_catalog_sync", PROJECTION_MODULE)
    if spec is None or spec.loader is None:
        raise ProjectionError(f"cannot load {PROJECTION_MODULE}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


def _attr(value: dict[str, Any]) -> Any:
    """One DynamoDB JSON attribute value -> a Python value (the AWS CLI scan shape)."""
    (kind, raw), = value.items()
    if kind == "S":
        return raw
    if kind == "N":
        number = Decimal(raw)
        return int(number) if number == number.to_integral_value() else number
    if kind == "BOOL":
        return bool(raw)
    if kind == "NULL":
        return None
    if kind == "M":
        return {key: _attr(item) for key, item in raw.items()}
    if kind == "L":
        return [_attr(item) for item in raw]
    if kind in ("SS", "NS", "BS"):
        return list(raw)
    raise ProjectionError(f"unsupported DynamoDB attribute type {kind}")


def read_scan(path: str) -> list[dict[str, Any]]:
    try:
        if path == "-":
            payload = json.load(sys.stdin)
        else:
            with open(path, encoding="utf-8") as handle:
                payload = json.load(handle)
    except (OSError, json.JSONDecodeError) as error:
        raise ProjectionError(f"cannot read the ProductsTable scan: {error}") from error
    if not isinstance(payload, dict) or not isinstance(payload.get("Items"), list):
        raise ProjectionError("the input is not an AWS CLI `dynamodb scan --output json` result")
    if payload.get("LastEvaluatedKey") or payload.get("NextToken"):
        raise ProjectionError("the scan is paginated/truncated; re-run it to completion")
    return [{key: _attr(value) for key, value in item.items()} for item in payload["Items"]]


def projection_row(row: dict[str, Any]) -> dict[str, Any]:
    """Shape one ProductsTable row exactly as `wecare-meta-catalog-sync._native_products` does."""
    variants = []
    for variant in row.get("variants") or []:
        shaped: dict[str, Any] = {
            "id": str(variant.get("sku") or variant.get("id") or ""),
            "label": str(variant.get("label") or ""),
            "inStock": True,
        }
        if variant.get("priceMinor") is not None:
            shaped["pricePaise"] = int(variant["priceMinor"])
        variants.append(shaped)
    shaped_row: dict[str, Any] = {
        "id": str(row.get("id") or ""),
        "name": str(row.get("title") or row.get("name") or ""),
        "slug": str(row.get("slug") or ""),
        "visible": True,
        "price": f"{Decimal(int(row.get('priceMinor') or 0)) / Decimal(100):.2f}",
        "currency": str(row.get("currency") or "INR"),
        "descriptionHtml": str(row.get("descriptionHtml") or row.get("tagline") or ""),
        "variants": variants,
        "canonicalPath": str(row.get("canonicalPath") or ""),
    }
    images = row.get("imageRefs") or []
    if images:
        shaped_row["image"] = str(images[0])
    return shaped_row


def inr(price_text: str) -> str:
    """`"26999.00"` -> `"₹26,999.00"`, with en-IN (lakh) digit grouping."""
    rupees, paise = price_text.split(".")
    if len(rupees) > 3:
        head, groups = rupees[:-3], [rupees[-3:]]
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        rupees = ",".join(groups)
    return f"₹{rupees}.{paise}"


def validate_catalogue_skus(rows: list[dict[str, Any]]) -> None:
    """Check all variant identities and effective display codes, including off-shelf rows."""
    canonical: dict[str, tuple[str, int]] = {}
    display: dict[str, tuple[str, int]] = {}
    for row in rows:
        product = str(row.get("id") or "")
        for index, variant in enumerate(row.get("variants") or []):
            owner = (product, index)
            sku = variant.get("sku") or variant.get("id")
            if not product or not isinstance(sku, str) or not sku or sku != sku.strip():
                raise ProjectionError(f"{product}: missing or malformed canonical SKU")
            identity = sku.casefold()
            if identity in canonical:
                raise ProjectionError(f"{product}: duplicate canonical SKU")
            canonical[identity] = owner
            alias = variant.get("displaySku", sku)
            if not isinstance(alias, str) or not alias or alias != alias.strip():
                raise ProjectionError(f"{product}: invalid display SKU")
            if (row.get("status") == "active" or "displaySku" in variant) and not re.fullmatch(r"[A-Y0-9][A-Z0-9]{7}", alias):
                raise ProjectionError(f"{product}: display SKU must have eight uppercase alphanumeric characters")
            key = alias.casefold()
            if key in display:
                raise ProjectionError(f"{product}: duplicate display SKU")
            display[key] = owner
    for key, owner in display.items():
        if key in canonical and canonical[key] != owner:
            raise ProjectionError(f"{owner[0]}: display SKU collides with another canonical SKU")


def listing_for(row: dict[str, Any], projection: ModuleType) -> dict[str, Any]:
    slug = str(row.get("slug") or "")
    shaped = projection_row(row)
    try:
        items = projection.desired_items([shaped], require_variant_price=True)
    except ValueError as error:  # unpriced variant or unrepresentable retailer id
        raise ProjectionError(f"{slug}: {error}") from error
    # A variant-less row projects to no item, so this also refuses it before any SKU read.
    if len(items) != 1 or len(shaped["variants"]) != 1:
        raise ProjectionError(f"{slug}: expected exactly one variant, found {len(items)}")
    item = items[0]
    if item.get("currency") != "INR":
        raise ProjectionError(f"{slug}: currency {item.get('currency')!r} is not INR")
    url = str(item.get("url") or "")
    if not url.startswith(ORIGIN + "/"):
        raise ProjectionError(f"{slug}: canonical link {url!r} is not on {ORIGIN}")

    expected_public = AASTHA_PUBLIC_ROUTES.get(slug)
    if expected_public and (url != ORIGIN + expected_public[0] or item["name"] != expected_public[1]):
        raise ProjectionError(
            f"{slug}: catalogue display name/path must be migrated to {expected_public!r} "
            "before regenerating Shop publication; preserve product and variant IDs"
        )

    listing: dict[str, Any] = {
        "slug": slug,
        "name": item["name"],
        "blurb": item["description"],
        # The same variant identity Meta's retailer id carries (sku, else id).
        "sku": shaped["variants"][0]["id"],
        **({"displaySku": row["variants"][0]["displaySku"]} if "displaySku" in row["variants"][0] else {}),
        "href": "/orders/" if slug in ORDER_HUB_SERVICE_SLUGS else url[len(ORIGIN):],
        "formattedPrice": inr(item["price"]),
    }
    image = str(item.get("image_url") or "")
    key = str(row.get("catalogImageKey") or "")
    if image or key:
        filename = key[len(CANONICAL_IMAGE_PREFIX):]
        if not key.startswith(CANONICAL_IMAGE_PREFIX) or not filename or "/" in filename:
            raise ProjectionError(f"{slug}: catalogImageKey {key!r} is not a canonical master")
        if image.split("?", 1)[0] != CATALOG_MEDIA_BASE + filename:
            raise ProjectionError(f"{slug}: image {image!r} is not the catalog-media URL for {key}")
        # Validate the Meta artwork link but do not ship artwork on the image-free Shop.
    elif slug not in OFF_SHELF_SLUGS:
        raise ProjectionError(f"{slug}: no approved catalog artwork for an on-shelf listing")
    if slug in OFF_SHELF_SLUGS:
        listing["showOnShopShelf"] = False
    listing["source"] = "product"
    return listing


def ts_string(value: str) -> str:
    escaped = (value.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n")
               .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029"))
    return f"'{escaped}'"


def render(listings: list[dict[str, Any]]) -> str:
    lines = []
    for listing in listings:
        fields = []
        for key, value in listing.items():
            literal = ("true" if value else "false") if isinstance(value, bool) else ts_string(str(value))
            fields.append(f"{key}:{literal}")
        lines.append("  { " + ", ".join(fields) + " },\n")
    return HEADER + "".join(lines) + FOOTER


def snapshot_order_key(slug: str) -> tuple[int, str]:
    """New eligible products serialize deterministically without a manual shelf slot."""
    if slug == "contribute":
        return (len(SHELF_ORDER) + 1, slug)
    return (SHELF_ORDER.index(slug), slug) if slug in SHELF_ORDER else (len(SHELF_ORDER), slug)


def build(rows: list[dict[str, Any]]) -> tuple[str, list[dict[str, Any]], list[str]]:
    validate_catalogue_skus(rows)
    projection = load_projection()
    listed = [r for r in rows if r.get("status") == "active" and r.get("websiteEnabled") is True
              and r.get("slug") not in RETIRED_PUBLIC_SLUGS]
    skipped = [f"{r.get('slug')} (status={r.get('status')}, websiteEnabled={r.get('websiteEnabled')})"
               for r in rows if r not in listed]
    order_services = sorted(str(r.get("slug")) for r in listed if r.get("slug") in ORDER_HUB_SERVICE_SLUGS)
    if order_services:
        raise ProjectionError(f"Orders-only services cannot enter public publication: {', '.join(order_services)}")
    slugs = [str(r.get("slug")) for r in listed]
    if len(set(slugs)) != len(slugs):
        raise ProjectionError("duplicate slugs among listed products")
    listed.sort(key=lambda r: snapshot_order_key(str(r.get("slug"))))
    listings = [listing_for(row, projection) for row in listed]
    # Retain the exact canonical SKU even when a separate displaySku is published.
    for row, listing in zip(listed, listings):
        sku = row["variants"][0].get("sku")
        if not isinstance(sku, str) or not sku or sku != sku.strip() or sku != listing["sku"]:
            raise ProjectionError(f"{listing['slug']}: missing or inconsistent ProductsTable SKU")
    skus = [x["sku"].casefold() for x in listings]
    if len(set(skus)) != len(skus):
        raise ProjectionError("duplicate SKU among published product variants")
    return render(listings), listings, skipped


def render_display(rows: list[dict[str, Any]]) -> str:
    """Display-only metadata for registered public and draft identities, never checkout."""
    items = []
    for row in sorted(rows, key=lambda r: str(r.get("slug") or "")):
        if row.get("slug") in {"dastavez-drafting", "dastavez-legal-reference"}:
            continue
        if row.get("id") in {"native:commerce-test-1", "native:commerce-test-2"} or row.get("status") not in {"active", "draft"}:
            continue
        price = row.get("priceMinor")
        if price is None or price < 0 or int(price) != price:
            raise ProjectionError(f"{row.get('slug')}: missing or invalid catalogue price; update ProductsTable first")
        variants = row.get("variants") or []
        if len(variants) != 1 or variants[0].get("priceMinor") != price:
            raise ProjectionError(f"{row.get('slug')}: product and variant price mismatch")
        items.append({"slug": row["slug"], "descriptionHtml": str(row.get("descriptionHtml") or row.get("tagline") or ""), "priceMinor": int(price), "status": row["status"]})
    return json.dumps(items, ensure_ascii=False, indent=2) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n", 1)[0])
    parser.add_argument("--scan-json", required=True,
                        help="AWS CLI `dynamodb scan --output json` of ProductsTable, or - for stdin")
    parser.add_argument("--check", action="store_true",
                        help="exit 1 when src/content/shopProducts.ts differs from ProductsTable")
    args = parser.parse_args()

    try:
        rows = read_scan(args.scan_json)
        text, listings, skipped = build(rows)
        display_text = render_display(rows)
    except ProjectionError as error:
        print(f"REFUSED: {error}", file=sys.stderr)
        return 2

    on_shelf = [x for x in listings if x.get("showOnShopShelf") is not False]
    print(f"listings={len(listings)} onShelf={len(on_shelf)} "
          f"withImage={sum(1 for x in listings if x.get('image'))} skipped={len(skipped)}")
    for line in skipped:
        print(f"  not listed: {line}")

    current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else ""
    display_current = DISPLAY_OUTPUT.read_text(encoding="utf-8") if DISPLAY_OUTPUT.exists() else ""
    if args.check:
        if display_current != display_text:
            print(f"DRIFT: {DISPLAY_OUTPUT.relative_to(ROOT)} does not match ProductsTable", file=sys.stderr)
            return 1
        if current == text:
            print(f"OK: {OUTPUT.relative_to(ROOT)} matches ProductsTable")
            return 0
        diff = difflib.unified_diff(current.splitlines(), text.splitlines(),
                                    "committed", "ProductsTable", lineterm="", n=0)
        print("\n".join(list(diff)[:80]))
        print(f"DRIFT: {OUTPUT.relative_to(ROOT)} does not match ProductsTable", file=sys.stderr)
        return 1
    if display_current != display_text:
        DISPLAY_OUTPUT.write_text(display_text, encoding="utf-8")
        print(f"wrote {DISPLAY_OUTPUT.relative_to(ROOT)}")
    if current != text:
        OUTPUT.write_text(text, encoding="utf-8")
        print(f"wrote {OUTPUT.relative_to(ROOT)}")
    else:
        print(f"unchanged {OUTPUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
