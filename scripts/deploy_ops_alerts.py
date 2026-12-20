#!/usr/bin/env python3
"""Deploy the WECARE.DIGITAL operations alerts Lambda (alarms and security findings to WhatsApp).
Code: amplify/functions/core/ops-alerts/handler.py. Template: scripts/provision_ops_alert_template.py.

  OPS_ALERT_TO=+91XXXXXXXXXX python scripts/deploy_ops_alerts.py            dry run: prints every change, NO AWS call
  OPS_ALERT_TO=+91XXXXXXXXXX python scripts/deploy_ops_alerts.py --apply    role, Lambda, alias, SNS subscriptions, daily heartbeat
  python scripts/deploy_ops_alerts.py --apply --enable-heartbeat            same, and turn the daily rule ON (only after --heartbeat sent a real message)
  python scripts/deploy_ops_alerts.py --heartbeat                           invoke once now (sends one real WhatsApp message)
  python scripts/deploy_ops_alerts.py --remove-email --apply                remove the email subscriptions (only after a WhatsApp alert arrived)

The sender is OPS_ALERT_PHONE_ID (default PHONE2 1055232054343117, +91...0044, WABA2). The recipient
must not be the sender's own number: Meta refuses that with (#100). The recipient is read from the environment of this process and stored only in the function
environment, never in the repository. Nothing here reads a secret. us-east-1 only.
Rollback, cheapest first
  1. aws sns subscribe --protocol email again (the address must confirm the new subscription), 2. aws sns unsubscribe the Lambda subscriptions,
  3. aws lambda update-alias --function-name wecare-ops-alerts --name live --function-version <previous>.
"""
from __future__ import annotations
import io
import json
import os
import re
import sys
import zipfile
from pathlib import Path

REGION = "us-east-1"
ACCOUNT = "775261844268"
FUNCTION = "wecare-ops-alerts"
ROLE_NAME = "wecare-ops-alerts-role"
POLICY_NAME = "wecare-ops-alerts"
ALIAS = "live"
HANDLER = Path("amplify/functions/core/ops-alerts/handler.py")
SENDER_ARN = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:wecare-whatsapp-business-api:live"
TOPICS = ["wecare-alarm-notifications", "wecare-security-findings"]
RULE = "wecare-ops-alerts-heartbeat"
RULE_CRON = "cron(30 3 * * ? *)"
DEFAULT_PHONE_ID = "1055232054343117"  # PHONE2 on WABA2; the owner number is PHONE1 (WABA1) itself
PHONE_ID = re.compile(r"^[0-9]{10,20}$")
E164 = re.compile(r"^\+[1-9][0-9]{7,14}$")
APPLY = "--apply" in sys.argv


def topic_arn(name: str) -> str:
    return f"arn:aws:sns:{REGION}:{ACCOUNT}:{name}"


def role_policy() -> dict:
    return {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{FUNCTION}:*"},
        {"Effect": "Allow", "Action": "lambda:InvokeFunction", "Resource": SENDER_ARN}]}


def package() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(HANDLER, "handler.py")
    return buf.getvalue()


def plan(to: str, phone_id: str) -> None:
    print(f"[plan] role {ROLE_NAME}: logs on its own group, lambda:InvokeFunction on {SENDER_ARN}")
    print(f"[plan] lambda {FUNCTION} python3.15 timeout 30 env OPS_ALERT_TO=<masked> OPS_ALERT_PHONE_ID={phone_id} alias {ALIAS}")
    for t in TOPICS:
        print(f"[plan] subscribe {FUNCTION}:{ALIAS} to {t} (+ lambda permission for that topic only)")
    print(f"[plan] rule {RULE} {RULE_CRON} -> {FUNCTION}:{ALIAS} input {{\"heartbeat\": true}}")
    print(f"[plan] recipient valid E.164: {bool(E164.match(to))}")


def apply(to: str, phone_id: str) -> None:
    import boto3
    iam, lam, sns, ev = (boto3.client(s, region_name=REGION) for s in ("iam", "lambda", "sns", "events"))
    trust = {"Version": "2012-10-17", "Statement": [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
    try:
        role_arn = iam.get_role(RoleName=ROLE_NAME)["Role"]["Arn"]
    except iam.exceptions.NoSuchEntityException:
        role_arn = iam.create_role(RoleName=ROLE_NAME, AssumeRolePolicyDocument=json.dumps(trust),
                                   Description="Scoped ops-alerts runtime")["Role"]["Arn"]
    iam.put_role_policy(RoleName=ROLE_NAME, PolicyName=POLICY_NAME, PolicyDocument=json.dumps(role_policy()))
    import time
    time.sleep(10)  # IAM propagation for a new role
    common = dict(Role=role_arn, Handler="handler.handler", Runtime="python3.15", Timeout=30, MemorySize=128,
                  Environment={"Variables": {"OPS_ALERT_TO": to, "OPS_ALERT_PHONE_ID": phone_id}})
    try:
        lam.get_function_configuration(FunctionName=FUNCTION)
        lam.update_function_code(FunctionName=FUNCTION, ZipFile=package())
        lam.get_waiter("function_updated_v2").wait(FunctionName=FUNCTION)
        lam.update_function_configuration(FunctionName=FUNCTION, **common)
        lam.get_waiter("function_updated_v2").wait(FunctionName=FUNCTION)
    except lam.exceptions.ResourceNotFoundException:
        lam.create_function(FunctionName=FUNCTION, Code={"ZipFile": package()}, Description="WECARE.DIGITAL ops alerts to WhatsApp", **common)
        lam.get_waiter("function_active_v2").wait(FunctionName=FUNCTION)
    version = lam.publish_version(FunctionName=FUNCTION)["Version"]
    try:
        previous = lam.get_alias(FunctionName=FUNCTION, Name=ALIAS)["FunctionVersion"]
        lam.update_alias(FunctionName=FUNCTION, Name=ALIAS, FunctionVersion=version)
        print(f"[lambda] alias {ALIAS}: {previous} -> {version}; rollback: update-alias --function-version {previous}")
    except lam.exceptions.ResourceNotFoundException:
        lam.create_alias(FunctionName=FUNCTION, Name=ALIAS, FunctionVersion=version)
        print(f"[lambda] alias {ALIAS} -> {version}")
    alias_arn = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION}:{ALIAS}"
    for t in TOPICS:
        sid = f"sns-{t}"
        try:
            lam.add_permission(FunctionName=f"{FUNCTION}:{ALIAS}", StatementId=sid, Action="lambda:InvokeFunction",
                               Principal="sns.amazonaws.com", SourceArn=topic_arn(t))
        except lam.exceptions.ResourceConflictException:
            pass
        sns.subscribe(TopicArn=topic_arn(t), Protocol="lambda", Endpoint=alias_arn)
        print(f"[sns] {FUNCTION}:{ALIAS} subscribed to {t}")
    # --apply never switches the daily rule on by itself: keep the live state, a new rule starts DISABLED.
    state = "ENABLED" if "--enable-heartbeat" in sys.argv else "DISABLED"
    try:
        state = "ENABLED" if "--enable-heartbeat" in sys.argv else ev.describe_rule(Name=RULE)["State"]
    except ev.exceptions.ResourceNotFoundException:
        pass
    ev.put_rule(Name=RULE, ScheduleExpression=RULE_CRON, State=state, Description="Daily proof that WhatsApp alerting works")
    print(f"[events] rule state {state}")
    try:
        lam.add_permission(FunctionName=f"{FUNCTION}:{ALIAS}", StatementId="events-heartbeat", Action="lambda:InvokeFunction",
                           Principal="events.amazonaws.com", SourceArn=f"arn:aws:events:{REGION}:{ACCOUNT}:rule/{RULE}")
    except lam.exceptions.ResourceConflictException:
        pass
    ev.put_targets(Rule=RULE, Targets=[{"Id": "heartbeat", "Arn": alias_arn, "Input": json.dumps({"heartbeat": True})}])
    print(f"[events] {RULE} {RULE_CRON} -> {FUNCTION}:{ALIAS}")


def heartbeat() -> None:
    import boto3
    out = boto3.client("lambda", region_name=REGION).invoke(FunctionName=f"{FUNCTION}:{ALIAS}", Payload=b'{"heartbeat": true}')
    print("[heartbeat] FunctionError:", out.get("FunctionError"), "status", out["StatusCode"])


def email_subscriptions(sns):
    for t in TOPICS:
        for s in sns.list_subscriptions_by_topic(TopicArn=topic_arn(t))["Subscriptions"]:
            if s["Protocol"] == "email":
                yield t, s


def remove_email() -> None:
    import boto3
    sns = boto3.client("sns", region_name=REGION)
    for t, s in email_subscriptions(sns):
        print(f"[sns] {'unsubscribe' if APPLY else 'would unsubscribe'} email on {t} (re-add with aws sns subscribe; the address must confirm)")
        if APPLY:
            sns.unsubscribe(SubscriptionArn=s["SubscriptionArn"])


def main() -> int:
    if "--heartbeat" in sys.argv:
        heartbeat()
        return 0
    if "--remove-email" in sys.argv:
        remove_email()
        return 0
    to = os.environ.get("OPS_ALERT_TO", "").strip()
    if not E164.match(to):
        print("ABORT: set OPS_ALERT_TO to an E.164 number, e.g. +91XXXXXXXXXX")
        return 1
    phone_id = os.environ.get("OPS_ALERT_PHONE_ID", "").strip() or DEFAULT_PHONE_ID
    if not PHONE_ID.match(phone_id):
        print("ABORT: OPS_ALERT_PHONE_ID must be a numeric Meta phone number id")
        return 1
    plan(to, phone_id)
    if not APPLY:
        print("dry run: nothing changed (add --apply)")
        return 0
    apply(to, phone_id)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
