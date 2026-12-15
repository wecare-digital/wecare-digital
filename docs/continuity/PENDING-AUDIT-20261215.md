# Pending audit — 2026-12-15 (about 01:40 UTC)

Live read-only checks on account 775261844268 (us-east-1) plus GitHub. Supersedes the open-item lists in earlier trackers.

## Closed since 2026-12-14
| Item | Evidence |
|---|---|
| DynamoDB recovery settings | All 78 tables have PITR and deletion protection (74 script-managed set 12-14; the 4 CloudFormation tables are now also ENABLED) |
| S3 consolidation | 3 buckets remain; see `docs/execution/s3-three-bucket-consolidation-20261215.md` |
| CloudTrail | Delivers to `wecare-digital-get/secure/d/internal/audit/cloudtrail`; validation chain restarted about 01:25 UTC; history before 00:11 UTC kept only in the 90-day Event history |
| Release concurrency regression test | #3316, #3317 |
| Dependency highs | npm and pip: 0 high/critical; Dependabot: 1 low; secret scanning: 0 open |
| One-off CodeBuild projects | 5 deleted |
| Repository weight | 163 obsolete files (37.0 MB) removed from the working tree; release contracts pass before and after |

## Open — fixable without owner input
| ID | Severity | Item | Next action |
|---|---|---|---|
| CQ-1 | High | 52 open CodeQL alerts: 47 `py/clear-text-logging-sensitive-data` (28 in Lambda code, 19 in scripts), 2 weak hashing, 1 DOM XSS (`src/components/TemplateSender.tsx`), 1 double escaping, 1 URL substring check; 1 medium stack-trace exposure | Triage each alert with `scripts/triage_codeql_logging.py`; fix real leaks; dismiss false positives with written reasons |
| P0.4 | Medium | Cloud QA must pass against the exact deployed revision. Amplify jobs 1487 (RUNNING) and 1488 (PENDING) were in flight at audit time; last 3 QA runs passed but on earlier revisions | After 1488 succeeds, run or await `wecare-cloud-qa` and match `QA_EVIDENCE revision=` to the Amplify job's commit |
| I-1 | Medium | `wecare-digital-lambda-role` shared by 42 of 72 functions | Split by function group with `scripts/migrate_lambda_scoped_role.py`, one function per PR |
| S-2 | Medium | Live probe covered GET and safe POST routes only | Probe PUT/PATCH/DELETE without credentials (status codes only) |
| C-1 | Low | 5 IAM roles left from deleted CodeBuild projects | Delete after owner OK (IAM change) |

## Open — needs owner decision or input
| ID | Severity | Item | What is needed |
|---|---|---|---|
| I-2 | High | IAM user `wecare-user`: AdministratorAccess, console password, no MFA | Remove admin, add MFA, or delete the user |
| I-5 | Medium | No account password policy | Approve a policy (it applies to IAM console users only) |
| S-3 | Medium | Sinch RCS webhook has no signing secret; POST returns 503, delivery events accepted unverified | Set the signing secret at Sinch and in `wecare/sinch/rcs` (a secret change) |
| SH-1 | Low | Security Hub not enabled | Approve (paid service, small cost) |
| P1.8–P1.10, P1.13 | — | Cognito OTP/MFA, Vault download, Razorpay sandbox, messaging delivery | Test accounts, sandbox event, approved recipients |
| COST | — | Dec 1–14 gross USD 135.98 (net 0 after credits): Kiro 45.16, Amplify 29.80, Business Support+ 26.10, CodeBuild 16.21. Budget USD 200 with 80 % actual and 100 % forecast alerts (1 subscriber each). Lightsail voice bot running | Decide on Support plan, Kiro capacity and the Lightsail instance |

## Deferred by owner
Credential and key rotation (root key, `wecare-admin` key unused since 2026-10-08, Razorpay), Git history rewrite, non-root connector replacement.

## Repository state
1 remote branch, 0 open PRs at audit time. Repository has 1,793 tracked files after cleanup.

## Remediation readback — 2026-12-15
- Owner explicitly deferred non-root operational access. Keep it outside active closure; credentials remain unchanged.
- Translation execution-role migration verified on the served version, with successful catalogue probes before and after alias movement. Previous version retained for rollback. Other shared-role migrations remain separate.
- Fresh CloudTrail digest signature and referenced log hashes verified across 33 of 34 enumerated regions; one region had no fresh digest at the time of the check. Existing shared-role audit-prefix isolation was added through the managed guard and verified by identity-policy simulation, preserving prior controls.
- Both booking/retry-ledger deployed stack templates and live table recovery/deletion protections rechecked aligned after concurrent infrastructure remediation. Customer session TTL source reconciliation is distinct.
- Twelve no-token/invalid-token read-only handler fixtures rejected access. This does not certify all routes or authenticated ownership.
- Bounded provider/payment reconciliation returned unresolved exceptions; retain private evidence and do not fabricate transaction records. Live staff/customer/recipient acceptance and exact latest-release Cloud QA remain independent gates.
## Execution update — 2026-12-15 about 02:15 UTC
| ID | Status | Evidence |
|---|---|---|
| CQ-1 | PASS (pending re-scan) | 53 open alerts reviewed one by one at analysed commit d1340d51. 3 real: js/stack-trace-exposure in `gcp/vayulok-weather-insights/server.mjs` (BigQuery error text returned to clients when DEBUG_SCHEMA=1), js/double-escaping in `scripts/check_green_ledger_ui.mjs`, py/incomplete-url-substring-sanitization in `scripts/stale_link_audit.py`; fixed in #3330 (merged). 50 dismissed as false positives with a per-alert reason (masked phones, 16-digit Meta business ids, secret field names, truncated fingerprints, classified error codes; HMAC-SHA256 appsecret_proof; React `img src` after an https check). The 3 fixed alerts close on the next CodeQL run. The Cloud Run weather service needs its normal deploy to pick up the server.mjs change. |
| P0.4 | PASS | `wecare-cloud-qa` build 502363e1 started after Amplify job 1491 (commit 110f3da7) succeeded; `QA_EVIDENCE job=0000001491 revision=110f3da7d2009137d8998f24dc72a5b26a191ba1`; all 12 checks PASS (revision and headers, 39-route inventory, browser smoke, accessibility/performance, Bruno, Lighthouse, k6, Trivy, isolated business regressions). Mocked/isolated checks are not live customer acceptance. |
| S-2 | PASS | All 63 unauthenticated PUT/PATCH/DELETE routes and the 4 ANY routes (8 method probes) on API zllr9lrg7j return 401 with no credentials and an empty body; path parameters used non-existent ids. Before probing, every target handler was checked to authenticate before any non-OPTIONS branch. Correction: the `catalogLifecycle`, `customerCommand` and `catalogService` internal actions do have the `requestContext` guard (written as `key in event`); the earlier note was a scan artefact. |
| I-1 | IN PROGRESS (other session) | A parallel session is migrating functions (site-language done; `wecare-payments-read-scoped-role` created 01:40 UTC, function not yet moved). Not touched here to avoid conflicting changes. 41 functions remain on the shared role. |

## Further execution readback
- Release #1492 succeeded. Normal exact-release QA was started; verify the final run evidence before declaring it passed.
- Payment reader live alias moved from version 105 to 106 with unchanged code and dedicated read-only permissions. Three candidate and three post-alias fixtures passed (missing record and missing/invalid token). Prior version retained for rollback. No real staff session was exercised.
- This review adds read-only verification of the deployed payment reader policy, removes raw payment reader exception details from client responses/log messages, and explicitly rejects HTTP-shaped events for three internal WhatsApp dispatch arms. CI and normal backend deployment readback are separate gates.
- Other shared-role migrations, live business acceptance, regional audit exception and verified artifact retirement remain open. Keep private reconciliation and billing data outside public source.

## Execution update — 2026-12-15 about 02:45 UTC
Owner decision (15 Dec): accept and stop tracking `wecare-user` admin/MFA (I-2), the account password policy (I-5), the Sinch RCS signing secret (S-3) and the Lightsail voice bot.

| ID | Status | Evidence |
|---|---|---|
| C-1 | DONE | Deleted 5 IAM roles from the removed CodeBuild projects after confirming no remaining project uses them (last used 2026-11-25 to 2026-12-06; inline policies removed first; no instance profiles). |
| S-4 | PASS | Source reviewed: `docs-scraper` requires Admin after OPTIONS; `blog-public` is GET-only and published posts only; `catalog-media` is GET-only for a validated file name; `seo-tools` serves only its public blog GET without auth and requires Admin for everything else. |
| CQ-2 | FIXES MERGED; final scan gate | A wider CodeQL scan raised 12 new alerts. #470 (substring host check) and #471/#472 (double unescape) fixed in merged #3335; conflicting duplicate #3336 closed without merge. #467/#468 (TLS check off only for the fixed loopback snapshot) and #469, #473–#478 dismissed with reasons. #426, #432, #466 confirmed closed after #3330. |
| COST | NO CHANGE NEEDED | All 98 log groups have retention (3–30 days; 469 MB stored). Every secret was accessed recently. ECR has lifecycle rules. 5 customer KMS keys are in use (DNSSEC signing and token custody). |
| SH-1 | DECLINED | Security Hub CSPM needs AWS Config recording, a new recurring cost; GuardDuty (0 open medium+ findings) and IAM Access Analyzer stay on. Revisit if compliance reporting is required. |
| I-1 | IN PROGRESS (other session) | 40 functions remain on the shared role; `wecare-payments-read` has moved. |
| Support plan, Kiro | OWNER ACTION | Not changeable via API. Business Support+ is about USD 26 per half month; downgrading to Basic is done in the AWS Support Center console. Kiro capacity is managed in the Kiro account. |
| P1.8–P1.10, P1.13 | BLOCKED | Need test staff and customer accounts, a Razorpay sandbox event and approved message recipients; not fabricated. |

## Current execution readback
- Conversation metadata `live` v96 uses a dedicated scoped role with unchanged code; previous v95 retained. All 12 permission simulation groups, five candidate and five live fixtures passed. Real authenticated staff write acceptance remains separate. The read-only policy verification and offline regression are maintained in existing scripts.
- All 57 qualified API targets resolve to active served versions. 364 routes total; 214 use the shared role at their served target; 39 functions remain on the shared role at $LATEST. Seven unqualified integrations are confined to docs-scraper, seo-tools and MatterCount. Do not equate route counts or marker presence with authorization certification.
- Bahrain is enabled but fresh digest delivery remains unavailable. The prior 33-region integrity samples are not a full chain certification. Two CloudFront deny statements were safely consolidated using an exact statement/resource equivalence proof, policy validation and live readback; all other statement scopes preserved. Further Sid-managed compaction requires source-writer reconciliation.
- Complete final-revision QA after concurrent releases stabilize. Do not rerun already-passed release suites unnecessarily.
- URL shortener `live` v100 now uses a dedicated role, with v99 retained for rollback. Twelve permission simulation groups and six candidate plus six live fixtures passed. No link or click records written. No application behavior changes.

## Final remediation pass — 2026-12-15 about 03:15 UTC
| Area | Status | Evidence |
|---|---|---|
| CodeQL | PASS | 0 open alerts. #3336 superseded by merged #3335 (closed, not merged). |
| Unqualified API integrations | ACCEPTED (by design) | 3 remain, not 7: `wecare-seo-tools`, `wecare-docs-scraper`, `wecare-mattercount`. None has an alias; their release paths (SEO deploy, docs image update, MatterCount release) publish to `$LATEST`, so `$LATEST` is the served version. Qualifying them needs alias management in those release paths first. |
| Shared-role migrations | IN PROGRESS (other session) | 39 functions remain on `wecare-digital-lambda-role`; another session migrated `wecare-conversation-meta` at 02:56 UTC. Not touched here to avoid conflicting changes. |
| CloudTrail Bahrain (me-south-1) | BLOCKED | Region is opted in, but the multi-region trail has never written a log or digest for it (none in the old bucket or the new prefix; 33 regions have digests). Regional API calls from this tooling time out. If the region is unused, opting out removes an unmonitored region at no cost; not done because its contents cannot be listed. Latest trail digest delivery 02:35 UTC, no error. |
| Backup and recovery | PASS | 5 restore tests in 7 days completed (S3 ×2, DynamoDB ×3); temporary restores already removed (0 temp tables, 3 buckets). 152 DynamoDB backup jobs completed in 48 h. `wecare-digital-get` last good recovery point 2026-12-14 12:20 (an 11:10 job was stopped by a user, PARTIAL). Data consolidated into it after 12:20 is first covered by the 05:00 UTC daily run. |
| Razorpay quarantined captures | BLOCKED (attribution) | 5 rows (not 3) `CAPTUREQUARANTINE#…`, all `UNRESOLVED`, written 2026-11-30 06:44 by the historical reconciliation audit: INR 250.00, 100.00, 1.22, 1.22, 1.00 (35,344 paise, no refunds). No match by reference, payment id or provider order id in Orders, PaymentAttempts, Payments, Invoices or ServiceRequests. Attribution needs the Razorpay dashboard or API (notes, customer contact); this tooling cannot reach Razorpay. Rows left unacknowledged. |
| Container image | ACCEPTED RISK | Live `wecare-docs-scraper` image has 12 HIGH OS CVEs (krb5 ×10, sqlite3 ×2, libfontenc) with `apt-get upgrade` already in the build; Debian bookworm had no fixed packages at build time. Fix path: move to a newer base after a test build of the Playwright dependency install. Function is Admin-only and fetches allowlisted documentation. |
| Lambda layers | PASS | `cryptography` 50.0.2, `pillow` 13.0.0, `pypdf` 7.2.0: no known vulnerabilities (pip-audit). |
| Mobile | PASS | Android AndroidX/AGP/Google services/Cordova framework: 0 OSV records. iOS uses Capacitor 8.6.3 and npm-installed plugins (npm audit: 0 high/critical). |
| Cloud Run weather fix | BLOCKED | Merged in #3330. No gcloud or GCP access in this environment, and no Cloud Build check on GitHub, so the deploy cannot be triggered or verified here. |
| Cognito, Vault, Razorpay sandbox, messaging acceptance | BLOCKED | No approved test identities, sandbox event or recipients available. Not simulated. |
| Lambda versions | FOLLOW-UP | 5,770 published versions (5.4 GB code, no storage charge; account limit 75 GB). Recommend a keep-newest-N plus alias-targets retention step in the release path. |
| GitHub storage | NO ACTION | 134 workflow artifacts (339 MB) and 233 caches (2.1 GB), within free limits and auto-expiring. 1 other remote branch belongs to active work. |
## Remediation pass — roles, cleanup, KMS (2026-12-15 about 03:40 UTC)
| Area | Status | Evidence |
|---|---|---|
| Shared-role migrations | 4 more PASS | #3342: `wecare-voice-cdr-read` v101→v102, `wecare-template-analytics` v99→v100, `wecare-automation-rules` v95→v96, `wecare-billing` v100→v101. Per function: IAM simulation PASS, code SHA unchanged, unauthenticated probe 401, internal read-only GET 200 under the new role, `verify` PASS. Rollback = `update-alias live` to the previous version. 34 functions remain on the shared role. |
| Next migration candidates | PENDING | `wecare-messages-read` (6 tables + S3) and `wecare-crm` (4 tables + crm helpers) need individual review; senders, payment and voice paths last. Rarely invoked functions surface a missing grant late; add them only with an internal data-path check like the one above. |
| One-off CodeBuild projects | REMOVED | `wecare-f003-release-acceptance-20261201` and `wecare-f003-parser-build-20261130`, their two service roles and two empty log groups. No repo references, triggers or runs since 2 Dec; the parser-probe Lambda they served no longer exists. `wecare-mattercount-release-20261211` kept (documented MatterCount rebuild path). 5 projects remain. |
| KMS key `761820db…` | KEEP | `alias/wecaredigital`, SIGN_VERIFY, Route 53 DNSSEC signing key (signing events today). All 5 customer keys are in use. |
| Old layer versions | NO ACTION | python3.12/3.14 layer versions attached to no function; kept because `deploy_all_lambdas.py` compatibility code references them and they cost nothing. |
