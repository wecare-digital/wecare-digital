# Catalogue identity hygiene plan, 18 Dec 2026

Scope: account 775261844268, us-east-1. Everything below marked "plan" is NOT applied. AWS checks were read-only (HeadObject, ListObjectsV2, GetItem, Scan).

## 1. Case Submission slug `file-assist` -> `case-submission`

Same product: product id `9e51eb4c-00f2-523e-91be-6c9d312adfa7`, SKU `CCS7K3P8`, name "Clear Closure · Case Submission". The code now uses `case-submission`. `/shop/file-assist/` is no longer generated and falls to the shared 404 document (`src/pages/404.tsx` keeps every `/shop/*` path without a browser redirect). No alias or redirect was added.

Plan (not applied), ProductsTable `stack-wecare-digital-ProductsTable`, key `id`:

```
UpdateItem Key {id: 9e51eb4c-00f2-523e-91be-6c9d312adfa7}
  SET slug = 'case-submission', canonicalPath = '/shop/case-submission/', updatedAt = <now ISO>, lastEditedBy = 'catalogue-identity-hygiene'
  ConditionExpression slug = 'file-assist'
```

The GSI `slug-updatedAt-index` follows automatically. Apply after the PR is deployed (the page is generated from the typed snapshot, so the build does not depend on the record). `catalogImageKey` already points at `case-submission-v4-4096.png`, which exists (1,920,924 bytes).

## 2. Vidhi and Samagri image keys

Bucket `wecare-digital-get`, prefix `secure/d/public/catalog-deploy/catalog/products/` (30 objects).

| Key | HeadObject |
| --- | --- |
| `puja-guidance-v4-4096.png` | exists, 1,817,796 B, image/png |
| `diy-puja-kit-v4-4096.png` | exists, 1,845,940 B, image/png |
| `aastha-vidhi-v4-4096.png` | 404 |
| `aastha-samagri-v4-4096.png` | 404 |
| `case-submission-v4-4096.png` | exists, 1,920,924 B |

Plan (not applied):

1. Copy `puja-guidance-v4-4096.png` -> `aastha-vidhi-v4-4096.png` and `diy-puja-kit-v4-4096.png` -> `aastha-samagri-v4-4096.png` (same prefix, same content type, then verify sha256 and HeadObject).
2. UpdateItem on ProductsTable, then remove the old objects only after the live pages serve the new keys:
   - `0e0cc8ea-036c-5b57-aec2-8f98e3c2df82` (slug `aastha-vidhi`): SET `catalogImageKey` = `secure/d/public/catalog-deploy/catalog/products/aastha-vidhi-v4-4096.png`, `imageRefs` = [`https://wecare.digital/api/catalog-media/aastha-vidhi-v4-4096.png`], `updatedAt`.
   - `45af1dfb-fddb-53b0-950c-da703ade9264` (slug `aastha-samagri`): same with `aastha-samagri-v4-4096.png`.
   - Order matters: the copy must exist before the UpdateItem, otherwise `/api/catalog-media/` returns 404 for the card image.

Repo: the only references were the stems in `scripts/render_catalogue_v4_review.py`; the DynamoDB slugs were already `aastha-vidhi` and `aastha-samagri`. No `puja-guidance` / `diy-puja-kit` slug alias exists in `src/config/productCheckout.ts` or `src/content`. Note that script loads sources and writes outputs as `<stem>-4096.png` (no `-v4`), so it was already out of step with the S3 `-v4-` keys; only the names were changed, not that behaviour.

## 3. SKU alias analysis (no SKU changed)

Each product carries two identifiers in ProductsTable `variants[0]`: `sku` (legacy canonical UUID) and `displaySku` (8-character public code).

| Product | slug | Product id | Canonical `sku` | `displaySku` |
| --- | --- | --- | --- | --- |
| Nano Climate | `vayulok` | `native:vayulok` | `e458f22c-bf73-42fe-8b00-9415e3561f59` | `NCL8K4M2` |
| Activities | `elsewhere-activities` | `native:elsewhere-activities` | `467728ca-5e3e-47c2-b6ba-14e76f9b4cd6` | `ACT7Q5M3` |
| Panchang | `aastha-panchang` | `native:aastha-panchang` | `2b1655cf-198a-438d-93b6-c57612b819b6` | `PNC6K4Q8` |

Where each lives:
- Canonical + display pair: `scripts/catalogue_display_sku_migration.json` (read by `scripts/check_catalogue_display_skus.py` and `scripts/check_native_catalogue_admin.py`); ProductsTable variants.
- Display SKU only: `src/content/cataloguePricing20261207.json` (`sku` field), `scripts/check_nano_climate_unified.mjs`, `scripts/check_public_catalogue_order.mjs:191`, `scripts/render_catalogue_v4_review.py`.
- Resolution logic: `src/lib/catalogueDisplaySku.ts` (`row.displaySku || row.sku`), `amplify/functions/ecommerce/native-catalog-admin/handler.py`.

Read-only scan of CartTable (0 items), OrderTable (2), InvoicesTable (2), InvoiceItemsTable (3), PaymentAttemptsTable (2), PaymentsTable (5): no occurrence of any of the three UUIDs, the three display SKUs, or the three slugs. No record references the legacy SKUs today.

Minimum safe migration, if the owner wants a single identifier:
1. Keep `sku` as is; it is the key checkout and invoices use, and the migration file documents the pairing. Nothing needs to change for correctness.
2. If consolidation is wanted, make `displaySku` the only value: for each of the three products UpdateItem `variants[0].sku = displaySku` (read-modify-write with a condition on the old UUID and a backup export first), then delete the entries from `catalogue_display_sku_migration.json` and the assertions in the two check scripts in the same PR.
3. Do this only while no order, invoice, cart or payment row references the UUID (true as of this check, but live checkout creates rows, so re-run the scan immediately before applying).
4. Nano Climate code edits belong to the other agent.

## 4. Retired "Shop" catalogue parent

No stale reference found. In `src/content/productChildren.ts` the only mention is the comment at line 399 ("the retired parent owns none"), which refers to the retired Hunar parent, not Shop. No ProductsTable item has a `parent`, `parentId` or `collection` attribute; the 24 items with `categories` all have an empty list; no item contains the string "Shop" as a value. Nothing was changed. If a "Shop" parent exists in a Meta/WhatsApp commerce catalogue or `stack-wecare-digital-CatalogCacheTable`, it is outside this repo and was not inspected.
