#!/usr/bin/env python3
"""Provision one AWS Backup plan covering DynamoDB + the media bucket.

Why this exists
---------------
PITR gives continuous 35-day recovery, but there is NO long-retention snapshot
layer: measured 2026-10-16 the account had 0 backup vaults and 0 backup plans.
`docs/migrations/backup-and-dr-plan.md` §4.6 calls for a single scheduled,
auditable plan that also reports success/failure to the existing SNS alarm topic,
so a FAILED backup pages you the way a failed deploy does.

What it creates (all idempotent)
--------------------------------
1. IAM role `wecare-backup-role` with the AWS-managed backup + S3-backup policies.
2. Backup vault `wecare-backup-vault`.
3. Backup plan `wecare-backup-plan` with two rules:
     - daily  @ 05:00 UTC, retain 35 days
     - monthly@ 05:00 UTC on the 1st, retain 365 days (cold storage after 90)
4. A TAG-BASED selection: everything tagged `backup=daily` is backed up. The
   script also APPLIES that tag to every `stack-wecare-digital-*` DynamoDB table,
   the three additional explicitly selected tables, and the media bucket — so a newly provisioned
   table joins the plan the moment it carries the tag (the design in §4.2/§4.6).
4b. An ARN-PATTERN selection `wecare-backup-selection-ddb-arn` for
   `table/stack-wecare-digital-*`, same role. Tags were missed in practice (audit
   AWS-16: 4 tables untagged on 2026-11-28), so a prefix table is covered even if
   nobody tags it. Live since 2026-11-28.
4c. Explicit selections for the three additional DynamoDB tables and primary
   S3 bucket; regional S3 opt-in after checking the tag-selected bucket scope.
5. Job-level AWS Backup failure and expiry notifications to the existing
   operations alarm topic. Object-level diagnostics must use a separate private sink.

Vault Lock
----------
NOT applied here. Compliance-mode Vault Lock is irreversible — once the grace
period passes, neither you nor AWS can delete the vault or shorten retention. That
is the point, and also why it is a deliberate, separate owner decision rather than
a side effect of first provisioning. Governance-mode is reversible but adds an IAM
surface. The plan notes it; `--lock-governance` can be added later.

Usage
-----
    python scripts/provision_aws_backup.py --plan
    python scripts/provision_aws_backup.py --apply
    python scripts/provision_aws_backup.py --verify

Exit codes: 0 success, 1 an operation failed, 2 --verify found incomplete primary DynamoDB backup coverage or configuration.
Verification reports S3 as a separate surface; a primary DynamoDB pass is not a disaster-recovery certification.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time

import boto3
from botocore.exceptions import ClientError

REGION = "us-east-1"
ACCOUNT = "775261844268"

ROLE = "wecare-backup-role"
ROLE_ARN = f"arn:aws:iam::{ACCOUNT}:role/{ROLE}"
VAULT = "wecare-backup-vault"
PLAN_NAME = "wecare-backup-plan"
SELECTION = "wecare-backup-selection"
ARN_SELECTION = "wecare-backup-selection-ddb-arn"
SNS_ARN = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"
NOTIFICATION_EVENTS = {
    "BACKUP_JOB_FAILED", "BACKUP_JOB_EXPIRED", "RESTORE_JOB_FAILED", "COPY_JOB_FAILED",
}
NOTIFICATION_PUBLISH_STATEMENT = {
    "Sid": "AllowAWSBackupJobFailurePublish",
    "Effect": "Allow",
    "Principal": {"Service": "backup.amazonaws.com"},
    "Action": "sns:Publish",
    "Resource": SNS_ARN,
    # AWS Backup supports same-account SNS destinations only. Check the
    # source account when supplied by the service; scope publishing to this topic.
    "Condition": {"StringEqualsIfExists": {"aws:SourceAccount": ACCOUNT}},
}

BACKUP_TAG_KEY = "backup"
BACKUP_TAG_VALUE = "daily"

DDB_PREFIX = "stack-wecare-digital-"
DDB_PREFIX_ARN = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{DDB_PREFIX}*"
EXTRA_DDB: set[str] = {
    "wecare-arogya-bookings",
    "wecare-mattercount",
    "wecare-release-automation-RetryLedger-19I50R3QS8D2N",
    # Created 2026-12-19 by scripts/deploy_travel_share.py; holds share records,
    # outside the stack-wecare-digital-* prefix and untagged, so it needs an explicit entry.
    "wecare-travel-share-records",
}
MEDIA_BUCKET = "wecare-digital-get"
EXTRA_SELECTION = "wecare-backup-selection-ddb-extras"
MEDIA_SELECTION = "wecare-backup-selection-s3-get"
MEDIA_ARN = f"arn:aws:s3:::{MEDIA_BUCKET}"
EXTRA_DDB_ARNS = {f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}"
                  for name in EXTRA_DDB}

MANAGED_POLICIES = [
    # DynamoDB/EBS/etc. backup + restore live under service-role/.
    "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup",
    "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForRestores",
    # The S3 backup/restore managed policies are published WITHOUT the
    # service-role/ path segment (verified via iam list-policies). Using the
    # service-role/ path for these returns NoSuchEntity and S3 backup silently
    # lacks permission.
    "arn:aws:iam::aws:policy/AWSBackupServiceRolePolicyForS3Backup",
    "arn:aws:iam::aws:policy/AWSBackupServiceRolePolicyForS3Restore",
]

TRUST = {
    "Version": "2012-10-17",
    "Statement": [{
        "Effect": "Allow",
        "Principal": {"Service": "backup.amazonaws.com"},
        "Action": "sts:AssumeRole",
    }],
}

PLAN_RULES = {
    "BackupPlanName": PLAN_NAME,
    "Rules": [
        {
            "RuleName": "daily-35d",
            "TargetBackupVaultName": VAULT,
            "ScheduleExpression": "cron(0 5 * * ? *)",
            "StartWindowMinutes": 60,
            "CompletionWindowMinutes": 180,
            "Lifecycle": {"DeleteAfterDays": 35},
        },
        {
            "RuleName": "monthly-365d",
            "TargetBackupVaultName": VAULT,
            "ScheduleExpression": "cron(0 5 1 * ? *)",
            "StartWindowMinutes": 60,
            "CompletionWindowMinutes": 360,
            "Lifecycle": {"MoveToColdStorageAfterDays": 90, "DeleteAfterDays": 365},
        },
    ],
}


def iam():
    return boto3.client("iam", region_name=REGION)


def backup():
    return boto3.client("backup", region_name=REGION)


def ddb():
    return boto3.client("dynamodb", region_name=REGION)


def s3():
    return boto3.client("s3", region_name=REGION)


# ── discovery ────────────────────────────────────────────────────────────────
def project_tables(client) -> list[str]:
    names: list[str] = []
    for page in client.get_paginator("list_tables").paginate():
        names.extend(page.get("TableNames", []))
    return sorted(n for n in names if n.startswith(DDB_PREFIX) or n in EXTRA_DDB)


# ── ensure helpers (idempotent) ──────────────────────────────────────────────
def ensure_role(apply: bool) -> bool:
    c = iam()
    try:
        c.get_role(RoleName=ROLE)
        exists = True
    except ClientError:
        exists = False
    if not exists:
        print(f"  role {ROLE}: MISSING")
        if apply:
            c.create_role(RoleName=ROLE,
                          AssumeRolePolicyDocument=json.dumps(TRUST),
                          Description="AWS Backup service role for wecare-digital")
            print(f"    created {ROLE}")
    else:
        print(f"  role {ROLE}: present")
    if apply:
        for pol in MANAGED_POLICIES:
            try:
                c.attach_role_policy(RoleName=ROLE, PolicyArn=pol)
            except ClientError as exc:
                print(f"    attach {pol.split('/')[-1]}: "
                      f"{exc.response['Error']['Code']}")
        print(f"    ensured {len(MANAGED_POLICIES)} managed policies")
    return exists


def ensure_vault(apply: bool) -> bool:
    c = backup()
    try:
        c.describe_backup_vault(BackupVaultName=VAULT)
        print(f"  vault {VAULT}: present")
        return True
    except ClientError:
        print(f"  vault {VAULT}: MISSING")
        if apply:
            c.create_backup_vault(BackupVaultName=VAULT)
            print(f"    created {VAULT}")
        return False


def tag_resources(apply: bool) -> int:
    """Apply backup=daily to every project table + the media bucket."""
    d, s = ddb(), s3()
    tables = project_tables(d)
    n = 0
    for name in tables:
        arn = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}"
        if apply:
            try:
                d.tag_resource(ResourceArn=arn,
                               Tags=[{"Key": BACKUP_TAG_KEY, "Value": BACKUP_TAG_VALUE}])
                n += 1
            except ClientError as exc:
                print(f"    tag {name}: {exc.response['Error']['Code']}")
    if apply:
        try:
            existing = s.get_bucket_tagging(Bucket=MEDIA_BUCKET).get("TagSet", [])
        except ClientError:
            existing = []
        tagset = [t for t in existing if t["Key"] != BACKUP_TAG_KEY]
        tagset.append({"Key": BACKUP_TAG_KEY, "Value": BACKUP_TAG_VALUE})
        s.put_bucket_tagging(Bucket=MEDIA_BUCKET, Tagging={"TagSet": tagset})
        n += 1
    print(f"  tagged {len(tables)} table(s) + media bucket with "
          f"{BACKUP_TAG_KEY}={BACKUP_TAG_VALUE}"
          + ("" if apply else " (plan: not applied)"))
    return n


def plan_id(c) -> str | None:
    for page in c.get_paginator("list_backup_plans").paginate():
        for p in page.get("BackupPlansList", []):
            if p["BackupPlanName"] == PLAN_NAME:
                return p["BackupPlanId"]
    return None


def ensure_plan(apply: bool) -> str | None:
    c = backup()
    pid = plan_id(c)
    if pid:
        print(f"  plan {PLAN_NAME}: present ({pid})")
    else:
        print(f"  plan {PLAN_NAME}: MISSING")
        if apply:
            resp = c.create_backup_plan(BackupPlan=PLAN_RULES)
            pid = resp["BackupPlanId"]
            print(f"    created plan {pid}")
    return pid


def ensure_selection(apply: bool, pid: str) -> None:
    c = backup()
    try:
        for page in c.get_paginator("list_backup_selections").paginate(BackupPlanId=pid):
            for sel in page.get("BackupSelectionsList", []):
                if sel["SelectionName"] == SELECTION:
                    print(f"  selection {SELECTION}: present")
                    return
    except ClientError:
        pass
    print(f"  selection {SELECTION}: MISSING")
    if apply:
        c.create_backup_selection(
            BackupPlanId=pid,
            BackupSelection={
                "SelectionName": SELECTION,
                "IamRoleArn": ROLE_ARN,
                "ListOfTags": [{
                    "ConditionType": "STRINGEQUALS",
                    "ConditionKey": BACKUP_TAG_KEY,
                    "ConditionValue": BACKUP_TAG_VALUE,
                }],
            },
        )
        print(f"    created tag-based selection ({BACKUP_TAG_KEY}={BACKUP_TAG_VALUE})")


def ensure_arn_selection(apply: bool, pid: str) -> None:
    """Prefix selection, so an untagged project table is still backed up."""
    c = backup()
    for page in c.get_paginator("list_backup_selections").paginate(BackupPlanId=pid):
        for sel in page.get("BackupSelectionsList", []):
            if sel["SelectionName"] == ARN_SELECTION:
                print(f"  selection {ARN_SELECTION}: present")
                return
    print(f"  selection {ARN_SELECTION}: MISSING")
    if apply:
        c.create_backup_selection(
            BackupPlanId=pid,
            BackupSelection={
                "SelectionName": ARN_SELECTION,
                "IamRoleArn": ROLE_ARN,
                "Resources": [DDB_PREFIX_ARN],
            },
        )
        print(f"    created ARN selection ({DDB_PREFIX_ARN})")


def explicit_selection_ok(selection, resources):
    return (set(selection.get("Resources", [])) == set(resources)
            and selection.get("IamRoleArn") == ROLE_ARN
            and not selection.get("NotResources")
            and not selection.get("ListOfTags")
            and not any((selection.get("Conditions") or {}).values()))


def ensure_explicit_selection(apply: bool, pid: str, name: str, resources) -> None:
    c = backup()
    matches = [x for page in c.get_paginator("list_backup_selections").paginate(BackupPlanId=pid)
               for x in page.get("BackupSelectionsList", []) if x["SelectionName"] == name]
    if matches:
        if len(matches) != 1:
            raise RuntimeError(f"Duplicate backup selection: {name}")
        selection = c.get_backup_selection(
            BackupPlanId=pid, SelectionId=matches[0]["SelectionId"])["BackupSelection"]
        if not explicit_selection_ok(selection, resources):
            raise RuntimeError(f"Backup selection drift: {name}; manual review required")
        print(f"  selection {name}: verified")
        return
    print(f"  selection {name}: MISSING")
    if apply:
        c.create_backup_selection(
            BackupPlanId=pid,
            BackupSelection={"SelectionName": name, "IamRoleArn": ROLE_ARN,
                             "Resources": sorted(resources)},
        )


def ensure_s3_opt_in(apply: bool) -> None:
    c = backup()
    before = c.describe_region_settings()["ResourceTypeOptInPreference"]
    if before.get("S3"):
        print("  S3 regional opt-in: enabled")
        return
    print("  S3 regional opt-in: disabled")
    if not apply:
        return
    if s3().get_bucket_versioning(Bucket=MEDIA_BUCKET).get("Status") != "Enabled":
        raise RuntimeError("Primary media bucket must have versioning enabled")
    client = s3()
    for page in client.get_paginator("list_buckets").paginate():
        for bucket in page.get("Buckets", []):
            name = bucket["Name"]
            try:
                tags = client.get_bucket_tagging(Bucket=name).get("TagSet", [])
            except ClientError as exc:
                if exc.response["Error"]["Code"] != "NoSuchTagSet":
                    raise
                tags = []
            if name != MEDIA_BUCKET and any(t["Key"] == BACKUP_TAG_KEY and
                                           t["Value"] == BACKUP_TAG_VALUE for t in tags):
                raise RuntimeError("Additional tagged S3 bucket: review backup scope")
    c.update_region_settings(ResourceTypeOptInPreference={"S3": True})
    after = c.describe_region_settings()["ResourceTypeOptInPreference"]
    if not after.get("S3") or any(after.get(k) != v for k, v in before.items() if k != "S3"):
        raise RuntimeError("Unexpected regional backup setting change")
    print("  S3 regional opt-in: enabled; other settings preserved")


def backup_notification_policy(policy):
    """Preserve unrelated alarm publishers; refuse unexpected same-Sid drift."""
    existing = [st for st in policy.get("Statement", [])
                if st.get("Sid") == NOTIFICATION_PUBLISH_STATEMENT["Sid"]]
    if existing:
        if existing != [NOTIFICATION_PUBLISH_STATEMENT]:
            raise RuntimeError("Backup notification SNS policy drift; review before applying")
        return policy
    return {**policy, "Statement": [*policy.get("Statement", []),
                                   NOTIFICATION_PUBLISH_STATEMENT]}


def ensure_notifications(apply: bool) -> None:
    if not apply:
        print(f"  would configure backup job alerts -> {SNS_ARN.split(':')[-1]}")
        return
    c = backup()
    sns = boto3.client("sns", region_name=REGION)
    subs = [sub for page in sns.get_paginator("list_subscriptions_by_topic").paginate(
                TopicArn=SNS_ARN) for sub in page.get("Subscriptions", [])]
    if (len(subs) != 1 or subs[0].get("Protocol") != "email" or
            not subs[0].get("SubscriptionArn", "").startswith("arn:")):
        raise RuntimeError("Backup alarm topic does not have the expected confirmed email subscriber")
    attrs = sns.get_topic_attributes(TopicArn=SNS_ARN)["Attributes"]
    if attrs.get("KmsMasterKeyId"):
        raise RuntimeError("Encrypted alarm topic requires verification of AWS Backup KMS publish permissions")
    before = json.loads(attrs["Policy"])
    after = backup_notification_policy(before)
    if after != before:
        if json.loads(sns.get_topic_attributes(TopicArn=SNS_ARN)["Attributes"]["Policy"]) != before:
            raise RuntimeError("Alarm topic policy changed concurrently; retry")
        sns.set_topic_attributes(TopicArn=SNS_ARN, AttributeName="Policy",
                                 AttributeValue=json.dumps(after, separators=(",", ":")))
    verified = json.loads(sns.get_topic_attributes(TopicArn=SNS_ARN)["Attributes"]["Policy"])
    if verified != after:
        raise RuntimeError("Backup notification SNS policy readback mismatch")
    try:
        current = c.get_backup_vault_notifications(BackupVaultName=VAULT)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ResourceNotFoundException":
            raise
        current = {}
    events = set(current.get("BackupVaultEvents", [])) | NOTIFICATION_EVENTS
    if any("OBJECT" in event for event in events):
        raise RuntimeError("Object-level events must use a private diagnostic sink, not email")
    c.put_backup_vault_notifications(BackupVaultName=VAULT, SNSTopicArn=SNS_ARN,
                                     BackupVaultEvents=sorted(events))
    result = c.get_backup_vault_notifications(BackupVaultName=VAULT)
    if result.get("SNSTopicArn") != SNS_ARN or set(result.get("BackupVaultEvents", [])) != events:
        raise RuntimeError("Backup notification configuration readback mismatch")
    print(f"  backup job alerts -> {SNS_ARN.split(':')[-1]} (confirmed email destination)")


def ensure_vault_lock_governance(apply: bool) -> None:
    """Apply GOVERNANCE-mode Vault Lock (reversible).

    Governance mode blocks deletion of recovery points and shortening of
    retention for everyone EXCEPT a principal holding the explicit
    backup:*GovernanceLock*/DeleteBackupVaultLockConfiguration permissions — so it
    stops accidents and most malicious deletes while remaining removable by an
    administrator. Compliance mode would make it irreversible for everyone
    including the root account, which is a separate, deliberate owner decision and
    is intentionally NOT offered by this flag.

    MinRetentionDays=35 matches the daily rule; MaxRetentionDays=366 leaves the
    monthly 365-day rule room. ChangeableForDays is omitted (governance locks take
    effect immediately and stay removable; the cooling-off period is a
    compliance-mode concept).
    """
    c = backup()
    cur = c.describe_backup_vault(BackupVaultName=VAULT)
    if cur.get("Locked"):
        print(f"  vault lock: already locked "
              f"(min={cur.get('MinRetentionDays')} max={cur.get('MaxRetentionDays')})")
        return
    print("  vault lock: NOT locked")
    if apply:
        c.put_backup_vault_lock_configuration(
            BackupVaultName=VAULT,
            MinRetentionDays=35,
            MaxRetentionDays=366,
        )
        after = c.describe_backup_vault(BackupVaultName=VAULT)
        print(f"    GOVERNANCE lock applied (locked={after.get('Locked')}, "
              f"min={after.get('MinRetentionDays')}, max={after.get('MaxRetentionDays')}) "
              "— reversible by an administrator")


def primary_coverage(table_arns, backup_jobs, pid):
    """Latest scheduled source job per expected table, never a stale PASS."""
    expected = set(table_arns)
    latest = {}
    for job in backup_jobs:
        resource = job.get("ResourceArn")
        if resource not in expected or (job.get("CreatedBy") or {}).get("BackupPlanId") != pid:
            continue
        created = job.get("CreationDate")
        if not created:
            # A job without creation metadata cannot establish freshness.
            continue
        if resource not in latest or created > latest[resource]["CreationDate"]:
            latest[resource] = job
    return {
        arn: ((latest[arn].get("State") or "UNKNOWN")
              if latest[arn].get("RecoveryPointArn") else "NO_RECOVERY_POINT")
        if arn in latest else "MISSING"
        for arn in sorted(expected)
    }


def primary_configuration_ok(plan, selections, vault):
    expected_rules = {r["RuleName"]: r for r in PLAN_RULES["Rules"]}
    actual_rules = {r.get("RuleName"): r for r in plan.get("Rules", [])}
    if any(not all(actual_rules.get(name, {}).get(k) == rule[k]
                   for k in ("TargetBackupVaultName", "ScheduleExpression", "Lifecycle"))
           for name, rule in expected_rules.items()):
        return False
    tags = selections.get(SELECTION, {})
    arn_selection = selections.get(ARN_SELECTION, {})
    # Require existing tag and ARN selectors plus explicit extra tables.
    tag_ok = any(t.get("ConditionType") == "STRINGEQUALS"
                 and t.get("ConditionKey") == BACKUP_TAG_KEY
                 and t.get("ConditionValue") == BACKUP_TAG_VALUE
                 for t in tags.get("ListOfTags", []))
    arn_ok = DDB_PREFIX_ARN in arn_selection.get("Resources", [])
    extras_ok = explicit_selection_ok(selections.get(EXTRA_SELECTION, {}), EXTRA_DDB_ARNS)
    return bool(tag_ok and arn_ok and extras_ok and vault.get("Locked")
                and not tags.get("NotResources") and not arn_selection.get("NotResources"))


def primary_health(configured, states):
    return bool(configured and states and all(state == "COMPLETED" for state in states.values()))


def s3_recovery_ok(opted_in, versioning, selected, points, jobs):
    """A completed job with object failures is not a successful S3 backup."""
    recent = [j for j in jobs if j.get("CreationDate")]
    if not (opted_in and versioning == "Enabled" and selected and recent):
        return False
    latest = max(recent, key=lambda j: j["CreationDate"])
    return bool(latest.get("State") == "COMPLETED"
                and not latest.get("StatusMessage")
                and latest.get("RecoveryPointArn")
                and any(p.get("RecoveryPointArn") == latest["RecoveryPointArn"]
                        and p.get("Status") == "COMPLETED" for p in points))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--plan", action="store_true")
    g.add_argument("--apply", action="store_true")
    g.add_argument("--verify", action="store_true")
    ap.add_argument("--lock-governance", action="store_true",
                    help="also apply reversible GOVERNANCE-mode Vault Lock "
                         "(use with --apply)")
    args = ap.parse_args()
    apply = args.apply

    if args.verify:
        c = backup()
        pid = plan_id(c)
        print(f"plan present      : {bool(pid)}")
        if not pid:
            return 2
        vault = c.describe_backup_vault(BackupVaultName=VAULT)
        plan = c.get_backup_plan(BackupPlanId=pid)["BackupPlan"]
        selections = {}
        for page in c.get_paginator("list_backup_selections").paginate(BackupPlanId=pid):
            for item in page.get("BackupSelectionsList", []):
                selections[item["SelectionName"]] = c.get_backup_selection(
                    BackupPlanId=pid, SelectionId=item["SelectionId"])["BackupSelection"]
        print(f"selections        : {sorted(selections)}")
        d = ddb()
        names = sorted({name for page in d.get_paginator("list_tables").paginate()
                        for name in page.get("TableNames", [])})
        expected = set()
        excluded = []
        for name in names:
            arn = f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}"
            tags = d.list_tags_of_resource(ResourceArn=arn).get("Tags", [])
            tagged = any(t["Key"] == BACKUP_TAG_KEY and t["Value"] == BACKUP_TAG_VALUE
                         for t in tags)
            if name.startswith(DDB_PREFIX) or name in EXTRA_DDB or tagged:
                expected.add(arn)
            else:
                excluded.append(name)
        since = dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=2)
        jobs = (job for page in c.get_paginator("list_backup_jobs").paginate(
                    ByBackupVaultName=VAULT, ByCreatedAfter=since)
                for job in page.get("BackupJobs", []))
        states = primary_coverage(expected, jobs, pid)
        configured = primary_configuration_ok(plan, selections, vault)
        print(f"vault locked      : {vault.get('Locked')}")
        print(f"plan/selection/lock configuration : {configured}")
        print(f"scheduled DynamoDB tables with completed latest job in 48h: "
              f"{sum(state == 'COMPLETED' for state in states.values())}/{len(states)}")
        for arn, state in states.items():
            if state != "COMPLETED":
                print(f"  UNVERIFIED: {arn.split('/')[-1]}: {state}")
        print(f"tables outside the configured project/tag scope: {len(excluded)}")
        for name in excluded:
            print(f"  RETENTION REVIEW: {name}")
        # S3 is explicitly a separate protection surface. Do not quietly equate
        # versioning with AWS Backup or an independent replica.
        s3_opted_in = c.describe_region_settings().get("ResourceTypeOptInPreference", {}).get("S3", False)
        points = [point for page in c.get_paginator("list_recovery_points_by_resource").paginate(
                      ResourceArn=MEDIA_ARN) for point in page.get("RecoveryPoints", [])]
        media_jobs = [j for page in c.get_paginator("list_backup_jobs").paginate(
                          ByResourceArn=MEDIA_ARN, ByCreatedAfter=since)
                      for j in page.get("BackupJobs", [])]
        versioning = s3().get_bucket_versioning(Bucket=MEDIA_BUCKET).get("Status", "Disabled")
        media_configured = explicit_selection_ok(selections.get(MEDIA_SELECTION, {}), {MEDIA_ARN})
        media_ok = s3_recovery_ok(s3_opted_in, versioning, media_configured, points, media_jobs)
        print(f"S3 versioning={versioning}; AWS Backup opt-in={s3_opted_in}; recovery points={len(points)}")
        print("S3 RECOVERY POINT RESULT:", "PASS" if media_ok else "NOT VERIFIED")
        print("Separate isolated restore evidence is still required.")
        healthy = primary_health(configured, states)
        print("PRIMARY DYNAMODB RESULT:", "PASS" if healthy else "FAIL")
        return 0 if healthy else 2

    print(f"=== AWS Backup provisioning ({'APPLY' if apply else 'PLAN'}) ===")
    ensure_role(apply)
    if apply:
        time.sleep(8)  # let the new role/policy attachments propagate
    ensure_vault(apply)
    tag_resources(apply)
    pid = ensure_plan(apply)
    if pid:
        ensure_selection(apply, pid)
        ensure_arn_selection(apply, pid)
        ensure_explicit_selection(apply, pid, EXTRA_SELECTION, EXTRA_DDB_ARNS)
        ensure_explicit_selection(apply, pid, MEDIA_SELECTION, {MEDIA_ARN})
        ensure_s3_opt_in(apply)
    ensure_notifications(apply)
    if args.lock_governance:
        print("\n--- Vault Lock (governance) ---")
        ensure_vault_lock_governance(apply)
    else:
        print("\nVault Lock not requested. Add --lock-governance for the reversible "
              "lock; compliance (irreversible) mode is a separate owner decision.")
    print("done." if apply else "plan only — nothing changed.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
