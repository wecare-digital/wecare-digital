#!/usr/bin/env python3
"""Alarm the customer-order-link reconciliation health metrics.

Why this exists
---------------
The 5-minute reconciliation (`wecare-razorpay-webhook` invoked by the
`wecare-commerce-customer-links` schedule) now publishes four metrics to the
`WeCare/CustomerOrderLink` namespace (see `customer_order_link.reconcile_metrics` /
`razorpay-webhook._emit_reconciliation_metrics`). A Lambda error alarm would catch the sweep
THROWING; it would not catch the sweep running green while a backlog of paid-but-unlinked orders
grows, ages, or quietly fails to promote. These alarms cover that:

  ReconciliationFailures    > 0   over 5 min  — a promotion RAISED (storage error), not a no-op.
  PendingRemaining          > 50  for 30 min  — backlog that is not draining (not a transient
                                                 spike): some orders may be stuck ineligible.
  OldestPendingAgeSeconds   > 24h for 30 min  — a small backlog can still hide one OLD order a
                                                 customer has been waiting on; age catches what
                                                 count misses.

Thresholds are starting points an operator can tune. `TreatMissingData='notBreaching'` because the
steady state for a healthy system is a near-empty, fast-draining backlog.

MODELLED ON scripts/provision_identity_claim_alarms.py. Every put_metric_alarm is an upsert, so
this is idempotent. Routed to the confirmed-human topic wecare-alarm-notifications.

    python scripts/provision_reconciliation_alarms.py            # dry run, prints the alarms
    python scripts/provision_reconciliation_alarms.py --apply
    python scripts/provision_reconciliation_alarms.py --verify

Includes the reviewed financial audit write-failure alarm (six log filters, one sparse metric). Cost: existing three alarms plus one audit alarm, and any billable custom metric usage.
"""
from __future__ import annotations

import argparse
import sys

import boto3
from botocore.exceptions import BotoCoreError, ClientError

REGION = "us-east-1"
NS = "WeCare/CustomerOrderLink"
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

# alarm name -> (metric, statistic, period, evaluation_periods, threshold, comparison, description)
ALARMS = {
    "wecare-reconciliation-failures": (
        "ReconciliationFailures", "Sum", 300, 1, 0.0, "GreaterThanThreshold",
        "A customer-order-link promotion RAISED during the 5-minute reconciliation (a storage "
        "error, not a benign no-op). Investigate the razorpay-webhook logs for the sweep run."),
    "wecare-reconciliation-pending-backlog": (
        "PendingRemaining", "Maximum", 300, 6, 50.0, "GreaterThanThreshold",
        "Paid orders awaiting a customer link stayed above 50 for 30 minutes - the backlog is "
        "not draining. Some orders may be stuck ineligible rather than simply waiting for their "
        "customer to register."),
    "wecare-reconciliation-oldest-pending": (
        "OldestPendingAgeSeconds", "Maximum", 300, 6, 86400.0, "GreaterThanThreshold",
        "The oldest paid-but-unlinked order has been pending more than 24 hours - a customer may "
        "be waiting on an order that never appears in their website history. Age catches the one "
        "old order a small backlog count would hide."),
}


def _describe(cw, name: str) -> str:
    try:
        alarms = cw.describe_alarms(AlarmNames=[name]).get("MetricAlarms", [])
        if not alarms:
            return "absent"
        a = alarms[0]
        return (f"state={a['StateValue']} metric={a['MetricName']} "
                f"{a['ComparisonOperator']} {a['Threshold']} actions={len(a['AlarmActions'])}")
    except (ClientError, BotoCoreError) as exc:
        return f"read error {type(exc).__name__}"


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
        missing = 0
        for name in ALARMS:
            state = _describe(cw, name)
            print(f"  {name}: {state}")
            missing += 1 if state == "absent" or state.startswith("read error") else 0
        try:
            audit_ok = verify_financial_audit(cw, logs)
        except (ClientError, BotoCoreError):
            audit_ok = False
        print(f"  financial audit write failure: {'exact scope verified' if audit_ok else 'FAIL'}")
        print("\nRESULT:", "all present; audit scope verified" if not missing and audit_ok else "verification failed")
        return 1 if missing or not audit_ok else 0

    print(f"namespace: {NS}")
    print(f"notification topic: {SNS_ARN.rsplit(':', 1)[-1]}\n")
    for name, (metric, stat, period, evals, threshold, comparison, desc) in ALARMS.items():
        print(f"  {name}")
        print(f"      {metric} {comparison} {threshold} ({stat}, {evals}x{period}s)")
        print(f"      {desc}")

    print(f"  {AUDIT_ALARM['AlarmName']}: {len(AUDIT_FUNCTIONS)} existing log groups; >0 failures / 5 min")
    if not args.apply:
        print("\nDRY RUN - nothing written. Re-run with --apply.")
        return 0

    print("\napplying:")
    for name, (metric, stat, period, evals, threshold, comparison, desc) in ALARMS.items():
        try:
            cw.put_metric_alarm(
                AlarmName=name, AlarmDescription=desc, Namespace=NS, MetricName=metric,
                Statistic=stat, Period=period, EvaluationPeriods=evals, Threshold=threshold,
                ComparisonOperator=comparison, TreatMissingData="notBreaching",
                ActionsEnabled=True, AlarmActions=[SNS_ARN], OKActions=[SNS_ARN])
            print(f"  WROTE {name}")
        except (ClientError, BotoCoreError) as exc:
            print(f"  FAILED {name}: {type(exc).__name__}", file=sys.stderr)
            return 2

    apply_financial_audit(cw, logs)
    if not verify_financial_audit(cw, logs):
        print("Financial audit alarm/filter readback failed", file=sys.stderr)
        return 2
    print("\nverify:")
    for name in ALARMS:
        print(f"  {name}: {_describe(cw, name)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
