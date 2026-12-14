# P0/P1 blockers — 2026-12-14 (updated after backend audit)
| Priority | Blocker | Closure evidence |
|---|---|---|
| P0 | AWS Core/Data Analytics account connection rejected | Restore eligible linked account and fresh inventory |
| P0 | Two formerly in-use SMS ENIs and residual VPC | Current dependency checks, AWS interface release, residual resources absent and RCS active |
| P1 | Authenticated Vault and native catalogue | Approved test customer/staff sessions and file fixture; owner access and cross-owner denial |
| P1 | Valid signed payment callback and idempotency | Provider-side test webhook with coordinated secret rotation, then reconciliation |
| P1 | Historical credential exposure/Git history | Provider-side rotation verified for every affected credential; then coordinated ref rewrite and hosted retention review (owner go-ahead required) |
| P1 | Payment/Vault automated coverage gaps | Owner decision: CI tests are intentionally minimal; gaps recorded in TEST-RESULTS.md |
| P1 | IAM and account-level hardening items | Owner decisions recorded in the private audit notes, not in this public repo |
## Closed 2026-12-14
- Daily Cloud QA green (12 of 12 checks) after private deployment evidence integration and QA role permission fix (#3305, #3307). A failure seen during the first rerun was a deploy landing mid-run, not a defect.
- Four DynamoDB system backups of deleted tables expire automatically (26 Dec to 18 Jan); manual deletion is unavailable.
- Backend audit performed read-only across 73 Lambda functions, 78 DynamoDB tables, 7 S3 buckets, API Gateway, Cognito, secrets metadata and backup configuration.
- Applied: customer session table TTL enabled; point-in-time recovery and deletion protection added to the three tables that lacked them; lifecycle rules added to the CloudTrail (delete-marker cleanup), credential-backup and maintenance-report buckets; TLS-only policy on the maintenance-report bucket; 43 obsolete maintenance-report versions deleted after a verified local backup; obsolete F003 parser probe function and role removed.
- Not changed: credentials, IAM, branch protection, Lambda functions and tables without proof of disuse.
No force detach of managed interfaces; no uncertain recovery data deleted; no mock tests used as real acceptance.

See CLOSURE-TRACKER-20261214.md for the 2026-12-14 fresh audit. Updates: 12 high-severity dependency findings no longer reproduce (0 high, 0 critical); release concurrency regression test merged (#3317); residual SMS ENIs and VPC no longer exist; DynamoDB PITR and deletion protection enabled on script-managed tables.
