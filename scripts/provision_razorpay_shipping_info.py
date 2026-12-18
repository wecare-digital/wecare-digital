#!/usr/bin/env python3
"""Deploy the Razorpay Magic Checkout shipping-info endpoint, its role and its routes.

Dry-run by default. `--apply` creates or updates; `--verify` reads back. Rollback is
`--rollback`, which deletes the route only (the function and role stay, unreachable).
Public URL: https://wecare.digital/api/razorpay-shipping-info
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
FUNCTION = "wecare-razorpay-shipping-info"
ROLE = "wecare-razorpay-shipping-info-role"
POLICY = "shipping-info-runtime"
API_ID = "zllr9lrg7j"
STAGE = "prod"
ROUTES = ("POST /razorpay-shipping-info", "GET /razorpay-shipping-info")
ENTRY = ROOT / "amplify/functions/payments/razorpay-shipping-info/handler.py"
ENV = {"LOG_LEVEL": "INFO"}
THROTTLE = {"ThrottlingBurstLimit": 40, "ThrottlingRateLimit": 20.0}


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
                               Description="Execution role for wecare-razorpay-shipping-info only (logs only).")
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
                    Description="Razorpay Magic Checkout shipping info: free delivery, no COD")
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
    for route in ROUTES:
        if route in routes:
            if routes[route].get("Target") != target:
                raise RuntimeError("refusing to replace an existing route that targets another integration")
        else:
            apigw.create_route(ApiId=API_ID, RouteKey=route, Target=target, AuthorizationType="NONE")
    try:
        lam.add_permission(
            FunctionName=FUNCTION, Qualifier="live", StatementId="ApiGatewayShippingInfo",
            Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com",
            SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/razorpay-shipping-info")
    except ClientError as error:
        if error.response["Error"]["Code"] != "ResourceConflictException":
            raise
    stage = apigw.get_stage(ApiId=API_ID, StageName=STAGE)
    settings = dict(stage.get("RouteSettings") or {})
    for route in ROUTES:
        settings[route] = dict(THROTTLE)
    apigw.update_stage(ApiId=API_ID, StageName=STAGE, RouteSettings=settings)
    print(json.dumps({"function": FUNCTION, "version": version, "routes": ROUTES, "throttle": THROTTLE}))


def verify():
    lam, apigw = client("lambda"), client("apigatewayv2")
    cfg = lam.get_function_configuration(FunctionName=FUNCTION, Qualifier="live")
    alias = lam.get_alias(FunctionName=FUNCTION, Name="live")
    if alias.get("FunctionVersion") != cfg.get("Version"):
        raise RuntimeError("live alias version mismatch")
    routes = {r["RouteKey"]: r for r in all_items(apigw.get_routes, ApiId=API_ID)}
    stage = apigw.get_stage(ApiId=API_ID, StageName=STAGE)
    for route in ROUTES:
        if route not in routes:
            raise RuntimeError("route missing: " + route)
        if (stage.get("RouteSettings") or {}).get(route) != THROTTLE:
            raise RuntimeError("route throttle missing: " + route)
    print(json.dumps({"function": FUNCTION, "version": cfg["Version"], "state": cfg["State"],
                      "routes": ROUTES, "throttle": THROTTLE}))


def rollback():
    apigw = client("apigatewayv2")
    routes = {r["RouteKey"]: r for r in all_items(apigw.get_routes, ApiId=API_ID)}
    for route in ROUTES:
        if route in routes:
            apigw.delete_route(ApiId=API_ID, RouteId=routes[route]["RouteId"])
    print(json.dumps({"rolled_back": ROUTES}))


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
        print(json.dumps({"mode": "DRY_RUN", "function": FUNCTION, "routes": ROUTES,
                          "policy": policy_document(), "zip_bytes": len(zip_code())}, indent=1))


if __name__ == "__main__":
    main()
