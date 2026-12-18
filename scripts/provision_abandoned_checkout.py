#!/usr/bin/env python3
"""Deploy the Razorpay abandoned-checkout receiver, its role and its route.

Dry-run by default. `--apply` creates or updates; `--verify` reads back. Rollback is
`--rollback`, which deletes the route only (the function and role stay, unreachable).
Public URL: https://wecare.digital/api/razorpay-abandoned-checkout
"""
from __future__ import annotations

import argparse
import io
import json
import time
import zipfile
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

ROOT = Path(__file__).resolve().parents[1]
REGION = "us-east-1"
ACCOUNT = "775261844268"
FUNCTION = "wecare-razorpay-abandoned-checkout"
ROLE = "wecare-razorpay-abandoned-checkout-role"
POLICY = "abandoned-checkout-runtime"
API_ID = "zllr9lrg7j"
STAGE = "prod"
ROUTE = "POST /razorpay-abandoned-checkout"
ENTRY = ROOT / "amplify/functions/payments/razorpay-abandoned-checkout/handler.py"
ENV = {"WEBHOOK_DEDUP_TABLE": "stack-wecare-digital-WebhookDedup",
       "RAZORPAY_WEBHOOK_SECRET_ID": "wecare/razorpay-webhook", "LOG_LEVEL": "INFO"}
THROTTLE = {"ThrottlingBurstLimit": 10, "ThrottlingRateLimit": 5.0}


def client(service):
    return boto3.client(service, region_name=REGION)


def existing(call, **kwargs):
    try:
        return call(**kwargs)
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") in {
                "ResourceNotFoundException", "NotFoundException", "NoSuchEntity"}:
            return None
        raise


def zip_code():
    memory = io.BytesIO()
    with zipfile.ZipFile(memory, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(ENTRY, "handler.py")
    return memory.getvalue()


def policy_document():
    arn = f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{FUNCTION}"
    return {"Version": "2012-10-17", "Statement": [
        {"Sid": "Logs", "Effect": "Allow",
         "Action": ["logs:CreateLogGroup", "logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": [arn, arn + ":*"]},
        {"Sid": "StoreAbandonedSummary", "Effect": "Allow", "Action": "dynamodb:PutItem",
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-WebhookDedup"},
        {"Sid": "WebhookSignatureSecret", "Effect": "Allow", "Action": "secretsmanager:GetSecretValue",
         "Resource": f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:wecare/razorpay-webhook-??????"},
    ]}


def ensure_role():
    iam = client("iam")
    role = existing(iam.get_role, RoleName=ROLE)
    if role is None:
        trust = {"Version": "2012-10-17", "Statement": [{
            "Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"},
            "Action": "sts:AssumeRole",
            "Condition": {"StringEquals": {"aws:SourceAccount": ACCOUNT}}}]}
        role = iam.create_role(RoleName=ROLE, AssumeRolePolicyDocument=json.dumps(trust),
                               Description="Execution role for wecare-razorpay-abandoned-checkout only.")
    iam.put_role_policy(RoleName=ROLE, PolicyName=POLICY, PolicyDocument=json.dumps(policy_document()))
    return role["Role"]["Arn"]


def all_items(call, **kwargs):
    items, token = [], None
    while True:
        page = call(**(dict(kwargs, NextToken=token) if token else kwargs))
        items.extend(page.get("Items", []))
        token = page.get("NextToken")
        if not token:
            return items


def apply():
    lam, apigw = client("lambda"), client("apigatewayv2")
    role = ensure_role()
    artifact = zip_code()
    if existing(lam.get_function, FunctionName=FUNCTION) is None:
        for attempt in range(8):
            try:
                lam.create_function(
                    FunctionName=FUNCTION, Runtime="python3.15", Role=role, Handler="handler.handler",
                    Code={"ZipFile": artifact}, Timeout=10, MemorySize=256, Publish=False,
                    Environment={"Variables": ENV},
                    Description="Records Razorpay Magic Checkout abandoned-checkout notifications")
                break
            except ClientError as error:
                if attempt == 7 or "cannot be assumed" not in str(error).lower():
                    raise
                time.sleep(5)
    else:
        lam.update_function_code(FunctionName=FUNCTION, ZipFile=artifact, Publish=False)
        lam.get_waiter("function_updated").wait(FunctionName=FUNCTION)
        lam.update_function_configuration(FunctionName=FUNCTION, Environment={"Variables": ENV},
                                          Timeout=10, MemorySize=256)
    lam.get_waiter("function_updated").wait(FunctionName=FUNCTION)
    version = lam.publish_version(FunctionName=FUNCTION)["Version"]
    if existing(lam.get_alias, FunctionName=FUNCTION, Name="live"):
        lam.update_alias(FunctionName=FUNCTION, Name="live", FunctionVersion=version)
    else:
        lam.create_alias(FunctionName=FUNCTION, Name="live", FunctionVersion=version)
    arn = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION}:live"
    integrations = all_items(apigw.get_integrations, ApiId=API_ID)
    found = next((i for i in integrations if i.get("IntegrationUri") == arn), None)
    integration_id = found["IntegrationId"] if found else apigw.create_integration(
        ApiId=API_ID, IntegrationType="AWS_PROXY", IntegrationUri=arn,
        PayloadFormatVersion="2.0")["IntegrationId"]
    target = "integrations/" + integration_id
    routes = {r["RouteKey"]: r for r in all_items(apigw.get_routes, ApiId=API_ID)}
    if ROUTE in routes:
        if routes[ROUTE].get("Target") != target:
            raise RuntimeError("refusing to replace an existing route that targets another integration")
    else:
        apigw.create_route(ApiId=API_ID, RouteKey=ROUTE, Target=target, AuthorizationType="NONE")
    try:
        lam.add_permission(
            FunctionName=FUNCTION, Qualifier="live", StatementId="ApiGatewayAbandonedCheckout",
            Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com",
            SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/POST/razorpay-abandoned-checkout")
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceConflictException":
            raise
    stage = apigw.get_stage(ApiId=API_ID, StageName=STAGE)
    settings = dict(stage.get("RouteSettings") or {})
    settings[ROUTE] = dict(THROTTLE)
    apigw.update_stage(ApiId=API_ID, StageName=STAGE, RouteSettings=settings)
    print(json.dumps({"function": FUNCTION, "version": version, "route": ROUTE, "throttle": THROTTLE}))


def verify():
    lam, apigw = client("lambda"), client("apigatewayv2")
    cfg = lam.get_function_configuration(FunctionName=FUNCTION, Qualifier="live")
    alias = lam.get_alias(FunctionName=FUNCTION, Name="live")
    if alias.get("FunctionVersion") != cfg.get("Version"):
        raise RuntimeError("live alias version mismatch")
    routes = {r["RouteKey"]: r for r in all_items(apigw.get_routes, ApiId=API_ID)}
    if ROUTE not in routes:
        raise RuntimeError("route missing")
    stage = apigw.get_stage(ApiId=API_ID, StageName=STAGE)
    if (stage.get("RouteSettings") or {}).get(ROUTE) != THROTTLE:
        raise RuntimeError("route throttle missing")
    print(json.dumps({"function": FUNCTION, "version": cfg["Version"], "state": cfg["State"],
                      "route": ROUTE, "throttle": THROTTLE}))


def rollback():
    apigw = client("apigatewayv2")
    routes = {r["RouteKey"]: r for r in all_items(apigw.get_routes, ApiId=API_ID)}
    if ROUTE in routes:
        apigw.delete_route(ApiId=API_ID, RouteId=routes[ROUTE]["RouteId"])
    print(json.dumps({"rolled_back": ROUTE}))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--rollback", action="store_true")
    args = parser.parse_args()
    if args.apply:
        apply()
    elif args.verify:
        verify()
    elif args.rollback:
        rollback()
    else:
        print(json.dumps({"mode": "DRY_RUN", "function": FUNCTION, "route": ROUTE,
                          "policy": policy_document(), "zip_bytes": len(zip_code())}, indent=1))


if __name__ == "__main__":
    main()
