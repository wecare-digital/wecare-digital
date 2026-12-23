#!/usr/bin/env python3
"""Deploy the WECARE.DIGITAL travel-share Lambda ("send these flight results to WhatsApp").

Design: docs/design/travel-whatsapp-share.md. Build notes, owner steps and rollback:
docs/design/travel-whatsapp-share-build.md.

Usage
  python scripts/deploy_travel_share.py --dry-run     offline: prints every change, makes NO AWS call
  python scripts/deploy_travel_share.py               deploy; the live flag is preserved (ON on first deploy)
  python scripts/deploy_travel_share.py --enable      set TRAVEL_SHARE_ENABLED=true explicitly (needs TRAVEL_SHARE_TEMPLATE)
  python scripts/deploy_travel_share.py --disable     set TRAVEL_SHARE_ENABLED=false (emergency kill switch, the quickest rollback)

The template name is the owner's, taken from the TRAVEL_SHARE_TEMPLATE environment variable of
this process (or the value already on the live function). Nothing here registers a template.
No secret is read or written: the Lambda needs none (Cognito GetUser is unsigned, Meta credentials
stay inside the existing sender Lambda).

Rollback, cheapest first
  1. python scripts/deploy_travel_share.py --disable
  2. aws lambda update-alias --function-name wecare-travel-share --name live --function-version <previous>
     (printed on every alias move)
  3. Routes and tables may stay; the Lambda answers 404 "disabled" and the page hides the block.
"""
from __future__ import annotations

import io
import json
import os
import sys
import time
import zipfile
from pathlib import Path
from typing import Dict, Optional

REGION = "us-east-1"
ACCOUNT = "775261844268"
API_ID = "zllr9lrg7j"  # HTTP API behind wecare.digital/api
FUNCTION_NAME = "wecare-travel-share"
ROLE_NAME = "wecare-travel-share-scoped-role"
ROLE_ARN = f"arn:aws:iam::{ACCOUNT}:role/{ROLE_NAME}"
POLICY_NAME = "wecare-travel-share"
HANDLER = Path("amplify/functions/core/travel-share/handler.py")
ALIAS_NAME = "live"
ALLOWED_ORIGINS = ["https://wecare.digital"]
SENDER_FUNCTION = "wecare-whatsapp-business-api"
SENDER_ALIAS = "live"
RATE_TABLE = "stack-wecare-digital-RateLimitTable"
RECORD_TABLE = "wecare-travel-share-records"
RETENTION_DAYS = 365  # owner has not chosen one; TTL on the consent record. See the build doc.
TRUSTED_PROXY_PEERS = ["3.232.32.124/32", "3.218.26.144/32", "34.195.237.176/32"]  # as deploy_travel_flights.py
ROUTE_KEYS = ["GET /travel/share/status", "POST /travel/share"]
RATE_LIMIT = 2.0
BURST_LIMIT = 5
ALARM_TOPIC_ARN = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"
ALARM_NAME = "wecare-travel-share-lambda-errors"
DRY_RUN = "--dry-run" in sys.argv


def role_policy() -> dict:
    """Least privilege: the two tables it writes, the one sender alias it invokes, its own log group."""
    log_group = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{FUNCTION_NAME}"
    return {"Version": "2012-10-17", "Statement": [
        {"Effect": "Allow", "Action": "logs:CreateLogGroup", "Resource": log_group},
        {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"], "Resource": log_group + ":*"},
        {"Sid": "DailyCapCounters", "Effect": "Allow", "Action": "dynamodb:UpdateItem",
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{RATE_TABLE}"},
        {"Sid": "ShareRecords", "Effect": "Allow", "Action": ["dynamodb:PutItem", "dynamodb:UpdateItem", "dynamodb:DeleteItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{RECORD_TABLE}"},
        {"Sid": "InternalSender", "Effect": "Allow", "Action": "lambda:InvokeFunction",
         "Resource": f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{SENDER_FUNCTION}:{SENDER_ALIAS}"},
    ]}


def table_spec() -> dict:
    return {"TableName": RECORD_TABLE, "BillingMode": "PAY_PER_REQUEST",
            "AttributeDefinitions": [{"AttributeName": "id", "AttributeType": "S"}],
            "KeySchema": [{"AttributeName": "id", "KeyType": "HASH"}],
            "DeletionProtectionEnabled": True}  # encrypted at rest by default (AWS owned key)


def desired_env(existing: Optional[Dict[str, str]], enable: Optional[bool], template: str = "") -> Dict[str, str]:
    """Environment for the function. The flag and template survive a redeploy; --enable/--disable change the flag.

    Raises ValueError when asked to enable without a template. No value here is secret.
    """
    existing = existing or {}
    # Live by default: a first deploy is enabled, a re-run keeps whatever the live function has.
    flag = existing.get("TRAVEL_SHARE_ENABLED", "true") if enable is None else ("true" if enable else "false")
    name = template or existing.get("TRAVEL_SHARE_TEMPLATE", "")
    if enable is True and not name:
        raise ValueError("refusing --enable: set TRAVEL_SHARE_TEMPLATE to the Meta-approved template name first")
    return {
        "TRAVEL_SHARE_ENABLED": flag,
        "TRAVEL_SHARE_TEMPLATE": name,
        "TRAVEL_ALLOWED_ORIGINS": ",".join(ALLOWED_ORIGINS),
        "TRAVEL_TRUSTED_PROXY_CIDRS": ",".join(TRUSTED_PROXY_PEERS),
        "TRAVEL_DAILY_CAP_TABLE": RATE_TABLE,
        "TRAVEL_SHARE_TABLE": RECORD_TABLE,
        "TRAVEL_SHARE_SENDER_FUNCTION": f"{SENDER_FUNCTION}:{SENDER_ALIAS}",
        "TRAVEL_SHARE_RETENTION_DAYS": str(RETENTION_DAYS),
        "TRAVEL_SHARE_IP_DAILY_CAP": "3",
        "TRAVEL_SHARE_PHONE_DAILY_CAP": "2",
        "TRAVEL_SHARE_GLOBAL_DAILY_CAP": "300",
    }


def requested_enable(argv: list) -> Optional[bool]:
    if "--enable" in argv and "--disable" in argv:
        raise ValueError("choose one of --enable and --disable")
    return True if "--enable" in argv else False if "--disable" in argv else None


def package() -> bytes:
    if not HANDLER.exists():
        raise SystemExit(f"missing {HANDLER}")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(HANDLER, "handler.py")
    return buffer.getvalue()


# ---- AWS writes: only reached without --dry-run ------------------------------------------
def ensure_table(ddb) -> None:
    try:
        ddb.describe_table(TableName=RECORD_TABLE)
        print(f"[dynamodb] {RECORD_TABLE} exists")
    except ddb.exceptions.ResourceNotFoundException:
        ddb.create_table(**table_spec())
        ddb.get_waiter("table_exists").wait(TableName=RECORD_TABLE)
        print(f"[dynamodb] created {RECORD_TABLE}")
    # UpdateTimeToLive raises ValidationException when TTL is already on, so a re-run
    # (--enable, --disable, a code redeploy) must read it first.
    ttl = ddb.describe_time_to_live(TableName=RECORD_TABLE).get("TimeToLiveDescription", {})
    if ttl.get("TimeToLiveStatus") not in ("ENABLED", "ENABLING") or ttl.get("AttributeName") != "expiresAt":
        ddb.update_time_to_live(TableName=RECORD_TABLE,
                                TimeToLiveSpecification={"Enabled": True, "AttributeName": "expiresAt"})
    print("[dynamodb] rollback: leave the table (it holds consent records); to remove, disable deletion protection first")


def ensure_role(iam) -> None:
    trust = {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
    try:
        role = iam.get_role(RoleName=ROLE_NAME)["Role"]
    except iam.exceptions.NoSuchEntityException:
        role = iam.create_role(RoleName=ROLE_NAME, AssumeRolePolicyDocument=json.dumps(trust),
                               Description="Scoped travel-share runtime")["Role"]
    if role["AssumeRolePolicyDocument"] != trust:
        raise RuntimeError("Unexpected travel-share role trust; review instead of overwriting")
    if set(iam.list_role_policies(RoleName=ROLE_NAME)["PolicyNames"]) - {POLICY_NAME} \
            or iam.list_attached_role_policies(RoleName=ROLE_NAME)["AttachedPolicies"]:
        raise RuntimeError("Unexpected additional travel-share role policy; review")
    iam.put_role_policy(RoleName=ROLE_NAME, PolicyName=POLICY_NAME, PolicyDocument=json.dumps(role_policy()))
    print(f"[iam] ensured dedicated policy on {ROLE_NAME}")


def deploy_lambda(lam, zip_bytes: bytes, enable: Optional[bool]) -> None:
    template = os.environ.get("TRAVEL_SHARE_TEMPLATE", "").strip()
    try:
        current = lam.get_function_configuration(FunctionName=FUNCTION_NAME)
    except lam.exceptions.ResourceNotFoundException:
        current = None
    env = desired_env(((current or {}).get("Environment") or {}).get("Variables"), enable, template)
    common = dict(Role=ROLE_ARN, Handler="handler.handler", Runtime="python3.15", Timeout=29,
                  MemorySize=256, Environment={"Variables": env})
    if current is None:
        lam.create_function(FunctionName=FUNCTION_NAME, Code={"ZipFile": zip_bytes}, Publish=False,
                            Description="WECARE.DIGITAL share a flight search to WhatsApp", **common)
        lam.get_waiter("function_active_v2").wait(FunctionName=FUNCTION_NAME)
        print(f"[lambda] created {FUNCTION_NAME} (TRAVEL_SHARE_ENABLED={env['TRAVEL_SHARE_ENABLED']})")
        return
    waiter = lam.get_waiter("function_updated_v2")
    lam.update_function_code(FunctionName=FUNCTION_NAME, ZipFile=zip_bytes, Publish=False)
    waiter.wait(FunctionName=FUNCTION_NAME)
    lam.update_function_configuration(FunctionName=FUNCTION_NAME, **common)
    waiter.wait(FunctionName=FUNCTION_NAME)
    print(f"[lambda] updated {FUNCTION_NAME} (TRAVEL_SHARE_ENABLED={env['TRAVEL_SHARE_ENABLED']})")


def ensure_alias(lam) -> str:
    sha = lam.get_function_configuration(FunctionName=FUNCTION_NAME)["CodeSha256"]
    arn = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION_NAME}:{ALIAS_NAME}"
    current = None
    try:
        current = lam.get_alias(FunctionName=FUNCTION_NAME, Name=ALIAS_NAME)["FunctionVersion"]
        served = lam.get_function_configuration(FunctionName=FUNCTION_NAME, Qualifier=current)
        latest = lam.get_function_configuration(FunctionName=FUNCTION_NAME)
        same = all(served.get(k) == latest.get(k) for k in ("Runtime", "Timeout", "MemorySize", "Handler")) \
            and (served.get("Environment") or {}).get("Variables") == (latest.get("Environment") or {}).get("Variables")
        if served["CodeSha256"] == sha and served["Role"] == ROLE_ARN and same:
            print(f"[lambda] alias {ALIAS_NAME} already serves version {current}")
            return arn
    except lam.exceptions.ResourceNotFoundException:
        pass
    version = lam.publish_version(FunctionName=FUNCTION_NAME, CodeSha256=sha)["Version"]
    if current is None:
        lam.create_alias(FunctionName=FUNCTION_NAME, Name=ALIAS_NAME, FunctionVersion=version)
        print(f"[lambda] created alias {ALIAS_NAME} -> version {version}")
    else:
        lam.update_alias(FunctionName=FUNCTION_NAME, Name=ALIAS_NAME, FunctionVersion=version)
        print(f"[lambda] alias {ALIAS_NAME}: {current} -> {version}")
        print(f"[lambda] rollback: aws lambda update-alias --function-name {FUNCTION_NAME} "
              f"--name {ALIAS_NAME} --function-version {current}")
    return arn


def ensure_api_routes(api, lam, function_arn: str) -> None:
    integration_id, current_uri = None, ""
    for item in api.get_integrations(ApiId=API_ID, MaxResults="500").get("Items", []):
        if FUNCTION_NAME in (item.get("IntegrationUri") or ""):
            integration_id, current_uri = item["IntegrationId"], item["IntegrationUri"]
            break
    if not integration_id:
        integration_id = api.create_integration(
            ApiId=API_ID, IntegrationType="AWS_PROXY", IntegrationUri=function_arn,
            IntegrationMethod="POST", PayloadFormatVersion="2.0", TimeoutInMillis=29000)["IntegrationId"]
        print(f"[api] created integration {integration_id}")
    elif current_uri != function_arn:
        api.update_integration(ApiId=API_ID, IntegrationId=integration_id, IntegrationUri=function_arn)
        print(f"[api] repointed integration {integration_id}")
    target = f"integrations/{integration_id}"
    existing = {r["RouteKey"] for r in api.get_routes(ApiId=API_ID, MaxResults="1000").get("Items", [])}
    for route_key in ROUTE_KEYS:
        if route_key not in existing:
            # AuthorizationType NONE is deliberate: access is the Cognito access token the handler
            # verifies, plus origin, caps and the flag. Record it in the API authorization register.
            api.create_route(ApiId=API_ID, RouteKey=route_key, Target=target, AuthorizationType="NONE")
            print(f"[api] created route: {route_key}")
    stage = api.get_stage(ApiId=API_ID, StageName="prod")
    settings = dict(stage.get("RouteSettings") or {})
    desired = dict(settings)
    for route_key in ROUTE_KEYS:
        desired[route_key] = {**(settings.get(route_key) or {}), "ThrottlingBurstLimit": BURST_LIMIT,
                              "ThrottlingRateLimit": RATE_LIMIT, "DetailedMetricsEnabled": True}
    if desired != settings:
        api.update_stage(ApiId=API_ID, StageName="prod", RouteSettings=desired)
        print(f"[api] throttled share routes to {RATE_LIMIT:g} rps / burst {BURST_LIMIT} (DefaultRouteSettings untouched)")
    source_arn = f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/travel/share*"
    for qualifier, sid in ((f"{FUNCTION_NAME}:{ALIAS_NAME}", "apigw-travel-share-live"), (FUNCTION_NAME, "apigw-travel-share")):
        try:
            lam.add_permission(FunctionName=qualifier, StatementId=sid, Action="lambda:InvokeFunction",
                               Principal="apigateway.amazonaws.com", SourceArn=source_arn)
            print(f"[lambda] granted API Gateway invoke on {qualifier}")
        except lam.exceptions.ResourceConflictException:
            pass
    print("[api] rollback: aws apigatewayv2 delete-route --api-id " + API_ID + " --route-id <id of each share route>")


def ensure_alarm(cw) -> None:
    cw.put_metric_alarm(
        AlarmName=ALARM_NAME, AlarmDescription="Travel share: Lambda errors above 5 in 5 minutes",
        Namespace="AWS/Lambda", MetricName="Errors", Dimensions=[{"Name": "FunctionName", "Value": FUNCTION_NAME}],
        Statistic="Sum", Period=300, EvaluationPeriods=1, Threshold=5.0, ComparisonOperator="GreaterThanThreshold",
        ActionsEnabled=True, AlarmActions=[ALARM_TOPIC_ARN], OKActions=[ALARM_TOPIC_ARN], TreatMissingData="notBreaching")
    print(f"[cloudwatch] ensured alarm {ALARM_NAME}; rollback: aws cloudwatch delete-alarms --alarm-names {ALARM_NAME}")


def print_plan(enable: Optional[bool]) -> None:
    template = os.environ.get("TRAVEL_SHARE_TEMPLATE", "").strip()
    env = desired_env(None, enable, template)
    print("=== dry run: no AWS call is made ===")
    print(f"table:\n{json.dumps(table_spec(), indent=2)}\n(TTL attribute expiresAt, {RETENTION_DAYS} days)")
    print(f"role {ROLE_NAME} policy {POLICY_NAME}:\n{json.dumps(role_policy(), indent=2)}")
    print(f"lambda {FUNCTION_NAME} env variable names: {sorted(env)}; TRAVEL_SHARE_ENABLED={env['TRAVEL_SHARE_ENABLED']}")
    print(f"routes {ROUTE_KEYS}, throttle {RATE_LIMIT:g} rps / burst {BURST_LIMIT}, alias {ALIAS_NAME}, alarm {ALARM_NAME}")


def main() -> None:
    try:
        run()
    except ValueError as exc:
        raise SystemExit(str(exc))


def run() -> None:
    enable = requested_enable(sys.argv)
    if DRY_RUN:
        print_plan(enable)
        return
    import boto3  # imported late so --dry-run needs no AWS SDK or credentials

    print("=== deploy WECARE travel-share ===")
    ensure_table(boto3.client("dynamodb", region_name=REGION))
    ensure_role(boto3.client("iam", region_name=REGION))
    time.sleep(8)  # IAM role propagation
    lam = boto3.client("lambda", region_name=REGION)
    deploy_lambda(lam, package(), enable)
    ensure_api_routes(boto3.client("apigatewayv2", region_name=REGION), lam, ensure_alias(lam))
    ensure_alarm(boto3.client("cloudwatch", region_name=REGION))
    print("=== done ===\nEndpoints: https://wecare.digital/api/travel/share/status , POST /travel/share")


if __name__ == "__main__":
    main()
