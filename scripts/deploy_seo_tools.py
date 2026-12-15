"""Deploy code to the existing, alias-pinned wecare-seo-tools Lambda (Docker-free).

Mirrors amplify/seo-resources.ts but deploys directly — like scripts/deploy_all_lambdas.py —
because CI builds frontend only and does NOT run `ampx pipeline-deploy`. The Gen2
backend + 42+ Lambdas are all managed this way and already exist in AWS.

Existing deployment only. First-time provisioning and changes to role, environment,
table, schedule or API routing require a separate reviewed infrastructure change.
Verify the durable table and exact live alias routes before upload; preserve the
current runtime configuration and use conditional code/version/alias writes.

Usage: python scripts/deploy_seo_tools.py [--with-schedule]
The legacy --with-schedule flag now verifies the existing schedule; it does not
rewrite its role or target.
"""
import base64
import hashlib
import io
import json
import zipfile
from pathlib import Path

import boto3

REGION = "us-east-1"
ACCOUNT = "775261844268"
ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS_DIR = ROOT / "amplify" / "functions"

FUNCTION_NAME = "wecare-seo-tools"
TABLE_NAME = "stack-wecare-digital-SeoToolsTable"
DEDUP_TABLE = "stack-wecare-digital-WebhookDedup"
FUNCTION_TIMEOUT = 120
# Daily derived-SEO freshness schedule (opt-in via --with-schedule). Values match the live
# EventBridge Scheduler schedule, which is ENABLED with cron(15 2 * * ? *).
SCHEDULE_NAME = "wecare-seo-freshness-daily"
SCHEDULE_ROLE_NAME = "wecare-seo-scheduler-role"
SCHEDULE_EXPRESSION = "cron(15 2 * * ? *)"

# HTTP API behind wecare.digital/api (stage prod, AutoDeploy on).
# Frontend calls https://wecare.digital/api/seo-tools/{route} (src/api/seo.ts).
API_ID = "zllr9lrg7j"

ENV_VARS = {
    "LOG_LEVEL": "INFO",
    "SEO_TOOLS_TABLE": TABLE_NAME,
    "WEBHOOK_DEDUP_TABLE": DEDUP_TABLE,
    "COGNITO_USER_POOL_ID": "us-east-1_cSx0RHCIR",
    # Derived-SEO cost posture (seo_config.py). FREE is the fail-safe default: the deterministic
    # engine and the scheduled freshness check need nothing more.
    "COST_MODE": "FREE",
    # Google Business Profile read (business_profile.py). Switched on 2026-12-07 at the
    # owner's request; it returns no data until Google grants Basic API Access.
    "GBP_LOCALBUSINESS_ENABLED": "true",
}


# ── Monitoring ──────────────────────────────────────────────────────────────────
#
# WHAT THE EXISTING ALARMS CANNOT SEE.
#
# `wecare-lambda-errors-wecare-seo-tools` already alarms on unhandled Lambda errors, and that is
# the wrong instrument for this pipeline. Every failure mode here is CAUGHT and recorded on a
# record rather than raised - one bad PDF must not stop a batch of 2,500, a failed verification is
# evidence rather than a crash, a rejected post is a defect to investigate rather than an outage.
# So a run where every document failed produces zero Lambda errors and looks, from the existing
# alarms, exactly like a run where every document succeeded.
#
# Hence a metric filter per recorded outcome, following `scripts/_create_dedup_alarm.py`: the same
# `WECARE.DIGITAL` namespace, the same `filterPattern='"event_name"'` shape, the same SNS topic all
# 61 existing alarms already route to.
#
# THE ONE DISTINCTION THAT MATTERS. Only a recorded FAILURE pages anybody. A native publish has no
# credential to revoke and no kill switch, so it is never refused: a write either PUBLISHED or
# FAILED, and `blog_publish_failed` is the native store rejecting a post, which is worth a look.
# A refusal must never be counted: paging somebody because the switch they threw is working would
# teach them to ignore the channel - which is the only thing that makes an alarm worthless.
ALARM_NAMESPACE = "WECARE.DIGITAL"
#: The topic every one of the 61 existing alarms already uses. An alarm with no action is a row in
#: a console nobody opens, so `provision_alarms` refuses to create one without it.
ALARM_TOPIC = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"

#: (alarm name, log event, metric, threshold, period, description)
#:
#: Thresholds are deliberately not all zero. A single extraction failure in a 2,500-document wave
#: is ordinary - a scanned PDF with no text layer - and alarming on it would fire on every real
#: batch. Five in five minutes is a pattern. A verification failure is different: it means a LIVE
#: article does not match what was approved, and one of those is worth knowing about immediately.
LOG_ALARMS = (
    (
        "wecare-blog-extraction-failures",
        "blog_source_extraction_failed",
        "BlogExtractionFailures",
        5.0,
        300,
        ("blog_source_extraction_failed logged repeatedly - extraction is failing for a class of "
         "document, not one bad PDF. Caught and recorded, so it produces no Lambda error."),
    ),
    (
        "wecare-blog-verification-failures",
        "blog_verification_failed",
        "BlogVerificationFailures",
        0.0,
        300,
        ("blog_verification_failed logged - a LIVE article does not match what was signed off. "
         "Read the verification report; nothing retries automatically."),
    ),
    (
        "wecare-blog-publish-failures",
        "blog_publish_failed",
        "BlogPublishFailures",
        0.0,
        300,
        ("blog_publish_failed logged - the native blog store rejected a post. Recorded as "
         "FAILED; nothing retries automatically."),
    ),
)


def package() -> bytes:
    """Zip the live SEO/public-blog Lambda runtime."""
    shim = FUNCTIONS_DIR / "seo_tools_handler.py"
    seo_dir = FUNCTIONS_DIR / "operations" / "seo-tools"
    lambda_utils = FUNCTIONS_DIR / "shared" / "lambda_utils"
    for required in (shim, seo_dir, lambda_utils):
        assert required.exists(), f"missing {required}"

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.write(shim, "seo_tools_handler.py")
        for path in sorted(seo_dir.glob("*.py")):
            z.write(path, f"operations/seo-tools/{path.name}")
        z.write(ROOT / "config" / "public-pages.json",
                "operations/seo-tools/public-pages.json")
        for path in sorted(lambda_utils.glob("*.py")):
            z.write(path, f"shared/lambda_utils/{path.name}")
        skb = FUNCTIONS_DIR / "shared" / "static_knowledge_base.py"
        if skb.exists():
            z.write(skb, "shared/static_knowledge_base.py")

    data = buf.getvalue()
    print(f"[package] built zip: {len(data)} bytes")
    if len(data) > 50 * 1024 * 1024:
        raise SystemExit("package exceeds the 50MB direct-upload limit; use S3 instead")
    return data

# Deliberately compare configuration, not just code hash. An IAM or environment
# migration published under a newer alias is not an opportunity to undo it.
CONFIG_FIELDS = (
    "Role", "Runtime", "Handler", "MemorySize", "Timeout", "Environment",
    "Layers", "Architectures", "VpcConfig", "DeadLetterConfig", "TracingConfig",
    "KMSKeyArn", "LoggingConfig", "EphemeralStorage", "FileSystemConfigs",
    "PackageType",
)


def verify_existing_deployment(lam):
    alias = lam.get_alias(FunctionName=FUNCTION_NAME, Name="live")
    latest = lam.get_function_configuration(FunctionName=FUNCTION_NAME)
    live = lam.get_function_configuration(FunctionName=FUNCTION_NAME, Qualifier=alias["FunctionVersion"])
    if (not alias.get("RevisionId") or not latest.get("RevisionId")
            or alias.get("RoutingConfig", {}).get("AdditionalVersionWeights")
            or latest.get("State") != "Active" or latest.get("LastUpdateStatus") != "Successful"
            or live.get("State") != "Active"
            or latest.get("CodeSha256") != live.get("CodeSha256")
            or any(latest.get(k) != live.get(k) for k in CONFIG_FIELDS)):
        raise RuntimeError("Live/latest state differs or is unstable; review before deployment")
    if (latest.get("Runtime") != "python3.15" or latest.get("Handler") != "seo_tools_handler.handler"
            or latest.get("PackageType") != "Zip"):
        raise RuntimeError("Unexpected SEO runtime configuration; review before deployment")
    return alias, latest


def publish_live_alias(lam, alias, current, expected_sha):
    """Publish exactly the configuration and code observed after our upload."""
    if current.get("CodeSha256") != expected_sha or not current.get("RevisionId"):
        raise RuntimeError("Unverified code digest or configuration revision")
    version = lam.publish_version(
        FunctionName=FUNCTION_NAME, CodeSha256=expected_sha,
        RevisionId=current["RevisionId"],
        Description=f"SEO code release; rollback v{alias['FunctionVersion']}",
    )["Version"]
    lam.get_waiter("published_version_active").wait(FunctionName=FUNCTION_NAME, Qualifier=version)
    candidate = lam.get_function_configuration(FunctionName=FUNCTION_NAME, Qualifier=version)
    if (candidate.get("CodeSha256") != expected_sha or candidate.get("State") != "Active"
            or any(candidate.get(k) != current.get(k) for k in CONFIG_FIELDS)):
        raise RuntimeError("Candidate code or configuration differs; live alias untouched")
    lam.update_alias(FunctionName=FUNCTION_NAME, Name="live", FunctionVersion=version,
                     RevisionId=alias["RevisionId"],
                     Description=f"SEO code release; rollback v{alias['FunctionVersion']}")
    served = lam.get_function_configuration(FunctionName=FUNCTION_NAME, Qualifier="live")
    if (served.get("Version") != version or served.get("CodeSha256") != expected_sha
            or any(served.get(k) != current.get(k) for k in CONFIG_FIELDS)):
        raise RuntimeError("Live readback differs; review concurrent deployment; no blind rollback")
    print(f"[lambda] {FUNCTION_NAME}: live v{alias['FunctionVersion']} -> v{version}; "
          f"previous version retained")


def deploy_lambda(zip_bytes: bytes) -> None:
    lam = boto3.client("lambda", region_name=REGION)
    alias, baseline = verify_existing_deployment(lam)
    expected_sha = base64.b64encode(hashlib.sha256(zip_bytes).digest()).decode("ascii")
    if baseline["CodeSha256"] == expected_sha:
        print("[lambda] exact live package already deployed")
        return
    uploaded = lam.update_function_code(FunctionName=FUNCTION_NAME, ZipFile=zip_bytes,
                                        RevisionId=baseline["RevisionId"])
    lam.get_waiter("function_updated_v2").wait(FunctionName=FUNCTION_NAME)
    current = lam.get_function_configuration(FunctionName=FUNCTION_NAME)
    if (current.get("CodeSha256") != expected_sha
            or current.get("RevisionId") != uploaded.get("RevisionId")
            or current.get("State") != "Active" or current.get("LastUpdateStatus") != "Successful"
            or any(current.get(k) != baseline.get(k) for k in CONFIG_FIELDS)):
        raise RuntimeError("Concurrent change or configuration drift after upload; live alias untouched")
    publish_live_alias(lam, alias, current, expected_sha)


def verify_api_route() -> None:
    """Require both existing SEO routes to use the same exact live alias.

    The public blog is an independent function. Never create or repoint routes
    or add invoke permissions from a code deployment.
    """
    api = boto3.client("apigatewayv2", region_name=REGION)
    lam = boto3.client("lambda", region_name=REGION)
    arn = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION_NAME}:live"
    routes = api.get_routes(ApiId=API_ID, MaxResults="1000")
    integrations = api.get_integrations(ApiId=API_ID, MaxResults="500")
    if routes.get("NextToken") or integrations.get("NextToken"):
        raise RuntimeError("API inventory incomplete")
    mapping = {x["IntegrationId"]: x for x in integrations["Items"]}
    wanted = {"ANY /seo-tools", "ANY /seo-tools/{proxy+}"}
    found = {x["RouteKey"]: x for x in routes["Items"] if x["RouteKey"] in wanted}
    if set(found) != wanted:
        raise RuntimeError("Required SEO routes absent")
    for route in found.values():
        target = mapping.get(route.get("Target", "").split("/")[-1], {})
        if (target.get("IntegrationUri") != arn or target.get("IntegrationType") != "AWS_PROXY"
                or target.get("PayloadFormatVersion") != "2.0"):
            raise RuntimeError("SEO route not pinned to its reviewed live alias")
    policy = json.loads(lam.get_policy(FunctionName=FUNCTION_NAME, Qualifier="live")["Policy"])
    required = {f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/seo-tools",
                f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/seo-tools/*"}
    actual = set()
    for row in policy.get("Statement", []):
        condition = row.get("Condition", {})
        if (row.get("Effect") == "Allow" and row.get("Resource") == arn
                and row.get("Principal") == {"Service": "apigateway.amazonaws.com"}
                and row.get("Action") == "lambda:InvokeFunction"
                and condition.get("StringEquals", {}).get("AWS:SourceAccount") == ACCOUNT):
            actual.add(condition.get("ArnLike", {}).get("AWS:SourceArn"))
    if not required <= actual:
        raise RuntimeError("Exact alias invoke permissions absent; review infrastructure")
    print("[api] both SEO routes and alias permissions verified")


def verify_table_and_schedule(with_schedule: bool) -> None:
    ddb = boto3.client("dynamodb", region_name=REGION)
    table = ddb.describe_table(TableName=TABLE_NAME)["Table"]
    backups = ddb.describe_continuous_backups(TableName=TABLE_NAME)
    if (table.get("TableStatus") != "ACTIVE" or not table.get("DeletionProtectionEnabled")
            or backups["ContinuousBackupsDescription"]["PointInTimeRecoveryDescription"]
                   .get("PointInTimeRecoveryStatus") != "ENABLED"):
        raise RuntimeError("SEO table protection incomplete; review infrastructure")
    if with_schedule:
        scheduler = boto3.client("scheduler", region_name=REGION)
        schedule = scheduler.get_schedule(Name=SCHEDULE_NAME)
        expected = f"arn:aws:lambda:{REGION}:{ACCOUNT}:function:{FUNCTION_NAME}:live"
        if (schedule.get("State") != "ENABLED" or schedule.get("ScheduleExpression") != SCHEDULE_EXPRESSION
                or schedule.get("Target", {}).get("Arn") != expected
                or schedule["Target"].get("RoleArn") != f"arn:aws:iam::{ACCOUNT}:role/{SCHEDULE_ROLE_NAME}"):
            raise RuntimeError("SEO freshness schedule drift; review infrastructure")

def main() -> None:
    import sys as _sys
    with_schedule = "--with-schedule" in _sys.argv[1:]
    print("=== deploy wecare-seo-tools ===")
    if boto3.client("sts", region_name=REGION).get_caller_identity()["Account"] != ACCOUNT:
        raise RuntimeError("AWS account mismatch; no deployment performed")
    verify_table_and_schedule(with_schedule)
    verify_api_route()
    zip_bytes = package()
    deploy_lambda(zip_bytes)
    verify_api_route()
    print("=== done ===")
    print("Endpoint: https://wecare.digital/api/seo-tools/  (stage prod, auto-deploy)")


if __name__ == "__main__":
    main()
