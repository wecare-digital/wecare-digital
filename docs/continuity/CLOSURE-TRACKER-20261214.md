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
| S-2 | Medium | Handler-level auth was checked by static scan and two handler reads. A live per-route unauthenticated probe matrix was not run. | PARTIAL |
| D-1 | Medium | 70+ DynamoDB tables had no point-in-time recovery; 15 had no deletion protection. | RESOLVED for 74 script-managed `stack-wecare-digital-*` tables (PITR on all 74; deletion protection on the 11 that lacked it). Total table data is about 10 MB, so PITR cost is negligible. |
| D-2 | Low | 4 CloudFormation-managed tables (`wecare-arogya-bookings`, `wecare-mattercount`, `wecare-workspace-mcp`, release-automation RetryLedger) still lack PITR and deletion protection. Change belongs in their stacks. | DEFERRED |
| D-3 | Low | The live PITR and deletion-protection changes are not yet in the table-creation scripts. Source and live differ until the scripts are updated, and a script that recreates a table would not carry these settings. | OPEN |
| B-1 | Info | Vault is locked; recovery points exist. Isolated restore validation was not run this session. Earlier records mark P0.2 verified. | PARTIAL |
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
| P1.14 Glue/Athena queries | NOT RUN | Not inspected this session. |
| Isolated DynamoDB/S3 restore test | NOT RUN | Existing evidence accepted; fresh test pending. |
| Accessibility, performance, mobile checks, container/layer scans | NOT RUN | Not part of this session. |

## Rollback for this session's AWS changes

- PITR off: `aws dynamodb update-continuous-backups --table-name <t> --point-in-time-recovery-specification PointInTimeRecoveryEnabled=false`
- Deletion protection off: `aws dynamodb update-table --table-name <t> --no-deletion-protection-enabled`

## Readiness for the deferred development phase

Not yet certified. The shared-platform checks above are incomplete (see "Not performed"). Do not start the 33-project phase until P0.4 and the P1 acceptance items pass or the owner accepts them as deferred.
