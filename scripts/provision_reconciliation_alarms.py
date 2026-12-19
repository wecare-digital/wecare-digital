#!/usr/bin/env python3
"""Financial audit write-failure alarm (and its six log metric filters).
The three customer-order-link reconciliation alarms (wecare-reconciliation-failures,
-pending-backlog, -oldest-pending) were deleted by the owner on 18 Dec 2026 and their
definitions removed from this script, so a re-run does not recreate them.
Every put_metric_alarm is an upsert, so this is idempotent. Routed to the confirmed-human topic
wecare-alarm-notifications.
    python scripts/provision_reconciliation_alarms.py            # dry run, prints the alarm
    python scripts/provision_reconciliation_alarms.py --apply
    python scripts/provision_reconciliation_alarms.py --verify
Cost: one audit alarm, and any billable custom metric usage.
"""
from __future__ import annotations

import argparse
import sys

import boto3
from botocore.exceptions import BotoCoreError, ClientError

REGION = "us-east-1"
SNS_ARN = "arn:aws:sns:us-east-1:775261844268:wecare-alarm-notifications"
ACCOUNT = "775261844268"
AUDIT_FUNCTIONS = ("wecare-system-cleanup", "wecare-razorpay-webhook", "wecare-invoice-engine",
                   "wecare-contacts", "wecare-messages-delete", "wecare-waba-management")
AUDIT_FILTER = "financial-audit-write-failed"
AUDIT_PATTERN = '"audit_write_failed"'
AUDIT_METRIC = {"metricName": "FinancialAuditWriteFailed", "metricNamespace": "WECARE.DIGITAL", "metricValue": "1"}
AUDIT_ALARM = {"AlarmName": "wecare-financial-audit-write-failed",
               "AlarmDescription": "At least one audit sink write failure in a critical runtime. Sparse error counter; investigate before destructive or financial operations.",
               "ActionsEnabled": True, "AlarmActions": [SNS_ARN], "Namespace": "WECARE.DIGITAL",
               "MetricName": "FinancialAuditWriteFailed", "Statistic": "Sum", "Period": 300,
               "EvaluationPeriods": 1, "DatapointsToAlarm": 1, "Threshold": 0,
               "ComparisonOperator": "GreaterThanThreshold", "TreatMissingData": "notBreaching"}

def audit_filter_matches(item: dict) -> bool:
    return (item.get("filterName") == AUDIT_FILTER and item.get("filterPattern") == AUDIT_PATTERN
            and item.get("metricTransformations") == [AUDIT_METRIC])


def verify_financial_audit(cw, logs) -> bool:
    alarms = cw.describe_alarms(AlarmNames=[AUDIT_ALARM["AlarmName"]]).get("MetricAlarms", [])
    if len(alarms) != 1 or any(alarms[0].get(key) != value for key, value in AUDIT_ALARM.items()):
        return False
    for fn in AUDIT_FUNCTIONS:
        result = logs.describe_metric_filters(logGroupName=f"/aws/lambda/{fn}", filterNamePrefix=AUDIT_FILTER)
        rows = result.get("metricFilters", [])
        if result.get("nextToken") or len(rows) != 1 or not audit_filter_matches(rows[0]):
            return False
    return True


def apply_financial_audit(cw, logs) -> None:
    # Preserve other metric filters, and refuse unexpected drift rather than
    # replacing an existing filter with the same name and different scope.
    absent = []
    for fn in AUDIT_FUNCTIONS:
        group = f"/aws/lambda/{fn}"
        result = logs.describe_metric_filters(logGroupName=group, filterNamePrefix=AUDIT_FILTER)
        rows = result.get("metricFilters", [])
        if result.get("nextToken") or (rows and (len(rows) != 1 or not audit_filter_matches(rows[0]))):
            raise ValueError(f"Audit filter drift: {fn}")
        if not rows:
            absent.append(group)
    for group in absent:
        logs.put_metric_filter(logGroupName=group, filterName=AUDIT_FILTER, filterPattern=AUDIT_PATTERN,
                               metricTransformations=[AUDIT_METRIC])
    cw.put_metric_alarm(**AUDIT_ALARM)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--apply", action="store_true", help="create/update the alarms")
    ap.add_argument("--verify", action="store_true", help="report alarm state, exit 1 if absent")
    args = ap.parse_args(argv)

    if boto3.client("sts", region_name=REGION).get_caller_identity()["Account"] != ACCOUNT:
        ap.error("AWS account mismatch; no actions taken")
    cw = boto3.client("cloudwatch", region_name=REGION)
    logs = boto3.client("logs", region_name=REGION)

    if args.verify:
        try:
            audit_ok = verify_financial_audit(cw, logs)
        except (ClientError, BotoCoreError):
            audit_ok = False
        print(f"  financial audit write failure: {'exact scope verified' if audit_ok else 'FAIL'}")
        print("\nRESULT:", "audit scope verified" if audit_ok else "verification failed")
        return 0 if audit_ok else 1

    print(f"notification topic: {SNS_ARN.rsplit(':', 1)[-1]}\n")
    print(f"  {AUDIT_ALARM['AlarmName']}: {len(AUDIT_FUNCTIONS)} existing log groups; >0 failures / 5 min")
    if not args.apply:
        print("\nDRY RUN - nothing written. Re-run with --apply.")
        return 0

    print("\napplying:")
    apply_financial_audit(cw, logs)
    if not verify_financial_audit(cw, logs):
        print("Financial audit alarm/filter readback failed", file=sys.stderr)
        return 2
    return 0

if __name__ == "__main__":
    sys.exit(main())
