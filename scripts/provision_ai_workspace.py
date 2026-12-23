#!/usr/bin/env python3
"""Provision the wecare-ai-workspace Lambda, its `live` alias and its /ws-ai/* API Gateway routes.

Staff-only AI Workspace API. DRY RUN BY DEFAULT: without --apply this script only reads. With --apply it
refuses to run as the account root user or in another account. Each step is skipped when its result exists:
  1. verify the CloudFormation stack from infra/ai-workspace.yml (role + log group) is deployed:
         aws cloudformation deploy --stack-name wecare-ai-workspace --template-file infra/ai-workspace.yml \\
             --capabilities CAPABILITY_NAMED_IAM
  2. create the Lambda (python3.15, arm64) from the repo packager when missing. An existing function is
     never reconfigured here (except the timeout and the async invoke config below); ordinary updates use
     `python scripts/deploy_all_lambdas.py wecare-ai-workspace`. Reserved concurrency 5 (one slot per streaming
     chat turn plus the HTTP calls). Timeout 300 s, async invoke config: 0 retries, 300 s event age.
  3. publish a version and create the `live` alias when missing.
  4. add one lambda:InvokeFunction permission per exact route, scoped to that route's execute-api ARN.
  5. create the AWS_PROXY integration and the routes (AuthorizationType NONE: the Lambda enforces the
     Cognito staff authorizer itself). A route key that exists with a different target is a conflict: exit
     non-zero before changing anything.
  6. merge per-route throttling into the stage RouteSettings (existing keys are carried over unchanged).
Only this function, its alias, its permissions, integration, route keys and their RouteSettings are touched.
Rollback: delete the route keys (26: 13 paths x method + OPTIONS) (or point the alias at a previous version); no data is created.
"""
from __future__ import annotations

import argparse
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

REGION = "us-east-1"
ACCOUNT = "775261844268"
API_ID = "zllr9lrg7j"
STAGE = "prod"
FUNCTION_NAME = "wecare-ai-workspace"
ALIAS_NAME = "live"
ROLE_NAME = "wecare-ai-workspace-role"
LOG_GROUP = "/aws/lambda/wecare-ai-workspace"
RUNTIME = "python3.15"
HANDLER = "handler.lambda_handler"
TIMEOUT = 300   # chat turns run asynchronously (self-invoked Event) and stream for up to ~270 s; HTTP routes stay at the 29 s API limit
MEMORY = 512
ROLE_ARN = f"arn:aws:iam::{ACCOUNT}:role/{ROLE_NAME}"
ALIAS_ARN = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION_NAME}:{ALIAS_NAME}"
# Authentication is enforced INSIDE the Lambda (Cognito staff pool via lambda_utils.middleware.require_auth),
# the same model as every other staff route on this API. Exact routes only: no proxy, no wildcard.
_ROUTE_PATHS = ("/ws-ai/tools", "/ws-ai/tools/call", "/ws-ai/providers", "/ws-ai/providers/test", "/ws-ai/models", "/ws-ai/chat", "/ws-ai/chat/cancel",
                "/ws-ai/chat/status", "/ws-ai/conversations", "/ws-ai/conversation", "/ws-ai/approvals", "/ws-ai/approvals/decide",
                "/ws-ai/executions")
_POST = {"/ws-ai/providers/test", "/ws-ai/tools/call", "/ws-ai/chat", "/ws-ai/chat/cancel", "/ws-ai/approvals/decide"}
ROUTES = tuple(["%s %s" % ("POST" if p in _POST else "GET", p) for p in _ROUTE_PATHS] + ["OPTIONS " + p for p in _ROUTE_PATHS])
RESERVED_CONCURRENCY = 5
ROUTE_THROTTLES = {
    "POST /ws-ai/chat": (1.0, 3),
    "POST /ws-ai/tools/call": (5.0, 10),
    "POST /ws-ai/approvals/decide": (2.0, 5),
    "POST /ws-ai/providers/test": (0.1, 2),   # paid call: at most one every 10 s on average
    "POST /ws-ai/chat/cancel": (2.0, 5),
    "GET /ws-ai/chat/status": (10.0, 20),   # the UI polls about once a second while a reply streams
    **{"GET " + p: (5.0, 10) for p in _ROUTE_PATHS if p not in _POST},
}
REQUIRED_OUTPUTS = ("RoleArn", "LogGroupName")
OK_STACK_STATES = {"CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"}
STACK_NAME = "wecare-ai-workspace"
def static_env() -> dict[str, str]:
    """No secret value and no approval key: approvals are records in AgentApprovals, not signed tokens."""
    return {
        "COGNITO_USER_POOL_ID": "us-east-1_cSx0RHCIR",
        "ADMIN_MFA_REQUIRED": "true",
        "WECARE_ENV": "prod",
    }
def route_source_arn(route_key: str) -> str:
    method, path = route_key.split(" ", 1)
    return f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/{STAGE}/{method}{path}"
def statement_id(route_key: str) -> str:
    digest = hashlib.sha256(route_key.encode()).hexdigest()[:12]
    return f"apigw-ai-workspace-{digest}"
class Plan:
    def __init__(self, apply: bool):
        self.apply = apply
        self.lines: list[str] = []

    def add(self, verb: str, text: str) -> None:
        self.lines.append(f"  [{verb}] {text}")
        print(self.lines[-1], flush=True)


def guard_identity(sts) -> None:
    ident = sts.get_caller_identity()
    arn = ident["Arn"]
    if arn.endswith(":root"):
        raise SystemExit("Refusing to run as the AWS root user. Use an IAM or SSO identity.")
    if ident["Account"] != ACCOUNT:
        raise SystemExit(f"Refusing to run in account {ident['Account']}; expected {ACCOUNT}.")
    print(f"Caller: {arn}")


def verify_stack(cfn, plan: Plan) -> dict[str, str]:
    from botocore.exceptions import ClientError

    try:
        stack = cfn.describe_stacks(StackName=STACK_NAME)["Stacks"][0]
    except ClientError as exc:
        raise SystemExit(
            f"Stack {STACK_NAME} not found ({exc.response['Error']['Code']}). Deploy infra/ai-workspace.yml first:\n"
            f"  aws cloudformation deploy --stack-name {STACK_NAME} --template-file infra/ai-workspace.yml "
            f"--capabilities CAPABILITY_NAMED_IAM --region {REGION}"
        )
    if stack["StackStatus"] not in OK_STACK_STATES:
        raise SystemExit(f"Stack {STACK_NAME} is {stack['StackStatus']}; not usable.")
    outputs = {o["OutputKey"]: o["OutputValue"] for o in stack.get("Outputs", [])}
    missing = [k for k in REQUIRED_OUTPUTS if not outputs.get(k)]
    if missing:
        raise SystemExit(f"Stack {STACK_NAME} lacks outputs: {', '.join(missing)}")
    if outputs["RoleArn"] != ROLE_ARN:
        raise SystemExit(f"Stack RoleArn {outputs['RoleArn']} != expected {ROLE_ARN}")
    if outputs["LogGroupName"] != LOG_GROUP:
        raise SystemExit("Stack log group name differs from the contract")
    plan.add("ok", f"stack {STACK_NAME} {stack['StackStatus']} with outputs {', '.join(REQUIRED_OUTPUTS)}")
    return outputs


def build_package() -> bytes:
    from scripts import deploy_all_lambdas as deploy

    spec = next((s for s in deploy.SPECS if s.name == FUNCTION_NAME), None)
    if spec is None:
        raise SystemExit(f"{FUNCTION_NAME} has no Spec in scripts/deploy_all_lambdas.py")
    payload, members = deploy.build_zip(spec)
    errors = deploy.validate_handler(members, HANDLER)
    if errors:
        raise SystemExit("Package invalid: " + "; ".join(errors))
    return payload


def ensure_function(lam, plan: Plan) -> bool:
    from botocore.exceptions import ClientError
    try:
        cfg = lam.get_function_configuration(FunctionName=FUNCTION_NAME)
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "ResourceNotFoundException":
            raise
        cfg = None
    if cfg is not None:
        expected = {"Role": ROLE_ARN, "Handler": HANDLER, "Runtime": RUNTIME}
        wrong = {k: (cfg.get(k), v) for k, v in expected.items() if cfg.get(k) != v}
        if wrong:
            detail = "; ".join(f"{k} is {got!r}, expected {want!r}" for k, (got, want) in wrong.items())
            raise SystemExit(f"Function {FUNCTION_NAME} exists but is not configured as expected ({detail}). "
                             "Refusing to continue; this script does not reconfigure existing functions.")
        plan.add("skip", f"function {FUNCTION_NAME} exists with the expected role, handler and runtime "
                         "(not reconfigured; use deploy_all_lambdas.py for code)")
        ensure_concurrency(lam, plan)
        ensure_async_settings(lam, plan)
        return True
    payload = build_package()
    plan.add("create", f"function {FUNCTION_NAME} {RUNTIME} arm64 {HANDLER} {MEMORY}MB {TIMEOUT}s "
                       f"role {ROLE_NAME} package {len(payload)} bytes")
    if not plan.apply:
        plan.add("create", f"reserved concurrency {RESERVED_CONCURRENCY} on {FUNCTION_NAME}")
        return False
    lam.create_function(
        FunctionName=FUNCTION_NAME,
        Runtime=RUNTIME,
        Role=ROLE_ARN,
        Handler=HANDLER,
        Code={"ZipFile": payload},
        Timeout=TIMEOUT,
        MemorySize=MEMORY,
        Architectures=["arm64"],
        TracingConfig={"Mode": "Active"},
        Environment={"Variables": static_env()},
        Description="WECARE.DIGITAL staff-only AI Workspace API",
        Tags={"Project": "WECARE.DIGITAL", "Purpose": "AiWorkspace"},
        Publish=False,
    )
    lam.get_waiter("function_active_v2").wait(FunctionName=FUNCTION_NAME)
    ensure_concurrency(lam, plan)
    ensure_async_settings(lam, plan)
    return True
def ensure_async_settings(lam, plan: Plan) -> None:
    """Chat turns are self-invoked Events: the function needs the long timeout, and Lambda must not retry a turn
    (a retry would be a second billable provider call; the worker's queued->running claim also blocks it)."""
    cur = lam.get_function_configuration(FunctionName=FUNCTION_NAME).get("Timeout")
    if cur != TIMEOUT:
        plan.add("update", f"timeout {cur}s -> {TIMEOUT}s on {FUNCTION_NAME}")
        if plan.apply:
            lam.update_function_configuration(FunctionName=FUNCTION_NAME, Timeout=TIMEOUT)
            lam.get_waiter("function_updated_v2").wait(FunctionName=FUNCTION_NAME)
    else:
        plan.add("skip", f"timeout already {TIMEOUT}s")
    plan.add("update" if plan.apply else "create", f"async invoke config on {FUNCTION_NAME}: 0 retries, 300 s max event age")
    if plan.apply:
        # The worker is invoked through the `live` alias ARN, so the alias needs its own config as well as $LATEST.
        lam.put_function_event_invoke_config(FunctionName=FUNCTION_NAME, MaximumRetryAttempts=0, MaximumEventAgeInSeconds=300)
        try:
            lam.put_function_event_invoke_config(FunctionName=FUNCTION_NAME, Qualifier=ALIAS_NAME, MaximumRetryAttempts=0,
                                                 MaximumEventAgeInSeconds=300)
        except Exception as exc:  # the alias may not exist yet on a first run; ensure_alias runs next and a re-run applies it
            plan.add("WARN", f"alias async config not applied yet ({type(exc).__name__}); re-run after the alias exists")


def ensure_concurrency(lam, plan: Plan) -> None:
    current = lam.get_function_concurrency(FunctionName=FUNCTION_NAME).get("ReservedConcurrentExecutions")
    if current == RESERVED_CONCURRENCY:
        plan.add("skip", f"reserved concurrency already {RESERVED_CONCURRENCY}")
        return
    plan.add("update", f"reserved concurrency {current} -> {RESERVED_CONCURRENCY} on {FUNCTION_NAME}")
    if plan.apply:
        lam.put_function_concurrency(FunctionName=FUNCTION_NAME,
                                     ReservedConcurrentExecutions=RESERVED_CONCURRENCY)


def ensure_alias(lam, plan: Plan, exists: bool) -> bool:
    from botocore.exceptions import ClientError

    if exists:
        try:
            alias = lam.get_alias(FunctionName=FUNCTION_NAME, Name=ALIAS_NAME)
            plan.add("skip", f"alias {ALIAS_NAME} exists at version {alias['FunctionVersion']}")
            return True
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "ResourceNotFoundException":
                raise
    plan.add("create", f"publish version and alias {ALIAS_NAME}")
    if not plan.apply:
        return False
    version = lam.publish_version(FunctionName=FUNCTION_NAME)["Version"]
    lam.create_alias(FunctionName=FUNCTION_NAME, Name=ALIAS_NAME, FunctionVersion=version)
    return True


def ensure_permissions(lam, plan: Plan, can_read: bool) -> None:
    from botocore.exceptions import ClientError

    present: set[str] = set()
    if can_read:
        try:
            import json

            policy = json.loads(lam.get_policy(FunctionName=FUNCTION_NAME, Qualifier=ALIAS_NAME)["Policy"])
            present = {s.get("Sid") for s in policy.get("Statement", [])}
        except ClientError as exc:
            if exc.response["Error"]["Code"] != "ResourceNotFoundException":
                raise
    for route in ROUTES:
        sid = statement_id(route)
        source = route_source_arn(route)
        if sid in present:
            plan.add("skip", f"permission {sid} for {route}")
            continue
        plan.add("create", f"permission {sid} apigateway -> {FUNCTION_NAME}:{ALIAS_NAME} source {source}")
        if plan.apply:
            try:
                lam.add_permission(
                    FunctionName=FUNCTION_NAME,
                    Qualifier=ALIAS_NAME,
                    StatementId=sid,
                    Action="lambda:InvokeFunction",
                    Principal="apigateway.amazonaws.com",
                    SourceArn=source,
                )
            except ClientError as exc:
                if exc.response["Error"]["Code"] != "ResourceConflictException":
                    raise


def _paged(fn, **kwargs):
    """Collect every Item across NextToken pages of an apigatewayv2 list call."""
    items, token = [], None
    while True:
        page = fn(**kwargs, **({"NextToken": token} if token else {}))
        items.extend(page.get("Items", []))
        token = page.get("NextToken")
        if not token:
            return items


def ensure_routes(gw, plan: Plan, target_exists: bool) -> int:
    """Create the integration and routes. Returns the number of conflicts (0 = clean)."""
    integration_id = None
    if target_exists:
        for row in _paged(gw.get_integrations, ApiId=API_ID, MaxResults="500"):
            if row.get("IntegrationUri") == ALIAS_ARN:
                integration_id = row["IntegrationId"]
                break
    existing = {r["RouteKey"]: r for r in _paged(gw.get_routes, ApiId=API_ID, MaxResults="500")}
    target = f"integrations/{integration_id}" if integration_id else "integrations/<new>"
    conflicts = [(r, existing[r].get("Target")) for r in ROUTES
                 if r in existing and existing[r].get("Target") != target]
    if conflicts:
        # Checked before anything is created: never rewire a route this script did not create.
        for route, other in conflicts:
            plan.add("CONFLICT", f"route {route} exists with target {other}, expected {target}")
        return len(conflicts)
    if integration_id:
        plan.add("skip", f"integration {integration_id} -> {ALIAS_ARN}")
    else:
        plan.add("create", f"integration AWS_PROXY 2.0 -> {ALIAS_ARN}")
        if plan.apply:
            integration_id = gw.create_integration(
                ApiId=API_ID,
                IntegrationType="AWS_PROXY",
                IntegrationUri=ALIAS_ARN,
                IntegrationMethod="POST",
                PayloadFormatVersion="2.0",
                TimeoutInMillis=29000,
            )["IntegrationId"]
            target = f"integrations/{integration_id}"
    for route in ROUTES:
        if route in existing:
            plan.add("skip", f"route {route}")
            continue
        plan.add("create", f"route {route} -> {target} auth NONE")
        if plan.apply:
            gw.create_route(ApiId=API_ID, RouteKey=route, Target=target, AuthorizationType="NONE")
    return 0


def merged_route_settings(current: dict) -> dict:
    """Existing RouteSettings plus this script's throttles. Other keys are returned unchanged."""
    out = {k: dict(v) for k, v in (current or {}).items()}
    for route, (rate, burst) in ROUTE_THROTTLES.items():
        entry = out.setdefault(route, {})
        entry["ThrottlingRateLimit"] = rate
        entry["ThrottlingBurstLimit"] = burst
    return out


def ensure_throttling(gw, plan: Plan) -> None:
    stage = gw.get_stage(ApiId=API_ID, StageName=STAGE)
    current = stage.get("RouteSettings") or {}
    desired = merged_route_settings(current)
    changed = [r for r in ROUTE_THROTTLES if desired[r] != current.get(r)]
    kept = [k for k in current if k not in ROUTE_THROTTLES]
    if not changed:
        plan.add("skip", f"stage {STAGE} throttling already set for all {len(ROUTE_THROTTLES)} routes")
        return
    plan.add("update", f"stage {STAGE} RouteSettings: set throttling on {len(changed)} route keys, "
                       f"preserve {len(kept)} existing keys")
    for route in changed:
        rate, burst = ROUTE_THROTTLES[route]
        plan.add("  set", f"{route}: {rate:g} rps, burst {burst}")
    if plan.apply:
        gw.update_stage(ApiId=API_ID, StageName=STAGE, RouteSettings=desired)


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="make changes (default is a dry run)")
    args = parser.parse_args(argv)
    import boto3
    session = boto3.Session(region_name=REGION)
    guard_identity(session.client("sts"))
    plan = Plan(args.apply)
    print(f"{'APPLY' if args.apply else 'DRY RUN (no changes; pass --apply to act)'}: "
          f"{FUNCTION_NAME} in {REGION}, API {API_ID}/{STAGE}")
    cfn, lam, gw = session.client("cloudformation"), session.client("lambda"), session.client("apigatewayv2")
    try:
        verify_stack(cfn, plan)
    except SystemExit as exc:
        if args.apply:
            raise
        plan.add("WARN", f"stack not ready (a real run would stop here): {exc}")
    exists = ensure_function(lam, plan)
    alias_ready = ensure_alias(lam, plan, exists)
    ensure_permissions(lam, plan, can_read=exists)
    conflicts = ensure_routes(gw, plan, target_exists=alias_ready)
    if conflicts:
        print(f"FAILED: {conflicts} route key(s) already exist with a different target. Nothing was changed "
              "past this point.", file=sys.stderr)
        return 1
    ensure_throttling(gw, plan)
    print("Dry run complete. Nothing was changed." if not args.apply else
          "Done. Next: regenerate docs/continuity/API-AUTHORIZATION-REGISTER.json and config/lambda-env-manifest.json.")
    return 0
if __name__ == "__main__":
    sys.exit(main())
