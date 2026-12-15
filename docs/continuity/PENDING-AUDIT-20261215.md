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

Use [BLOCKERS.md](BLOCKERS.md), [TEST-RESULTS.md](TEST-RESULTS.md), and the [next-session prompt](NEXT-SESSION-PROMPT.md). Update current records in place, not a new dated report for each pass.

## Final production acceptance — 2026-12-15 03:38 UTC
| Check | Status | Evidence |
|---|---|---|
| Latest Amplify deployment | PASS | Job 1501, commit 9ed432249725fde051b0dd91552bdbec854670c2, SUCCEED 03:34:49. |
| Served Lambda versions | PASS | Release automation for job 1501: 51 non-payment and 9 payment functions unchanged against the commit, 0 behind; 03:30 daily drift run also clean. |
| Cloud QA, exact revision | PASS | Build 593d848e (03:34:59–03:38:30, no deploy in flight): `QA_EVIDENCE job=0000001501 revision=9ed43224…`, 12/12 checks PASS. Isolated and mocked business regressions are not live customer or provider acceptance. |
| QA race (finding) | OPEN | Build 156f19b3 (03:26) pinned job 1499 but Amplify job 1500 went live at 03:28:37 during its first production check, so the revision check failed and 7 dependent checks cascaded. This also explains the unexplained 2026-12-14 03:30 failure. Fix: in `tools/cloud-qa/run.sh`, wait while an Amplify job is RUNNING/PENDING before pinning, and re-pin (or report "superseded" rather than FAILED) when a newer job succeeds mid-run. The script is embedded in the `wecare-cloud-qa` stack, so the change needs a stack update. |

## Current shared-platform execution readback
- Scheduled messages now serves v106 with a dedicated scoped role and unchanged code. 20 allow/deny groups passed, as did six candidate and six live probes (empty synthetic status-index read, unauthorized GET/POST/PUT/DELETE and invalid token). The two exact dispatch aliases, DLQ and alias failure destination are preserved; no test send or customer mutation. Retain v105 for rollback. CRM v94 scoped migration was performed concurrently and read back active. 32 functions remain shared at this snapshot; refresh inventory before any new role work.
- Both #1500 and #1501 have exact-revision 12/12 Cloud QA; #1501 is the latest certified release at this snapshot. QA #1499 failed the revision/header check and seven dependent checks. PR #3345 merged with a fail-closed, credential-free identity preflight and safe diagnostics; required regression and CodeQL analysis checks passed. Reviewed CloudFormation change set modified only the existing QA project's source BuildSpec without replacement. Stack UPDATE_COMPLETE and live runner digest verified. Mid-run supersession can still invalidate results; do not claim newer release acceptance or suppress failures.
- All 18 EventBridge rules enabled; all 12 Lambda rule targets exist and matching source-ARN invocation grants were inspected. Two Scheduler schedules enabled; their target-role permission review is separate. Bulk worker queue mapping enabled, connected-notification queue intentionally disabled.
- Two obsolete workspace MCP metric alarms removed after verifying missing function, no metric datapoints since Dec 1, no composite/name-pattern references and exact live configurations. All other alarms retained. The old stack is intentionally left intact because wholesale update risks recreating removed resources; existing alarm definitions remain for rollback. Estimated savings only.
- Bulk job control review found recipient queries by jobId while the live recipient table is keyed by id with no jobId index. Do not certify pause/resume/cancel/report behavior from permission tests alone; review a safe data model and report privacy contract first. No mutation performed.

Release readback: Amplify #1502 succeeded; #1503 was running and #1504 queued at the final live readback. Exact-revision QA for #1501 remains the latest verified full pass. The #1499 timing is consistent with a deployment race, but its original AssertionError does not conclusively identify the cause. Preserve the consolidated register; do not recreate the removed RELEASE-STATUS.md.

## 2026-12-15 refreshed execution evidence
- PRs #3349, #3350 and #3351 merged. The trixie docs-scraper image was rejected by the candidate scan gate (17 HIGH versus 12 live); #3351 restored bookworm and kept the Xvfb purge. Container gate remains open.
- Exact-revision Cloud QA #1504, commit `8b95a79038e93c382299b7398a8ed040cc09e74b`: CodeBuild `e0a06304-d7f7-47e6-9ba2-3e3c032d1011`, 12/12 PASS, preflight MATCH, HTTP 39/39, browser 38/38. #1505 succeeded; #1506 was running at initial readback. Newer releases require matching evidence.
- Live refresh: 72 Lambda functions, 32 shared-role functions, 78 DynamoDB tables, three S3 buckets, five CodeBuild projects and two enabled Scheduler schedules. Both scheduler roles have one exact-target inline policy and no attached managed policies; QA role also restricts source schedule group. Simulations returned nonconcrete resources; effective runtime acceptance is separate.
- Bulk-job control v103, creator v101 and worker v100 still use the shared role. Both tables have id partition key; recipients has no jobId index. Worker also queries jobId and compares uppercase status while creator writes lowercase. Control lacks query pagination, can return false success, and includes recipient details in reports configured for the public prefix; prefix was empty at readback. Worker SEND_MODE=LIVE: do not enable a corrected dispatch path until cross-handler state machine, privacy, idempotency and synthetic no-send tests are reviewed. No bulk operations performed.
- GET bucket last completed recovery point remains 14 December; post-cutover recovery gate open. CloudTrail delivery active; Bahrain integrity remains independent.
- Local checkout fails DNS resolution. Full script-reference audit and further deletions require verified checkout. At initial refresh only protected production branch remained.
- QA runner source change: bounded stable-job selection, recheck before credential stripping, and fail-closed HIGH/CRITICAL findings. Full required CI and normal CloudFormation deployment/digest readback remain necessary. Mid-run supersession is separate.
