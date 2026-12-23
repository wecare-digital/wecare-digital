#!/usr/bin/env python3
"""Enable the read-only platform monitor and weekly business summary on the EXISTING wecare-ops-alerts Lambda.

  python scripts/provision_ops_monitor.py                dry run: prints every change, makes NO AWS call
  python scripts/provision_ops_monitor.py --apply        policy, code, settings, new alias version, two schedules
  python scripts/provision_ops_monitor.py --monitor      invoke the monitor once now (read-only checks, may publish alerts)
  python scripts/provision_ops_monitor.py --weekly       invoke the weekly summary once now (publishes ONE message to the alarm topic)

What it changes (nothing else):
  * IAM: adds the inline policy `wecare-ops-monitor-read` to role wecare-ops-alerts-role. It is a separate policy so
    scripts/deploy_ops_alerts.py (which owns policy `wecare-ops-alerts`) never overwrites it. Read-only apart from
    SystemConfig/SystemEvent PutItem and sns:Publish on wecare-alarm-notifications.
  * Lambda wecare-ops-alerts: new code (handler + ops_monitor + two shared modules), timeout 120, memory 256. The
    environment, including the alert recipient, is kept exactly as it is and never printed. A new version is
    published and alias `live` moved onto it; the previous version is printed for rollback.
  * EventBridge rules wecare-ops-monitor (every 6 hours) and wecare-ops-weekly-summary (Monday 09:00 IST) targeting
    wecare-ops-alerts:live, plus the matching lambda permissions.
Cost: a few hundred small Lambda seconds a month and about 120 CloudWatch GetMetricData and 4 Budgets reads a day.
No always-on service. Cost Explorer is not used (it bills per request); AWS Budgets already holds the month's spend.
Rollback, cheapest first: disable both rules; `aws lambda update-alias --function-name wecare-ops-alerts --name live
--function-version <previous>`; `aws iam delete-role-policy --role-name wecare-ops-alerts-role --policy-name wecare-ops-monitor-read`.
CAUTION: scripts/deploy_ops_alerts.py --apply repackages handler.py alone. Re-run this script afterwards to restore the monitor files.
"""
from __future__ import annotations

import io
import json
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGION = "us-east-1"
ACCOUNT = "775261844268"
FUNCTION = "wecare-ops-alerts"
ROLE_NAME = "wecare-ops-alerts-role"
POLICY_NAME = "wecare-ops-monitor-read"
ALIAS = "live"
HANDLER = ROOT / "amplify/functions/core/ops-alerts/handler.py"
EXTRA_FILES = [ROOT / "amplify/functions/core/ops-alerts/ops_monitor.py",
               ROOT / "amplify/functions/shared/lambda_utils/ops_monitor_core.py",
               ROOT / "amplify/functions/shared/lambda_utils/ops_metrics.py"]
TOPIC_ARN = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"
TABLE_PREFIX = "stack-wecare-digital-"
READ_TABLES = ["PaymentsTable", "OrderTable", "PaymentAttemptsTable", "RazorpayWebhookLogTable", "MessagesTable"]
RULES = [
    {"name": "wecare-ops-monitor", "cron": "cron(40 */6 * * ? *)", "target": "monitor", "input": {"monitor": True},
     "text": "Read-only platform health checks every 6 hours"},
    {"name": "wecare-ops-weekly-summary", "cron": "cron(30 3 ? * MON *)", "target": "weekly", "input": {"weeklySummary": True},
     "text": "Weekly business summary, Monday 09:00 IST"},
]
APPLY = "--apply" in sys.argv


def table_arn(name: str) -> str:
    return f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{TABLE_PREFIX}{name}"


def monitor_policy() -> dict:
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "MonitorState", "Effect": "Allow", "Action": ["dynamodb:GetItem", "dynamodb:PutItem"], "Resource": table_arn("SystemConfigTable")},
        {"Sid": "MonitorHistory", "Effect": "Allow", "Action": "dynamodb:PutItem", "Resource": table_arn("SystemEventTable")},
        {"Sid": "AiSpendRead", "Effect": "Allow", "Action": "dynamodb:GetItem", "Resource": table_arn("RateLimitTable")},
        {"Sid": "BusinessTablesRead", "Effect": "Allow", "Action": ["dynamodb:Query", "dynamodb:Scan"],
         "Resource": [table_arn(t) for t in READ_TABLES] + [table_arn(t) + "/index/*" for t in READ_TABLES]},
        {"Sid": "ProviderSecretsRead", "Effect": "Allow", "Action": "secretsmanager:GetSecretValue",
         "Resource": [f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/meta-system-user-token-??????",
                      f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/razorpay/api-??????"]},
        {"Sid": "CredentialAgeMetadata", "Effect": "Allow", "Action": "secretsmanager:ListSecrets", "Resource": "*"},
        {"Sid": "MetricsRead", "Effect": "Allow", "Action": "cloudwatch:GetMetricData", "Resource": "*"},
        {"Sid": "BudgetRead", "Effect": "Allow", "Action": "budgets:ViewBudget", "Resource": f"arn:aws:budgets::{ACCOUNT}:budget/*"},
        {"Sid": "LambdaListRead", "Effect": "Allow", "Action": "lambda:ListFunctions", "Resource": "*"},
        {"Sid": "LambdaAliasRead", "Effect": "Allow", "Action": ["lambda:ListAliases", "lambda:GetFunctionConfiguration"],
         "Resource": f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-*"},
        {"Sid": "IamKeyAgeRead", "Effect": "Allow", "Action": ["iam:ListUsers", "iam:ListAccessKeys"], "Resource": f"arn:aws:iam::{ACCOUNT}:user/*"},
        {"Sid": "ReleaseBuildRead", "Effect": "Allow", "Action": ["codebuild:ListBuildsForProject", "codebuild:BatchGetBuilds"],
         "Resource": f"arn:aws:codebuild:{REGION}:{ACCOUNT}:project/wecare-release-automation"},
        {"Sid": "PublishToAlarmTopic", "Effect": "Allow", "Action": "sns:Publish", "Resource": TOPIC_ARN}]}


def package() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(HANDLER, "handler.py")
        for extra in EXTRA_FILES:
            z.write(extra, extra.name)
    return buf.getvalue()


def plan() -> None:
    print(f"[plan] role {ROLE_NAME}: add inline policy {POLICY_NAME} ({len(monitor_policy()['Statement'])} statements, read-only except state, history and one SNS topic)")
    print(f"[plan] lambda {FUNCTION}: new code ({len(package())} bytes, 4 files), timeout 120, memory 256, environment unchanged, new version, alias {ALIAS} moved")
    for r in RULES:
        print(f"[plan] rule {r['name']} {r['cron']} -> {FUNCTION}:{ALIAS} input {json.dumps(r['input'])}")


def apply() -> None:
    import boto3
    iam, lam, ev = (boto3.client(s, region_name=REGION) for s in ("iam", "lambda", "events"))
    iam.put_role_policy(RoleName=ROLE_NAME, PolicyName=POLICY_NAME, PolicyDocument=json.dumps(monitor_policy()))
    print(f"[iam] {POLICY_NAME} set on {ROLE_NAME}")
    import time
    time.sleep(10)  # IAM propagation
    lam.update_function_code(FunctionName=FUNCTION, ZipFile=package())
    lam.get_waiter("function_updated_v2").wait(FunctionName=FUNCTION)
    lam.update_function_configuration(FunctionName=FUNCTION, Timeout=120, MemorySize=256)
    lam.get_waiter("function_updated_v2").wait(FunctionName=FUNCTION)
    version = lam.publish_version(FunctionName=FUNCTION)["Version"]
    previous = lam.get_alias(FunctionName=FUNCTION, Name=ALIAS)["FunctionVersion"]
    lam.update_alias(FunctionName=FUNCTION, Name=ALIAS, FunctionVersion=version)
    print(f"[lambda] alias {ALIAS}: {previous} -> {version}; rollback: aws lambda update-alias --function-name {FUNCTION} --name {ALIAS} --function-version {previous}")
    alias_arn = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION}:{ALIAS}"
    for r in RULES:
        try:
            state = ev.describe_rule(Name=r["name"])["State"]
        except ev.exceptions.ResourceNotFoundException:
            state = "ENABLED"
        ev.put_rule(Name=r["name"], ScheduleExpression=r["cron"], State=state, Description=r["text"])
        try:
            lam.add_permission(FunctionName=f"{FUNCTION}:{ALIAS}", StatementId=f"events-{r['target']}", Action="lambda:InvokeFunction",
                               Principal="events.amazonaws.com", SourceArn=f"arn:aws:events:{REGION}:{ACCOUNT}:rule/{r['name']}")
        except lam.exceptions.ResourceConflictException:
            pass
        ev.put_targets(Rule=r["name"], Targets=[{"Id": r["target"], "Arn": alias_arn, "Input": json.dumps(r["input"])}])
        print(f"[events] {r['name']} {r['cron']} ({state}) -> {FUNCTION}:{ALIAS}")


def invoke_once(payload: dict, label: str) -> int:
    import boto3
    out = boto3.client("lambda", region_name=REGION).invoke(FunctionName=f"{FUNCTION}:{ALIAS}", Payload=json.dumps(payload).encode())
    body = out["Payload"].read().decode()[:600]
    print(f"[{label}] FunctionError={out.get('FunctionError')} status={out['StatusCode']} result={body}")
    return 1 if out.get("FunctionError") else 0


def main() -> int:
    if "--monitor" in sys.argv:
        return invoke_once({"monitor": True}, "monitor")
    if "--weekly" in sys.argv:
        return invoke_once({"weeklySummary": True}, "weekly")
    plan()
    if not APPLY:
        print("dry run: nothing changed (add --apply)")
        return 0
    apply()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
