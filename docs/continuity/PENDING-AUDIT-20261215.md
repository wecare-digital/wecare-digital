# Current pending audit — 2026-12-15

Use this as the current shared-platform closure register. Refresh live state before changing resources. Historical audit snapshots are available in prior Git revisions, not active instructions. Keep private payment, identity and billing evidence outside source.

## Verified closed at stated scope

- Three permanent S3 buckets; four retired buckets removed. Owner-approved CloudTrail history reset and migration recorded in [S3 consolidation](../execution/s3-three-bucket-consolidation-20261215.md). New audit chain requires independent integrity checks.
- 78/78 DynamoDB tables protected by AWS Backup; PITR and deletion protection previously verified for all 78, including corrected booking and retry-ledger stack templates. Isolated S3 item checksum restore and DynamoDB restores passed at tested scope. The latest verified GET recovery point predates the final consolidation; verify a post-cutover recovery point.
- API Gateway: 364 routes across two HTTP APIs, 60 unique Lambda targets (57 qualified and three unqualified), all targets exist and active qualified versions resolved. Both stages auto-deploy; nine JWT routes reference existing authorizers. Matching Lambda resource-policy permissions confirmed for concrete method/path ARN samples on all 364 routes. No route or permission needed enabling. This does not prove every handler authorization branch or every path parameter.
- At audit snapshot, 72 Lambda functions use 39 distinct execution roles; all roles exist, have Lambda trust and their identity policy documents were read. 34 functions (195 API routes at that snapshot) still use the shared runtime role. No qualified target/current role mismatch found. Shared-role audit object get/version/put/delete/version actions explicitly denied in identity simulation; credentials and maintenance prefixes separately protected by root-only bucket resource policy. Identity-only simulation is not complete effective access proof.
- Scoped migrations include translation, payment reader, conversation metadata, URL shortener, voice CDR reader, template analytics, automation rules and billing. Existing verification scripts and prior regression evidence retained. Positive authenticated acceptance is separate.
- CodeQL latest tracker records zero open alerts; #3335 superseded #3336. Root npm/CI Python/docs-scraper Python, reviewed Lambda-layer and mobile dependency scans passed at their scoped checks; residual container findings remain.
- Release concurrency/deduplication guard and historical public/isolated QA suites passed. Latest recorded exact-release QA is #1492; do not infer newer revision acceptance from it.
- Generated screenshots removed; seven retired CodeBuild projects and their roles recorded removed. Five projects remain at snapshot. All 98 log groups had retention; both ECR repositories lifecycle rules. One protected production branch and no open PRs before this cleanup.

## Active closure

| Priority | Gate | Required evidence |
|---|---|---|
| P0 | API and IAM | Complete remaining scoped-role migrations, enumerate direct/internal invokes and event sources, verify exact served role and code, least-privilege allow/deny cases and authenticated ownership. Do not enable permissions already covered, bypass handlers or blanket-change NONE to JWT. 7 routes use 3 unqualified functions (MatterCount, SEO tools, docs scraper) by release design; coordinate alias support in deploy scripts before changing targets. |
| P0 | CloudTrail | Fresh regional signature/hash/chain checks; Bahrain enabled with no digest and earlier regional connectivity blocker. Verify region resources before any opt-out; preserve current logging, retention and private guards. |
| P0 | Dependency security | Test a newer docs-scraper base image (12 high OS findings recorded); scan exact candidate digest before deployment and preserve rollback. Verify final CodeQL results; distinguish dismissed findings from fixes. |
| P0 | Latest production QA | Match exact stable successful Amplify commit with standard Cloud QA evidence; use existing scheduled run if it covers that revision. Avoid duplicate paid builds. |
| P1 | Cognito, Vault, catalogue | Approved real staff/customer OTP, MFA, session expiry/logout, ownership and cross-owner denial. No real sessions fabricated. |
| P1 | Razorpay | Reconcile quarantined captures and provider/internal order bindings with authenticated provider readback and exact attribution. Five historical unresolved rows and three unmatched in a bounded provider sample (one overlap); do not add the counts without deduplication. No financial writes, refunds or unauthorized checkout. |
| P1 | Communications | Approved WhatsApp/Flows, RCS, email and voice delivery and callback acceptance; respect accepted Sinch signing-secret exception. |
| P1 | CRM, mobile, analytics, AI/WebMCP | Shared-platform permission and isolation, mobile authenticated API acceptance, analytics freshness/reconciliation, AI tool authorization and usage limits. Verify existing functionality, not project development. |
| P1 | Cloud Run | Weather-service security fix merged in #3330; deployment access/readback not available here. Verify through normal release path. |
| P1 | Cleanup | Verify post-cutover GET backup, dependency/rollback/retention manifests for obsolete S3/ECR/Lambda versions, script references and live operational consumers. No deletion based solely on age, a zero reference count or a prefix name. |
| P1 | FinOps | Follow [FinOps baseline](FINOPS-20261215.md): Kiro/Support account decisions, batch merges and release deduplication without weakening tests; keep active voice, DNS, backup and security. Measure gross cost without credits and realized savings separately. |

## Accepted and deferred

No restricted non-root access changes, credential/key rotations, Git history rewrite, or reopening owner-accepted administrator/MFA, password-policy, Sinch signing-secret and Security Hub decisions. Retain the active Lightsail voice bot. No unapproved charges, messages, customer-data deletion or recovery loss. Website and all 33 individual projects remain last.

Use [BLOCKERS.md](BLOCKERS.md), [TEST-RESULTS.md](TEST-RESULTS.md), [RELEASE-STATUS.md](RELEASE-STATUS.md), and the [next-session prompt](NEXT-SESSION-PROMPT.md). Update current records in place, not a new dated report for each pass.

## Final production acceptance — 2026-12-15 03:38 UTC
| Check | Status | Evidence |
|---|---|---|
| Latest Amplify deployment | PASS | Job 1501, commit 9ed432249725fde051b0dd91552bdbec854670c2, SUCCEED 03:34:49. |
| Served Lambda versions | PASS | Release automation for job 1501: 51 non-payment and 9 payment functions unchanged against the commit, 0 behind; 03:30 daily drift run also clean. |
| Cloud QA, exact revision | PASS | Build 593d848e (03:34:59–03:38:30, no deploy in flight): `QA_EVIDENCE job=0000001501 revision=9ed43224…`, 12/12 checks PASS. Isolated and mocked business regressions are not live customer or provider acceptance. |
| QA race (finding) | OPEN | Build 156f19b3 (03:26) pinned job 1499 but Amplify job 1500 went live at 03:28:37 during its first production check, so the revision check failed and 7 dependent checks cascaded. This also explains the unexplained 2026-12-14 03:30 failure. Fix: in `tools/cloud-qa/run.sh`, wait while an Amplify job is RUNNING/PENDING before pinning, and re-pin (or report "superseded" rather than FAILED) when a newer job succeeds mid-run. The script is embedded in the `wecare-cloud-qa` stack, so the change needs a stack update. |
