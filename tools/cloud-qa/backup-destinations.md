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
