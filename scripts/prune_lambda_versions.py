#!/usr/bin/env python3
"""Bounded Lambda version retention. Plan by default; deletes only with --apply.

For each function, keep:
  * the newest KEEP published versions (default 10), which covers release rollback;
  * every version an alias points at, including weighted-routing and documented rollback versions;
  * rollback references in retained published-version descriptions;
  * every version owned by a CloudFormation stack (AWS::Lambda::Version);
  * every version referenced by a qualified ARN in an event-source mapping, an EventBridge or
    EventBridge Scheduler target, an API Gateway (HTTP or REST) integration, an SNS
    subscription, a function URL, an async invoke config or provisioned concurrency.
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
from pathlib import Path

import boto3
from botocore.exceptions import ClientError

REGION = "us-east-1"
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
        blobs.append(m.get("FunctionArn", ""))
    events = session.client("events")
    for rule in _paginate(events, "list_rules", "Rules"):
        blobs += [t.get("Arn", "") for t in events.list_targets_by_rule(Rule=rule["Name"]).get("Targets", [])]
    scheduler = session.client("scheduler")
    for sch in _paginate(scheduler, "list_schedules", "Schedules"):
        detail = scheduler.get_schedule(Name=sch["Name"], GroupName=sch.get("GroupName", "default"))
        blobs.append(detail.get("Target", {}).get("Arn", ""))
    apigw2 = session.client("apigatewayv2")
    for api in apigw2.get_apis().get("Items", []):
        blobs += [i.get("IntegrationUri", "") for i in _paginate(apigw2, "get_integrations", "Items", ApiId=api["ApiId"])]
    apigw = session.client("apigateway")
    for api in _paginate(apigw, "get_rest_apis", "items"):
        for res in _paginate(apigw, "get_resources", "items", restApiId=api["id"], embed=["methods"]):
            for method in (res.get("resourceMethods") or {}).values():
                blobs.append(str((method.get("methodIntegration") or {}).get("uri", "")))
    sns = session.client("sns")
    blobs += [s.get("Endpoint", "") for s in _paginate(sns, "list_subscriptions", "Subscriptions")]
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


def protected_versions(fn: str, refs: dict[str, set[str]]) -> set[str]:
    keep = set(refs.get(fn, set()))
    for alias in _paginate(lam, "list_aliases", "Aliases", FunctionName=fn):
        keep.add(alias["FunctionVersion"])
        keep |= set((alias.get("RoutingConfig") or {}).get("AdditionalVersionWeights", {}))
        keep |= description_rollbacks(alias.get("Description", ""))
    for cfg in _paginate(lam, "list_function_event_invoke_configs", "FunctionEventInvokeConfigs", FunctionName=fn):
        keep.add(cfg["FunctionArn"].rsplit(":", 1)[-1])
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
                versions, protected_versions(fn, refs) | set(manual.get(fn, [])), args.keep)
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
                versions, protected_versions(fn, fresh_refs) | set(manual.get(fn, [])), args.keep)
            if missing or {v["Version"] for v in fresh} != {v["Version"] for v in plans[fn]}:
                print(f"{fn}: reference or release drift; no deletions")
                return 2
        for fn, doomed in plans.items():
            for v in doomed:
                if v["Version"] in protected_versions(fn, fresh_refs):
                    raise RuntimeError(f"{fn}: newly protected version; stop")
                lam.delete_function(FunctionName=fn, Qualifier=v["Version"])
        print(f"Deleted {total_delete} reviewed versions")
    return 0


if __name__ == "__main__":
    sys.exit(main())
