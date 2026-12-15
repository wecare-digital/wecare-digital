# Consolidated closure tracker — 2026-12-14

Single execution tracker. Evidence is from live read calls and one set of low-risk DynamoDB changes made this session. Account 775261844268, us-east-1. No credential, key, secret or connector was rotated, revoked or changed. No customer data was read.

Status values: PASS, PARTIAL, FAIL, BLOCKED, DEFERRED, N/A.

## Baseline (rediscovered)

| Item | Historical | Fresh | Result |
|---|---|---|---|
| API Gateway routes | 364 | 364 (362 main API + 2 customer web auth) | matches |
| Lambda functions | 72 | 72 | matches |
| DynamoDB tables | 78 | 78 | matches |
| Routes without gateway authorizer | n/a | 355 (353 main + 2 web auth) | see S-1 |
| NAT gateways, VPC endpoints, ENIs, Elastic IPs, EC2 | residual SMS ENIs/VPC | none; only the default VPC remains | resolved |
| Lightsail instances | n/a | 1 (`wecare-voice-bot-nano`, nano_3_0, running) | see C-3 |
| S3 buckets | n/a | 7, all with encryption and full public-access block | PASS |
| Backup | n/a | 1 locked vault, 2,675 recovery points, plan daily (35 d) + monthly (365 d, cold after 90 d), 0 failed jobs in 14 d | PASS |

Not re-counted this session: 33 projects and 39 page entries (repo records only, unchanged).

## Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| S-1 | Medium | 355 of 364 routes have no gateway authorizer; auth is enforced in handlers. Static scan: 64 of 71 handlers contain an auth or signature marker. Destructive routes (`system-cleanup`, `messages-delete` clear-all) require Admin, staff-pool token, enrolled MFA and a single-use confirmation token. The 7 handlers without a marker (`customer-web-auth`, `catalog-media`, `get-miss-redirect`, `notification-worker`, `blog-auto-audit`, `blog-public`, `whatsapp-analytics-export`) look public or internal by design but are not individually proven. No gateway authorizer changes were made, to avoid breaking public and webhook routes. | PARTIAL |
| S-2 | Medium | `scripts/audit_route_auth.py` over both HTTP APIs (364 routes): 0 OPEN, 0 DANGLING, 1 UNRESOLVED (`GET /esg/v1/health` -> `wecare-esg-materiality`, source not located), 9 allowlisted public routes. Live unauthenticated GET probes through `https://wecare.digital/api` on 20 routes: 18 returned 401, 2 returned 200 (`/ecommerce/service-prices`, `/esg/v1/health`, both intended public); `/auth/state` returned 404. Non-GET routes were not probed live because a miss could delete data. | PARTIAL |
| D-1 | Medium | 70+ DynamoDB tables had no point-in-time recovery; 15 had no deletion protection. | RESOLVED for 74 script-managed `stack-wecare-digital-*` tables (PITR on all 74; deletion protection on the 11 that lacked it). Total table data is about 10 MB, so PITR cost is negligible. |
| D-2 | Low | The 4 CloudFormation-managed tables (`wecare-arogya-bookings`, `wecare-mattercount`, `wecare-workspace-mcp`, release-automation RetryLedger) were re-checked later on 2026-12-14: PITR ENABLED and deletion protection True on all 4. `wecare-mattercount` source (`amplify/infra/mattercount-private-drafts.json`) already sets PITR true; the other three stack templates were not compared to live. The first three now also carry tag `backup=daily` (added 2026-12-14), so AWS Backup selects them. | PARTIAL (source parity of 3 stacks unverified) |
| D-3 | Low | The live PITR and deletion-protection changes are not yet in the table-creation scripts. Source and live differ until the scripts are updated, and a script that recreates a table would not carry these settings. | OPEN |
| B-1 | Info | Vault is locked; recovery points exist. Isolated PITR restore test passed for `wecare-mattercount` (latest restorable time into a temporary table: key schema `owner`/`snapshot` and item count 3 matched the source; temporary table deleted). One small table only: other tables and S3 restores with checksums were not tested. | PARTIAL |
| V-1 | Resolved | Dependency scan: root npm lockfile 0 high/critical (1 low); `tools/mattercount-ocr` 0; `requirements-ci.txt` and `requirements-dev.txt` no known vulnerabilities (pip-audit); open Dependabot alerts: 1 low. The earlier "12 high" finding no longer reproduces. Container images, Lambda layers and mobile packages were not scanned. | PASS (scope as stated) |
| R-1 | Resolved | Release concurrency: #3316 (wait for docs image build slot) and #3317 (regression test `scripts/test_docs_release_concurrency.py`, registered in `check_release_contracts.py`) are merged. 4 tests pass locally. | PASS |
| S3-1 | Info | No lifecycle rules on any of the 7 buckets, and versioning is on for 6. No version or object inventory was taken, so no deletion was performed. | DEFERRED |

## Cost (AWS Cost Explorer, USD)

| Month | Gross usage | Kiro | Support | Credits | Net |
|---|---|---|---|---|---|
| Oct 15–31 | 75.20 | 0 | 13.12 | -88.32 | 0 |
| Nov | 57.13 | 191.15 | 2.79 | -251.07 | 0 |
| Dec 1–13 | 61.61 | 41.94 | 26.10 | -129.65 | 0 |

Credits cover all charges, so net spend is 0. Gross spend is not 0 and would be the real bill without credits. Do not treat the credits as savings.

| ID | Item | Evidence | Action |
|---|---|---|---|
| C-1 | CodeBuild up from 0.62 (Nov) to 15.71 (Dec 1–13) | `wecare-release-automation` ran about 100 builds in 4 days (16/30/22/32 per day); docs-scraper image build (MEDIUM compute) ran 8 builds on 12-13 | #3316 should reduce retries. Re-measure in a week. Possible follow-up: batch release automation. |
| C-2 | Business Support+ is 26.10 for Dec 1–13, the third largest line after Kiro and Amplify | Usage-based plan | Owner decision. Not changed. |
| C-3 | Lightsail nano instance (about 2–5 per month) | Running, named voice bot | Owner decision. Not changed. |
| C-4 | Kiro 41.94 (Dec) and 191.15 (Nov) | Subscription | Owner decision. Not changed. |
| C-5 | Amplify 28.00 (Dec), 24.41 (Nov) | Build minutes | Reduce by avoiding unnecessary production builds. |
| C-6 | Secrets Manager 3.37 and KMS 1.70 (Dec) | Not inspected for unused secrets | DEFERRED; deleting secrets is hard to reverse and credentials are out of scope. |
| C-7 | Budget `wecare-monthly-gross` 200 USD, 1 anomaly monitor | Exists | PASS. Not verified that alert subscribers are configured. |

## Not performed this session

Each needs approval, test accounts, provider sandbox access or a dedicated session. None is marked complete.

| Task | Status | Blocker |
|---|---|---|
| P0.1 Replace root AWS connector | BLOCKED | Current access still works as the root user. A non-root role was not created: the owner excluded key changes, and a role needs a decision on who assumes it. |
| P0.4 Final Cloud QA at the exact deployed revision | PARTIAL | QA CodeBuild projects exist (`wecare-cloud-qa`: 22 pass, 12 fail across history; 9 runs on 12-14). The result for the current commit was not matched to the deployed Amplify job. |
| P1.8 Cognito OTP/MFA | BLOCKED | Approved test accounts and recipients. |
| P1.9 Vault authenticated download, cross-owner denial | BLOCKED | Approved test sessions. |
| P1.10 Razorpay checkout, callback, reconciliation | BLOCKED | Sandbox events or approved test evidence. Credentials unchanged; rotation DEFERRED by owner. |
| P1.11 Git history credential cleanup | DEFERRED | Owner excluded credential rotation; history rewrite is not safe before rotation. |
| P1.12 Obsolete S3 release cleanup | DEFERRED | Needs version inventory, deletion manifest and dependency check. |
| P1.13 WhatsApp, Sinch RCS, email, voice delivery | BLOCKED | Approved test recipients. |
| P1.14 Glue/Athena queries | PARTIAL | `SELECT count(*)` succeeded on all 5 tables of `wecare_analytics` in workgroup `wecare-analytics-governed`. Data quality, permissions and result accuracy not audited. |
| Isolated DynamoDB/S3 restore test | PARTIAL | DynamoDB: one table restored and verified (see B-1). S3 restore not run. |
| Accessibility, performance, mobile checks, container/layer scans | NOT RUN | Not part of this session. |

## Additional verified items (later 2026-12-14)

- CloudTrail `wecare-management-events`: logging, multi-region, log file validation on, no KMS key.
- GuardDuty: 1 open low finding, `Policy:IAMUser/RootCredentialUsage` (the CLI session is the root user). Clears when a non-root path is approved (P0.1).
- Cognito: staff pool MFA OPTIONAL, customer pool MFA OFF; both with deletion protection. MFA enforcement not changed (lock-out risk, untested).
- CloudFront: 3 distributions; the `/get` origin uses the default CloudFront certificate, so TLSv1 minimum is an AWS default.
- Lightsail `wecare-voice-bot-nano` (52.3.44.165) is the target of `sip.wecare.digital` with ports 5061/tcp, 10000/udp and 80 open. Treat as the SIP/voice endpoint; do not shut down without owner confirmation (C-3).
- CloudWatch: log group `/aws/lambda/wecare-bulk-job-control` had no retention; set to 30 days (rollback: `aws logs delete-retention-policy --log-group-name /aws/lambda/wecare-bulk-job-control`).
- Secrets Manager: 10 secrets, none with rotation enabled; rotation DEFERRED (credentials excluded).
- Release automation: builds #414 and later ran after #3316 without the concurrency failure.

## Rollback for this session's AWS changes

- PITR off: `aws dynamodb update-continuous-backups --table-name <t> --point-in-time-recovery-specification PointInTimeRecoveryEnabled=false`
- Backup tag removal (3 tables): `aws dynamodb untag-resource --resource-arn <arn> --tag-keys backup`
- S3 versioning on `wecare-digital-mta-sts` was enabled; it can be suspended with `aws s3api put-bucket-versioning --bucket wecare-digital-mta-sts --versioning-configuration Status=Suspended`
- Deletion protection off: `aws dynamodb update-table --table-name <t> --no-deletion-protection-enabled`

## Readiness for the deferred development phase

Not yet certified. The shared-platform checks above are incomplete (see "Not performed"). Do not start the 33-project phase until P0.4 and the P1 acceptance items pass or the owner accepts them as deferred.

## Update: CodeBuild review (same day)

| ID | Finding | Status |
|---|---|---|
| Q-1 | `wecare-cloud-qa` failures: 12 of 34 historical builds. Most (11-Dec) were manual runs while the QA script was being written. The scheduled 03:30 run on 14-Dec failed all production-dependent checks using the older script (`274018…`). The project now carries the newer script (`a78b76…`), and every run since 09:30 on 14-Dec passed (latest at 23:16). Cause of the 03:30 failure was not isolated (an AssertionError on the first production check). The next scheduled run is the real confirmation. | PARTIAL |
| Q-2 | The 06:19 manual run failed only the browser smoke and accessibility checks; all other checks passed. | resolved by later passes, cause not isolated |
| C-8 | Deleted 5 unreferenced one-off CodeBuild projects (secure-files, wa-template-registry, request-audit, payflow-source-gate, inbox-delete). No schedules, no policy references, no builds in progress. Their IAM roles remain (some can update Lambdas); delete them as a follow-up. Summary stored privately outside the repo. Cost impact is small (idle projects cost nothing); the gain is less standing deploy permission and clutter. | DONE |
| C-9 | Remaining 7 projects: cloud-qa, cloud-qa-validation, release-automation, docs-scraper-image-build (all CloudFormation-managed), plus mattercount-release, f003-release-acceptance, f003-parser-build (referenced in `amplify/infra/*` docs; kept). | — |

## Update: API handler authorization, effective IAM and S3 (2026-12-15)

### API handler authorization (live, unauthenticated, status codes only)
Method: 91 GET routes and 52 POST routes without a gateway authorizer were called with no credentials and an empty body. No sends, deletes, cleanups, checkouts, login/OTP flows or provider calls were probed (excluded by name; DELETE/PUT/PATCH not probed). Response bodies were not retained.

| Result | GET (91) | POST (52) |
|---|---|---|
| 401 | 86 | 48 |
| 403 | 1 | 1 |
| 200 | 5: `/seo-tools/blog-public`, `/ecommerce/service-prices`, `/site-language/languages`, `/esg/v1/health`, `/webhook/sinch-rcs` (verification GET). All public by design. | 0 |
| Other | 0 | `/partners/embedded-signup` 400 (documented public onboarding endpoint; server-side OAuth code exchange); `/wa-business/flow-data` 432 (Meta's signature-failure code, correct); `/webhook/sinch-rcs` 503 (see S-3) |

Static scan of 59 Lambdas behind the API: every function with unauthenticated routes has an auth or signature marker in its source, except `wecare-docs-scraper`, `wecare-blog-public`, `wecare-catalog-media`, `wecare-seo-tools` (no source mapping in `deploy_all_lambdas.py`; not individually reviewed). Mutating routes that were excluded from probing (send, cleanup, delete, checkout, calling, flows/publish, etc.: 59 POST paths) are covered by source review only for `system-cleanup` and `messages-delete`.

| ID | Severity | Finding | Status |
|---|---|---|---|
| S-2 | Medium | GET and a safe subset of POST routes verified live. DELETE/PUT/PATCH and side-effect routes not probed. | PARTIAL |
| S-3 | Medium | Sinch RCS delivery webhook (`wecare-rcs-dlr`): no `webhook_secret` in secret `wecare/sinch/rcs`. Without it, signatures cannot be checked and `MESSAGE_DELIVERY` events are accepted unverified (by design in source). A forged request could alter delivery statuses. Fix needs the signing secret configured at Sinch and in Secrets Manager. | OPEN, needs owner (secret change; not done) |
| S-4 | Low | `wecare-docs-scraper`, `wecare-blog-public`, `wecare-catalog-media`, `wecare-seo-tools` not mapped to source in the deploy script, so handler auth was not reviewed. | OPEN |

### Effective IAM
| ID | Severity | Finding | Status |
|---|---|---|---|
| I-1 | Medium | `wecare-digital-lambda-role` is shared by 42 of 72 functions (31 distinct roles overall). It has 18 inline and 10 attached policies, 92 distinct inline actions, `dynamodb:Scan`/`DeleteItem`, Secrets Manager read (guarded by `wecare-shared-role-secret-guard`) and SMS/voice/WhatsApp actions on `Resource: *`. No `*:*` or service-wildcard actions on any of the 31 Lambda roles. Splitting by function group is the fix; large change, not made. | OPEN |
| I-2 | High | IAM user `wecare-user`: AdministratorAccess, console password last used 2026-09-25, no MFA, no access keys. | OPEN, needs owner decision |
| I-3 | Medium | IAM user `wecare-admin`: AdministratorAccess, MFA on, access key 88 days old and last used 2026-10-08. Unused key is a rotation/disable item; credential changes are deferred by owner. | DEFERRED |
| I-4 | Low | `wecare-xacct-reader`: no permissions, no keys, never used. | Candidate for removal, needs owner OK |
| I-5 | Medium | No account password policy. | OPEN |
| I-6 | Info | `asterisk-ivr-service`: key 61 days old, used today by Lambda; policy is scoped (one S3 prefix, one function invoke) except Polly, Transcribe and PutMetricData on `*`. | OK |
| I-7 | Info | Root: MFA on, one root access key present (excluded from change by owner). | DEFERRED |
| I-8 | Pass | 7 GitHub OIDC deploy roles trust only `repo:…wecare-digital…:ref:refs/heads/wecare.digital` with `aud=sts.amazonaws.com`. | PASS |
| I-9 | Pass | Lambda resource policies: only wildcard principal is `wecare-arogya-booking` (function URL, with conditions). 13 Access Analyzer findings, all expected (Cognito identity roles, SSO roles, 7 OIDC roles, the Arogya function URL). | PASS, Arogya URL is a public endpoint by design; confirm |
| I-10 | Info | GuardDuty on; Access Analyzer active; account-level S3 public access block on; Security Hub not enabled; EBS default encryption off (no EBS volumes found). | — |

### S3 deletion decision (corrects the earlier recommendation)
`wecare-home-fallback-logbucket-zl8wltb0on7s` was earlier proposed as deletable. Retracted: the `wecare-home-fallback` stack template (`amplify/infra/home-fallback.json`) lists it as `ExistingLogBucketDomain` and states "legacy log bucket retained for archive". Deleting it needs an owner decision and a stack parameter change. It has no Object Lock, no policy, no replication, no backups, no multipart uploads, no versioning, and nothing logs into it; at least 1,000 objects (listing capped), at least 17.9 MB, 2026-11-14 to 2026-11-17.

No bucket is deleted. None of the other 7 buckets is deletable (active use; see earlier table). `wecare-dr-item-probe-775261844268-20261215` appeared and was removed by its creator during the session.

## Update: S3 three-bucket consolidation (2026-12-15)
Owner decision: three permanent buckets (`cdk-hnb659fds-assets-…`, `wecare-digital-get`, `wecare-digital-mta-sts`). CloudTrail now delivers to `wecare-digital-get/secure/d/internal/audit/cloudtrail/`. All four retired buckets copied and verified per object (85,506 objects, 0 missing, 0 mismatches). Credential-backups and maintenance-reports buckets deleted; CloudTrail and home-fallback log buckets expiring, delete pending once empty. Full record: `docs/execution/s3-three-bucket-consolidation-20261215.md`. S3-1 is closed, apart from the pending final deletion of the two emptying buckets.

## Update: S3 retirement complete and CloudTrail history reset (2026-12-15)
Three buckets remain: `cdk-hnb659fds-assets-…`, `wecare-digital-get`, `wecare-digital-mta-sts`. All four retired buckets are deleted. Copied CloudTrail history was permanently deleted at the owner's request, and the validation chain was restarted at about 01:25 UTC. Pre-switch history now exists only in the 90-day CloudTrail Event history. Temporary lifecycle rules removed. S3-1 CLOSED.
