# V6.2 / V6.3 evidence registers, 18 Dec 2026

AWS account 775261844268, us-east-1. Google project wecaredigitalbw (756034744787).
The connector identity was AWS root. Root was used only for the one-off operations
listed here. No automation runs as root.

## Production incident: Shop prices unavailable for three products (fixed)

| Field | Value |
|---|---|
| Symptom | Buy boxes for /shop/case-submission/, /atmos/nano-climate/ and /elsewhere/arogya-yatra/ resolved "price unavailable". |
| Root cause | PRs #3500, #3501, #3502 and #3505 renamed the slugs in code. ProductsTable rows kept the old slugs (`file-assist`, `vayulok`, `sehat`). `GET /api/ecommerce/service-prices` keys `shopPrices` by the table slug, and the frontend reads it by the code slug. |
| Evidence before | shopPrices keys included `file-assist`, `sehat`, `vayulok`. The code slugs `case-submission`, `atmos-nano-climate`, `elsewhere-arogya-yatra` were absent. |
| Repair (03:57:48Z) | Conditional `UpdateItem` on `stack-wecare-digital-ProductsTable`. Each update is conditioned on the old slug and the variant SKU. SKUs, UUIDs, prices and item ids are unchanged. PITR was enabled (35 days), so the update is recoverable. |
| Verification | Live service-prices: `case-submission` 149900, `atmos-nano-climate` 29900, `elsewhere-arogya-yatra` 55000, all available. The old keys are gone. |
| Prevention | `scripts/check_live_catalogue_slug_parity.py` runs inside every release round (`scripts/auto_release.py`). That covers each successful Amplify build, the 15-minute reconcile and the daily run. A failure goes out as an SNS email. |

## Canonical identity records (applied, additive)

| Identity | Record | Change |
|---|---|---|
| Case Submission | `9e51eb4c-00f2-523e-91be-6c9d312adfa7` (SKU CCS7K3P8) | slug `file-assist` -> `case-submission`; canonicalPath `/shop/file-assist/` -> `/shop/case-submission/` |
| Arogya Yatra | `032039ce-c4ec-5d44-8fdb-d4d9ffb91f02` (SKU BRX5N8Q3) | slug `sehat` -> `elsewhere-arogya-yatra` |
| Nano Climate | `native:vayulok` (displaySku NCL8K4M2, sku e458f22c-...) | slug -> `atmos-nano-climate`; image key and imageRefs -> `atmos-nano-climate-v4-4096.png`. The item id is unchanged, because it is a DynamoDB key and the Meta retailer_id input. |
| Aastha Vidhi | `0e0cc8ea-036c-5b57-aec2-8f98e3c2df82` (RPG8N4K6) | image -> `aastha-vidhi-v4-4096.png` |
| Aastha Samagri | `45af1dfb-fddb-53b0-950c-da703ade9264` (RDK6P3M9) | image -> `aastha-samagri-v4-4096.png` |
| MatterCount | `native:atmos-mattercount` | already canonical; no change |

S3 `wecare-digital-get`, prefix `secure/d/public/catalog-deploy/catalog/products/`:
- Three objects were copied, not moved, and the ETag and size match: `atmos-nano-climate-`, `aastha-vidhi-` and `aastha-samagri-v4-4096.png`.
- All three return 200 through `/api/catalog-media/`.
- The old objects are kept. Deleting them needs owner approval after a soak.

Still owner decisions:
- The Nano Climate item id (`native:vayulok` -> `native:atmos-nano-climate`) would be an item copy, and the copy would carry the same SKU.
- The page pixel already sends `native:atmos-nano-climate`. `metaEnabled` is false, so there is no Meta catalogue join to break today.
- The staged infrastructure rename is in `vayulok-infra-migration-plan-20261218.md`. Its Cloud Run row should name service `wecare-digital` in asia-south1.

## Release automation

- PR #3508 merged at 03:42:33Z but was not deployed. The stack was last updated on 15 Dec, and the 15-minute reconcile rule did not exist.
- I deployed it with change set `pr3508-reconcile-70375611`. Stack `wecare-release-automation` reached UPDATE_COMPLETE at 03:59:55Z.
- `ReconcileRule` was added with `rate(15 minutes)` and is ENABLED.
- TriggerFunction CodeSha256 is `XDrrKesny5mSn/lOjd5uLq4kuBdkYOhKstEvZzV6HKo=`.
- TriggerRole gained `dynamodb:UpdateItem`.
- No resource was replaced, and ReleaseProject is unchanged.
- `scripts/test_release_retry_budget.py` exited 0 locally.

The fault that #3508 addresses: `AccountLimitExceededException` (concurrentBuildLimit 1) happened 13 times on 17 Dec and 2 times on 18 Dec. It dropped the trigger event for some Amplify jobs.

## GitHub workflow query returning no push runs

This is not a defect.
- `ci.yml` runs on `pull_request` only, and `auto-merge.yml` runs on workflow_run, schedule and dispatch.
- The "Push on wecare.digital" run for 1f09e79 (run 50218580420) is GitHub's dynamic CodeQL workflow, with event `dynamic`. An `event=push` filter never returns it.
- The 183 historical `push` runs belong to deleted or disabled workflows. The newest is from 10 Dec.
- Branch protection requires "Public release regression checks". `strict` is false, `enforce_admins` is true, and force pushes are blocked.
- Amplify builds through the GitHub app (zero webhooks). Job 1592 (70375611) contains 566a6830 (#3508), because Amplify coalesced the two merges that landed 11 s apart.

## Amplify jobs

1588-1591 all reached SUCCEED for BUILD, DEPLOY and VERIFY. Job 1591 (1f09e79) ended at 03:43:11Z. Job 1592 (70375611) was running at the time of writing.

## SEO and URL audit (live, read-only)

- sitemap.xml lists 1470 unique URLs, all returning 200.
- In a 400-page sample, canonical tags match, titles and meta descriptions are present, and nothing is noindexed.
- 1211 internal link targets resolved with 0 non-200 responses, 0 chains longer than one hop and 0 loops.
- No internal links point to retired slugs.
- Retired routes (`/shop/file-assist/`, `/vayulok/`, `/green-ledger/`, ...) return a strict 404 on the slashed URL. The slashless form returns 301 to the slash form, because `trailingSlash: true` applies site-wide. `scripts/probe_url_host_matrix.py` accepts that.
- The 210 orphan candidates came from a sample that did not follow links, so they are unconfirmed and need a full crawl.

## Google

The checks below were live operations using the owner's local Application Default Credentials. That credential is an authorized_user with cloud-platform scope only.

| Provider | Result |
|---|---|
| Cloud Resource Manager, IAM, BigQuery, Cloud Run | 200 (read) |
| Search Console, GA4 Admin, Tag Manager, Merchant API | 403: insufficient authentication scopes. BLOCKED. |
| Google Ads | not attempted: no developer token or OAuth client configured |
| Google Workspace, OpenSEO | not attempted: no connection configured |

There is no Google MCP server in `~/.kiro/settings/mcp.json`, and the gcloud CLI is not installed.

Google Cloud resources:
- **BigQuery datasets:**
  - `weather_insights` has one view, `weather_history_in`. It is linked and read-only.
  - `weathernext_3` has two views.
  - Three anonymous `_`-prefixed query-cache datasets have a 24 h expiry and 0 tables. They are system-managed and need no action.
  - No scheduled transfers.
- **Cloud Run (asia-south1):**
  - `wecare-digital` (weather insights, last updated 2026-10-23) runs as the default compute service account.
  - `wecare-translation-relay` runs as `wecare-translate@`.
- **Service accounts:** appspot, `wecare-translate`, `automation`, default compute and `ads-explorer-sa`.

IAM findings are reported only. Nothing was changed.
- The default compute service account holds broad roles: storage.admin, firebase.admin, run.admin, compute.instanceAdmin, cloudkms decrypter and secretAccessor. The `wecare-digital` Cloud Run service uses that account. A dedicated least-privilege service account would be safer, and creating one is an owner decision.
- `automation@` holds roles/owner.
