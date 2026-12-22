#!/usr/bin/env python3
"""Plan or deploy the WECARE.DIGITAL flight price alerts (PR13). Everything is OFF unless asked.

Default and --dry-run: print the plan (functions, roles, policies, routes, table, schedule) and make
NO AWS call, not even a read. Nothing is written without --apply. Within --apply, extra resources
need their own flag:

  --create-table      create the DynamoDB table and turn on its TTL (attribute expiresAt)
  --create-secret     create the HMAC pepper secret with a random value; the value is never printed
  --enable-flag       set TRAVEL_ALERTS_ENABLED=true on the Lambdas (default: false)
  --enable-schedule   enable the daily EventBridge rule (default: created DISABLED)
  --rollback          flag off, rule disabled, routes removed. The table, secret, roles and
                      functions stay (so consent records survive); deleting them is manual.

Idempotent. Reads no secret value. The roles are new and scoped per function; the shared Lambda
role and the travel-flights role are never touched. See docs/design/travel-price-alerts.md.
"""
from __future__ import annotations

import argparse
import io
import json
import secrets
import sys
import time
import zipfile
from pathlib import Path
from typing import Any, Dict, List, Optional

import boto3

REGION = "us-east-1"
ACCOUNT = "775261844268"
API_ID = "zllr9lrg7j"  # HTTP API behind wecare.digital/api
TABLE_NAME = "stack-wecare-digital-TravelAlerts"
RATE_TABLE = "stack-wecare-digital-RateLimitTable"
PEPPER_SM_NAME = "wecare/travel-alerts-pepper"  # Secrets Manager name of the HMAC pepper (name only, never its value)
AMADEUS_SECRET_ID = "wecare/amadeus-travel-builder"
SES_SENDER = "one@wecare.digital"
SES_CONFIGURATION_SET = "wecare-digital"
RULE_NAME = "wecare-travel-alerts-daily"
RULE_SCHEDULE = "cron(30 3 * * ? *)"  # 03:30 UTC = 09:00 IST, once a day
TRUSTED_PROXY_PEERS = ["3.232.32.124/32", "3.218.26.144/32", "34.195.237.176/32"]  # as deploy_travel_flights.py
ROUTE_RATE, ROUTE_BURST = 2.0, 5
BASE = Path("amplify/functions/core")

FUNCTIONS: Dict[str, Dict[str, Any]] = {
    "subscribe": {"dir": "travel-alerts-subscribe", "timeout": 10, "memory": 128,
                  "routes": ["GET /travel/alerts/status", "POST /travel/alerts"],
                  "ddb": ["dynamodb:PutItem", "dynamodb:DeleteItem", "dynamodb:Query"],
                  "rate": ["dynamodb:UpdateItem"], "secrets": [PEPPER_SM_NAME], "ses": True},
    "confirm": {"dir": "travel-alerts-confirm", "timeout": 10, "memory": 128,
                "routes": ["GET /travel/alerts/confirm", "POST /travel/alerts/confirm"],
                "ddb": ["dynamodb:GetItem", "dynamodb:UpdateItem"], "rate": [], "secrets": [], "ses": False},
    "unsubscribe": {"dir": "travel-alerts-unsubscribe", "timeout": 10, "memory": 128,
                    "routes": ["GET /travel/alerts/unsubscribe", "POST /travel/alerts/unsubscribe"],
                    "ddb": ["dynamodb:UpdateItem"], "rate": [], "secrets": [PEPPER_SM_NAME], "ses": False},
    "run": {"dir": "travel-alerts-run", "timeout": 900, "memory": 256, "routes": [],
            "ddb": ["dynamodb:Scan", "dynamodb:UpdateItem"], "rate": ["dynamodb:GetItem", "dynamodb:UpdateItem"],
            "secrets": [PEPPER_SM_NAME, AMADEUS_SECRET_ID], "ses": True},
}


def function_name(key: str) -> str:
    return f"wecare-travel-alerts-{key}"


def role_name(key: str) -> str:
    return f"wecare-travel-alerts-{key}-scoped-role"


def role_arn(key: str) -> str:
    return f"arn:aws:iam::{ACCOUNT}:role/{role_name(key)}"


def table_arn(name: str) -> str:
    return f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/{name}"


def route_keys() -> List[str]:
    return [r for spec in FUNCTIONS.values() for r in spec["routes"]]


def role_policy(key: str, kms_key_arns: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
    """Least-privilege inline policy for one function. No wildcard action, no `*` resource."""
    spec, fn = FUNCTIONS[key], function_name(key)
    statements: List[Dict[str, Any]] = [
        {"Sid": "LogsCreateGroup", "Effect": "Allow", "Action": "logs:CreateLogGroup",
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{fn}"},
        {"Sid": "LogsWrite", "Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{fn}:*"},
        {"Sid": "AlertsTable", "Effect": "Allow", "Action": spec["ddb"], "Resource": table_arn(TABLE_NAME)}]
    if spec["rate"]:
        statements.append({"Sid": "RateCounters", "Effect": "Allow", "Action": spec["rate"],
                           "Resource": table_arn(RATE_TABLE)})
    for name in spec["secrets"]:
        statements.append({"Sid": "Secret" + "".join(c for c in name.title() if c.isalnum()), "Effect": "Allow",
                           "Action": "secretsmanager:GetSecretValue",
                           "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:{name}-??????"})
        if kms_key_arns and name in kms_key_arns:
            statements.append({"Sid": "Kms" + "".join(c for c in name.title() if c.isalnum()), "Effect": "Allow",
                               "Action": "kms:Decrypt", "Resource": kms_key_arns[name],
                               "Condition": {"StringEquals": {"kms:ViaService": f"secretsmanager.{REGION}.amazonaws.com"}}})
    if spec["ses"]:
        statements.append({"Sid": "SendFromOneAddress", "Effect": "Allow", "Action": "ses:SendEmail",
                           "Resource": [f"arn:aws:ses:{REGION}:{ACCOUNT}:identity/wecare.digital",
                                        f"arn:aws:ses:{REGION}:{ACCOUNT}:identity/{SES_SENDER}",
                                        f"arn:aws:ses:{REGION}:{ACCOUNT}:configuration-set/{SES_CONFIGURATION_SET}"],
                           "Condition": {"StringEquals": {"ses:FromAddress": SES_SENDER}}})
    return {"Version": "2012-10-17", "Statement": statements}


def environment(key: str, enable_flag: bool) -> Dict[str, str]:
    env = {"TRAVEL_ALERTS_ENABLED": "true" if enable_flag else "false", "TRAVEL_ALERTS_TABLE": TABLE_NAME,
           "TRAVEL_ALLOWED_ORIGINS": "https://wecare.digital"}
    if key != "confirm":
        env["TRAVEL_ALERTS_PEPPER_SECRET"] = PEPPER_SM_NAME
    if key in ("subscribe", "run"):
        env.update({"TRAVEL_DAILY_CAP_TABLE": RATE_TABLE, "SES_CONFIGURATION_SET": SES_CONFIGURATION_SET,
                    "TRAVEL_ALERTS_SENDER": SES_SENDER})
    if key == "subscribe":
        env.update({"TRAVEL_TRUSTED_PROXY_CIDRS": ",".join(TRUSTED_PROXY_PEERS),
                    "TRAVEL_ALERTS_IP_PER_MINUTE": "3", "TRAVEL_ALERTS_IP_DAILY_CAP": "10",
                    "TRAVEL_ALERTS_EMAIL_DAILY_CAP": "3", "TRAVEL_ALERTS_GLOBAL_DAILY_CAP": "200"})
    if key == "run":
        env.update({"AMADEUS_SECRET": AMADEUS_SECRET_ID, "AMADEUS_GATEWAY_URL": "https://api.amadeus.com",
                    "TRAVEL_DAILY_GLOBAL_CAP": "3000", "TRAVEL_ALERTS_DAILY_CAP": "50"})
    return env


def trust_policy() -> Dict[str, Any]:
    return {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}


def table_spec() -> Dict[str, Any]:
    return {"TableName": TABLE_NAME, "BillingMode": "PAY_PER_REQUEST",
            "AttributeDefinitions": [{"AttributeName": "emailKey", "AttributeType": "S"},
                                     {"AttributeName": "alertId", "AttributeType": "S"}],
            "KeySchema": [{"AttributeName": "emailKey", "KeyType": "HASH"},
                          {"AttributeName": "alertId", "KeyType": "RANGE"}],
            "SSESpecification": {"Enabled": True}}


def package(key: str) -> bytes:
    path = BASE / FUNCTIONS[key]["dir"] / "handler.py"
    if not path.exists():
        raise SystemExit(f"missing {path}")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(path, "handler.py")
    return buffer.getvalue()


def plan(args: argparse.Namespace) -> None:
    print("=== plan: WECARE travel price alerts (no AWS call made) ===")
    print(f"flag on Lambdas: TRAVEL_ALERTS_ENABLED={'true' if args.enable_flag else 'false'}")
    print(f"table: {'CREATE ' if args.create_table else 'expected to exist: '}{json.dumps(table_spec())}")
    print("table TTL attribute: expiresAt" + (" (enabled with the table)" if args.create_table else ""))
    print(f"pepper secret {PEPPER_SM_NAME}: {'CREATE with a random value (never printed)' if args.create_secret else 'expected to exist'}")
    for key in FUNCTIONS:
        print(f"\n[{key}] function {function_name(key)}, role {role_name(key)}, routes {FUNCTIONS[key]['routes'] or 'none (scheduled)'}")
        print(json.dumps(role_policy(key), indent=2))
    print(f"\nrule {RULE_NAME} {RULE_SCHEDULE}: {'ENABLED' if args.enable_schedule else 'DISABLED'} -> {function_name('run')}")
    print(f"route throttle: {ROUTE_RATE:g} rps / burst {ROUTE_BURST} on the alert routes only")
    print("\nrollback: python3 scripts/deploy_travel_alerts.py --rollback --apply")


# ---- apply (every function below makes AWS calls; only reached with --apply) ----
def ensure_table(create: bool) -> None:
    ddb = boto3.client("dynamodb", region_name=REGION)
    try:
        ddb.describe_table(TableName=TABLE_NAME)
        print(f"[ddb] table exists: {TABLE_NAME}")
    except ddb.exceptions.ResourceNotFoundException:
        if not create:
            raise SystemExit(f"table {TABLE_NAME} does not exist; rerun with --create-table")
        ddb.create_table(**table_spec())
        ddb.get_waiter("table_exists").wait(TableName=TABLE_NAME)
        ddb.update_time_to_live(TableName=TABLE_NAME,
                                TimeToLiveSpecification={"Enabled": True, "AttributeName": "expiresAt"})
        print(f"[ddb] created {TABLE_NAME} with TTL on expiresAt")


def ensure_pepper(create: bool) -> None:
    sm = boto3.client("secretsmanager", region_name=REGION)
    try:
        sm.describe_secret(SecretId=PEPPER_SM_NAME)
        print(f"[secret] exists: {PEPPER_SM_NAME}")
    except sm.exceptions.ResourceNotFoundException:
        if not create:
            raise SystemExit(f"secret {PEPPER_SM_NAME} does not exist; rerun with --create-secret")
        sm.create_secret(Name=PEPPER_SM_NAME, SecretString=secrets.token_urlsafe(48),
                         Description="HMAC key for travel alert email keys and unsubscribe tokens")
        print(f"[secret] created {PEPPER_SM_NAME} (value not shown)")


def kms_keys() -> Dict[str, str]:
    """Customer-managed key per secret, if any (the AWS-managed key needs no statement)."""
    sm, kms, out = boto3.client("secretsmanager", region_name=REGION), boto3.client("kms", region_name=REGION), {}
    for name in (PEPPER_SM_NAME, AMADEUS_SECRET_ID):
        key_id = sm.describe_secret(SecretId=name).get("KmsKeyId")
        if key_id:
            meta = kms.describe_key(KeyId=key_id)["KeyMetadata"]
            if meta["KeyManager"] == "CUSTOMER":
                out[name] = meta["Arn"]
    return out


def ensure_role(key: str, keys: Dict[str, str]) -> None:
    iam = boto3.client("iam", region_name=REGION)
    try:
        role = iam.get_role(RoleName=role_name(key))["Role"]
    except iam.exceptions.NoSuchEntityException:
        role = iam.create_role(RoleName=role_name(key), AssumeRolePolicyDocument=json.dumps(trust_policy()),
                               Description=f"Scoped travel-alerts {key} runtime")["Role"]
    if role["AssumeRolePolicyDocument"] != trust_policy():
        raise RuntimeError(f"Unexpected trust on {role_name(key)}; review instead of overwriting")
    extra = set(iam.list_role_policies(RoleName=role_name(key))["PolicyNames"]) - {function_name(key)}
    if extra or iam.list_attached_role_policies(RoleName=role_name(key))["AttachedPolicies"]:
        raise RuntimeError(f"Unexpected additional policy on {role_name(key)}; review")
    iam.put_role_policy(RoleName=role_name(key), PolicyName=function_name(key),
                        PolicyDocument=json.dumps(role_policy(key, keys)))
    print(f"[iam] ensured {role_name(key)}")


def deploy_function(key: str, enable_flag: bool) -> str:
    lam, fn = boto3.client("lambda", region_name=REGION), function_name(key)
    spec = FUNCTIONS[key]
    common = dict(Role=role_arn(key), Handler="handler.handler", Runtime="python3.15", Timeout=spec["timeout"],
                  MemorySize=spec["memory"], Environment={"Variables": environment(key, enable_flag)})
    try:
        lam.get_function(FunctionName=fn)
    except lam.exceptions.ResourceNotFoundException:
        lam.create_function(FunctionName=fn, Code={"ZipFile": package(key)}, Publish=False,
                            Description=f"WECARE.DIGITAL flight price alerts: {key}", **common)
        lam.get_waiter("function_active_v2").wait(FunctionName=fn)
        print(f"[lambda] created {fn}")
    else:
        waiter = lam.get_waiter("function_updated_v2")
        lam.update_function_code(FunctionName=fn, ZipFile=package(key), Publish=False)
        waiter.wait(FunctionName=fn)
        lam.update_function_configuration(FunctionName=fn, **common)
        waiter.wait(FunctionName=fn)
        print(f"[lambda] updated {fn}")
    move_live_alias(lam, fn)
    return f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{fn}"


ALIAS_NAME = "live"


def move_live_alias(lam, fn: str) -> None:
    """If a `live` alias exists, publish the code just deployed and point the alias at it.

    API routes may target `<fn>:live`; updating only $LATEST would leave them on old code.
    A new version is cut only when the code or configuration differs from what the alias serves.
    """
    try:
        current = lam.get_alias(FunctionName=fn, Name=ALIAS_NAME)["FunctionVersion"]
    except lam.exceptions.ResourceNotFoundException:
        return
    latest = lam.get_function_configuration(FunctionName=fn)
    served = lam.get_function_configuration(FunctionName=fn, Qualifier=current)
    same = (served["CodeSha256"] == latest["CodeSha256"]
            and (served.get("Environment") or {}) == (latest.get("Environment") or {})
            and served["Role"] == latest["Role"])
    if same:
        print(f"[lambda] {fn}:{ALIAS_NAME} already serves version {current}")
        return
    version = lam.publish_version(FunctionName=fn, CodeSha256=latest["CodeSha256"])["Version"]
    lam.update_alias(FunctionName=fn, Name=ALIAS_NAME, FunctionVersion=version)
    print(f"[lambda] {fn}:{ALIAS_NAME} {current} -> {version}; rollback: aws lambda update-alias "
          f"--function-name {fn} --name {ALIAS_NAME} --function-version {current} --region {REGION}")


def ensure_routes(key: str, arn: str) -> None:
    api, lam = boto3.client("apigatewayv2", region_name=REGION), boto3.client("lambda", region_name=REGION)
    integration = None
    for item in api.get_integrations(ApiId=API_ID, MaxResults="500").get("Items", []):
        if (item.get("IntegrationUri") or "") == arn:
            integration = item["IntegrationId"]
    if integration is None:
        integration = api.create_integration(ApiId=API_ID, IntegrationType="AWS_PROXY", IntegrationUri=arn,
                                             IntegrationMethod="POST", PayloadFormatVersion="2.0",
                                             TimeoutInMillis=10000)["IntegrationId"]
    existing = {r["RouteKey"] for r in api.get_routes(ApiId=API_ID, MaxResults="1000").get("Items", [])}
    for route in FUNCTIONS[key]["routes"]:
        if route not in existing:
            api.create_route(ApiId=API_ID, RouteKey=route, Target=f"integrations/{integration}", AuthorizationType="NONE")
            print(f"[api] created route {route}")
    stage = api.get_stage(ApiId=API_ID, StageName="prod")
    settings = dict(stage.get("RouteSettings") or {})
    desired = dict(settings)
    for route in FUNCTIONS[key]["routes"]:
        desired[route] = {**(settings.get(route) or {}), "ThrottlingBurstLimit": ROUTE_BURST,
                          "ThrottlingRateLimit": ROUTE_RATE, "DetailedMetricsEnabled": True}
    if desired != settings:
        api.update_stage(ApiId=API_ID, StageName="prod", RouteSettings=desired)
    try:
        lam.add_permission(FunctionName=function_name(key), StatementId=f"apigw-travel-alerts-{key}",
                           Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com",
                           SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/travel/alerts*")
    except lam.exceptions.ResourceConflictException:
        pass


def ensure_schedule(arn: str, enable: bool) -> None:
    events, lam = boto3.client("events", region_name=REGION), boto3.client("lambda", region_name=REGION)
    rule = events.put_rule(Name=RULE_NAME, ScheduleExpression=RULE_SCHEDULE, State="ENABLED" if enable else "DISABLED",
                           Description="Daily flight price alert check (one run per day)")
    events.put_targets(Rule=RULE_NAME, Targets=[{"Id": "run", "Arn": arn}])
    try:
        lam.add_permission(FunctionName=function_name("run"), StatementId="events-travel-alerts-daily",
                           Action="lambda:InvokeFunction", Principal="events.amazonaws.com", SourceArn=rule["RuleArn"])
    except lam.exceptions.ResourceConflictException:
        pass
    print(f"[events] rule {RULE_NAME} {'ENABLED' if enable else 'DISABLED'}")


def rollback() -> None:
    lam, events = boto3.client("lambda", region_name=REGION), boto3.client("events", region_name=REGION)
    api = boto3.client("apigatewayv2", region_name=REGION)
    try:
        events.disable_rule(Name=RULE_NAME)
        print(f"[events] disabled {RULE_NAME}")
    except events.exceptions.ResourceNotFoundException:
        pass
    for key in FUNCTIONS:
        try:
            cfg = lam.get_function_configuration(FunctionName=function_name(key))
        except lam.exceptions.ResourceNotFoundException:
            continue
        env = dict((cfg.get("Environment") or {}).get("Variables") or {})
        env["TRAVEL_ALERTS_ENABLED"] = "false"
        if (cfg.get("Environment") or {}).get("Variables", {}).get("TRAVEL_ALERTS_ENABLED") != "false":
            lam.update_function_configuration(FunctionName=function_name(key), Environment={"Variables": env},
                                              RevisionId=cfg["RevisionId"])
            lam.get_waiter("function_updated").wait(FunctionName=function_name(key))
        move_live_alias(lam, function_name(key))
        print(f"[lambda] flag off on {function_name(key)}")
    wanted = set(route_keys()) - set(FUNCTIONS['unsubscribe']['routes'])
    for route in api.get_routes(ApiId=API_ID, MaxResults="1000").get("Items", []):
        if route["RouteKey"] in wanted:
            api.delete_route(ApiId=API_ID, RouteId=route["RouteId"])
            print(f"[api] deleted route {route['RouteKey']}")
    print(f"Retired new alerts and sending; kept the existing unsubscribe route and historical {TABLE_NAME} for consent withdrawal.")


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for flag in ("--dry-run", "--apply", "--create-table", "--create-secret", "--enable-flag", "--enable-schedule",
                 "--rollback"):
        parser.add_argument(flag, action="store_true")
    args = parser.parse_args(argv)
    if args.enable_flag or args.enable_schedule or args.create_table or args.create_secret:
        parser.error("Flight price alerts are retired; reactivation is not supported.")
    if args.apply and args.dry_run:
        parser.error("--apply and --dry-run are exclusive")
    if not args.apply:
        plan(args)
        return 0
    rollback()
    print("=== retirement complete ===")
    return 0


if __name__ == "__main__":
    sys.exit(main())
