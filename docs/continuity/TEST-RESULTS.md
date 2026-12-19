# Test results — 2026-12-14

## Fresh public observations

| Check | Result |
|---|---|
| Orders/GetKosh/UdyamBids metadata and sitemap | index, follow; all present |
| Sitemap | 1,470 URL observations, 1,424 articles; no numbered pagination or private namespace URLs observed |
| /llms.txt, /llms-full.txt, /revision.txt | 404 each |
| /blog/page/2/, /shop/page/2/ | 404 each |
| Missing catalogue artwork | 404 |
| Unauthenticated /api/catalog/products | 401 |
| Private /get/ probe | Home fallback |
| Source menu | 39 static + six canonical shop product destinations |
| Rendered Contribute | Not established; browser QA pending |

Previous session: configured short link redirected to Contact, unknown to Home, synthetic link and click removed. Media v10 returned valid image 200 and missing key 404. Anonymous Vault and unsigned webhook 401. These are not new AWS tests.

Added release gates: synthetic media error outcomes; read-only catalogue alias role seam; existing checkout handoff and Vault directory fixtures. Full runner execution and exact deployment evidence pending. Synthetic auth is not actual Cognito or a signed provider callback.

## Verification update — 2026-12-15

- Production Amplify job 1479 succeeded at revision `adcd5faa8a4a2f30852075b474fc8d3475aeb50d`.
- Standard production Cloud QA completed successfully on the same revision; all 12 reported checks passed. Public HTTP inventory 39/39, anonymous browser smoke 38/38.
- Four dedicated provider-free documentation-image concurrency tests rerun locally against the relevant deployed source functions: 4/4 passed; the suite is part of the release contract invoked by Amplify.
- The scoped public-root npm, CI Python and docs-scraper Python scan returned zero high/critical findings. This does not certify all manifests, Lambda layers, container images or mobile dependencies.
- Isolated authenticated business regressions passed with mocked AWS/provider operations. Real staff/customer login, OTP, MFA, authenticated file ownership, payment callback and message delivery acceptance remain separate.
- Recovery job completion alone is not file-integrity evidence. Keep private restore verification evidence and open any outstanding checks.

## Current audit snapshot — 2026-12-15

- Fresh AWS inventory confirmed 78/78 DynamoDB backup coverage, exactly three permanent S3 buckets and no missing function target among 364 inspected routes. Earlier isolated S3 restore matched size and checksum; one selected object was tested, not the whole bucket. **[Corrected 17 Dec 2026: 77 of 78 tables are in AWS Backup; the 78th, the evidence table, is not. 78/78 have deletion protection. See BLOCKERS.md, 17 Dec closure facts.]**
- Latest observed successful Amplify release #1486; newer #1487 was running. Standard Cloud QA was last recorded for #1479. Do not certify a newer deployment from that result.
- Generated screenshot cleanup does not alter test assertions or original references. Rerun required CI and regenerate browser evidence only as needed. This review does not claim those tests have executed.

## Shared-platform security readback — 2026-12-15
- Translation live alias migration: pre/post catalogue smoke passed, unchanged code and retained rollback version.
- Shared runtime audit-prefix guard: five simulated actions explicitly denied; unrelated storage, secret and previous network statements preserved.
- Fresh CloudTrail digest signature/hash validation: 33/34 enabled regions; 86/86 referenced log hashes matched in the verified samples, one region without a fresh digest. Do not infer full historical-chain validation.
- Two deployed CloudFormation protection templates and their live table PITR/deletion protection rechecked aligned.
- Read-only handler denial probes: 12/12 returned 401; positive authenticated and provider acceptance still open.

## Payment reader least-privilege migration
Version 106 was verified live with unchanged code, exact scoped role and three successful candidate plus three post-switch checks. The direct IAM-authorized missing-record read returned 404, and API-shaped missing/invalid token requests returned 401. No real account login, financial mutation or payment callback occurred. The source follow-up adds offline error-redaction, exact-role and internal-dispatch regressions; CI verification is required.

## Conversation metadata least-privilege migration
- Production alias v95 to v96: unchanged code, dedicated role, twelve allow/deny simulation groups passed. IAM-authorized read of a unique nonexistent conversation returned the expected unsaved default; missing or invalid token GET and anonymous PUT/POST returned 401. Five candidate and five live probes passed. No customer record writes. Real staff acceptance is separate.
- All 57 qualified API integration targets independently read back as active served versions; 214 of 364 routes still use the shared runtime role. Seven unqualified routes require individual deployment-contract review.

## URL shortener least-privilege migration and storage policy
- Version 99 to 100: code and configuration preserved except the role; 12 permission simulation groups passed; six candidate and six post-switch fixtures passed. Missing-link lookup and public fallback, anonymous management denial, and invalid-token rejection verified. No link/click records created. Positive authenticated write acceptance remains separate.
- GET policy: two identical-condition CloudFront deny statements combined. Exact resource-expanded permission equivalence verified, all unrelated statements retained, no new Access Analyzer findings and live readback matched. No backup, audit retention, credential or customer objects changed.

## Scheduled messages scoped runtime and QA gate
- Production alias v105 to v106: unchanged code, exact function-owned role, 20 IAM simulation groups passed and six candidate plus six live probes passed. Internal status-index read returned an empty synthetic result; anonymous and invalid-token API-shaped requests denied. Both existing failure queues retained, no live send or customer mutation.
- PR #3345: exact Home build-identity classification, source/template digest parity, shell syntax and full release regression passed. Live QA stack update completed with only the QA project BuildSpec changed (no replacement, no IAM changes). #1500 and #1501 exact-revision Cloud QA each 12/12 using the previous runner. New runner cloud acceptance still needs its first stable exact-release run.

## Push role and deployed Cloud QA runner — 2026-12-15
- Push v103: 19/19 allow/deny simulations; 3/3 candidate and 3/3 live denial probes; unchanged code, preserved DLQ, rollback v102. Authenticated acceptance remains open.
- #3354: nine deployment-selection fixtures passed; required CI and CodeQL analyses succeeded. CloudFormation UPDATE_COMPLETE and live BuildSpec digest matched. Full end-to-end QA for this runner on a stable new revision remains pending.
- #1504 Cloud QA 12/12, 39/39 public HTTP, 38/38 browser; newer deployments are not covered.
- SEO and QA Scheduler target and unrelated-resource simulations passed (2 allows, 2 denies).

## Additional runtime and reconciliation evidence — 2026-12-15
- Media cleanup, catalogue management, marketing ads, bulk control: 81/81 exact IAM simulations and 18/18 candidate/live authorization probes; code preserved. No provider, report, bulk, or customer mutations. Role source contract is in the accompanying PR.
- Razorpay provider read-only verified 5/5 captured, INR 353.44, no refunds or corresponding internal payment/attempt binding; resolution and sandbox callbacks remain open.
- Version retention is a preliminary non-deleting inventory; 72/72 reads completed in separate bounded batches.
- #3360 deployed digest readback passed; current exact-revision Cloud QA and fresh GET backup/restore remain open.

## 2026-12-15 Lambda-only migration evidence
- PSTN softphone v87: exact policy 17/17 (8 allow, 9 deny); candidate and live missing/invalid-auth 401, 4/4; unchanged code; rollback v86 exists. No provider invocation or browser token creation. Product-image-gen v181 verified concurrently, rollback v180 exists (#3380). 24 shared-role functions remain.

## 2026-12-15 06:57 UTC additional scoped runtime verification
Six migrations: voice-aws 103, rcs-send 106, dlq-replay 104, outbound-sms 102, sms-aws 108, rcs-dlr 107. 142/142 action/resource allow/deny cases, 24/24 candidate/live safe probes; all code SHA unchanged and immediate rollback versions exist. RCS DLR GET 200 and unsigned empty POST 503 match old baseline; no provider data or delivery mutation. 18 shared-role functions remain.

## Six-workstream readback — 2026-12-15
- Bulk PUT/DELETE production integration readback matched control alias; prod deployment kuilxy DEPLOYED; 5 direct unauthorized invocations 401. No authenticated/real-send acceptance. #3387 required CI passed and merged; exact post-merge deployment pending at readback (live 102/107/102).
- Eleven stale alias rollback references repaired with previous-live CloudTrail evidence; unchanged live target, all description readbacks matched; actual recovery tests pending.
- 78/78 DynamoDB active/PITR/deletion protection/backup records; 3/3 permanent buckets versioning, encryption and public-access blocks; GET completed-with-warning recovery point and prior checksum restore evidence. No root/runtime boundary change. **[Corrected 17 Dec 2026: 77 of 78 tables are in AWS Backup; the 78th, the evidence table, is not. 78/78 have deletion protection. See BLOCKERS.md, 17 Dec closure facts.]**
- Razorpay 5/5 captured and orders paid, INR 353.44; exact internal reference/attempt/payment/claim/audit lookups 0/5. No financial mutations.
- SES healthy and registered SMS/voice origins verified; all 10 queues empty. Four operational datasets fresh; BigQuery metadata accessible. No delivery certification from metadata alone. Cloud QA #44 succeeded before newer fix; exact-release acceptance still required.

## 2026-12-15 functional pass
- #3390 required Public release regression and three Analyze checks PASS, merged 816e8012a21b8b3fbbf930bccc20d583539e5404. Atomic runnable claim, scheduled job rejection, duplicate contact and report counts regression. Amplify #1531 SUCCEEDED. Production Lambda deploy acceptance not yet verified; release #466 running in last readback. No real send or job creation. Cloud QA #44 pins older 83d489b3...; do not reuse as current revision certificate.
- Retained rollback candidate versions 7/7 passed 14/14 missing/invalid auth probes. Full functional rollback not certified.
- Isolated payment PITR recovery PASS for exact November 27 attempt, historical PAYMENT_PAID / ORDER_FINALIZED, original live order/attempt/claim missing. No financial mutations. Temporary evidence table retained and deletion-protected. Further recovery copy call blocked.
## 2026-12-16 closure refresh (read-only)
- Production revision f22ea894 (#3400 V18 merged). Amplify #1552 SUCCEED, backend release #486 SUCCEEDED on f22ea894, Cloud QA #50 12/12 PASS pinned to f22ea894. Earlier c8cfdbd7 evidence (#1551, #485, Cloud QA #49) applies only to that revision. PR #3416 (qa/foundation-recovery-1551) merged 16 Dec 05:10 UTC; the 'open PR' note here is stale.
- Inventory unchanged: 72 Lambda functions, none on the shared role at $LATEST or the live alias as of 17 Dec (live read of all 72 functions); `wecare-service-api` runs on `wecare-service-api-scoped-role` (live v315), and five functions were scoped via #3430 and recorded in the manifest by #3435 (morning figure of six was superseded); 78 DynamoDB tables, 77 with PITR (exception: wecare-recovery-20261215-attempts-nov27, deletion-protected evidence table); three S3 buckets.
- Route authorization (scripts/audit_route_auth.py, 2 HTTP APIs): 364 routes = 2 (wecare-customer-web-auth) + 362 (wecare-digital-api). Live gateway read: 355 NONE + 9 JWT. Script classification of 340 non-preflight routes: gateway-authorized 9, gateway NONE with handler authentication 319, allowlisted public 11, OPEN 0, DANGLING 0, UNRESOLVED 1; the other 24 routes are OPTIONS preflight (GET /esg/v1/health to wecare-esg-materiality; handler source is not in this repository; unauthenticated read-only GET returned 404). Per-route fixture-based authorization acceptance is NOT done.
- Payment exception reconciliation: stack-wecare-digital-CommerceKeys holds seven `pay_` rows. Five are CAPTUREQUARANTINE rows (UNRESOLVED, acknowledged=false, INR 353.44, provider-captured, unrefunded). Two are PROVIDERPAYMENT claims bound to orders/attempts (PROVIDER_PAYMENT_CLAIM, matching two of the three attempts in the isolated recovery table). The earlier "seven potential exceptions" is those seven rows; the two bound claims are not exceptions. Attribution of the five still needs the Razorpay dashboard and an authorized operator. No mutation.
- Audit delivery: trail wecare-management-events is logging, multi-region, log validation on, last delivery and digest within the hour. Eight financial/audit tables record write-only data events to S3 (18 PaymentAttemptsTable UpdateItem events found in the latest 40 files). The trail has no CloudWatch Logs destination, so alarms such as wecare-financial-audit-write-failed come from application metrics, not from CloudTrail events. All 10 payment/audit alarms OK with SNS action.
- KMS key 95369e23 (MCP OAuth custody) is now Disabled and its scheduled deletion was CANCELLED (16-17 Dec 2026): wecare-arogya-booking still has APOLLO_TOKEN_KEY_ARN set to it, APOLLO_AUTOMATION_ENABLED=true, APOLLO_REGISTRY_TABLE pointing at the deleted wecare-workspace-mcp table, and role policy OwnedAppointmentDrafts allows kms:Encrypt/Decrypt on it. Disabled, so Apollo token decrypts fail. No DynamoDB table, grant or alias uses it. Owner decision pending: enable the key, or retire the Apollo/Gmail path (env vars and policy). An earlier 'deletion may proceed' was wrong.
- Functions without a live alias: arogya-booking (outside deploy fleet, 1 version), release-automation-trigger (EventBridge target, 1 version), get-miss-redirect (Lambda@Edge, 8 versions, uses versions not aliases), log-retention-enforcer (stack-managed schedule, 1 version), partner-token-refresh (scheduled, unqualified by design, 4 versions). All five already run on non-shared roles. Three have a single version, so there is no earlier version to roll back to.
- Cost Explorer 1-15 Dec: gross USD 150.15 (usage 75.67, flat-rate subscription 48.39, support 26.10), credits -150.15, net 0. No realized savings certified.

## 16 Dec 2026 — #1560 production and workspace candidate evidence

- Amplify #1560 SUCCEED `e9e7b4151ee801d0d125b8a0469b9e05c22b6697`; backend release #493 SUCCEEDED. Standard QA #51 (`wecare-cloud-qa:093f7fa6-00b3-4a58-bd4e-f7aa3e65575f`) pinned precisely that job/revision in QA_EVIDENCE. All 12 results PASS, 39/39 public HTTP, 38/38 anonymous browser at 390 px, 9 + 200 isolated business/auth fixtures with no blocked provider calls. Snapshot performance 0.75, accessibility 1, LCP 3900 ms, CLS 0.03845, TBT 234 ms (offline snapshot; not field scores). Scoped manifest scan HIGH/CRITICAL 0; native scraper image scan remains HIGH 13.
- Candidate validation #19 failed in the catalogue fixture because the router stub emitted no URL and expected per-popover listener removal. #3434 fixes this model and guards unknown route events. Exact candidate `7dac0b7f08e46ed63207be99621ec861dcfce4e1` passed full typecheck and provider-free workspace browser validation #20 (`wecare-cloud-qa-validation:0eacb94b-c208-4a5c-96a2-7ecec361efbb`), including desktop, phone, fold-RTL, catalogue, and data-region widths 280/390/768/1440/3840 px. No live staff authentication or physical-device claim.

## Combined shared foundation follow-up — 16 Dec 2026

- #3434 combined candidate validation #21 passed at `a1cb39e91eb7d6411cf539a8ef6a403c94bd2d3b`; merged after required CI. Amplify #1561 succeeded at `03942e5e979791dc02a11675ea88b3422f5237f9`. Backend/production exact-release QA remained pending at this checkpoint.
- Next candidate: five staff sources share strict page contract, cancellation, partial coverage and continuation; contacts/orders/links use existing authorization and bounded projection. Provider-free focused Python and Node fixtures passed locally before publication. Full CI and candidate/browser/production acceptance remain separate gates.

## 2026-12-19 V13 baseline gates (HEAD 3b886205d6384f28add6bbf7f7fd6d5f93a010e5)

Environment: Node v24.24.0, npm 11.4.2, Python 3.11.15 (CI uses 3.14, so Python results are VERIFIED_PASS on 3.11 only), local sandbox, no provider calls. Python deps installed in a venv outside the repo with `pip install --require-hashes --no-deps -r requirements-ci.txt` plus `pytest` (pytest is not in the hashed closure).

| Gate | Command | Verdict | Result |
| --- | --- | --- | --- |
| Install | `npm ci --no-audit --no-fund` | VERIFIED_PASS | 697 packages added |
| Typecheck | `npm run typecheck` (`tsc --noEmit`) | VERIFIED_PASS | exit 0, no errors |
| Lint | `npm run lint` (`eslint .`) | VERIFIED_PASS for errors; VERIFIED_FAIL against the "seven warnings" baseline | exit 0, 0 errors, 225 warnings (historical figure was seven). Rules: react-hooks/set-state-in-effect 146, react-hooks/exhaustive-deps 43, @next/next/no-img-element 26, @next/next/no-location-assign-relative-destination 6, import/no-anonymous-default-export 1, no rule id 3. The seven-warning baseline is not reproduced at this HEAD; the cause (rule set change versus new code) is UNVERIFIED. |
| Python tests | `python -m pytest` (pytest.ini, tests/python) | VERIFIED_PASS | 241 passed in 1.01s, 0 failed |
| Release contracts | `python scripts/check_release_contracts.py` with NEXT_PUBLIC_ENABLE_INVOICE_DOWNLOAD=true | VERIFIED_PASS | exit 0, full suite including checkout_release_check.py --source-only (pages 0, failures []) |
| PR contract runner | `python scripts/check_pr_contracts.py --base <sha>` | UNVERIFIED | Self-tests passed; the PR-scoped run needs an exact base SHA and a synthetic merge commit, so the full release suite above was run instead |
| Build | `npm run build` | VERIFIED_PASS | exit 0; sitemap 1470 URLs, blog search index 1424 posts, RSS 50 items; verify_static_seo failures 0; blog archive audit failures 0; editorial audit 1499 findings, 0 unresolved pages. Build left untracked `public/vendor/` (generated, not committed). |

Git ancestry: 885bb3b83 (PR #3564 merge) is an ancestor of HEAD. Commits 4608f4ae0e and 4b8edc2 are not present in this clone (`git cat-file -t` fatal: Not a valid object name): UNVERIFIED locally.

GitHub state refreshed with `gh api` (all merged, state closed):

| PR | Merge SHA | Merged at (UTC) |
| --- | --- | --- |
| #3564 | 885bb3b8347970317c357433854a8710895cab9c | 2026-12-18T14:37:06Z |
| #3567 | 0c35a221a71a6ed2b738771e15fc1232920f2e3f | 2026-12-18T15:06:44Z |
| #3569 | 359ce78b262eaccb297780c56fde3938aa4f549f | 2026-12-18T16:00:42Z |
| #3570 | b9d9813f076e389f9156a751a5abf53deb94c898 | 2026-12-18T16:02:10Z |
| #3571 | 77fe7a35c7fe5df93febc010d6b340e579d055b2 | 2026-12-19T00:47:56Z |
| #3574 | 63ac0667a9e3a0aaff0224b08a6bb44739b9508e | 2026-12-19T00:52:55Z |
| #3576 | 489708bb5c3cb205cc53a5953d296ccb7f240eec | 2026-12-19T00:57:52Z |
| #3578 | 3b886205d6384f28add6bbf7f7fd6d5f93a010e5 | 2026-12-19T01:02:23Z |

Open PRs: one, #3577 (`chore/remove-deleted-alarm-definitions`, "chore(alarms): remove definitions of alarms deleted live (owner decision)").

Alerts: code-scanning alerts API and Dependabot alerts API both returned HTTP 403 `{"message":"Github returned a client error."}`. Verdict BLOCKED for both (counts unknown).
