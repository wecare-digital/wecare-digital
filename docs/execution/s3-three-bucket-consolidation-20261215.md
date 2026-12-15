# S3 three-bucket consolidation — 2026-12-15

Owner decision (15 Dec 2026): keep three permanent buckets and consolidate operational storage under `wecare-digital-get`.

| Permanent bucket | Role |
|---|---|
| `cdk-hnb659fds-assets-775261844268-us-east-1` | CDK bootstrap assets (CDKToolkit stack) |
| `wecare-digital-get` | Consolidated storage: public CDN origin plus private operational prefixes |
| `wecare-digital-mta-sts` | `mta-sts.wecare.digital` email transport policy |

## Destination layout (all under `secure/d/internal/`, which CloudFront is denied by `DenyCloudFrontReadPrivateOperationalRoots`)

| Retired bucket | New prefix | Access guard | Encryption | Retention |
|---|---|---|---|---|
| `wecare-cloudtrail-775261844268` | `audit/cloudtrail/AWSLogs/775261844268/` (live trail delivery and history) | `CloudTrailAclCheck`, `CloudTrailWrite` (trail ARN and account conditions); `AuditArchiveNoDeleteExceptRoot` | SSE-S3 (unchanged) | lifecycle `expire-cloudtrail-audit-365d` (365 d current, 1 d noncurrent) |
| `wecare-credential-backups-775261844268` | `credential-backups/` (current files) and `credential-backups/archive/<original-version-id>/` (all 4 prior versions) | `CredentialBackupsRootOnly` (deny all non-root) | SSE-KMS, same key as before | archive copies are current objects, so the bucket-wide 90-day noncurrent rule does not remove them |
| `wecare-home-fallback-logbucket-zl8wltb0on7s` | `logs/cloudfront/home-fallback/legacy/` | private prefix (CloudFront denied) | SSE-S3 | no expiry (source had 30-day expiry; owner asked to preserve) |
| `wecare-maintenance-reports-775261844268` | `operations/maintenance-reports/` (remaining object under `retirement-archive/<version-id>/`) | `MaintenanceArchiveRestrictedStaging` (root-only, pre-existing) | SSE-KMS for new writes | bucket-wide rules |

## Live changes
- `wecare-digital-get` policy: 37 → 41 statements, additive only. Previous policy and lifecycle saved at `secure/d/internal/operations/s3-consolidation/rollback/`.
- `wecare-digital-get` lifecycle: 7 → 8 rules, added `expire-cloudtrail-audit-365d`; all existing rules unchanged.
- CloudTrail `wecare-management-events`: `S3BucketName` → `wecare-digital-get`, `S3KeyPrefix` → `secure/d/internal/audit/cloudtrail`. Logging on, multi-region, log-file validation on. First delivery at 2026-12-15T00:12:36Z, no delivery error.
- Credential backups: 6 objects copied (4 archived versions plus 2 current). Size, SHA-256, KMS key and metadata match for all 6.
- Home fallback stack: change set `retire-legacy-log-bucket-param-20261215` removed the unused `ExistingLogBucketDomain` parameter and output, with 0 resource changes; `UPDATE_COMPLETE`.
- History copies via S3 Batch Operations (temporary role `wecare-s3-consolidation-batch-20261215`, deleted after use). The first run added an extra `/` after the prefix (`…/cloudtrail//AWSLogs/…`), so the copies were redone with the corrected prefix and the double-slash copies expire through a prefix-exact lifecycle rule.

## Known consequence
CloudTrail digest files record the original bucket and key of each log file. `aws cloudtrail validate-logs` therefore cannot validate the copied history (before 2026-12-15T00:11Z) at its new location. The copies are byte-identical (ETag and size verified per object). Validation works for logs delivered after the switch.

## Producers switched in source
`scripts/provision_cloudtrail.py` (trail-only; verifies, never writes, the shared bucket policy and lifecycle), `scripts/secrets_backup.py`, `scripts/export_cognito_users.py`, `scripts/txt_source_healthcheck.py`, `scripts/maintenance_report.py` (+ test). An unidentified writer placed `dlq-archive/2026-12-14/…` in the maintenance bucket on 2026-12-14; it is not in this repository. If it runs again after the bucket is deleted, it will fail rather than write elsewhere.

## Rollback
Restore the saved policy and lifecycle from the rollback prefix; `UpdateTrail` back to a recreated dedicated bucket; scripts revert with this commit.
