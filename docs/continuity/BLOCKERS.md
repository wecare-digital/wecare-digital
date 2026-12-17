# Current shared-platform closure gates — 2026-12-16

The root-cause fixes in #3394/#3395 are merged. Release infrastructure, targeted CloudTrail financial write auditing, audit-write-failure monitoring and cleanup log retention are configured live. No blanket production certification is claimed.

| Gate | State | Required remaining evidence / owner action |
|---|---|---|
| Financial recovery | BLOCKED / PARTIAL | Five captured payments, INR 353.44. One historical finalized attempt recovered; original live attempt/order/claim absent. Preserve isolated evidence; further restore batch blocked. Authoritative order/ledger/key recovery and duplicate-safe reconciliation by authorized operator. |
| Destructive cleanup | CONTAINED IN SOURCE | #3394 preview-only; verify live deploy. No destructive apply/legacy unconditional restore until reviewed write fence and recovery. Ordinary allowlisted cleanup unchanged. |
| Release reliability | LIVE CONFIG FIX | #3395 merged; stack UPDATE_COMPLETE, concurrency 1, abort guard present. Latest exact verified revision e9e7b415 / Amplify 1560 / backend #493 / Cloud QA #51 passed 12/12; payment metric delivery and authenticated rollback acceptance still separate. |
| Audit coverage | LIVE CONFIG FIX | Eight exact write-only table selectors, six metric filters and one alarm, cleanup logs 30d. Confirm actual delivered data events and notification path without fabricated financial activity. |
| Bulk jobs | PARTIAL | Routing and #3390 deployed; controlled authenticated complete lifecycle, including no duplicate sends. Prior blocked production probe must not be bypassed. Source follow-up (branch fix/bulk-job-recipient-access): worker dispatch fails closed unless `BULK_DISPATCH_APPROVED=true` (default off, in addition to SEND_MODE=LIVE; not deployed, so live worker still runs the old code); reports are aggregate counts only; cancel returns 503 if pending rows remain. Owner decision: deploy and set the flag only for an approved send test. |
| MatterCount | LIVE CONFIG FIX | Change set EXECUTE_COMPLETE; stack UPDATE_COMPLETE. POST /mattercount/v1 targets wecare-mattercount:live with JWT and aws.cognito.signin.user.admin scope. Authenticated acceptance still required. |
| IAM | DONE | 72/72 off the shared role. `wecare-service-api` live v315 on `wecare-service-api-scoped-role` (2026-12-17, code = v314, rollback alias live -> 314). See "2026-12-17 resolution" below. |
| Scraper image | PARTIAL | Live alias v10 serves candidate-7fc5c6cc3c16-b57 sha256:c4a0464888866989c3911d85fcbf575212adfbbdf809de8170d9615a1aea343a (17 Dec): ECR scan COMPLETE 13 HIGH, 28 MEDIUM, 1 LOW (previous live v9 sha256:2f0960854422caf83fe8c8d9f31067ac7a67bd3bb3e1cfed7ecfe174b2601971 had the same 13/28/1; rollback = alias to v9). All 13 HIGH are bookworm krb5/sqlite3 with no fix (Debian tracker: open); the release gate now fails any fixable HIGH/CRITICAL and tolerates only these via digest-keyed `docs-scraper/scan-allowlist.json` (expires 2027-01-16). Browser smoke passed in build. Open: a rebuild yields a new digest, so the automated release fails the gate until a fresh scan's allowlist is committed; HIGH remain until Debian ships krb5/sqlite fixes. |
| Recovery | PARTIAL | GET backup completed with eight skipped restricted objects; protected isolated restore passed. Resolve coverage without weakening access. Bahrain (me-south-1) is opted out (`DISABLED`, 15 Dec), not an open owner decision; no digest exists for that region. |
| Auth/provider acceptance | BLOCKED | Approved staff/customer accounts and test recipients; no real customer charge/refund/send. |
| Rollbacks | PARTIAL | 11 original historical versions absent, 11 replacements active, seven candidates passed 14 auth checks. Positive recovery tests/artifacts still needed; no pruning. |
| Analytics/GCP | PARTIAL | Four private operational exports fresh (12 hourly objects each on 15 Dec through 11:55 UTC); legacy Meta Glue table no longer present. Private-only write grant verified; former public-prefix versions 1–3 are not rollback candidates. BigQuery two datasets/three views confirmed; actual Cloud Run deployment unverified. |
| FinOps | PARTIAL | Cost baseline verified; Support/Kiro and merge cadence decisions remain. Dec 1-16 gross USD 154.90, fully offset by credits; no realized savings. No subscription changes asserted. |
| 33 projects | PARTIAL / DEFERRED | Shared exact-revision QA #51 passed; individual source review recorded for all 33, no individual fully certified. See PRODUCT-STATUS.json and PROJECT-ACCEPTANCE-20261215.json. |
| Owner-approved exceptions | DEFERRED | Maintain access, root/non-root, MFA and RCS signing exceptions and Lightsail as recorded. No credential rotation, history rewriting or removal without explicit authorization. |

Do not restart completed IAM/QA/cleanup work simply because historical notes contain older counts. See [NEXT-SESSION-PROMPT.md](NEXT-SESSION-PROMPT.md) and [PENDING-AUDIT-20261215.md](PENDING-AUDIT-20261215.md).

See also [PENDING-AUDIT-20261216.md](PENDING-AUDIT-20261216.md) for subsequent corrections and evidence.

## Release evidence for #1551 — 16 Dec 2026

Cloud QA #49 matched production `c8cfdbd78342563075434ba2636732e4908070db`. Public manifest results exclude native OS findings. Separate validation #17 succeeded after the F004/F005 repair. Require fixture-specific evidence before signing off browser acceptance. Any newer deployment requires its own QA.

## Historical release evidence — 15 Dec 2026, 11:59 UTC

V17 (#3397) merged after exact CI success; Amplify #1538 and release automation #472 succeeded. Cloud QA #46 pins #1538 `913d3d42f8ef5cd3850c2061b038f315e2f4df82`, 12/12 standard checks. See PROJECT-ACCEPTANCE-20261215.json for scoped gate evidence; no individual certification inferred. Separate validation #14 still failed on F004/F005 browser fixtures; candidate repair requires exact synthetic browser validation. Live Docs scraper v4 ECR digest `sha256:00984839ea3fc033b1b111d437bc382edb7b73aaa92a9967f8e2c6603473e19e` scan COMPLETE: 12 HIGH, 17 MEDIUM, 1 LOW. Scoped manifest scan does not cover native OS image findings. Retain scan gate; earlier Debian 13 trial had 17 HIGH and was refused. IAM 18/72 shared; finance, rollback and restricted recovery gates unchanged. No production mutation or exception change in this audit.

## Corrections and latest evidence — 16 Dec 2026 (audit, read-only; details in PENDING-AUDIT-20261216.md)
- Shared role: 1 function live, `wecare-service-api` (6 at the morning audit; 5 migrated by #3430; verified live 16 Dec). me-south-1: opted out/DISABLED. CloudTrail `validate-logs` (01:44–04:14 UTC) passed, 3/3 digests and 156/156 log files, digests fresh.
- Cloud QA #49 passed 12/12 on `c8cfdbd78` and #50 on `f22ea894` (Amplify 1552, release 486). Build `sourceVersion` is None; the revision pin is from the `QA_EVIDENCE` log line. Checks are public/synthetic and do not open the staff SearchModal, Modal stack or Confirm dialogs.
- API routes 364 (355 NONE, 9 JWT), static source review 2026-12: 39 public-by-design (24 OPTIONS), 15 customer-token, 298 staff-role, 12 provider-signed, 0 internal. The earlier '287 needs review' tally is superseded: every route has a source-verified control in docs/continuity/API-AUTHORIZATION-REGISTER.json except 9 `/esg/v1` routes whose handler source is not in this repo (8 behind gateway JWT, `GET /esg/v1/health` open; still `gap: true`). No live 401 probes yet. `POST /vayulok/environment` now has fail-closed per-IP (default 20) and global (default 500) daily caps in the handler; they take effect only after `python scripts/provision_vayulok_environment.py` (adds `dynamodb:UpdateItem` on the RateLimit table and the cap env vars).
- docs-scraper image scan 13 HIGH / 26 MEDIUM / 1 LOW (Debian base: krb5, sqlite3, libfontenc, libtirpc, pango; earlier note said 12 HIGH krb5/sqlite3) with no fixed base image; trixie is worse; any Dockerfile change breaks the release scan gate. Owner options: accept, change the gate to compare fixable CVE sets, or move to Debian 13 after that gate change. #3421 merged but its candidate scan is unproven.
- 33 projects: 20 pending, 7 partial, 5 deferred, 1 unverified, 0 certified; 2 PASS evidence records; `source` gate has no evidence for any project. PRODUCT-STATUS.json (`a2ff2e69`, 14 Dec) and PROJECT-ACCEPTANCE-20261215.json (`913d3d42`, 15 Dec) differ in stamp only; statuses agree.
- PRs: #3419 merged (search contracts); #3416 open (search continuation, invoice writes).

## Current verification — 16 Dec 2026

- #1560 / `e9e7b4151ee801d0d125b8a0469b9e05c22b6697`, backend #493 and standard Cloud QA #51 SUCCEEDED (12/12, 39/39 HTTP, 38/38 anonymous browser, 209 isolated fixture tests; QA completed 08:48 UTC). Snapshot performance 0.75, accessibility 1.00, LCP 3900 ms. See TEST-RESULTS.md.
- PR #3416 merged. Candidate #3434 includes complete explicit bounded search continuation, failed-cursor retry, old-query/revoked-access result clearing, exact-index continuation and shared-overlay route fixture repair. Candidate validation #20 passed at `7dac0b7f08e46ed63207be99621ec861dcfce4e1`: desktop/phone/fold-RTL, workspace data regions 280–3840 px and catalogue lifecycle. Production browser and authenticated/device gates stay distinct.
- Live 72/72 off the shared role (superseded 71/72 as of 17 Dec; see "2026-12-17 resolution"). The shared role `wecare-digital-lambda-role` must NOT be retired: retained Lambda versions <= v314 of `wecare-service-api` (rollback alias target 314) and the six retained replacement versions listed under Rollbacks still execute as it, and the signer trust still lists it. The signer-trust decision is a distinct gated operation. The overlapping IAM manifest PRs #3431/#3432 were closed and superseded by merged #3435; no bypass. Preserve retained rollback roles.
- API authorization register #3428 records 364 routes, 12 successful sampled denial probes, nine ESG handler-source gaps. No new mutating or provider-side probe. See API-AUTHORIZATION-REGISTER.json.
- All 33 projects reviewed individually at representative source/entry-point level, with route-specific anonymous evidence where applicable. 0 certified; authenticated, device, provider, provenance and recovery gates remain as applicable. Keep deferred and explicitly not-launched projects unchanged.

## Subsequent consolidated release and inventory — 16 Dec 2026

- #3434 merged normally after required CI and separate validation #21 passed at `a1cb39e91eb7d6411cf539a8ef6a403c94bd2d3b` (combined exact candidate). Amplify #1561 succeeded at `03942e5e979791dc02a11675ea88b3422f5237f9`; backend #494 and exact production QA were pending at this evidence checkpoint. Do not inherit QA #51 as certification of #1561.
- Verified 78 active DynamoDB tables in total: 77 production plus 1 isolated evidence table `wecare-recovery-20261215-attempts-nov27`. All are deletion-protected; the 77 production tables have PITR enabled and are enrolled in backup. The evidence table deliberately lacks PITR/backup enrollment. 43 tables are empty (not 22). Backup vault locked with 2,683 recovery points at inventory time. This is metadata evidence, not a restore proof. Eight restricted GET-backup objects and 11 missing original historical versions remain separate gaps.
- Five staff record search sources now have a common projected, bounded, query-bound continuation contract in the next candidate (invoices, submissions, contacts, orders and links). Exact identifier/phone indexes are reused where available. Broad text search remains bounded scan-based, not a full-text index or global relevance service. Keep the partial-results state truthful; no unbounded reads or extra grants.
- 50 Amplify branches, seven auto-build enabled at inventory. Preview cleanup is subject to retention, ownership and deployment dependency review; do not delete branches as part of the shared search release.


## 17 Dec 2026 — coordinated F003 migration preparation (source-only; not applied)

- F003 staff-download signer is independently owner-gated. The Service API source at `3000bcf42b44b88533fb4c5733218041317b913f` already defines `f003SignerPreflight`: a direct-invocation-only STS assumption with a deny-all session policy, no document access, no credential output and only a boolean availability result. It is **not** a substitute for authenticated authorization/real recovery acceptance.
- Final cutover order: (1) read exact live alias and $LATEST configurations, code hashes/revisions, current signer trust and identity/boundary/S3/KMS policies; identify the actual new scoped role and retain the old role and version; (2) review an exact new-role assume grant for the dedicated signer and a trust delta admitting that one exact role principal while preserving the exact existing rollback principal and existing conditions; reject wildcard/account-wide expansion or policy drift; (3) obtain explicit approval, run existing policy simulation including deny cases and validate both old and new runtime contexts with the existing deny-all preflight on qualified versions; (4) only after required candidate and review gates, publish code-identical scoped-role version and move the live alias with its recorded RevisionId, keeping the previous version and principal; (5) re-read alias/trust/policies and run authorized synthetic no-document-access preflight and missing-auth denial probes. Any failure aborts cutover or restores the recorded prior alias/trust configuration through the authorized rollback, without pruning versions or changing customer access.
- Current migration script has no approved `wecare-service-api` manifest entry. Do not run it for this function, infer the policy from the broad shared role, or use a different tool to bypass previous blocked operations. AWS account access is pending reconnection; exact live policy comparison, role existence, simulation, signed-off change set and cutover are unverified.

### Owner decisions and diagnostic follow-up — 17 Dec
- Owner explicitly authorized the coordinated F003 signer trust / exact Service API scoped-role cutover **only after** live policy review, required authorization and rollback/candidate checks pass. AWS reconnection is still required; approval does not certify or bypass those gates.
- KMS key 95369e23 (old MCP OAuth custody) is Disabled and its scheduled deletion was CANCELLED on 16-17 Dec 2026 (live `kms describe-key` 17 Dec: KeyState Disabled, no DeletionDate, 0 grants), because `wecare-arogya-booking` still references it (`APOLLO_TOKEN_KEY_ARN`, `APOLLO_AUTOMATION_ENABLED=true`, role policy `OwnedAppointmentDrafts`). Owner decision pending: enable the key or retire the Apollo/Gmail path (env vars and policy). No enablement or integration change has been made.
- Live-lab measurement tooling now includes Home, Shop and Relay OS and three independent cold samples per profile/route, per-page build-identifier matching, LCP element/resource timing, and median/range output. Source-only revision/statistics fixtures passed. No live run or performance-regression conclusion yet; compare exact production releases with the same profile and avoid treating offline snapshot scores as field metrics.

### 17 Dec 2026 live recheck and F003 review proposal

Amplify 1562 succeeded on 3000bcf. Latest successful runs were backend 495, production QA 53, validation 23, MatterCount 39 and scraper 51. These predate this PR. The deployed scraper digest still has 13 HIGH, 27 MEDIUM and 1 LOW findings.

Only wecare-service-api among 72 functions uses the shared role. Alias live points to 314 without weighted routing. Its code hash matches $LATEST and both use the shared role. Keep 314 and its dependencies. The expected wecare-service-api-scoped-role does not exist. The service-api release role trusts CodeBuild and must never be admitted as the execution role.

The existing managed policy F003ServiceApiAssumeDownloadSigner v1 allows sts:AssumeRole on the exact signer only for the unqualified Service API lambda:SourceFunctionArn and explicitly denies other sources. Preserve both statements and verify the effective grant on the candidate. The signer has one inline policy F003NativeVersionOnly for s3:GetObjectVersion on eight restricted object patterns and no attached managed policies. No direct document grant is proposed.

For offline review, pipe a fresh signer IAM GetRole JSON response to python scripts/plan_f003_signer_trust.py. It rejects baseline drift and previews adding exactly the proposed execution role ARN to the existing ArnEquals list with the old role retained. Run python scripts/test_f003_signer_trust.py for synthetic checks. This preview cannot verify role existence or authorize deployment. Before applying anything, complete the execution permission manifest review, verify the new role and all upstream gates above, and re-read the signer immediately before change. If rollback is needed, route back to verified 314 and confirm original preflight and endpoint behavior before reverting trust, only if it still matches the reviewed candidate. Stop on drift. No AWS mutations performed.

### 17 Dec 2026 — #1563 production verification and open gates

Amplify 1563 and backend 496 succeeded on 4885ba52a2f52045ebe494dccecd7ec6352edb7a. Production QA 54 (3cb1fb6f-2a12-425c-9b3b-43d867ed4d20) pinned the job and SHA. All 12 checks passed including 39/39 HTTP routes, 38/38 anonymous browser routes and 209 isolated fixtures. The acceptance ledger references the exact release only where applicable. None of the 33 projects has passed every required gate.

Validation 25 (78e549a8-794a-4341-bc3b-ef47d82c7304) used the private build evidence and verified each page. Three fresh Chromium contexts per route and profile produced the following LCP values in ms.

| Route | Desktop median (range) | Mobile profile median (range) |
|---|---:|---:|
| Home | 324 (308–556) | 536 (520–568) |
| Shop | 304 (300–400) | 532 (520–612) |
| Relay OS | 320 (300–392) | 592 (572–612) |

Home painted text as the largest element in all six samples. The intercepted mobile loads do not demonstrate the configured bandwidth in practice. These are controlled observations only. QA 54 Lighthouse separately scored the offline Home mirror at 62 performance, 100 accessibility and 10.95 s LCP. The mirror serves decoded bodies without compression or caching. Its global stylesheet was 384,943 bytes with 357,933 unused on the captured page and an estimated 2,401 ms blocking cost. Test compressed replay and route-specific CSS against the same capture before changing the shared shell. No field regression claim.

Service API remains on version 314. The offline role proposal in scripts/plan_service_api_role.py is outside the deployable manifest. Access Analyzer returned no findings for its execution trust or identity policy. Named DynamoDB indexes were active. IAM custom simulation allowed manual file GET/PUT and denied version and delete access. It denied all four operations on a native document example. The existing managed F003 grant produced explicitDeny for the expected source function as well as the missing and other-source controls. This fails the positive gate. Verify qualified runtime behavior, policy context, historical document prefixes, boundaries and the full permission set with the reviewer before any write. Preserve both the trust and alias until approval and runtime verification. No signer assumption, role creation or cutover performed.

The deployed linux image digest 6fe3c87f2370dc48bbf2af46e3c9ab67b2e24352568995bb311a4d5b5e16508e has 10 HIGH krb5 findings and three HIGH sqlite3 findings, 27 MEDIUM and one LOW. A missing or mismatched scan baseline must block deployment. No image remediation claimed. Require a verified patched package or base, browser smoke and digest-specific scan.

Read-only recovery checks found five unresolved, unacknowledged captures in CommerceKeys. Razorpay confirmed all five captured, 35,344 paise total, zero refunded. Obtain authoritative attribution before any ledger change. The 16 Dec GET backup reports SUCCESS after a 15 Dec partial-object warning. Object-level coverage of eight prior exceptions remains unproven. All eleven retained replacement versions in CLEANUP-STATUS are active. Original versions remain absent. Six replacements use the shared role (catalog, marketing, notification worker, image generation, SMS AWS and WhatsApp calling). Retain that role and validate positive recovery independently.
## Live figures read 16 Dec 2026 (read-only)
- Lambda: 941 published versions. Three live aliases have no earlier version to roll back to: `wecare-customer-web-auth`, `wecare-mattercount`, `wecare-esg-materiality`.
- `POST /whatsapp-voice/transcribe` gap: the live `wecare-whatsapp-voice` role has no transcribe/translate grant and the shared role never had one either, so the route cannot have worked via the role. Granting it is an owner decision; no grant made.
- CloudFormation stack `wecare-workspace-mcp` is DELETE_COMPLETE.

## 2026-12-17 resolution (owner: "fix all in one go")
**F003 Service API scoped role.**
- Created `wecare-service-api-scoped-role`. Trust: lambda.amazonaws.com with `aws:SourceAccount`. Inline policy `service-api-runtime` = `scripts/plan_service_api_role.py` plus two gaps found by a handler call-coverage review: `dynamodb:BatchGetItem` on OrderTable (`handler.py` `_list_documents`) and `s3:GetObject` on `secure/d/public/drop-docs/flow/*` (flow drop-docs download URLs). Attached `F003ServiceApiAssumeDownloadSigner` before the trust edit.
- Signer trust `wecare-f003-staff-download-signer` now admits [shared role, scoped role] (`scripts/plan_f003_signer_trust.py`, baseline precondition matched).
- Candidate v315 (same CodeSha256 as v314) on the scoped role: signer preflight `signerAvailable: true` from real runtime credentials. IAM simulation cannot evaluate `lambda:SourceFunctionArn`, so its failure was a false negative.
- Five internal reads (/documents, /faq, /orders, /drafts, /appointments) were byte-identical on v314 and v315. API Gateway-shaped unauthenticated probes returned 401 on both versions.
- `live` moved 314 -> 315. Live API probes `GET /wa-business/documents|orders|faq` and `DELETE /wa-business/faq/x` returned 401. 0 functions remain on `wecare-digital-lambda-role`.
- Rollback: `aws lambda update-alias --function-name wecare-service-api --name live --function-version 314`. Keep the shared-role ARN in the signer trust until the first real staff download on v315 is confirmed; then remove it.
- Probe note: a direct invoke without API Gateway context is treated as internal (middleware design), and one such probe created a test FAQ row, which was deleted immediately (FaqTable readback: 0 remaining).
- 18 Dec repo evidence (this PR): `scripts/plan_service_api_role.py` (aligned by #3468) equals the live inline policy `service-api-runtime` exactly (17 statements, compared statement by statement against `get-role-policy`); manifest entry `wecare-service-api` and `service_api_cases` added to `scripts/migrate_lambda_scoped_role.py` and wired into the verifier; `scripts/test_service_api_role.py` covers the shape and both extra grants. Simulation against the live role: 100 cases (52 allow, 48 deny incl. shared-role PassRole/AssumeRole, other Lambdas, secrets, KMS, native drop-docs objects), 0 mismatches. The F003 signer `sts:AssumeRole` is supplied only by the managed policy `F003ServiceApiAssumeDownloadSigner`, so it is not inline; its SourceFunctionArn condition remains proven by the runtime preflight, not the simulator.
- The two grants not in `plan_service_api_role.py` at the 17 Dec review are confirmed needed by current source and kept: `dynamodb:BatchGetItem` on OrderTable (`amplify/functions/core/service-api/handler.py` line ~994, order-number labels in `_list_documents`) and `s3:GetObject` on `drop-docs/flow/*` (`handler.py` `_get_document_download_url` presigns any stored document key; `flows/drop_docs.py` line ~517 writes WhatsApp flow uploads under `drop-docs/flow/`). No live policy change.
- PR #3447 (F003 simulator root cause, HOLD) is superseded by this evidence; its finding is retained above.

**docs-scraper HIGH CVEs accepted.**
- 13 HIGH in Debian bookworm `krb5` 1.20.1-2+deb12u5 (10) and `sqlite3` 3.40.1-2+deb12u2 (3). The Debian tracker lists no bookworm fix; ECR basic scan gives no fixed-in version.
- Exposure: the image runs no KDC or kadmin, and Kerberos is never negotiated against the allow-listed host. The sqlite3 findings are in the CLI, session and FTS5 paths, which the function never reaches; Chromium bundles its own SQLite.
- Reachability: the function is Admin-only behind 4 API routes and a daily EventBridge rule, with no inbound listener, and AWS_* variables are stripped from the browser environment.
- Re-check after each Debian point release. Keep the candidate-digest ECR gate as is.

## 17 Dec 2026 closure facts (added 04:44 UTC read; each item is new or corrects an earlier line)
Where this section disagrees with earlier text in this directory, this section is newer. Nothing below certifies a project; 0 of 33 are certified.
### Live shared-role truth (read 2026-12-17 04:44 UTC, us-east-1)
- `lambda list-functions`: 72 functions; **0** have `wecare-digital-lambda-role` on `$LATEST`. Of the 72, 67 have an alias `live`; for all 67 the version behind `live` uses a role other than the shared role (`wecare-service-api` live v315 on `wecare-service-api-scoped-role`). The other five have no `live` alias (arogya-booking, release-automation-trigger, get-miss-redirect, log-retention-enforcer, partner-token-refresh) and none uses the shared role. The 72/72 claim above is confirmed, not rolled back. The role itself and the signer trust entry for it are still retained for rollback.
### API authorization register (#3428 and later)
- `docs/continuity/API-AUTHORIZATION-REGISTER.json`, generated by `scripts/audit_api_authorization_register.py`: 364 routes = 298 STAFF, 39 PUBLIC, 15 CUSTOMER-OWNER, 12 PROVIDER-SIGNED, 0 INTERNAL. Gateway auth 355 NONE, 9 JWT.
### ESG handler review (`wecare-esg-materiality` v2)
- Handler source reviewed (it is not in the repository). Staff-pool JWT is required on 8 routes; `GET /esg/v1/health` is unauthenticated and returns no tenant or internal data. Tenant is fixed. Admin/Operator/Viewer groups are shared with the workspace. Review uses four-eyes. Runtime role is tight.
- Open improvements: ESG-specific groups, evidence ownership metadata, per-actor draft quota with rollback on failure, audit of evidence access and draft generation, route throttle on `/health`, and committing the source to the repository. This supersedes the "nine handler-source gaps" wording in the register summary only for the auth finding; the source-in-repo gap stays open.
### Backups and recovery
- **Correction:** 77 of 78 DynamoDB tables are in AWS Backup. The 78th, `wecare-recovery-20261215-attempts-nov27` (isolated evidence table), has deletion protection, PITR disabled, and a native backup `payment-evidence-nov27-20261215`. All 78 have deletion protection. Any "78/78 in AWS Backup" statement is wrong.
- Scheduled GET recovery point of 2026-12-16 05:00 UTC completed without a warning. The 2026-12-15 05:00 and 2026-12-14 11:10 points completed with failed-object warnings.
- Vault `wecare-backup-vault` lock is **governance** mode. Moving to compliance mode is irreversible and is an open owner decision. Vault notifications now include `S3_BACKUP_OBJECT_FAILED`.
- Deletion protection is on six log groups: contacts, waba-management, razorpay-webhook, messages-delete, invoice-engine, system-cleanup.
### KMS key 95369e23 (Apollo/MCP OAuth custody)
- Scheduled deletion was **cancelled**; the key is **Disabled** (no encrypt/decrypt). It is still referenced by `wecare-arogya-booking` (`APOLLO_TOKEN_KEY_ARN`) and by backup recovery points. This replaces the earlier note that the pending-deletion schedule was retained. Apollo retire-or-keep is an open owner decision.
### Integrity, regions
- CloudTrail us-east-1: digest hash chain contiguous, 58/58 log hashes matched. RSA signature validation (`aws cloudtrail validate-logs`) is still to run with network access.
- me-south-1 is account-level DISABLED by root `DisableRegion` on 2026-12-15 12:05 UTC; not changed since.
### Payments
- Razorpay provable set is 5 quarantine captures, INR 353.44. The older "7" was 5 + 3 - 1 and is not reproducible. An authorized provider listing is needed. No financial writes.
### Release and dependency state
- docs-scraper candidate #3421 merged (-1 HIGH, +0 new). The release gate, not the merge, decides deployment. This closes the "candidate scan unproven" note for #3421; the accepted 13-HIGH exposure above is unchanged until a deployed digest shows otherwise.
- `npm audit` reports 0 after #3420.
- PR #3416 was merged by account `wecare-digital` at 2026-12-16 05:10 UTC without exact-head QA. Acceptance of #3416 content is **pending** until QA evidence matches its exact head.
### FinOps (Dec 1-16)
- Gross USD 153.38: Kiro 51.61, Amplify 33.43, Support 26.10, CodeBuild 17.58, CloudWatch 4.19. Realized savings USD 0. Amplify 704 jobs, 75 failed. CodeBuild 639 builds, 62 failed. (Supersedes the USD 154.90 figure above; it does not change any tier.)
### Open owner decisions (not decided here)
Support plan, Kiro tier, release batching, Bahrain (me-south-1 stays account-level DISABLED unless the owner decides otherwise), Apollo/KMS, vault lock mode (governance to compliance, irreversible), Amplify auto-branch, test identities and recipients, retired workspace stack.
### Blocked acceptance (needs approved identities or fixtures; none claimed done)
Staff and customer login with MFA/OTP, Vault, CRM isolation, catalogue, bulk-job lifecycle (worker `SEND_MODE=LIVE`), WhatsApp and Flows, RCS, SES, voice, mobile, analytics, AI/WebMCP, Cloud Run weather.


### 17 Dec 2026 — indexed staff search audit (source-only)

Contacts now resolve a complete Meta BSUID through the active `bsuid-index` (exact, case-sensitive, discovery only; base-row recheck of active status as for email). Verified live with DescribeTable: every other searchable field that has an active GSI (order shortId/customerPhone, submission submissionNumber/orderId/phone, invoice referenceId, contact email/phone) was already an indexed exact lookup. Remaining scans are free-text/substring and fields with no GSI: order orderNumber/customerName, submission requestId/referenceId/customerName/subject, invoice invoiceNumber/customerName/customerEmail/customerPhone/paymentId, contact name/username/tags/customerUuid, link title/originalUrl/shortUrl. Invoice search is in the payment function and was not changed. No index, table or IAM change.
