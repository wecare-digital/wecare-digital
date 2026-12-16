# Current shared-platform closure gates — 2026-12-15

The root-cause fixes in #3394/#3395 are merged. Release infrastructure, targeted CloudTrail financial write auditing, audit-write-failure monitoring and cleanup log retention are configured live. No blanket production certification is claimed.

| Gate | State | Required remaining evidence / owner action |
|---|---|---|
| Financial recovery | BLOCKED / PARTIAL | Five captured payments, INR 353.44. One historical finalized attempt recovered; original live attempt/order/claim absent. Preserve isolated evidence; further restore batch blocked. Authoritative order/ledger/key recovery and duplicate-safe reconciliation by authorized operator. |
| Destructive cleanup | CONTAINED IN SOURCE | #3394 preview-only; verify live deploy. No destructive apply/legacy unconditional restore until reviewed write fence and recovery. Ordinary allowlisted cleanup unchanged. |
| Release reliability | LIVE CONFIG FIX | #3395 merged; stack UPDATE_COMPLETE, concurrency 1, abort guard present. Exact revision 913d3d42 / Amplify 1538 / backend #472 / Cloud QA #46 passed 12/12; payment metric delivery and authenticated rollback acceptance still separate. |
| Audit coverage | LIVE CONFIG FIX | Eight exact write-only table selectors, six metric filters and one alarm, cleanup logs 30d. Confirm actual delivered data events and notification path without fabricated financial activity. |
| Bulk jobs | PARTIAL | Routing and #3390 deployed; controlled authenticated complete lifecycle, including no duplicate sends. Prior blocked production probe must not be bypassed. |
| MatterCount | LIVE CONFIG FIX | Change set EXECUTE_COMPLETE; stack UPDATE_COMPLETE. POST /mattercount/v1 targets wecare-mattercount:live with JWT and aws.cognito.signin.user.admin scope. Authenticated acceptance still required. |
| IAM | PARTIAL | 71/72 functions off the shared role at 16 Dec (only `wecare-service-api` remains; see PENDING-AUDIT 2026-12-16 for the exact signer-trust blocker). Partner refresh and Plivo migrated; messages-read, whatsapp-template-management and bulk-job-create concurrently migrated. Previous blocked bulk-worker and docs-scraper stay blocked; signer trust coordination for service-api. Do not retire shared role while retained versions depend on it. |
| Recovery | PARTIAL | GET backup completed with eight skipped restricted objects; protected isolated restore passed. Resolve coverage without weakening access; Bahrain outage owner decision. |
| Auth/provider acceptance | BLOCKED | Approved staff/customer accounts and test recipients; no real customer charge/refund/send. |
| Rollbacks | PARTIAL | 11 original historical versions absent, 11 replacements active, seven candidates passed 14 auth checks. Positive recovery tests/artifacts still needed; no pruning. |
| Analytics/GCP | PARTIAL | Four private operational exports fresh (12 hourly objects each on 15 Dec through 11:55 UTC); legacy Meta Glue table no longer present. Private-only write grant verified; former public-prefix versions 1–3 are not rollback candidates. BigQuery two datasets/three views confirmed; actual Cloud Run deployment unverified. |
| FinOps | PARTIAL | Cost baseline verified; Support/Kiro and merge cadence decisions remain. No subscription changes or realized savings asserted. |
| 33 projects | PARTIAL / DEFERRED | Shared exact-revision QA #46 passed; individual acceptance remains. See PRODUCT-STATUS.json and PROJECT-ACCEPTANCE-20261215.json. |
| Owner-approved exceptions | DEFERRED | Maintain access, root/non-root, MFA and RCS signing exceptions and Lightsail as recorded. No credential rotation, history rewriting or removal without explicit authorization. |

Do not restart completed IAM/QA/cleanup work simply because historical notes contain older counts. See [NEXT-SESSION-PROMPT.md](NEXT-SESSION-PROMPT.md) and [PENDING-AUDIT-20261215.md](PENDING-AUDIT-20261215.md).

## Latest release evidence — 15 Dec 2026, 11:59 UTC

V17 (#3397) merged after exact CI success; Amplify #1538 and release automation #472 succeeded. Cloud QA #46 pins #1538 `913d3d42f8ef5cd3850c2061b038f315e2f4df82`, 12/12 standard checks. See PROJECT-ACCEPTANCE-20261215.json for scoped gate evidence; no individual certification inferred. Separate validation #14 still failed on F004/F005 browser fixtures; candidate repair requires exact synthetic browser validation. Live Docs scraper v4 ECR digest `sha256:00984839ea3fc033b1b111d437bc382edb7b73aaa92a9967f8e2c6603473e19e` scan COMPLETE: 12 HIGH, 17 MEDIUM, 1 LOW. Scoped manifest scan does not cover native OS image findings. Retain scan gate; earlier Debian 13 trial had 17 HIGH and was refused. IAM 18/72 shared; finance, rollback and restricted recovery gates unchanged. No production mutation or exception change in this audit.
