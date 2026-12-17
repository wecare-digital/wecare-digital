# Pending audit corrections — 2026-12-16

Read-only audit of AWS account 775261844268 (us-east-1) and the repository at `origin/wecare.digital`, run about 04:45 UTC on 16 Dec 2026 (audit C: AWS, routes, IAM, CloudTrail, acceptance register; audit D: Cloud QA builds). No AWS mutation, push, credential access or exception change was made. This file corrects stale facts in [PENDING-AUDIT-20261215.md](PENDING-AUDIT-20261215.md) and [BLOCKERS.md](BLOCKERS.md); where they disagree, this file is newer. Owner-accepted exceptions (root/IAM user MFA, password policy, RCS signing, Lightsail, Security Hub off) are not re-raised.

## 1. Corrected facts

| Topic | Older text | Verified 16 Dec 2026 |
|---|---|---|
| Lambdas on `wecare-digital-lambda-role` | 13, 18 or 9 remaining | **6**: `wecare-notification-worker`, `wecare-outbound-whatsapp`, `wecare-partner-onboarding`, `wecare-whatsapp-voice`, `wecare-whatsapp-calling`, `wecare-service-api`. Source: `lambda list-functions` (audit C counted 72 functions in the account; the other 66 use their own roles). |
| me-south-1 (Bahrain) | "BLOCKED, owner decision" | Region is opted out: `aws account get-region-opt-status` = `DISABLED`. The opt-out was done on 15 Dec (recorded in PENDING-AUDIT-20261215.md) after the AWS Health event said resources there cannot be restored; reversible with `aws account enable-region`. No owner decision is pending. |
| CloudTrail | Integrity not freshly proven | `wecare-management-events` (multi-region, started 2026-09-28, logging). `LogFileValidationEnabled=true`. `validate-logs` for 01:44–04:14 UTC on 16 Dec passed: 3/3 digest files, 156/156 log files. Latest digest 04:35 UTC, checked 04:43 UTC; no delivery or digest errors. 33 digest region folders; none for me-south-1 (never existed), so that region's integrity cannot be shown. |
| Cloud QA | #46 on 913d3d42 | **#49** SUCCEEDED (04:12–04:17 UTC), pinned to `c8cfdbd78342563075434ba2636732e4908070db`, 12/12 checks. **#50** SUCCEEDED (from 04:29 UTC), pinned to Amplify 1552 / `f22ea8946`, same 12 checks. CodeBuild `sourceVersion` is `None` for these builds; the revision pin comes from the `QA_EVIDENCE` log line (`job=0000001551 revision=c8cfdbd…`, `QA_PREFLIGHT PASS/MATCH`). #49 was not stale when run: Amplify job 1552 started at 04:23 UTC, after #49. |
| API routes | 364 routes, 355 NONE, 9 JWT | Unchanged and confirmed: two HTTP APIs (`wecare-digital-api` 362 routes, `wecare-customer-web-auth` 2). All 362 main-API integrations resolve to `:live`; "7 unqualified" was fixed on 15 Dec by the MatterCount change set. |

### Cloud QA scope
Per-check results for #49 (all PASS): production revision and headers; public route inventory 39/39; browser smoke 38/38 at 390 px; axe 0 violations at 1440 and 390 on 2 pages each; Bruno local and public health; Lighthouse local fixture (a11y 1.0) and application snapshot; k6 local and snapshot load; Trivy HIGH 0 / CRITICAL 0 (scoped); isolated authenticated business regressions; OTEL 12/12 spans. All checks use public pages or synthetic fixtures. **None opens the staff SearchModal, the Modal stack or Confirm dialogs**, so the overlay and search UI work (#3410, #3411, #3417) has no browser acceptance in Cloud QA.

## 2. API route authorization (static classification, no live probes)

Gateway authorization is NONE on 355 routes by design; auth happens in handlers (`lambda_utils.middleware.require_auth`, `customer_auth`, `customer_session`, signature helpers). The classification is from the route table plus a static scan of handler code. **No unauthenticated 401/403 probes were sent**, so every "handler checks auth" statement is a code finding, not a measured response.

| Class | Routes | Meaning |
|---|---|---|
| A. Public by design | 22 | Webhooks with signature checks (WhatsApp inbound, Razorpay, Plivo x5, Sinch RCS x2), health, FAQ, blog-public, catalogue and short-link reads, site-language |
| B. Customer-token / pre-login | 22 | 20 on the main API (checkout, my-orders, my-invoice, profile, registration, email verification, secure-files customer routes, service requests) plus `POST /auth/step` and `GET /auth/state` on customer-web-auth |
| OPTIONS preflight | 24 | Unauthenticated by design; must stay NONE |
| C. Needs review | 287 | Staff, admin, ops or abuse-prone routes with gateway auth NONE. 77 are destructive or send/spend routes |

Class C is concentrated in these route groups (counts): whatsapp-business-api 58, service-api 33, whatsapp-template-management 18, commerce 18, waba-management 14, partner-onboarding 11, whatsapp-calling 11, secure-files 10, voice-aws 8, sms-aws 8, contacts 7, whatsapp-voice 9, plus smaller groups (bulk, DLQ replay, system-cleanup, messages-delete, push, RCS, docs-scraper, SEO, CRM and others).

The 77 destructive/send/spend routes include: `clear-all` and `clear-logs` deletes, `/system-cleanup`, `/media/cleanup`, `/dlq/replay`, `DELETE /contacts|/messages|/scheduled|/partners/tenants`; sends (`/email/send`, `/sms/send`, `/rcs/send`, `/whatsapp/send`, `/push/send`, `/bulk/create`, `/voice-aws/call`, `/partners/send`, `/wa-business/direct-send|marketing-message`); partner top-ups; docs scrape and AI image generation. Catch-alls `ANY /wa-business/{proxy+}`, `/seo-tools/{proxy+}` and `/whatsapp/{proxy+}` make any new sub-path public at the gateway.

Specific review items:
1. **`POST /vayulok/environment`** has no auth helper; its only guard is a browser `Origin` check, which a non-browser client can forge. It calls Google Maps Platform with the account key, so it is a billing path. It has a request-size cap and per-provider cooldown but no per-caller rate limit. **A spend cap or rate limit is an owner decision and is not decided here.**
2. Product image generation (3 routes): confirm the guard is a staff check, not only CORS.
3. Staff-intent `secure-files` routes share a Lambda with public customer download routes; the per-route role check is the only barrier.
4. `GET /docs/sources|changelog`: confirm they do not expose internal source lists.
5. `POST /pstn/token`: confirm staff-only.
6. Plivo routes verify signatures in code; confirm the `wecare/plivo-answer` signing secret is set.

No per-route intended-public baseline file exists in `docs/continuity`; only counts are recorded. Next step (not done): commit the A/B lists as a baseline, probe the 77 routes from a controlled client (read-only variants first), then attach the Cognito JWT authorizer route by route. Do not apply a blanket authorizer: OPTIONS and customer-token routes must stay NONE.

## 3. Shared Lambda role: remaining six

Draft least-privilege action/resource proposals for each of the six exist in the audit evidence; they are **not applied** and must be confirmed with Access Analyzer policy generation or a staged deploy with alarms. Points to carry forward:
- `wecare-whatsapp-voice` calls Transcribe in source, and none of the role's 30 policies (10 managed, 20 inline) grants `transcribe:*`. Either the path is dead or failing; check logs before scoping.
- `notification-worker` and `outbound-whatsapp` form an invoke chain (worker → outbound-whatsapp → whatsapp-business-api); scope them together.
- `service-api` assumes `role/wecare-f003-staff-download-signer`; policy `F003ServiceApiAssumeDownloadSigner` already exists, and the signer trust references the old role principal, so change both together.
- Broad grants (`sms-voice:*`, `ses:Send*`, `bedrock:*`, `social-messaging:*`, `polly:*`, DynamoDB on all `stack-wecare-digital-*`, whole-bucket S3) can be removed only after these six move. Do not retire the role while retained versions depend on it.

## 4. docs-scraper image (container CVEs)

Live image has 12 HIGH and 17 MEDIUM in the ECR scan (krb5 and sqlite3 in Debian bookworm). No available base image fixes them: bookworm has no fixed package, and Debian 13 (trixie) was rated worse (17 HIGH; refused by the gate). The audit finding is that any Dockerfile change breaks the release scan gate as it stands. PR #3421 (merged 16 Dec; removes unused X11 font utilities) is expected to reduce 12 → 11 HIGH with none added; that has **not** been proven by a real amd64 build and candidate-digest scan, and the live image does not change until a candidate passes the gate.

Options for the owner (not decided here):
1. Accept the residual bookworm findings (no fix exists) and keep the gate unchanged; Dockerfile changes then only ship if they add no HIGH/CRITICAL.
2. Change the gate to compare sets of **fixable** CVEs (ignore findings with no available fix).
3. Move to Debian 13 after the gate change in option 2.

## 5. Revision stamps

`PRODUCT-STATUS.json` is stamped as of 2026-12-14 with source revision `a2ff2e69…`. `PROJECT-ACCEPTANCE-20261215.json` carries common evidence revision `913d3d42…` (Amplify #1538, Cloud QA #46, 12/12 checks, HTTP 39/39, browser 38/38, 209 isolated fixtures). The stamps differ because the files were written on different days; they are not alternative claims about one build. Project statuses match exactly across the files (0 mismatches). Both stamps are now behind the live release (`f22ea8946`, QA #50). Neither JSON was altered; evidence for the newer revisions is recorded here and in BLOCKERS.md.

## 6. 33-project acceptance state

20 pending, 7 partial, 5 deferred, 1 unverified; **0 certified**.
- Pending: WEC-01, 02, 07, 08, 09, 11–23, 29, 32.
- Partial: WEC-00, 03, 05, 06, 10, 25, 28.
- Deferred: WEC-04, 24, 26, 27, 30.
- Unverified: WEC-31.

Only 9 per-project evidence records exist: 2 PASS (WEC-00 and WEC-32, both exact-release only) and 7 PARTIAL (WEC-01, 02, 03, 07, 08, 09, 28). 24 projects have no evidence record. **The `source` gate has no evidence record for any of the 33 projects.** Common missing gates are browser, authorized (real session or approved account), device, provenance and sandbox, by project; the per-project table is in the audit evidence and should be copied into `PROJECT-ACCEPTANCE-20261215.json` only when evidence is recorded.

## 7. Pull requests (as of 16 Dec 2026)

| PR | State | Subject |
|---|---|---|
| #3419 | merged 04:40 UTC | Pin staff server-search contracts in release checks (authz/search contracts) |
| #3417 | merged | V18 bounded-coverage status and explicit continuation acceptance (search) |
| #3411, #3410 | merged | Shared overlay stack, query tables, tokens; shared search coordinator |
| #3418 | merged | Closure evidence refresh for `f22ea894` |
| #3420 | merged | Narrow bare excepts, log swallowed history writes, semver ReDoS patch |
| #3421 | merged | docs-scraper: remove unused X11 font utilities (see section 4) |
| #3416 | **open** | Preserve search continuation and handle unconfirmed invoice writes safely (`qa/foundation-recovery-1551`) |

No open PR for accessibility or overlays exists; the overlay work (#3411) is merged, and Cloud QA does not exercise it (section 1).


## Subsequent exact source-to-live IAM verification — 16 Dec 2026

Reviewed the overlapping #3431/#3432 manifest changes against the current main revision and read the five deployed scoped-role inline policies. All five complete policy documents exactly match the corrected manifest: notification-worker (15 statements), outbound-whatsapp (18), partner-onboarding (14), whatsapp-voice (14) and whatsapp-calling (16). The source correction removes `sqs:ChangeMessageVisibility` from notification-worker and Transcribe/Translate/transcription-prefix grants from whatsapp-voice, which were already removed from live policies; it does not enable dormant transcribe or alter IAM. Retain the current F003 signer-trust blocker and existing rollback principals. No invocation or permission mutation performed.

Preview review: 50 Amplify branches, exactly one production and 49 DEVELOPMENT. 43 previews have auto-build disabled; six previews have it enabled (docs/validation-evidence-step, fix/inbox-header-contact-phone, fix/v18-bounded-continuation-and-fixture, fix/v18-search-coverage-acceptance, qa/foundation-recovery-1551, security/scoped-roles-data-tools). These are retention-review candidates, not proved deletable; no preview deletion or release-gate change. Prefer one reviewed integration release at a time, pin exact candidate QA and exact deployed QA, and avoid overlapping production releases, redundant builds and destructive cleanup.
- 17 Dec 2026 (live evidence, scoped-role manifest): `wecare-service-api` (live alias v315, `wecare-service-api-scoped-role`) now has a MANIFEST entry in `scripts/migrate_lambda_scoped_role.py` that matches the live policy statement for statement (inline policy renamed from `service-api-runtime` to `function-scoped-access` with the same permissions; only the Sids `OwnLogs`/`ActiveTracing` became `OwnLogGroupOnly`/`XRayWrite`); the attached `F003ServiceApiAssumeDownloadSigner` is the one tolerated managed policy. `verify wecare-service-api` = PASS; live invoke of `f003SignerPreflight` returned `signerAvailable: true`, GET `/faq` and `/service/history` 200, an API-shaped unauthenticated GET 401; Lambda `Errors` 0 and `Throttles` 0 over 53 invocations and no AccessDenied in the log group since 03:42 UTC. `wecare-whatsapp-voice` (v119): POST `/whatsapp-voice/transcribe` grants added as separate statements `TranscribeStart` (pinned by condition to `OutputBucketName=wecare-digital-get` and `OutputKey=secure/d/public/whatsapp/transcriptions/*`), `TranscribeStatus` (`transcription-job/wecare-*`), `TranslateText` (`*`, no resource-level support) and `TranscriptionOutput` (S3 Get/Put/Delete on `whatsapp/transcriptions/*` only); simulation 29 allow / 24 deny PASS; unauthenticated probe 401. No real transcription was run.
