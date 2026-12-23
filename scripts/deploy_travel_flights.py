#!/usr/bin/env python3
"""Deploy the WECARE.DIGITAL travel-flights Lambda and its API routes.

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
FUNCTION_NAME = "wecare-travel-flights"
ROLE_NAME = "wecare-travel-flights-scoped-role"
ROLE_ARN = f"arn:aws:iam::{ACCOUNT}:role/{ROLE_NAME}"
SECRET_NAME = "wecare/amadeus-travel-builder"
HANDLER = Path("amplify/functions/core/travel-flights/handler.py")
ALIAS_NAME = "live"
ALLOWED_ORIGINS = ["https://wecare.digital"]
# API Gateway throttle stance: this per-route limit is a GLOBAL backstop for the whole route, not a
# per-client control (HTTP APIs have no per-IP throttle and WAF cannot attach to them; see
# scripts/provision_waf.py). One client could consume all of it, so per-client limits live elsewhere:
# the handler's per-IP per-minute counter (TRAVEL_IP_PER_MINUTE) and daily caps, and the optional
# CloudFront-scope WAF rules from scripts/provision_travel_waf.py. Do not raise these to "fix" a
# single noisy client.
# Amplify /api proxy peers observed in the RateLimit table (travel-flights:ip:* counters).
# Exact /32 entries only; the handler refuses anything wider. An unlisted peer falls back to
# the peer IP, and the handler logs travel_unknown_proxy_peer so this list can be extended.
TRUSTED_PROXY_PEERS = ["3.232.32.124/32", "3.218.26.144/32", "34.195.237.176/32"]
RATE_LIMIT = 10.0
BURST_LIMIT = 20
ROUTE_KEYS = ["POST /travel/intent", "GET /travel/places", "GET /travel/flights", "POST /travel/click",
              "GET /travel/nearest-airports", "POST /travel/search", "POST /travel/booking-request",
              "GET /travel/my-records", "GET /travel/staff-records", "POST /travel/staff-records/status", "OPTIONS /travel/{proxy+}"]
LANDING_PAGE = "search_results"  # passenger_details | search_results | home_page

DRY_RUN = "--dry-run" in sys.argv
METRIC_NAMESPACE = "WECARE/Travel"
# The SNS topic every wecare-lambda-* alarm notifies (read with describe-alarms, not created here).
ALARM_TOPIC_ARN = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"
ALARM_NAMES = [
    "wecare-travel-upstream-5xx-rate",
    "wecare-travel-global-cap-80pct",
    "wecare-travel-lambda-errors",
    "wecare-travel-lambda-throttles",
]


def alarm_specs() -> list:
    """put_metric_alarm arguments; put_metric_alarm creates or overwrites, so this is idempotent."""
    common = {"ActionsEnabled": True, "AlarmActions": [ALARM_TOPIC_ARN], "OKActions": [ALARM_TOPIC_ARN],
              "TreatMissingData": "notBreaching"}
    fn = [{"Name": "FunctionName", "Value": FUNCTION_NAME}]

    def stat(metric_id: str, namespace: str, name: str, dims: list, label: str) -> dict:
        return {"Id": metric_id, "ReturnData": False, "Label": label, "MetricStat": {
            "Metric": {"Namespace": namespace, "MetricName": name, "Dimensions": dims},
            "Period": 300, "Stat": "Sum"}}
    return [
        {**common, "AlarmName": ALARM_NAMES[0],
         "AlarmDescription": "Travel: Amadeus upstream 5xx above 20% of upstream calls for 15 minutes",
         "Metrics": [
             stat("e5xx", METRIC_NAMESPACE, "Upstream5xx", [], "Upstream5xx"),
             stat("calls", METRIC_NAMESPACE, "UpstreamCalls", [], "UpstreamCalls"),
             {"Id": "rate", "ReturnData": True, "Label": "Upstream 5xx %",
              "Expression": "IF(calls > 0, 100 * FILL(e5xx, 0) / calls, 0)"},
         ],
         "EvaluationPeriods": 3, "DatapointsToAlarm": 3, "Threshold": 20.0,
         "ComparisonOperator": "GreaterThanThreshold"},
        {**common, "AlarmName": ALARM_NAMES[1],
         "AlarmDescription": "Travel: daily global flight-search cap is 80% used",
         "Namespace": METRIC_NAMESPACE, "MetricName": "GlobalCapUsed", "Statistic": "Maximum",
         "Period": 300, "EvaluationPeriods": 1, "Threshold": 80.0,
         "ComparisonOperator": "GreaterThanOrEqualToThreshold"},
        {**common, "AlarmName": ALARM_NAMES[2],
         "AlarmDescription": "Travel: wecare-travel-flights Lambda errors above 5 in 5 minutes",
         "Namespace": "AWS/Lambda", "MetricName": "Errors", "Dimensions": fn, "Statistic": "Sum",
         "Period": 300, "EvaluationPeriods": 1, "Threshold": 5.0, "ComparisonOperator": "GreaterThanThreshold"},
        {**common, "AlarmName": ALARM_NAMES[3],
         "AlarmDescription": "Travel: wecare-travel-flights Lambda throttled",
         "Namespace": "AWS/Lambda", "MetricName": "Throttles", "Dimensions": fn, "Statistic": "Sum",
         "Period": 300, "EvaluationPeriods": 1, "Threshold": 0.0, "ComparisonOperator": "GreaterThanThreshold"},
    ]


def ensure_alarms() -> None:
    cw = boto3.client("cloudwatch", region_name=REGION)
    for spec in alarm_specs():
        if DRY_RUN:
            print(f"[dry-run] would put alarm {spec['AlarmName']}")
            continue
        cw.put_metric_alarm(**spec)
        print(f"[cloudwatch] ensured alarm {spec['AlarmName']}")
    print("[cloudwatch] rollback: aws cloudwatch delete-alarms --region us-east-1 --alarm-names " + " ".join(ALARM_NAMES))


def role_policy(secret_arn: str, key_arn: str | None) -> dict:
    if not secret_arn.startswith(f"arn:aws:secretsmanager:{REGION}:{ACCOUNT}:secret:{SECRET_NAME}-") or "*" in secret_arn:
        raise ValueError("Unexpected Amadeus secret ARN")
    statements = [
        {"Sid": "FlightIntentOnly", "Effect": "Allow", "Action": "bedrock:InvokeModel",
         "Resource": "arn:aws:bedrock:us-east-1::foundation-model/amazon.nova-lite-v1:0"},
        {"Effect": "Allow", "Action": "secretsmanager:GetSecretValue", "Resource": secret_arn},
        {"Effect": "Allow", "Action": "logs:CreateLogGroup",
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{FUNCTION_NAME}"},
        {"Effect": "Allow", "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
         "Resource": f"arn:aws:logs:{REGION}:{ACCOUNT}:log-group:/aws/lambda/{FUNCTION_NAME}:*"},
        {"Sid": "TravelRecords", "Effect": "Allow", "Action": ["dynamodb:PutItem", "dynamodb:GetItem", "dynamodb:UpdateItem"],
         "Resource": f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-TravelCommerce"},
        {"Sid": "TravelRecordIndexes", "Effect": "Allow", "Action": "dynamodb:Query",
         "Resource": [f"arn:aws:dynamodb:{REGION}:{ACCOUNT}:table/stack-wecare-digital-TravelCommerce/index/{index}"
                      for index in ("customer-created-index", "kind-created-index")]},
        {"Sid": "StaffGroups", "Effect": "Allow", "Action": "cognito-idp:AdminListGroupsForUser",
         "Resource": f"arn:aws:cognito-idp:{REGION}:{ACCOUNT}:userpool/us-east-1_cSx0RHCIR"},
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
                               Description="Scoped travel-flights runtime")["Role"]
    if role["AssumeRolePolicyDocument"] != trust:
        raise RuntimeError("Unexpected travel-flights role trust; review instead of overwriting")
    inline = iam.list_role_policies(RoleName=ROLE_NAME)
    managed = iam.list_attached_role_policies(RoleName=ROLE_NAME)
    if set(inline["PolicyNames"]) - {"wecare-travel-flights"} or managed["AttachedPolicies"]:
        raise RuntimeError("Unexpected additional travel-flights role policy; review")
    iam.put_role_policy(RoleName=ROLE_NAME, PolicyName="wecare-travel-flights", PolicyDocument=json.dumps(policy))
    print(f"[iam] ensured dedicated policy on {ROLE_NAME}")


def package() -> bytes:
    if not HANDLER.exists():
        raise SystemExit(f"missing {HANDLER}")
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.write(HANDLER, "handler.py")
        archive.write("amplify/functions/shared/lambda_utils/flight_description.py", "flight_description.py")
        # Reuse the customer-pool token verifier rather than invent a travel-specific auth path.
        for name in ("customer_auth.py", "customer_session_config.py", "middleware.py", "response.py", "logging.py", "http_path.py", "ecommerce/travel_records.py", "ecommerce/reference_ids.py"):
            archive.write(f"amplify/functions/shared/lambda_utils/{name}", f"lambda_utils/{name}")
    return buffer.getvalue()


def deploy_lambda(zip_bytes: bytes) -> None:
    lam = boto3.client("lambda", region_name=REGION)
    env = {
        "AMADEUS_SECRET": SECRET_NAME,
        "AMADEUS_GATEWAY_URL": "https://api.amadeus.com",
        "TRAVEL_ALLOWED_ORIGINS": ",".join(ALLOWED_ORIGINS),
        "TRAVEL_DAILY_CAP_ENFORCE": "true",
        "TRAVEL_IP_PER_MINUTE": "10",
        "TRAVEL_TRUSTED_PROXY_CIDRS": ",".join(TRUSTED_PROXY_PEERS),
        "TRAVEL_LANDING_PAGE": LANDING_PAGE,
    }
    common = dict(Role=ROLE_ARN, Handler="handler.handler", Runtime="python3.15", Timeout=29,
                  MemorySize=256, Environment={"Variables": env})
    try:
        lam.get_function(FunctionName=FUNCTION_NAME)
    except lam.exceptions.ResourceNotFoundException:
        lam.create_function(FunctionName=FUNCTION_NAME, Code={"ZipFile": zip_bytes}, Publish=False,
                            Description="WECARE.DIGITAL public flight search (Amadeus Travel Builder)", **common)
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
                              "DetailedMetricsEnabled": True}  # travel route keys only; DefaultRouteSettings untouched
    if desired != settings:
        api.update_stage(ApiId=API_ID, StageName="prod", RouteSettings=desired)
        print(f"[api] throttled travel routes to {RATE_LIMIT:g} rps / burst {BURST_LIMIT}")
    source_arn = f"arn:aws:execute-api:{REGION}:{ACCOUNT}:{API_ID}/*/*/travel/*"
    for qualifier, sid in ((f"{FUNCTION_NAME}:{ALIAS_NAME}", "apigw-travel-live"), (FUNCTION_NAME, "apigw-travel")):
        try:
            lam.add_permission(FunctionName=qualifier, StatementId=sid, Action="lambda:InvokeFunction",
                               Principal="apigateway.amazonaws.com", SourceArn=source_arn)
            print(f"[lambda] granted API Gateway invoke on {qualifier}")
        except lam.exceptions.ResourceConflictException:
            pass


def ensure_travel_records() -> None:
    """Provision only the new ledger; never overwrite legacy orders/submissions."""
    db = boto3.client("dynamodb", region_name=REGION)
    name = "stack-wecare-digital-TravelCommerce"
    keys = [{"AttributeName": "referenceId", "KeyType": "HASH"}]
    indexes = [{"IndexName": index, "KeySchema": [{"AttributeName": field, "KeyType": "HASH"},
                {"AttributeName": "createdKey", "KeyType": "RANGE"}], "Projection": {"ProjectionType": "ALL"}}
               for index, field in (("customer-created-index", "customerId"), ("kind-created-index", "kind"))]
    try:
        table = db.describe_table(TableName=name)["Table"]
    except db.exceptions.ResourceNotFoundException:
        db.create_table(TableName=name, KeySchema=keys, BillingMode="PAY_PER_REQUEST",
                        AttributeDefinitions=[{"AttributeName": k, "AttributeType": "S"} for k in
                                              ("referenceId", "customerId", "kind", "createdKey")],
                        GlobalSecondaryIndexes=indexes, SSESpecification={"Enabled": True},
                        DeletionProtectionEnabled=True)
        db.get_waiter("table_exists").wait(TableName=name)
        table = db.describe_table(TableName=name)["Table"]
    if table["KeySchema"] != keys or {i["IndexName"] for i in table.get("GlobalSecondaryIndexes", [])} != {i["IndexName"] for i in indexes}:
        raise RuntimeError("Unexpected travel ledger schema")
    ttl = db.describe_time_to_live(TableName=name)["TimeToLiveDescription"]
    if ttl.get("TimeToLiveStatus") == "DISABLED":
        db.update_time_to_live(TableName=name, TimeToLiveSpecification={"Enabled": True, "AttributeName": "expiresAt"})
    elif ttl.get("AttributeName") != "expiresAt":
        raise RuntimeError("Unexpected travel ledger TTL")
    db.update_continuous_backups(TableName=name, PointInTimeRecoverySpecification={"PointInTimeRecoveryEnabled": True})


def main() -> None:
    print("=== deploy WECARE travel-flights ===")
    ensure_role_policy()
    if DRY_RUN:
        print("[dry-run] stopping before Lambda and API Gateway changes")
        return
    ensure_travel_records()
    time.sleep(8)  # IAM role propagation
    deploy_lambda(package())
    ensure_api_routes(ensure_alias())
    ensure_alarms()
    print("=== done ===\nEndpoints: https://wecare.digital/api/travel/{places,flights}")


if __name__ == "__main__":
    main()
