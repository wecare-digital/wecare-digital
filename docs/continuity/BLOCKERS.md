# Current shared-platform closure gates — 2026-12-16

The root-cause fixes in #3394/#3395 are merged. Release infrastructure, targeted CloudTrail financial write auditing, audit-write-failure monitoring and cleanup log retention are configured live. No blanket production certification is claimed.

| Gate | State | Required remaining evidence / owner action |
|---|---|---|
| Financial recovery | BLOCKED / PARTIAL | Five captured payments, INR 353.44. One historical finalized attempt recovered; original live attempt/order/claim absent. Preserve isolated evidence; further restore batch blocked. Authoritative order/ledger/key recovery and duplicate-safe reconciliation by authorized operator. |
| Destructive cleanup | CONTAINED IN SOURCE | #3394 preview-only; verify live deploy. No destructive apply/legacy unconditional restore until reviewed write fence and recovery. Ordinary allowlisted cleanup unchanged. |
| Release reliability | LIVE CONFIG FIX | #3395 merged; stack UPDATE_COMPLETE, concurrency 1, abort guard present. Exact revision c8cfdbd7 / Amplify 1551 / backend #485 / Cloud QA #49 passed 12/12; payment metric delivery and authenticated rollback acceptance still separate. |
| Audit coverage | LIVE CONFIG FIX | Eight exact write-only table selectors, six metric filters and one alarm, cleanup logs 30d. Confirm actual delivered data events and notification path without fabricated financial activity. |
| Bulk jobs | PARTIAL | Routing and #3390 deployed; controlled authenticated complete lifecycle, including no duplicate sends. Prior blocked production probe must not be bypassed. |
| MatterCount | LIVE CONFIG FIX | Change set EXECUTE_COMPLETE; stack UPDATE_COMPLETE. POST /mattercount/v1 targets wecare-mattercount:live with JWT and aws.cognito.signin.user.admin scope. Authenticated acceptance still required. |
| IAM | PARTIAL | 66/72 off shared role on latest configurations. Remaining functions are notification-worker, outbound-whatsapp, partner-onboarding, whatsapp-voice, whatsapp-calling and service-api. Coordinate signer trust and check retained versions. Do not retire shared role while retained versions depend on it. |
| Scraper image | OPEN | Deployed digest prefix sha256:0852582c1843b has 13 HIGH findings (10 krb5, two sqlite3, one libfontenc). Require patched rebuild, digest scan and browser smoke before promotion. |
| Recovery | PARTIAL | GET backup completed with eight skipped restricted objects; protected isolated restore passed. Resolve coverage without weakening access; Bahrain outage owner decision. |
| Auth/provider acceptance | BLOCKED | Approved staff/customer accounts and test recipients; no real customer charge/refund/send. |
| Rollbacks | PARTIAL | 11 original historical versions absent, 11 replacements active, seven candidates passed 14 auth checks. Positive recovery tests/artifacts still needed; no pruning. |
| Analytics/GCP | PARTIAL | Four private operational exports fresh (12 hourly objects each on 15 Dec through 11:55 UTC); legacy Meta Glue table no longer present. Private-only write grant verified; former public-prefix versions 1–3 are not rollback candidates. BigQuery two datasets/three views confirmed; actual Cloud Run deployment unverified. |
| FinOps | PARTIAL | Cost baseline verified; Support/Kiro and merge cadence decisions remain. No subscription changes or realized savings asserted. |
| 33 projects | PARTIAL / DEFERRED | Shared exact-revision QA #49 passed; individual acceptance remains. See PRODUCT-STATUS.json and PROJECT-ACCEPTANCE-20261215.json. |
| Owner-approved exceptions | DEFERRED | Maintain access, root/non-root, MFA and RCS signing exceptions and Lightsail as recorded. No credential rotation, history rewriting or removal without explicit authorization. |

Do not restart completed IAM/QA/cleanup work simply because historical notes contain older counts. See [NEXT-SESSION-PROMPT.md](NEXT-SESSION-PROMPT.md) and [PENDING-AUDIT-20261215.md](PENDING-AUDIT-20261215.md).
