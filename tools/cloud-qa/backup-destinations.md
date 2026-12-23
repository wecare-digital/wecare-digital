# Backup destinations and recovery

The primary production account retains its locked AWS Backup vault, daily 35-day and monthly 365-day DynamoDB backup rules, and S3 source-bucket versioning. External replication is not configured. The former cross-account destination was retired; the former regional S3 destination no longer existed. No recovery points or source objects were deleted. There is currently no independent account or regional replica.

Use `scripts/provision_aws_backup.py --verify` to reconcile current in-scope DynamoDB tables (project prefix, explicit additions and backup tag) with actual latest scheduled jobs in the previous 48 hours, verify the plan, selectors and vault lock, and report tables outside policy. S3 versioning, AWS Backup opt-in and recovery points are reported separately. A primary DynamoDB pass is not independent recovery. Do not expand retention to excluded tables without reviewing their data lifecycle.

Future setup must explicitly select a new destination. Do not reuse assumptions from historical copy jobs or deployment logs.

- Set `WECARE_BACKUP_ACCOUNT` to the approved, separate account ID.
- Set `WECARE_BACKUP_S3_BUCKET` to the approved, unique destination bucket when configuring S3.
- Verify actual caller identities and active AWS Organizations membership. Provision the destination vault/bucket and verify their policies before applying source-side copy/replication. Existing scripts require explicit values and reject the production account as the backup target.
- Confirm real completed copy jobs and a restore test before declaring cross-account recovery available. The cross-account verifier requires an exact completed copy of each latest observed scheduled source recovery point per resource and rule; missing or non-completed copies fail. Independently reconcile current resource inventory against source backup coverage. Keep primary backups enabled throughout.
- Use `scripts/provision_s3_replication.py` only when a replacement regional replica and its ongoing cost are approved. A separate regional copy is not independent account recovery.
- Do not remove historical failure records or suppress alarms to report success.

Root credentials and release workflows are unchanged.

## Recovery objectives (RTO and RPO) and restore evidence
Measured 19 Dec 2026 in account 775261844268, us-east-1. Targets are set from these measurements and apply to the primary account only. There is no cross-account or cross-region replica, so loss of the account or region has no target.

| Data | RPO target | RTO target | Basis |
| --- | --- | --- | --- |
| DynamoDB (PITR) | 15 minutes | 1 hour for tables under 1 GB | PITR latest restorable time was 4 minutes behind real time. A 15-item table was ACTIVE about 3 minutes after the request (14:32:02 IST start). Larger tables are not measured. |
| DynamoDB (AWS Backup) | 24 hours | 4 hours | Daily rule runs at 05:00 UTC. Use only when PITR is unavailable (35-day PITR window exceeded, table deleted). Not measured. |
| S3 `wecare-digital-get` (AWS Backup) | 24 hours | 1 hour for a single object or prefix | One 30,226-byte object restored in 8 min 15 s (an earlier probe took about 4 min 16 s). A full-bucket restore is not measured. |
| S3 object overwrite or delete | 0 (versioning) | 15 minutes | Restore the prior version in the same bucket. Does not cover bucket loss. |
| S3 `cdk-hnb659fds-assets-...`, `wecare-digital-mta-sts` | not covered | rebuild from code | Versioned only. No AWS Backup selection and no recovery point. mta-sts holds 1 object of 65 bytes, redeployable from the repo. |

Evidence (all restores were removed afterwards):
- DynamoDB PITR: `wecare-release-automation-RetryLedger-19I50R3QS8D2N` restored to `wecare-restore-test-20261219-ledger` at the latest restorable time. ACTIVE in about 3 min. Source and restored table both held 15 items with identical content hash (SHA-256 over sorted items). Restored table deleted.
- S3 AWS Backup: restore job `f222ec2b-17cb-4582-9462-ac005125b20a`, recovery point `wecare-digital-get-20261219051830-df5c443e`, item `secure/d/public/Invoice/brand/wecare-digital-receipt-mark-v2.png` into `wecare-restore-test-20261219-a7k3q`. Created 14:31:30 IST, completed 14:39:45 IST (8 min 15 s), 1 object restored, SHA-256 `c9052a82d07015381c0f76b2642c928083feb46356728b9680eb51083cd49633` matched the source. Test bucket emptied and deleted.
- Prior successful item restores on 15 Dec: `ddfb60dc-cea5-4ca5-aece-1b728601f74d` (4 min 16 s), `853745e3-5fe1-4bf7-9674-b82cf42df2be` (4 min 16 s).

### Why two S3 restores failed on 15 Dec
Restore jobs `ce1f20eb-fb59-44ab-9d9b-9cfa81c217c7` and `53925ba1-c6e9-4760-ace1-4ebb8ad2f827` failed with "BucketOwnershipControls of <bucket> do not allow the use of object ACLs". AWS Backup restores S3 objects with ACLs, so the target bucket must not use `BucketOwnerEnforced`. The first job targeted `wecare-digital-get` itself, which is `BucketOwnerEnforced` by design. Do not change that setting on the live bucket. The second targeted a probe bucket created with ACLs disabled. Fix: restore into a new bucket with ownership `BucketOwnerPreferred` (keep Block Public Access on), as in the job above, then copy objects back with `aws s3 cp`.

### Table count reconciliation
Live `list-tables` on 19 Dec returned 81 tables, not 79. Two were created that day: `stack-wecare-digital-TravelAlerts` (14:27 IST) and `wecare-travel-share-records` (14:27 IST). Of the older 79, `wecare-vayulok-rate-limit` was outside every backup selection and is not in the Backup protected-resource list. It holds expiring rate-limit counters (TTL on `expires_at`, 0 items) and is intentionally left out. Protected-resource records also list five tables that no longer exist (`wecare-workspace-mcp` and four `stack-wecare-digital-*` tables); they age out with their recovery points.
- `stack-wecare-digital-TravelAlerts` is covered by the ARN-prefix selection and appears in the protected list after its first scheduled backup.
- `wecare-travel-share-records` is added to `EXTRA_DDB` in `scripts/provision_aws_backup.py`. Run `python scripts/provision_aws_backup.py` (apply mode) after merge to update the live `wecare-backup-selection-ddb-extras`. Its PITR is currently DISABLED (set by `scripts/deploy_travel_share.py`); enable it separately.
- Older docs that say 78 tables predate these additions and the 15 Dec evidence-table correction (removed `docs/continuity/BLOCKERS.md`, Git history).
