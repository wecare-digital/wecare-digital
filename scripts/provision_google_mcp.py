#!/usr/bin/env python3
"""Provision the wecare-google-mcp Lambda, its `live` alias and its API Gateway routes.

wecare-google-mcp is the owner-only, READ-ONLY Google MCP connector (GA4, Search
Console, Google Ads reporting) for a private ChatGPT connector. It is separate from the
Workspace MCP that was retired in PR #2569 and restores none of it.

DRY RUN BY DEFAULT. Without --apply this script only reads: it prints what it would
create and what it would skip. It never calls a mutating AWS API unless --apply is
given. With --apply it refuses to run without --owner-email, and refuses to run as the
account root user.

Order of work (each step is skipped when its result already exists):
  1. Verify the CloudFormation stack from infra/google-mcp.yml is deployed and exposes the
     expected outputs (role, key, table, log group). This script does not create it:
         aws cloudformation deploy --stack-name wecare-google-mcp \\
             --template-file infra/google-mcp.yml --capabilities CAPABILITY_NAMED_IAM
  2. Create the Lambda (python3.15, arm64, handler.lambda_handler) when missing. The
     package comes from deploy_all_lambdas.build_zip, so the lambda_utils closure is the
     same as a normal deploy. An existing function is NEVER reconfigured or re-uploaded
     here (ordinary updates use `python scripts/deploy_all_lambdas.py wecare-google-mcp`);
     if its role, handler or runtime differs from the expected values the script exits
     non-zero. Reserved concurrency 5 is set on the function (it is public, unauthenticated
     and must not starve other functions).
  3. Publish a version and create the `live` alias when the alias is missing.
  4. Add one lambda:InvokeFunction permission per route for API Gateway, scoped to that
     route's exact execute-api ARN.
  5. Create the AWS_PROXY integration for the `live` alias and the routes (AuthorizationType
     NONE: the Lambda enforces OAuth bearer authentication itself). Integrations and routes
     are read with pagination. A route key that already exists with a different target is a
     conflict: the script exits non-zero before changing anything and never prints "Done".
  6. Add per-route throttling to the stage via UpdateStage with RouteSettings. UpdateStage
     replaces the whole RouteSettings map, so the current map is read first and merged: only
     this script's route keys are added or changed, every other key is carried over unchanged.

Only this function (and its reserved concurrency), its alias, its own permissions, its own
integration, its own route keys and the RouteSettings entries for those route keys are
touched. No other route, integration or function is modified.

Usage:
    python scripts/provision_google_mcp.py                                   # dry run
    python scripts/provision_google_mcp.py --apply --owner-email you@example.com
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
STACK_NAME = "wecare-google-mcp"
FUNCTION_NAME = "wecare-google-mcp"
ALIAS_NAME = "live"
ROLE_NAME = "wecare-google-mcp-role"
TABLE_NAME = "wecare-google-mcp"
KEY_ALIAS = "alias/wecare-google-mcp"
LOG_GROUP = "/aws/lambda/wecare-google-mcp"
RUNTIME = "python3.15"
HANDLER = "handler.lambda_handler"
TIMEOUT = 29
MEMORY = 512
PUBLIC_BASE = "https://wecare.digital/api/integrations/google"
ROLE_ARN = f"arn:aws:iam::{ACCOUNT}:role/{ROLE_NAME}"
ALIAS_ARN = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION_NAME}:{ALIAS_NAME}"

# Route keys exactly as the build contract lists them.
ROUTES = (
    "POST /integrations/google/mcp",
    "GET /integrations/google/mcp",
    "GET /integrations/google/.well-known/oauth-protected-resource",
    "GET /integrations/google/.well-known/oauth-authorization-server",
    "GET /integrations/google/.well-known/openid-configuration",
    "POST /integrations/google/oauth/register",
    "GET /integrations/google/oauth/authorize",
    "GET /integrations/google/oauth/callback",
    "POST /integrations/google/oauth/token",
    "OPTIONS /integrations/google/{proxy+}",
)
RESERVED_CONCURRENCY = 5
# Per-route throttling (requests/second, burst), applied to the stage's RouteSettings for
# THESE route keys only. Anything else already in RouteSettings is preserved untouched.
_TIER_REGISTER = (1.0, 2)
_TIER_OAUTH = (2.0, 5)
_TIER_MCP = (10.0, 20)
ROUTE_THROTTLES = {
    "POST /integrations/google/oauth/register": _TIER_REGISTER,
    "GET /integrations/google/oauth/authorize": _TIER_OAUTH,
    "GET /integrations/google/oauth/callback": _TIER_OAUTH,
    "POST /integrations/google/oauth/token": _TIER_OAUTH,
    "POST /integrations/google/mcp": _TIER_MCP,
    "GET /integrations/google/mcp": _TIER_MCP,
    "GET /integrations/google/.well-known/oauth-protected-resource": _TIER_MCP,
    "GET /integrations/google/.well-known/oauth-authorization-server": _TIER_MCP,
    "GET /integrations/google/.well-known/openid-configuration": _TIER_MCP,
    "OPTIONS /integrations/google/{proxy+}": _TIER_MCP,
}
REQUIRED_OUTPUTS = ("RoleArn", "KeyArn", "TableName", "TableArn", "LogGroupName")
OK_STACK_STATES = {"CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE"}
EMAIL = re.compile(r"^[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}$")


def static_env(owner_emails: str) -> dict[str, str]:
    """Environment from the build contract. No secret value ever goes here."""
    return {
        "TABLE_NAME": TABLE_NAME,
        "KMS_KEY_ID": KEY_ALIAS,
        "GOOGLE_CLIENT_ID": "756034744787-occ06h9v22rh0kbm83mmedpfqqqfni44.apps.googleusercontent.com",
        "GOOGLE_REDIRECT_URI": f"{PUBLIC_BASE}/oauth/callback",
        "GOOGLE_OAUTH_SECRET": "wecare/google/mcp-oauth",
        "GOOGLE_ADS_SECRET": "wecare/google/ads",
        "GOOGLE_ADS_API_VERSION": "v26",
        # Production Google path: AWS role -> Workload Identity Federation -> service-account impersonation.
        "GOOGLE_WIF_AUDIENCE": "//iam.googleapis.com/projects/756034744787/locations/global/workloadIdentityPools/wecare-platform-pool/providers/aws-lambda",
        "GOOGLE_WIF_SERVICE_ACCOUNT": "wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com",
        "GTM_ACCOUNT_ID": "6372080304",
        "ALLOWED_CLIENT_REDIRECTS": (
            "https://chatgpt.com/connector_platform_oauth_redirect,"
            "https://chatgpt.com/connector/oauth/{id}"
        ),
        "OWNER_EMAILS": owner_emails,
    }


def parse_owner_emails(values: list[str]) -> str:
    emails = []
    for value in values:
        for item in value.split(","):
            item = item.strip().lower()
            if not item:
                continue
            if not EMAIL.match(item):
                raise SystemExit(f"--owner-email is not a valid address: {item!r}")
            if item not in emails:
                emails.append(item)
    return ",".join(emails)


def route_source_arn(route_key: str) -> str:
    method, path = route_key.split(" ", 1)
    # `{proxy+}` becomes `*` in an execute-api resource ARN.
    path = path.replace("{proxy+}", "*")
    return f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/{STAGE}/{method}{path}"


def statement_id(route_key: str) -> str:
    digest = hashlib.sha256(route_key.encode()).hexdigest()[:12]
    return f"apigw-google-mcp-{digest}"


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
            f"Stack {STACK_NAME} not found ({exc.response['Error']['Code']}). Deploy infra/google-mcp.yml first:\n"
            f"  aws cloudformation deploy --stack-name {STACK_NAME} --template-file infra/google-mcp.yml "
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
    if outputs["TableName"] != TABLE_NAME or outputs["LogGroupName"] != LOG_GROUP:
        raise SystemExit("Stack table or log group name differs from the contract")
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


def ensure_function(lam, plan: Plan, owner_emails: str) -> bool:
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
        Environment={"Variables": static_env(owner_emails)},
        Description="WECARE.DIGITAL owner-only read-only Google MCP connector",
        Tags={"Project": "WECARE.DIGITAL", "Purpose": "GoogleMcp"},
        Publish=False,
    )
    lam.get_waiter("function_active_v2").wait(FunctionName=FUNCTION_NAME)
    ensure_concurrency(lam, plan)
    return True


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
    parser.add_argument("--owner-email", action="append", default=[],
                        help="owner Google account allowed to authorize (required with --apply; repeatable or comma separated)")
    args = parser.parse_args(argv)

    owner_emails = parse_owner_emails(args.owner_email)
    if args.apply and not owner_emails:
        parser.error("--apply requires --owner-email (the only account allowed to authorize)")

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
    exists = ensure_function(lam, plan, owner_emails or "<--owner-email required with --apply>")
    alias_ready = ensure_alias(lam, plan, exists)
    ensure_permissions(lam, plan, can_read=exists)
    conflicts = ensure_routes(gw, plan, target_exists=alias_ready)
    if conflicts:
        print(f"FAILED: {conflicts} route key(s) already exist with a different target. Nothing was changed "
              "past this point. Resolve them by hand; this script never rewires routes it did not create.",
              file=sys.stderr)
        return 1
    ensure_throttling(gw, plan)
    if not args.apply:
        print("Dry run complete. Nothing was changed.")
    else:
        print("Done. Next: create secret wecare/google/mcp-oauth {client_secret} and "
              "wecare/google/ads {developer_token, login_customer_id?} if missing, then "
              "regenerate docs/continuity/API-AUTHORIZATION-REGISTER.json and "
              "config/lambda-env-manifest.json.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
