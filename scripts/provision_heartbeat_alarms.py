#!/usr/bin/env python3
"""Heartbeat ("job stopped running") alarms for scheduled jobs.

Why this exists
---------------
Every existing alarm uses TreatMissingData=notBreaching, so a schedule that is disabled, deleted or
silently stops firing never alarms. Each alarm here is the opposite: it goes to ALARM when the
expected scheduled run does NOT happen (metric Sum < 1, TreatMissingData=breaching).

Metric choice per target (one alarm per schedule, so a function shared by several schedules, such
as wecare-whatsapp-business-api, cannot mask a stopped schedule with traffic from another):
  * EventBridge rule      -> AWS/Events Invocations, dimension RuleName (the rule fired)
  * Scheduler schedule    -> AWS/Scheduler InvocationAttemptCount, dimension ScheduleGroup
                             (only valid while the group holds one schedule; see SCHEDULER_JOBS)
  * CodeBuild target      -> AWS/CodeBuild Builds, dimension ProjectName

Window: the alarm needs every datapoint in the window to be missing or below 1, and the window is
just over the schedule interval (interval + min(25% of interval, 2h), rounded up to whole periods).

Idempotent: every put_metric_alarm is an upsert. Routed to wecare-alarm-notifications.

    python scripts/provision_heartbeat_alarms.py            # dry run (default), prints the plan
    python scripts/provision_heartbeat_alarms.py --apply    # create/update the alarms
    python scripts/provision_heartbeat_alarms.py --verify   # read-only: alarms present, no unmonitored schedule

Cost: about $0.10 per standard alarm per month (owner approved).
"""
from __future__ import annotations

import argparse
import math
import sys

import boto3
from botocore.exceptions import BotoCoreError, ClientError

REGION = "us-east-1"
ACCOUNT = "775261844268"
SNS_ARN = "arn:aws:sns:us-east-1:775261844268:wecare-alarm-notifications"
PREFIX = "wecare-heartbeat-"

MIN, HOUR, DAY = 60, 3600, 86400

# (job, schedule expression, interval seconds, target note)
RULE_JOBS = (
    ("media-cleanup-daily", "rate(1 day)", DAY, "lambda wecare-media-cleanup"),
    ("partner-token-refresh-daily", "rate(1 day)", DAY, "lambda wecare-partner-token-refresh"),
    ("scheduled-messages-trigger", "rate(5 minutes)", 5 * MIN, "lambda wecare-scheduled-messages:live"),
    ("whatsapp-delivery-reconciliation", "rate(10 minutes)", 10 * MIN, "lambda wecare-whatsapp-business-api:live"),
    ("whatsapp-template-flow-meta-sync", "rate(1 hour)", HOUR, "lambda wecare-whatsapp-business-api:live"),
    ("commerce-customer-links", "rate(5 minutes)", 5 * MIN, "lambda wecare-razorpay-webhook:live"),
)
# Real rule name where it differs from the job name (none remain after the 2026-12-19 deletions).
RULE_NAMES: dict[str, str] = {}
# Owner decision 2026-12-18/19 (cost): these seven heartbeat alarms were deleted from CloudWatch.
# Full pre-delete definitions: s3://wecare-digital-get/secure/d/internal/audit/cloudwatch-alarms/
# backup-2026-12-19-all-123-alarms.json (version HQ83oFskRKHRWswWYaDFhamw4YVMOD50).
# Their schedules stay enabled and are listed here so --verify treats the absence as a decision
# on the record rather than as an unmonitored schedule. Do not re-add without the owner.
DROPPED_RULES = frozenset({
    "wecare-release-automation-reconcile", "wecare-release-automation-daily",
    "wecare-docs-scraper-daily", "wecare-whatsapp-operational-analytics",
    "wecare-cloudwatch-retention-enfor-RetentionSchedule-YEVmKhxd3lSl",
})
DROPPED_SCHEDULES = frozenset({("default", "wecare-seo-freshness-daily"),
                               ("wecare-cloud-qa", "wecare-cloud-qa-weekly")})
# group, schedule name, job, expression, interval, target note. Scheduler metrics are per group only,
# so each monitored group must contain exactly one schedule (--verify checks this).
SCHEDULER_JOBS: tuple = ()
# CodeBuild-target schedules: the Builds metric is per project.
CODEBUILD_JOBS: tuple = ()


def window(interval: int) -> tuple[int, int]:
    """Return (period, evaluation_periods) covering interval + min(25%, 2h)."""
    period = MIN if interval <= 5 * MIN else 5 * MIN if interval <= HOUR else HOUR
    need = interval + min(interval // 4, 2 * HOUR)
    return period, math.ceil(need / period)


def _alarm(job, expr, interval, target, namespace, metric, dims, stat="Sum"):
    period, evals = window(interval)
    return {
        "AlarmName": f"{PREFIX}{job}",
        "AlarmDescription": (f"Heartbeat: no run of scheduled job {job} ({expr}, {target}) for "
                             f"{period * evals // 60} minutes. The schedule or its target stopped running."),
        "ActionsEnabled": True, "AlarmActions": [SNS_ARN], "OKActions": [SNS_ARN],
        "Namespace": namespace, "MetricName": metric,
        "Dimensions": [{"Name": k, "Value": v} for k, v in dims],
        "Statistic": stat, "Period": period, "EvaluationPeriods": evals, "DatapointsToAlarm": evals,
        "Threshold": 1.0, "ComparisonOperator": "LessThanThreshold", "TreatMissingData": "breaching",
    }


def planned_alarms() -> list[dict]:
    out = []
    for job, expr, interval, target in RULE_JOBS:
        out.append(_alarm(job, expr, interval, target, "AWS/Events", "Invocations",
                          [("RuleName", RULE_NAMES.get(job, f"wecare-{job}"))]))
    for group, _name, job, expr, interval, target in SCHEDULER_JOBS:
        out.append(_alarm(job, expr, interval, target, "AWS/Scheduler", "InvocationAttemptCount",
                          [("ScheduleGroup", group)]))
    for _group, _name, job, expr, interval, target in CODEBUILD_JOBS:
        out.append(_alarm(job, expr, interval, target, "AWS/CodeBuild", "Builds",
                          [("ProjectName", "wecare-cloud-qa")]))
    return out


def describe_plan(alarm: dict) -> str:
    dims = ",".join(f"{d['Name']}={d['Value']}" for d in alarm["Dimensions"])
    return (f"  {alarm['AlarmName']}\n      {alarm['Namespace']} {alarm['MetricName']} [{dims}] "
            f"{alarm['Statistic']} < {alarm['Threshold']:g}, period {alarm['Period']}s x "
            f"{alarm['EvaluationPeriods']} (window {alarm['Period'] * alarm['EvaluationPeriods'] // 60} min), "
            f"missing=breaching")


def schedule_of(alarm_name: str) -> str:
    job = alarm_name[len(PREFIX):]
    for j, expr, _i, _t in RULE_JOBS:
        if j == job:
            return expr
    for _g, _n, j, expr, _i, _t in SCHEDULER_JOBS + CODEBUILD_JOBS:
        if j == job:
            return expr
    return "?"


def unmonitored_schedules(events, scheduler) -> list[str]:
    """Enabled, non-AWS-managed schedules that no planned alarm covers."""
    covered_rules = {RULE_NAMES.get(j, f"wecare-{j}") for j, *_ in RULE_JOBS} | DROPPED_RULES
    covered_sched = {(g, n) for g, n, *_ in SCHEDULER_JOBS + CODEBUILD_JOBS} | DROPPED_SCHEDULES
    found = []
    for page in events.get_paginator("list_rules").paginate():
        for rule in page["Rules"]:
            if (rule.get("State") == "ENABLED" and rule.get("ScheduleExpression")
                    and not rule.get("ManagedBy") and rule["Name"] not in covered_rules):
                found.append(f"rule {rule['Name']} ({rule['ScheduleExpression']})")
    groups = {}
    for page in scheduler.get_paginator("list_schedules").paginate():
        for item in page["Schedules"]:
            if item.get("State") == "ENABLED":
                groups.setdefault(item["GroupName"], []).append(item["Name"])
    for group, names in groups.items():
        for name in names:
            if (group, name) not in covered_sched:
                found.append(f"schedule {group}/{name}")
        if group in {g for g, *_ in SCHEDULER_JOBS} and len(names) != 1:
            found.append(f"scheduler group {group} has {len(names)} schedules; group metric is ambiguous")
    return found


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = ap.add_mutually_exclusive_group()
    mode.add_argument("--apply", action="store_true", help="create/update the alarms (default is dry run)")
    mode.add_argument("--verify", action="store_true", help="read-only check of alarms and schedule coverage")
    args = ap.parse_args(argv)

    if boto3.client("sts", region_name=REGION).get_caller_identity()["Account"] != ACCOUNT:
        ap.error("AWS account mismatch; no actions taken")
    cw = boto3.client("cloudwatch", region_name=REGION)
    alarms = planned_alarms()

    if args.verify:
        present = {a["AlarmName"]: a for page in cw.get_paginator("describe_alarms").paginate(
            AlarmNamePrefix=PREFIX) for a in page["MetricAlarms"]}
        bad = 0
        for alarm in alarms:
            got = present.get(alarm["AlarmName"])
            ok = bool(got) and got["TreatMissingData"] == "breaching" and got["AlarmActions"] == [SNS_ARN]
            print(f"  {alarm['AlarmName']}: {'state=' + got['StateValue'] if ok else 'MISSING or drifted'}")
            bad += 0 if ok else 1
        extra = unmonitored_schedules(boto3.client("events", region_name=REGION),
                                      boto3.client("scheduler", region_name=REGION))
        for item in extra:
            print(f"  UNMONITORED {item}")
        print("\nRESULT:", "ok" if not bad and not extra else "verification failed")
        return 1 if bad or extra else 0

    print(f"notification topic: {SNS_ARN.rsplit(':', 1)[-1]}")
    print(f"planned heartbeat alarms: {len(alarms)}\n")
    for alarm in alarms:
        print(f"  schedule {schedule_of(alarm['AlarmName'])}")
        print(describe_plan(alarm))
    if not args.apply:
        print("\nDRY RUN - nothing written. Re-run with --apply.")
        return 0

    print("\napplying:")
    for alarm in alarms:
        try:
            cw.put_metric_alarm(**alarm)
            print(f"  WROTE {alarm['AlarmName']}")
        except (ClientError, BotoCoreError) as exc:
            print(f"  FAILED {alarm['AlarmName']}: {type(exc).__name__}", file=sys.stderr)
            return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
