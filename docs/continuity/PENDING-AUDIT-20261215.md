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
