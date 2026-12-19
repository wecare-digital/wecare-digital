#!/usr/bin/env python3
"""Per-function Lambda error alarms, for the functions that carry real traffic.

The gap this closes
-------------------
Measured 2026-09-28: the account had 41 alarms, none in `ALARM`, none in
`INSUFFICIENT_DATA`, every one with an action - and **56 of 66 Lambda functions had no
alarm at all**. The 41 covered 10 functions plus the DynamoDB tables, the API stage, the
DLQs and a cert.

The uncovered set was not the idle tail. It included:

    wecare-seo-tools              392,447 invocations in 7 days, the hottest in the fleet
    wecare-site-language           54,110  second hottest, on every public pageview
    wecare-messages-read            1,790
    wecare-contacts                 1,785
    wecare-rcs-dlr                  1,253
    wecare-whatsapp-calling         1,121
    wecare-customer-whatsapp-auth      58  and ACTUALLY FAILING - 1 error in 58, an
                                           "internal WhatsApp sender returned HTTP 400"
                                           on the customer OTP path

So the one function known to be failing a customer-facing flow was the one nobody would
be told about. `wecare-lambda-throttles` already provides an account-wide throttle net,
but there was no equivalent for errors: a function could fail every invocation and the
review would still come back green.

Current scope (owner decision, 2026-12-18/19)
----------------------------------------------
The owner reduced the account from 123 to 77 alarms. Only the functions in `ALWAYS` get a
per-function error alarm now. The 7-day-volume discovery floor and the per-function duration
alarms were removed: their alarms were deleted live and a re-run would have recreated them.

What it creates
---------------
    wecare-lambda-errors-<fn>      per ALWAYS function: Errors Sum > 0 over 5 min
    wecare-lambda-errors-any       ONE account-wide net, no FunctionName dimension

The account-wide net is the important cheap one: it cannot tell you WHICH function broke,
but it means a function below the floor cannot fail silently forever. It complements the
existing `wecare-lambda-throttles`, which is the same idea for throttling.

    python scripts/provision_lambda_alarms.py            # report only, no writes
    python scripts/provision_lambda_alarms.py --apply
    python scripts/provision_lambda_alarms.py --verify

Exit codes: 0 coverage is complete, 1 drift remains.
"""
from __future__ import annotations

import argparse
import datetime as dt
import sys

import boto3
from botocore.exceptions import ClientError

REGION = "us-east-1"
ACCOUNT = "775261844268"
ALARM_TOPIC = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"

# The topic whose only subscription is a CONFIRMED email to the owner. Deliberately not
# `stack-wecare-digital`: provision_alarm_coverage.py found that 33 of 41 alarms published
# only there, and its sole subscriber is the wecare-inbound-whatsapp Lambda - a message
# handler that now silently SKIPS those deliveries. Alarms were firing into a void.

# Alarmed at ANY volume, because the cost of a silent failure is not proportional to
# traffic. Each entry needs a reason.
ALWAYS = {
    "wecare-customer-whatsapp-auth": "customer sign-in; every invocation is a real person",
    "wecare-razorpay-webhook": "payment confirmation; a missed webhook is an unpaid order",
    "wecare-commerce": "canonical Pay Flow collection, invoice issuance, and paid-order finalisation",
    "wecare-payments-read": "staff reconciliation ledger; an error hides the payment state needed for safe retries",
    "wecare-customer-invoice": "paid-customer invoice download; an error strands the statutory document",
    "wecare-outbound-whatsapp": "payment request and paid-invoice messaging; send errors must reach an operator",
    "wecare-invoice-engine": "invoice + payment-link + fulfilment; a failure is an uncollected or unshipped order",
}

# Never alarmed, with the reason, so an absence is a decision on the record.
NEVER = {
    "wecare-get-miss-redirect": "Lambda@Edge - executes in the edge region, so a "
                                "us-east-1 FunctionName alarm would watch nothing",
}

# Alarms deleted on the owner's cost decision (2026-12-18/19; 46 of 123 alarms removed, 77 remain).
# Discovery below would otherwise recreate them on the next --apply, so these functions are skipped
# like NEVER. Pre-delete definitions: s3://wecare-digital-get/secure/d/internal/audit/
# cloudwatch-alarms/backup-2026-12-19-all-123-alarms.json (version HQ83oFskRKHRWswWYaDFhamw4YVMOD50).
# Names are the <fn> part of wecare-lambda-errors-<fn> that was deleted. Re-adding needs the owner.
DROPPED_ERROR_ALARMS = frozenset({
    "wecare-release-automation-trigger",
    "stack-wecare-url-shortener",
    "wecare-bulk-worker",
    "wecare-cognito-custom-message",
    "wecare-contacts",
    "wecare-conversation-meta",
    "wecare-customer-whatsapp-auth",
    "wecare-messages-read",
    "wecare-notification-worker",
    "wecare-outbound-email",
    "wecare-outbound-sms",
    "wecare-plivo-answer",
    "wecare-rcs-dlr",
    "wecare-rcs-send",
    "wecare-scheduled-messages",
    "wecare-secure-files",
    "wecare-seo-tools",
    "wecare-service-api",
    "wecare-site-language",
    "wecare-sms-aws",
    "wecare-whatsapp-business-api",
    "wecare-whatsapp-calling",
})
# wecare-lambda-duration-wecare-seo-tools was deleted too; duration alarms are no longer defined.
ERROR_SPEC = dict(
    MetricName="Errors", Namespace="AWS/Lambda", Statistic="Sum",
    Period=300, EvaluationPeriods=1, Threshold=0.0,
    ComparisonOperator="GreaterThanThreshold",
    # notBreaching, not missing: a function with no invocations in a period has no
    # datapoint, and treating that as breaching would make every quiet function alarm
    # overnight. This is the same choice provision_alarm_coverage.py made for the DLQs.
    TreatMissingData="notBreaching",
)


def _tag(name: str) -> str:
    return f"wecare-lambda-errors-{name}"


def discover(lam, cw) -> tuple[dict, list]:
    """Return (functions to alarm -> reason, skipped). Only ALWAYS functions are alarmed."""
    functions = []
    for page in lam.get_paginator("list_functions").paginate():
        functions += page["Functions"]
    config = {f["FunctionName"]: f for f in functions}

    now = dt.datetime.now(dt.timezone.utc)
    start = now - dt.timedelta(days=7)
    queries, index = [], {}
    for i, name in enumerate(sorted(config)):
        for metric, stat in (("Invocations", "Sum"), ("Duration", "Maximum")):
            qid = f"q{len(queries)}"
            index[qid] = (name, metric)
            queries.append({
                "Id": qid,
                "MetricStat": {
                    "Metric": {"Namespace": "AWS/Lambda", "MetricName": metric,
                               "Dimensions": [{"Name": "FunctionName", "Value": name}]},
                    "Period": 604800, "Stat": stat,
                },
            })

    measured: dict = {}
    for i in range(0, len(queries), 500):
        result = cw.get_metric_data(MetricDataQueries=queries[i:i + 500],
                                    StartTime=start, EndTime=now)
        for row in result["MetricDataResults"]:
            name, metric = index[row["Id"]]
            measured.setdefault(name, {})[metric] = sum(row.get("Values") or [])

    wanted, skipped = {}, []
    for name in sorted(config):
        if name in NEVER:
            skipped.append(f"{name}: {NEVER[name]}")
            continue
        if name in DROPPED_ERROR_ALARMS:
            skipped.append(f"{name}: error alarm deleted by owner decision 2026-12-18/19")
            continue
        invocations = measured.get(name, {}).get("Invocations", 0)
        if name in ALWAYS:
            wanted[name] = ALWAYS[name]
        else:
            skipped.append(f"{name}: {int(invocations)} invocations, not in ALWAYS "
                           f"(volume floor removed by owner decision 2026-12-19)")
    return wanted, skipped


def existing_coverage(cw) -> tuple[set, set]:
    """Return (alarm names, functions with an Errors alarm).

    COVERAGE IS MATCHED BY DIMENSION, NOT BY ALARM NAME, and the first version of this
    script got that wrong in a way that would have been invisible. Two functions are
    already covered under names that predate the `wecare-lambda-errors-<fn>` convention:

        wecare-inbound-lambda-errors   -> FunctionName wecare-inbound-whatsapp
        wecare-outbound-lambda-errors  -> FunctionName wecare-outbound-whatsapp

    A name-based check reported both as uncovered and would have created a second alarm on
    the same metric. Two alarms on one metric is not twice the safety - it is two emails
    per incident, which is how an operator learns to filter the whole topic.
    """
    names, errors = set(), set()
    for page in cw.get_paginator("describe_alarms").paginate(AlarmTypes=["MetricAlarm"]):
        for alarm in page["MetricAlarms"]:
            names.add(alarm["AlarmName"])
            if alarm.get("Namespace") != "AWS/Lambda":
                continue
            target = next((d["Value"] for d in alarm.get("Dimensions") or []
                           if d["Name"] == "FunctionName"), None)
            if not target:
                continue
            if alarm.get("MetricName") == "Errors":
                errors.add(target)
    return names, errors


def put_error_alarm(cw, name: str, reason: str) -> None:
    cw.put_metric_alarm(
        AlarmName=_tag(name),
        AlarmDescription=f"{name} returned an error. Selected because: {reason}",
        Dimensions=[{"Name": "FunctionName", "Value": name}],
        AlarmActions=[ALARM_TOPIC], OKActions=[ALARM_TOPIC],
        **ERROR_SPEC,
    )


def put_account_net(cw) -> None:
    """One alarm, no FunctionName dimension: any Lambda error anywhere in the account.

    It cannot say WHICH function broke, and that is fine - it exists so that a function
    below the invocation floor cannot fail silently forever. The threshold is above zero
    rather than at it because the fleet has a nonzero background error rate across 66
    functions, and an alarm that cries wolf gets muted, which is worse than no alarm.
    """
    cw.put_metric_alarm(
        AlarmName="wecare-lambda-errors-any",
        AlarmDescription=("Lambda errors across the whole account. The safety net for "
                          "functions below the per-function alarm floor - it does not "
                          "identify the function, so check CloudWatch by invocation."),
        MetricName="Errors", Namespace="AWS/Lambda", Statistic="Sum",
        Period=300, EvaluationPeriods=2, Threshold=5.0,
        ComparisonOperator="GreaterThanThreshold", TreatMissingData="notBreaching",
        AlarmActions=[ALARM_TOPIC], OKActions=[ALARM_TOPIC],
    )


def assert_topic_reaches_a_human(sns) -> None:
    """Refuse to create alarms that nobody receives.

    This is the exact defect provision_alarm_coverage.py was written for: 33 alarms
    publishing only to a topic whose single subscriber was a Lambda that discarded the
    message. Creating 25 more alarms into a void would look like progress and be none.
    """
    subs = sns.list_subscriptions_by_topic(TopicArn=ALARM_TOPIC).get("Subscriptions", [])
    human = [s for s in subs
             if s.get("Protocol") in ("email", "email-json", "sms")
             and not str(s.get("SubscriptionArn", "")).endswith("PendingConfirmation")]
    if not human:
        raise SystemExit(
            f"{ALARM_TOPIC} has no CONFIRMED human subscriber "
            f"({len(subs)} subscription(s) total). Alarms would fire into a void.\n"
            "Fix with scripts/provision_alarm_coverage.py --apply, then re-run."
        )
    print(f"  topic reaches a human: {len(human)} confirmed "
          f"{', '.join(sorted({s['Protocol'] for s in human}))} subscription(s)")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--apply", action="store_true", help="create the missing alarms")
    ap.add_argument("--verify", action="store_true", help="check coverage, change nothing")
    args = ap.parse_args()

    lam = boto3.client("lambda", region_name=REGION)
    cw = boto3.client("cloudwatch", region_name=REGION)
    sns = boto3.client("sns", region_name=REGION)

    print("=" * 78)
    print("LAMBDA ALARM COVERAGE")
    print("=" * 78)
    assert_topic_reaches_a_human(sns)

    wanted, skipped = discover(lam, cw)
    have, covered_errors = existing_coverage(cw)

    missing_errors = {n: r for n, r in wanted.items() if n not in covered_errors}
    net_missing = "wecare-lambda-errors-any" not in have

    print(f"\n  functions considered        : {len(wanted) + len(skipped)}")
    print(f"  selected for an alarm       : {len(wanted)}")
    print(f"  already covered             : {len(wanted) - len(missing_errors)}")
    print(f"  MISSING error alarm         : {len(missing_errors)}")
    print(f"  account-wide net            : {'MISSING' if net_missing else 'present'}")

    if missing_errors:
        print("\n  would create error alarms for:")
        for name, reason in sorted(missing_errors.items()):
            print(f"    {name:38s} {reason}")
    if skipped:
        print(f"\n  not alarmed ({len(skipped)}):")
        for line in skipped:
            print(f"    {line}")

    outstanding = len(missing_errors) + (1 if net_missing else 0)

    if args.verify:
        print("\n" + "=" * 78)
        print("RESULT: " + ("PASS - coverage complete" if not outstanding
                            else f"FAIL - {outstanding} alarm(s) missing"))
        print("=" * 78)
        return 1 if outstanding else 0

    if not args.apply:
        new = len(missing_errors) + (1 if net_missing else 0)
        print(f"\n  DRY RUN - nothing written. {new} alarm(s) would be created, "
              f"about ${new * 0.10:.2f}/month.")
        print("  Re-run with --apply.")
        return 0

    created = 0
    for name, reason in sorted(missing_errors.items()):
        try:
            put_error_alarm(cw, name, reason)
            print(f"  created {_tag(name)}")
            created += 1
        except ClientError as exc:
            print(f"  FAILED {_tag(name)}: {exc.response['Error']['Code']}")
    if net_missing:
        put_account_net(cw)
        print("  created wecare-lambda-errors-any")
        created += 1

    print(f"\n  created {created} alarm(s), about ${created * 0.10:.2f}/month")
    print("\n" + "=" * 78)
    print("Verify: python scripts/provision_lambda_alarms.py --verify")
    print("=" * 78)
    return 0


if __name__ == "__main__":
    sys.exit(main())
