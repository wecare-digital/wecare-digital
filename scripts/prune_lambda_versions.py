#!/usr/bin/env python3
"""Bounded Lambda version retention. Plan by default; deletes only with --apply.

For each function, keep:
  * the newest KEEP published versions (default 10), which covers release rollback;
  * every version an alias points at, including weighted-routing and documented rollback versions,
    plus the published version immediately before each alias target (rollback);
  * every version whose description mentions rollback, and rollback references in retained descriptions;
  * every version published in the last RECENT_DAYS (default 7) days;
  * every version owned by a CloudFormation stack (AWS::Lambda::Version);
  * every version referenced by a qualified ARN in an event-source mapping, an EventBridge or
    EventBridge Scheduler target, an API Gateway (HTTP or REST) integration, an SNS
    subscription, a function URL, an async invoke config or destination, provisioned concurrency,
    an API authorizer, a Cognito trigger, an S3 notification, a CloudFront Lambda@Edge association,
    a Step Functions definition, an EventBridge Pipe, an ALB Lambda target, a log subscription or an
    SES receipt rule. Rules on every event bus are read.
Everything older and unreferenced is listed (plan). $LATEST is never touched. Apply is
blocked for the whole selected fleet if a lookup or documented rollback reference is missing.
An explicit reviewed JSON reference inventory is required for --apply; direct invokers and
operator runbooks are not discoverable solely from service APIs.

Usage:
  prune_lambda_versions.py [--keep N] [--apply] [function ...]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

REGION = "us-east-1"
RECENT_DAYS = 7
session = boto3.session.Session(region_name=REGION)
lam = session.client("lambda")

QUALIFIED = re.compile(r"arn:aws:lambda:[a-z0-9-]+:\d{12}:function:([A-Za-z0-9_-]+):(\d+)\b")


def _paginate(client, op, key, **kw):
    for page in client.get_paginator(op).paginate(**kw):
        yield from page.get(key, [])


def external_references() -> dict[str, set[str]]:
    """function name -> numeric versions referenced by qualified ARN anywhere we can see."""
    refs: dict[str, set[str]] = {}
    blobs: list[str] = []
    for m in _paginate(lam, "list_event_source_mappings", "EventSourceMappings"):
        blobs.append(json.dumps(m, default=str))
    events = session.client("events")
    for bus in events.list_event_buses()["EventBuses"]:
        for rule in _paginate(events, "list_rules", "Rules", EventBusName=bus["Name"]):
            blobs += [t.get("Arn", "") for t in
                      events.list_targets_by_rule(Rule=rule["Name"], EventBusName=bus["Name"]).get("Targets", [])]
    scheduler = session.client("scheduler")
    for sch in _paginate(scheduler, "list_schedules", "Schedules"):
        detail = scheduler.get_schedule(Name=sch["Name"], GroupName=sch.get("GroupName", "default"))
        blobs.append(detail.get("Target", {}).get("Arn", ""))
    apigw2 = session.client("apigatewayv2")
    for api in apigw2.get_apis().get("Items", []):
        blobs += [i.get("IntegrationUri", "") for i in _paginate(apigw2, "get_integrations", "Items", ApiId=api["ApiId"])]
        blobs += [json.dumps(a, default=str) for a in _paginate(apigw2, "get_authorizers", "Items", ApiId=api["ApiId"])]
    apigw = session.client("apigateway")
    for api in _paginate(apigw, "get_rest_apis", "items"):
        blobs += [json.dumps(a, default=str) for a in _paginate(apigw, "get_authorizers", "items", restApiId=api["id"])]
        for res in _paginate(apigw, "get_resources", "items", restApiId=api["id"], embed=["methods"]):
            for method in (res.get("resourceMethods") or {}).values():
                blobs.append(str((method.get("methodIntegration") or {}).get("uri", "")))
    sns = session.client("sns")
    blobs += [s.get("Endpoint", "") for s in _paginate(sns, "list_subscriptions", "Subscriptions")]
    cognito = session.client("cognito-idp")
    for pool in _paginate(cognito, "list_user_pools", "UserPools", MaxResults=60):
        blobs.append(json.dumps(cognito.describe_user_pool(UserPoolId=pool["Id"])["UserPool"].get("LambdaConfig", {})))
    s3 = session.client("s3")
    for bucket in s3.list_buckets()["Buckets"]:
        blobs.append(json.dumps(s3.get_bucket_notification_configuration(Bucket=bucket["Name"]), default=str))
    cloudfront = session.client("cloudfront")
    for page in cloudfront.get_paginator("list_distributions").paginate():
        for dist in (page.get("DistributionList") or {}).get("Items") or []:
            blobs.append(json.dumps(cloudfront.get_distribution_config(Id=dist["Id"])["DistributionConfig"], default=str))
    sfn = session.client("stepfunctions")
    for machine in _paginate(sfn, "list_state_machines", "stateMachines"):
        blobs.append(sfn.describe_state_machine(stateMachineArn=machine["stateMachineArn"])["definition"])
    pipes = session.client("pipes")
    for pipe in _paginate(pipes, "list_pipes", "Pipes"):
        blobs.append(json.dumps(pipes.describe_pipe(Name=pipe["Name"]), default=str))
    elbv2 = session.client("elbv2")
    for group in _paginate(elbv2, "describe_target_groups", "TargetGroups"):
        if group.get("TargetType") == "lambda":
            blobs += [d["Target"]["Id"] for d in
                      elbv2.describe_target_health(TargetGroupArn=group["TargetGroupArn"])["TargetHealthDescriptions"]]
    logs = session.client("logs")
    for grp in _paginate(logs, "describe_log_groups", "logGroups"):
        blobs += [f.get("destinationArn", "") for f in
                  _paginate(logs, "describe_subscription_filters", "subscriptionFilters", logGroupName=grp["logGroupName"])]
    try:
        blobs.append(json.dumps(session.client("ses").describe_active_receipt_rule_set(), default=str))
    except ClientError as exc:
        if exc.response["Error"]["Code"] != "AccessDeniedException":
            raise
    # Versions owned by CloudFormation stacks (AWS::Lambda::Version, or a Lambda::Alias whose
    # FunctionVersion is a stack-managed version) must stay, or the stack drifts.
    cfn = session.client("cloudformation")
    live = ("CREATE_COMPLETE", "UPDATE_COMPLETE", "UPDATE_ROLLBACK_COMPLETE", "IMPORT_COMPLETE")
    for st in _paginate(cfn, "list_stacks", "StackSummaries", StackStatusFilter=list(live)):
        for res in _paginate(cfn, "list_stack_resources", "StackResourceSummaries", StackName=st["StackName"]):
            if res["ResourceType"] in ("AWS::Lambda::Version", "AWS::Lambda::Alias"):
                blobs.append(res.get("PhysicalResourceId", ""))
    for text in blobs:
        for fn, ver in QUALIFIED.findall(text or ""):
            refs.setdefault(fn, set()).add(ver)
    return refs


def description_rollbacks(description: str) -> set[str]:
    """Explicit rollback references are operational dependencies, not mere comments."""
    return set(re.findall(r"(?i)\brollback\s*(?::|to)?\s*v(?:ersion\s*)?(\d+)\b", description or ""))


def retention_plan(versions: list[dict], protected: set[str], keep_count: int):
    newest = sorted(versions, key=lambda v: int(v["Version"]), reverse=True)
    existing = {v["Version"] for v in newest}
    keep = set(protected) | {v["Version"] for v in newest[:keep_count]}
    keep |= {v["Version"] for v in newest if re.search(r"(?i)roll[- ]?back", v.get("Description") or "")}
    # Preserve rollback targets documented by any retained version, transitively.
    while True:
        additional = set()
        for row in newest:
            if row["Version"] in keep:
                additional |= description_rollbacks(row.get("Description", ""))
        if additional <= keep:
            break
        keep |= additional
    missing = keep - existing
    return keep, missing, [v for v in newest if v["Version"] not in keep]


def previous_published(version: str, published: list[str]) -> set[str]:
    """The published version immediately before `version` (the rollback target)."""
    if not version.isdigit():
        return set()
    older = [int(v) for v in published if v.isdigit() and int(v) < int(version)]
    return {str(max(older))} if older else set()
def recent_versions(versions: list[dict], now: datetime, days: int = RECENT_DAYS) -> set[str]:
    cutoff = now - timedelta(days=days)
    out = set()
    for v in versions:
        modified = v.get("LastModified")
        if not modified:
            out.add(v["Version"])  # unknown publish time: keep
            continue
        when = datetime.strptime(modified, "%Y-%m-%dT%H:%M:%S.%f%z")
        if when >= cutoff:
            out.add(v["Version"])
    return out
def protected_versions(fn: str, refs: dict[str, set[str]], versions: list[dict]) -> set[str]:
    keep = set(refs.get(fn, set()))
    published = [v["Version"] for v in versions]
    keep |= recent_versions(versions, datetime.now(timezone.utc))
    for alias in _paginate(lam, "list_aliases", "Aliases", FunctionName=fn):
        keep.add(alias["FunctionVersion"])
        keep |= set((alias.get("RoutingConfig") or {}).get("AdditionalVersionWeights", {}))
        for target in {alias["FunctionVersion"], *(alias.get("RoutingConfig") or {}).get("AdditionalVersionWeights", {})}:
            keep |= previous_published(target, published)
        keep |= description_rollbacks(alias.get("Description", ""))
    for cfg in _paginate(lam, "list_function_event_invoke_configs", "FunctionEventInvokeConfigs", FunctionName=fn):
        keep.add(cfg["FunctionArn"].rsplit(":", 1)[-1])
        keep |= {ver for name, ver in QUALIFIED.findall(json.dumps(cfg.get("DestinationConfig", {}))) if name == fn}
    for cfg in _paginate(lam, "list_provisioned_concurrency_configs", "ProvisionedConcurrencyConfigs", FunctionName=fn):
        keep.add(cfg["FunctionArn"].rsplit(":", 1)[-1])
    for url in _paginate(lam, "list_function_url_configs", "FunctionUrlConfigs", FunctionName=fn):
        keep.add(url["FunctionArn"].rsplit(":", 1)[-1])
    return {v for v in keep if v.isdigit()}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep", type=int, default=10)
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--reviewed-references", type=Path, help="JSON mapping every selected function to manually verified direct/runbook version references")
    ap.add_argument("functions", nargs="*")
    args = ap.parse_args()
    if args.keep < 3:
        print("refusing --keep below 3")
        return 2
    names = args.functions or [f["FunctionName"] for f in _paginate(lam, "list_functions", "Functions")]
    refs = external_references()
    manual = {}
    if args.reviewed_references:
        manual = json.loads(args.reviewed_references.read_text())
        if not isinstance(manual, dict) or any(
                not isinstance(rows, list) or any(not isinstance(v, str) or not v.isdigit() for v in rows)
                for rows in manual.values()):
            print("Invalid reviewed reference inventory")
            return 2
    if args.apply and (not args.reviewed_references or not set(names) <= set(manual)):
        print("Refusing apply: review direct invocations and documented rollback references for every selected function first")
        return 2
    total_delete = total_bytes = 0
    plans = {}
    failures = []
    for fn in sorted(names):
        try:
            versions = [v for v in _paginate(lam, "list_versions_by_function", "Versions", FunctionName=fn)
                        if v["Version"].isdigit()]
            keep, missing, doomed = retention_plan(
                versions, protected_versions(fn, refs, versions) | set(manual.get(fn, [])), args.keep)
        except ClientError as exc:
            failures.append(fn)
            print(f"{fn}: skipped ({exc.response['Error']['Code']})")
            continue
        if missing:
            failures.append(fn)
            print(f"{fn}: BLOCKED missing protected version(s) {sorted(missing, key=int)}; recover or correct rollback evidence")
            continue
        plans[fn] = doomed
        size = sum(v.get("CodeSize", 0) for v in doomed)
        total_delete += len(doomed)
        total_bytes += size
        if doomed:
            print(f"{fn}: {len(versions)} versions, keep {len(versions) - len(doomed)} "
                  f"(protected {sorted(keep, key=int)[-6:]}...), candidate {len(doomed)} ({size / 1e6:.1f} MB)")
    print(f"TOTAL candidates {total_delete} versions, {total_bytes / 1e9:.2f} GB; blocked functions {len(failures)}")
    if failures:
        print("No deletions: unresolved references or inventory errors")
        return 2
    if args.apply:
        # Re-read all references and plans before deleting anything; concurrent releases
        # or alias changes invalidate the reviewed plan rather than widening it.
        fresh_refs = external_references()
        for fn in sorted(names):
            versions = [v for v in _paginate(lam, "list_versions_by_function", "Versions", FunctionName=fn)
                        if v["Version"].isdigit()]
            _, missing, fresh = retention_plan(
                versions, protected_versions(fn, fresh_refs, versions) | set(manual.get(fn, [])), args.keep)
            if missing or {v["Version"] for v in fresh} != {v["Version"] for v in plans[fn]}:
                print(f"{fn}: reference or release drift; no deletions")
                return 2
        for fn, doomed in plans.items():
            # Re-read this function's versions and aliases immediately before its batch.
            current = [v for v in _paginate(lam, "list_versions_by_function", "Versions", FunctionName=fn)
                       if v["Version"].isdigit()]
            _, _, again = retention_plan(
                current, protected_versions(fn, fresh_refs, current) | set(manual.get(fn, [])), args.keep)
            if {v["Version"] for v in again} < {v["Version"] for v in doomed}:
                doomed = again  # only ever narrows
            elif {v["Version"] for v in again} != {v["Version"] for v in doomed}:
                raise RuntimeError(f"{fn}: drift before batch; stop")
            for v in doomed:
                if v["Version"] in protected_versions(fn, fresh_refs, current):
                    raise RuntimeError(f"{fn}: newly protected version; stop")
                lam.delete_function(FunctionName=fn, Qualifier=v["Version"])
                time.sleep(0.2)
        print(f"Deleted {total_delete} reviewed versions")
    return 0


if __name__ == "__main__":
    sys.exit(main())
