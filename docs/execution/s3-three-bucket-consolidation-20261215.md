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
- History copies via S3 Batch Operations (temporary role `wecare-s3-consolidation-batch-20261215`, deleted after use). Batch Operations appends its own `/` to `TargetKeyPrefix`, so the first run wrote `…/cloudtrail//AWSLogs/…` and `…/legacy//cloudfront/…`. The copies were redone without the trailing slash (jobs `cd2dc40d…`, `6d127102…`). The double-slash copies expire through four prefix-exact lifecycle rules (`expire-misprefixed-*-20261215`); these rules can be removed after the `//` prefixes are empty.

## Verification (per object, before any source deletion)
| Source | Objects | Missing in target | Size/ETag mismatch | Bytes |
|---|---|---|---|---|
| CloudTrail, 33 regions × logs and digests | 77,240 | 0 | 0 | 629,086,951 |
| Home fallback legacy logs | 8,261 | 0 | 0 | 99,949,955 |
| Credential backups (4 versions → 6 objects) | 4 | 0 | 0 (SHA-256, KMS key, metadata) | 138,584 |
| Maintenance reports | 1 | 0 | 0 (ETag) | 1,211 |

## Retirement
| Bucket | Status |
|---|---|
| `wecare-credential-backups-775261844268` | Deleted 2026-12-15 (4 versions removed) |
| `wecare-maintenance-reports-775261844268` | Deleted 2026-12-15 (1 version removed) |
| `wecare-cloudtrail-775261844268` | Lifecycle `retire-expire-all-20261215` set; bucket delete after it is empty (1–3 days). Remove that rule to cancel. |
| `wecare-home-fallback-logbucket-zl8wltb0on7s` | Same as above |

## Known consequence
CloudTrail digest files record the original bucket and key of each log file. `aws cloudtrail validate-logs` therefore cannot validate the copied history (before 2026-12-15T00:11Z) at its new location. The copies are byte-identical (ETag and size verified per object). Validation works for logs delivered after the switch.

## Producers switched in source
`scripts/provision_cloudtrail.py` (trail-only; verifies, never writes, the shared bucket policy and lifecycle), `scripts/secrets_backup.py`, `scripts/export_cognito_users.py`, `scripts/txt_source_healthcheck.py`, `scripts/maintenance_report.py` (+ test). An unidentified writer placed `dlq-archive/2026-12-14/…` in the maintenance bucket on 2026-12-14; it is not in this repository. If it runs again after the bucket is deleted, it will fail rather than write elsewhere.

## Rollback
Restore the saved policy and lifecycle from the rollback prefix; `UpdateTrail` back to a recreated dedicated bucket; scripts revert with this commit.
