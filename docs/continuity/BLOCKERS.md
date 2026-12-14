# Shared-platform blockers — updated 2026-12-15
| Priority | Blocker | Closure evidence |
|---|---|---|
| P0 | Restricted cloud access and account-level acceptance | Cloud inventory readback succeeded; privileged access and remaining connection exceptions tracked privately |
| P0 | Retired SMS network and active RCS acceptance | Primary-region residual interfaces/endpoints absent; confirm active RCS end-to-end delivery and remaining regional inventory |
| P1 | Authenticated Vault and native catalogue | Approved test customer/staff sessions and file fixture; owner access and cross-owner denial |
| P1 | Valid signed payment callback and idempotency | Approved provider-side sandbox/test webhook and reconciliation with unchanged credentials |
| Deferred | Credential-related remediation and historical Git cleanup | Separate owner authorization and private evidence before coordinated ref rewrite/retention review |
| P1 | Payment/Vault automated coverage gaps | Owner decision: CI tests are intentionally minimal; gaps recorded in TEST-RESULTS.md |
| P1 | IAM and account-level hardening items | Owner decisions recorded in the private audit notes, not in this public repo |
## Closed 2026-12-14
- Daily Cloud QA green (12 of 12 checks) after private deployment evidence integration and QA role permission fix (#3305, #3307). A failure seen during the first rerun was a deploy landing mid-run, not a defect.
- Four DynamoDB system backups of deleted tables expire automatically (26 Dec to 18 Jan); manual deletion is unavailable.
- Backend audit performed read-only across 73 Lambda functions, 78 DynamoDB tables, 7 S3 buckets, API Gateway, Cognito, secrets metadata and backup configuration.
- Applied: customer session table TTL enabled; point-in-time recovery and deletion protection added to the three tables that lacked them; lifecycle rules added to the CloudTrail (delete-marker cleanup), credential-backup and maintenance-report buckets; TLS-only policy on the maintenance-report bucket; 43 obsolete maintenance-report versions deleted after a verified local backup; obsolete F003 parser probe function and role removed.
- Not changed: credentials, IAM, branch protection, Lambda functions and tables without proof of disuse.
No force detach of managed interfaces; no uncertain recovery data deleted; no mock tests used as real acceptance.

## Updated 2026-12-15
- Standard production Cloud QA verified against the deployed revision; dedicated concurrency regression passed 4/4 locally. See TEST-RESULTS.md.
- Shared-platform operational acceptance, restore integrity, complete dependency coverage and verified storage cleanup remain open where evidence is incomplete.
- An all-service before-credits budget was configured alongside the existing budget; financial detail and savings evidence remain private. No commercial commitment or production service was changed.
- Credential changes and website/33-project development remain deferred. The product register is unchanged.
