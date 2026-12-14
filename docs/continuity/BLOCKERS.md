# Shared-platform blockers — updated 2026-12-15
| Priority | Blocker | Closure evidence |
|---|---|---|
| P0 | Restricted cloud access and account-level acceptance | Cloud inventory readback succeeded; privileged access and remaining connection exceptions tracked privately |
| P0 | Active RCS acceptance and remaining regional verification | Retired SMS ENIs and VPC resolved in the primary region (see historical tracker); confirm active RCS end-to-end delivery and any remaining regional inventory |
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

## Reconciliation with the 2026-12-14 closure tracker (#3318)
- Preserve [CLOSURE-TRACKER-20261214.md](CLOSURE-TRACKER-20261214.md) as the dated evidence for that audit session. Its scoped dependency checks no longer reproduced the earlier 12 high-severity findings; container images, Lambda layers and mobile dependencies remained outside that scan. The release concurrency regression (#3317) was merged and passed its four offline tests.
- The tracker records retirement of the residual SMS ENIs/VPC and PITR/deletion-protection remediation for script-managed DynamoDB tables. Do not reopen those verified closures merely because an older blocker row is stale. Infrastructure-as-code synchronization and broader recovery/operational acceptance still require their own evidence.
- The 2026-12-15 QA result in TEST-RESULTS.md supersedes the tracker's previously unmatched QA status for release 1479 only. The new all-service budget complements the previous budget; cost monitoring is not realized savings. Dated observations are not a substitute for fresh verification of later releases or changes.

## Shared-platform remediation follow-up — 2026-12-15
- Fresh AWS reads confirmed all four non-prefix production DynamoDB tables have PITR and deletion protection enabled. The booking and release retry ledger CloudFormation source previously differed from the live settings. The source change in this review aligns those two protection properties, retaining existing billing mode, keys, TTL and retention policy; stack-template application and broader provisioning reconciliation are separate verification steps.
- The latest bounded release-automation history review found no repeated Amplify job identifier in the 60 builds examined. Preserve the deployment gates. Continue measuring gross costs; commercial subscription decisions remain owner-controlled.
- The six known private release/evidence prefixes were inventoried using object metadata only; no objects in the examined current-version inventory exceeded 90 days. A dependency, version, rollback and retention manifest is still required before deleting completed artifacts. No production objects were removed.
- Fresh provider/analytics connectivity and historical successful queries are not equivalent to live authenticated, payment or communications acceptance. Keep those gates open. Existing credentials and all 33 project identities remain unchanged.
