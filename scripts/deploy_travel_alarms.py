#!/usr/bin/env python3
"""Ensure Errors and Throttles alarms for the travel Lambdas that deploy_travel_flights.py does not cover.

The flights alarms (wecare-travel-lambda-errors/-throttles) watch only wecare-travel-flights. This script adds the
same two alarms for activities, share and alerts-unsubscribe. put_metric_alarm is idempotent. Every alarm notifies
wecare-alarm-notifications (confirmed email subscription). Usage: deploy_travel_alarms.py [--dry-run]
Rollback: aws cloudwatch delete-alarms --alarm-names <names printed below> --region us-east-1
"""
from __future__ import annotations

import sys

import boto3

REGION = "us-east-1"
ACCOUNT = "775261844268"
ALARM_TOPIC_ARN = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"
FUNCTIONS = {
    "activities": "wecare-travel-activities",
    "share": "wecare-travel-share",
    "alerts-unsubscribe": "wecare-travel-alerts-unsubscribe",
}


def alarm_specs() -> list:
    specs = []
    for short, fn in FUNCTIONS.items():
        for metric, label, threshold in (("Errors", "errors", 5.0), ("Throttles", "throttles", 0.0)):
            # share keeps the name deploy_travel_share.py already uses for its error alarm.
            name = ("wecare-travel-share-lambda-errors" if (short, metric) == ("share", "Errors")
                    else f"wecare-travel-{short}-lambda-{label}")
            specs.append({
                "AlarmName": name,
                "AlarmDescription": f"Travel: {fn} {label} above {threshold:g} in 5 minutes",
                "Namespace": "AWS/Lambda", "MetricName": metric,
                "Dimensions": [{"Name": "FunctionName", "Value": fn}],
                "Statistic": "Sum", "Period": 300, "EvaluationPeriods": 1, "Threshold": threshold,
                "ComparisonOperator": "GreaterThanThreshold", "ActionsEnabled": True,
                "AlarmActions": [ALARM_TOPIC_ARN], "OKActions": [ALARM_TOPIC_ARN],
                "TreatMissingData": "notBreaching"})
    return specs


def main() -> None:
    specs = alarm_specs()
    if "--dry-run" in sys.argv:
        print("[dry-run]", [s["AlarmName"] for s in specs])
        return
    cw = boto3.client("cloudwatch", region_name=REGION)
    for spec in specs:
        cw.put_metric_alarm(**spec)
    names = " ".join(s["AlarmName"] for s in specs)
    print(f"[cloudwatch] ensured alarms; rollback: aws cloudwatch delete-alarms --region {REGION} --alarm-names {names}")


if __name__ == "__main__":
    main()
