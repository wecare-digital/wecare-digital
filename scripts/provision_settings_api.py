#!/usr/bin/env python3
"""Provision the staff settings API: Lambda, `live` alias, integration and two routes.
    python scripts/provision_settings_api.py --dry-run
    python scripts/provision_settings_api.py
    python scripts/provision_settings_api.py --verify
Restores GET/PUT /settings/config on the main HTTP API after the AI/MCP removal (#2569)
deleted wecare-ai-config-management and its /ai/config route. The Lambda is the old handler
with the AI wording removed; it reads and writes only the allow-listed SystemConfigTable rows.
Routes are `AuthorizationType=NONE` at the gateway and authenticate in the handler via
`lambda_utils.middleware.require_auth` (Viewer to read, Operator to write), like the other
routes on this API. `scripts/audit_route_auth.py` must stay at 0 OPEN afterwards.
"""
from __future__ import annotations
import argparse
import io
import sys
import zipfile
from pathlib import Path
try:
    import boto3
    from botocore.exceptions import ClientError
except ImportError:  # pragma: no cover
    print("boto3 required", file=sys.stderr)
    raise SystemExit(2)
REGION = "us-east-1"
ACCOUNT = "775261844268"
API_ID = "zllr9lrg7j"
FUNCTION = "wecare-settings-api"
ALIAS = "live"
ROLE = f"arn:aws:iam::{ACCOUNT}:role/wecare-digital-lambda-role"
STATEMENT_ID = "SettingsApiHttpApiInvokeLive"
TABLE = "stack-wecare-digital-SystemConfigTable"
ROUTES = [
    "GET /settings/config",
    "PUT /settings/config",
]
ENVIRONMENT = {"SYSTEM_CONFIG_TABLE": TABLE}
ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "amplify" / "functions" / "core" / "settings-api"
SHARED = ROOT / "amplify" / "functions" / "shared"

def _lambda():
    return boto3.client("lambda", region_name=REGION)

def _apigw():
    return boto3.client("apigatewayv2", region_name=REGION)

def function_arn() -> str:
    return f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION}:{ALIAS}"

def build_package() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(SOURCE.rglob("*.py")):
            if "__pycache__" in str(path):
                continue
            archive.write(path, path.relative_to(SOURCE).as_posix())
        for path in sorted((SHARED / "lambda_utils").rglob("*.py")):
            if "__pycache__" in str(path):
                continue
            archive.write(path, path.relative_to(SHARED).as_posix())
    return buffer.getvalue()

def ensure_function(dry_run: bool) -> str:
    try:
        _lambda().get_function(FunctionName=FUNCTION)
        return "exists"
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "ResourceNotFoundException":
            raise
    if dry_run:
        return "would create"
    _lambda().create_function(
        FunctionName=FUNCTION,
        Runtime="python3.15",
        Role=ROLE,
        Handler="handler.handler",
        Code={"ZipFile": build_package()},
        Timeout=30,
        MemorySize=256,
        Architectures=["x86_64"],
        Environment={"Variables": ENVIRONMENT},
        Description="Staff settings reader/writer for allow-listed SystemConfigTable rows.",
        Tags={"domain": "settings"},
    )
    _lambda().get_waiter("function_active_v2").wait(FunctionName=FUNCTION)
    return "created"

def ensure_alias(dry_run: bool) -> str:
    if dry_run:
        return "would ensure"
    version = _lambda().publish_version(FunctionName=FUNCTION)["Version"]
    try:
        _lambda().create_alias(FunctionName=FUNCTION, Name=ALIAS,
                               FunctionVersion=version)
        return f"created -> v{version}"
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "ResourceConflictException":
            raise
        _lambda().update_alias(FunctionName=FUNCTION, Name=ALIAS,
                               FunctionVersion=version)
        return f"moved -> v{version}"

def ensure_permission(dry_run: bool) -> str:
    if dry_run:
        return "would ensure"
    try:
        _lambda().add_permission(
            FunctionName=FUNCTION, Qualifier=ALIAS, StatementId=STATEMENT_ID,
            Action="lambda:InvokeFunction", Principal="apigateway.amazonaws.com",
            SourceArn=f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/*",
        )
        return "added"
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ResourceConflictException":
            return "exists"
        raise

def _all(operation: str) -> list:
    items = []
    for page in _apigw().get_paginator(operation).paginate(ApiId=API_ID):
        items.extend(page.get("Items", []))
    return items

def ensure_integration(dry_run: bool) -> tuple:
    arn = function_arn()
    for item in _all("get_integrations"):
        if item.get("IntegrationUri") == arn:
            return item["IntegrationId"], "exists"
    if dry_run:
        return "", "would create"
    created = _apigw().create_integration(
        ApiId=API_ID, IntegrationType="AWS_PROXY", IntegrationUri=arn,
        PayloadFormatVersion="2.0", TimeoutInMillis=30000,
    )
    return created["IntegrationId"], "created"

def ensure_routes(integration_id: str, dry_run: bool) -> dict:
    existing = {item["RouteKey"]: item for item in _all("get_routes")}
    results = {}
    for route_key in ROUTES:
        current = existing.get(route_key)
        if current:
            target = current.get("Target", "")
            results[route_key] = ("exists" if integration_id and
                                  target.endswith(integration_id)
                                  else f"CONFLICT -> {target}")
            continue
        if dry_run or not integration_id:
            results[route_key] = "would create"
            continue
        _apigw().create_route(ApiId=API_ID, RouteKey=route_key,
                              Target=f"integrations/{integration_id}",
                              AuthorizationType="NONE")
        results[route_key] = "created"
    return results

def verify() -> int:
    problems = []
    try:
        config = _lambda().get_function_configuration(FunctionName=f"{FUNCTION}:{ALIAS}")
        print(f"function     : {FUNCTION}:{ALIAS}  v{config['Version']}  {config['State']}")
    except ClientError:
        problems.append(f"{FUNCTION}:{ALIAS} missing")
    arn = function_arn()
    integration_id = next((i["IntegrationId"] for i in _all("get_integrations")
                           if i.get("IntegrationUri") == arn), "")
    print(f"integration  : {integration_id or 'MISSING'}")
    routes = {item["RouteKey"]: item for item in _all("get_routes")}
    for route_key in ROUTES:
        route = routes.get(route_key)
        ok = bool(route and integration_id and route.get("Target", "").endswith(integration_id))
        print(f"{route_key:<24} {'ok' if ok else 'MISSING/WRONG TARGET'}")
        if not ok:
            problems.append(route_key)
    for problem in problems:
        print(f"  - {problem}")
    return 1 if problems else 0
def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args(argv)
    if args.verify:
        return verify()
    print(f"region={REGION} api={API_ID} function={FUNCTION} routes={len(ROUTES)} "
          f"dry_run={args.dry_run}")
    print(f"  function      : {ensure_function(args.dry_run)}")
    print(f"  alias         : {ensure_alias(args.dry_run)}")
    print(f"  permission    : {ensure_permission(args.dry_run)}")
    integration_id, integration_state = ensure_integration(args.dry_run)
    print(f"  integration   : {integration_state} {integration_id}")
    for route_key, state in ensure_routes(integration_id, args.dry_run).items():
        print(f"    {state:<16} {route_key}")
    return 0
if __name__ == "__main__":
    raise SystemExit(main())
