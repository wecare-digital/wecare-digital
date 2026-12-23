#!/usr/bin/env python3
"""Deploy the WECARE.DIGITAL travel-activities Lambda and its API routes.

Idempotent direct-AWS deployment, modelled on scripts/deploy_site_language.py.
Reads the Amadeus key from the existing secret wecare/amadeus-travel-builder at
runtime; this script never reads the secret value.

Pass --dry-run to print what would change without calling any write API.
"""

from __future__ import annotations

import io
import json
import sys
import time
import zipfile
from pathlib import Path

import boto3

REGION = "us-east-1"
ACCOUNT = "775261844268"
API_ID = "zllr9lrg7j"  # HTTP API behind wecare.digital/api
FUNCTION_NAME = "wecare-travel-activities"
ROLE_NAME = "wecare-travel-activities-scoped-role"
ROLE_ARN = f"arn:aws:iam::{ACCOUNT}:role/{ROLE_NAME}"
SECRET_NAME = "wecare/amadeus-travel-builder"
HANDLER = Path("amplify/functions/core/travel-activities/handler.py")
ALIAS_NAME = "live"
ALLOWED_ORIGINS = ["https://wecare.digital"]
RATE_LIMIT = 5.0
BURST_LIMIT = 10
# OPTIONS /travel/{proxy+} already exists from the flights deploy; the page and /api share one
# origin, so no preflight is needed and this script does not touch that route.
ROUTE_KEYS = [
    "GET /travel/cities",
    "GET /travel/activities",
    "POST /travel/activities/recommend",
    "POST /travel/activities/search",
    "POST /travel/activities/request",
    "GET /travel/activities/{productId}",
]

DRY_RUN = "--dry-run" in sys.argv


def role_policy(secret_arn: str, key_arn: str | None) -> dict:
    if not secret_arn.startswith(f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:{SECRET_NAME}-") or "*" in secret_arn:
        raise ValueError("Unexpected Amadeus secret ARN")
    statements = [
        {"Effect": "Allow", "Action": "secretsmanager:GetSecretValue", "Resource": secret_arn},
        {"Effect": "Allow", "Action": "logs:CreateLogGroup",
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{FUNCTION_NAME}"},
        {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{FUNCTION_NAME}:*"},
        # Customer-owned activity searches and requests share the flight ledger table; no new index.
        {"Sid": "TravelRecords", "Effect": "Allow", "Action": ["dynamodb:PutItem", "dynamodb:GetItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-TravelCommerce"},
        {"Sid": "DailyCapCounters", "Effect": "Allow", "Action": "dynamodb:UpdateItem",
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-RateLimitTable"},
    ]
    if key_arn:  # absent when the secret uses the AWS-managed aws/secretsmanager key
        if not key_arn.startswith(f"arn:aws:kms:{REGION}:{ACCOUNT}:key/") or "*" in key_arn:
            raise ValueError("Unexpected KMS key ARN")
        statements.append({"Effect": "Allow", "Action": "kms:Decrypt", "Resource": key_arn,
                           "Condition": {"StringEquals": {
                               "kms:ViaService": f"secretsmanager.{REGION}.amazonaws.com",
                               "kms:EncryptionContext:SecretARN": secret_arn}}})
    return {"Version": "2012-10-17", "Statement": statements}


def ensure_role_policy() -> None:
    iam = boto3.client("iam", region_name=REGION)
    secret = boto3.client("secretsmanager", region_name=REGION).describe_secret(SecretId=SECRET_NAME)
    key_arn = None
    if secret.get("KmsKeyId"):
        key = boto3.client("kms", region_name=REGION).describe_key(KeyId=secret["KmsKeyId"])["KeyMetadata"]
        if key["KeyState"] != "Enabled":
            raise RuntimeError("Amadeus secret key is not enabled")
        if key["KeyManager"] == "CUSTOMER":
            key_arn = key["Arn"]
    policy = role_policy(secret["ARN"], key_arn)
    trust = {"Version": "2012-10-17", "Statement": [{
        "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]}
    if DRY_RUN:
        print(f"[dry-run] would ensure role {ROLE_NAME} with policy:\n{json.dumps(policy, indent=2)}")
        return
    try:
        role = iam.get_role(RoleName=ROLE_NAME)["Role"]
    except iam.exceptions.NoSuchEntityException:
        role = iam.create_role(RoleName=ROLE_NAME, AssumeRolePolicyDocument=json.dumps(trust),
                               Description="Scoped travel-activities runtime")["Role"]
    if role["AssumeRolePolicyDocument"] != trust:
        raise RuntimeError("Unexpected travel-activities role trust; review instead of overwriting")
    inline = iam.list_role_policies(RoleName=ROLE_NAME)
    managed = iam.list_attached_role_policies(RoleName=ROLE_NAME)
    if set(inline["PolicyNames"]) - {"wecare-travel-activities"} or managed["AttachedPolicies"]:
        raise RuntimeError("Unexpected additional travel-activities role policy; review")
    iam.put_role_policy(RoleName=ROLE_NAME, PolicyName="wecare-travel-activities", PolicyDocument=json.dumps(policy))
    print(f"[iam] ensured dedicated policy on {ROLE_NAME}")


def package() -> bytes:
    if not HANDLER.exists():
        raise SystemExit(f"missing {HANDLER}")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(HANDLER, "handler.py")
        # The shared customer-pool verifier and ledger, as packaged for travel-flights.
        for name in ("customer_auth.py", "customer_session_config.py", "ecommerce/travel_records.py", "ecommerce/reference_ids.py"):
            archive.write(f"amplify/functions/shared/lambda_utils/{name}", f"lambda_utils/{name}")
    return buffer.getvalue()


def deploy_lambda(zip_bytes: bytes) -> None:
    lam = boto3.client("lambda", region_name=REGION)
    env = {
        "AMADEUS_SECRET": SECRET_NAME,
        "AMADEUS_GATEWAY_URL": "https://api.amadeus.com",
        "TRAVEL_ALLOWED_ORIGINS": ",".join(ALLOWED_ORIGINS),
        "TRAVEL_DAILY_CAP_ENFORCE": "true",
        "TRAVEL_DAILY_IP_CAP": "100",
        "TRAVEL_DAILY_GLOBAL_CAP": "2000",
    }
    common = dict(Role=ROLE_ARN, Handler="handler.handler", Runtime="python3.15", Timeout=29,
                  MemorySize=256, Environment={"Variables": env})
    try:
        lam.get_function(FunctionName=FUNCTION_NAME)
    except lam.exceptions.ResourceNotFoundException:
        lam.create_function(FunctionName=FUNCTION_NAME, Code={"ZipFile": zip_bytes}, Publish=False,
                            Description="WECARE.DIGITAL public activities search (Amadeus Travel Builder)", **common)
        lam.get_waiter("function_active_v2").wait(FunctionName=FUNCTION_NAME)
        print(f"[lambda] created {FUNCTION_NAME}")
        return
    waiter = lam.get_waiter("function_updated_v2")
    lam.update_function_code(FunctionName=FUNCTION_NAME, ZipFile=zip_bytes, Publish=False)
    waiter.wait(FunctionName=FUNCTION_NAME)
    lam.update_function_configuration(FunctionName=FUNCTION_NAME, **common)
    waiter.wait(FunctionName=FUNCTION_NAME)
    print(f"[lambda] updated {FUNCTION_NAME}")


def ensure_alias() -> str:
    lam = boto3.client("lambda", region_name=REGION)
    sha = lam.get_function_configuration(FunctionName=FUNCTION_NAME)["CodeSha256"]
    arn = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION_NAME}:{ALIAS_NAME}"
    current = None
    try:
        current = lam.get_alias(FunctionName=FUNCTION_NAME, Name=ALIAS_NAME)["FunctionVersion"]
        served = lam.get_function_configuration(FunctionName=FUNCTION_NAME, Qualifier=current)
        latest = lam.get_function_configuration(FunctionName=FUNCTION_NAME)
        same_config = all(
            served.get(k) == latest.get(k)
            for k in ("Runtime", "Timeout", "MemorySize", "Handler")
        ) and (served.get("Environment") or {}).get("Variables") == (latest.get("Environment") or {}).get("Variables")
        if served["CodeSha256"] == sha and served["Role"] == ROLE_ARN and same_config:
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


def ensure_api_routes(function_arn: str) -> None:
    api = boto3.client("apigatewayv2", region_name=REGION)
    lam = boto3.client("lambda", region_name=REGION)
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
            api.create_route(ApiId=API_ID, RouteKey=route_key, Target=target, AuthorizationType="NONE")
            print(f"[api] created route: {route_key}")
    # Per-route throttle only: the stage default carries all production traffic.
    stage = api.get_stage(ApiId=API_ID, StageName="prod")
    settings = dict(stage.get("RouteSettings") or {})
    desired = dict(settings)
    for route_key in ROUTE_KEYS:
        desired[route_key] = {**(settings.get(route_key) or {}),
                              "ThrottlingBurstLimit": BURST_LIMIT, "ThrottlingRateLimit": RATE_LIMIT,
                              "DetailedMetricsEnabled": True}
    if desired != settings:
        api.update_stage(ApiId=API_ID, StageName="prod", RouteSettings=desired)
        print(f"[api] throttled activities routes to {RATE_LIMIT:g} rps / burst {BURST_LIMIT}, detailed metrics on")
    source_arn = f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/travel/*"
    for qualifier, sid in ((f"{FUNCTION_NAME}:{ALIAS_NAME}", "apigw-travel-activities-live"), (FUNCTION_NAME, "apigw-travel-activities")):
        try:
            lam.add_permission(FunctionName=qualifier, StatementId=sid, Action="lambda:InvokeFunction",
                               Principal="apigateway.amazonaws.com", SourceArn=source_arn)
            print(f"[lambda] granted API Gateway invoke on {qualifier}")
        except lam.exceptions.ResourceConflictException:
            pass


def main() -> None:
    print("=== deploy WECARE travel-activities ===")
    ensure_role_policy()
    if DRY_RUN:
        print("[dry-run] stopping before Lambda and API Gateway changes")
        return
    time.sleep(8)  # IAM role propagation
    deploy_lambda(package())
    ensure_api_routes(ensure_alias())
    print("=== done ===\nEndpoints: https://wecare.digital/api/travel/{cities,activities,activities/{recommend,search,request},activities/{productId}}")


if __name__ == "__main__":
    main()
