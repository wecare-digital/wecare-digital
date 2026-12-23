#!/usr/bin/env python3
"""COMPLETED / HISTORICAL one-off: flight replacement cutover of 2026-12-21. Do not rerun.
The registry was staged and the Flight trigger is live for audience=all (SystemConfigTable, unchanged here).
Owner decision 2026-12-22: the manual launch guards (--verified-release, --handset-accepted, restricted
test audience phase) are retired for new travel features; they stay in this file only as a record.
Flight-only migration. Dry-run by default; do not apply without owner APPLY."""
import argparse
import hashlib
import json
import re
import time

import boto3

REGION = "us-east-1"
ACCOUNT = "775261844268"
REGISTRY = "stack-wecare-digital-FlowRegistryTable"
CONFIG = "stack-wecare-digital-SystemConfigTable"
OLD = "1701410018383986"
NEW = "1829483885020943"
NAME = "1-WA-WD-Flight"
CODE = "WD-F009-FLIGHT"
WABA = "2094615664435155"
BASE = {"audience": {"S": "all"}, "delivery": {"S": "whatsapp_results"},
        "enabled": {"BOOL": True}, "keywords": {"L": [{"S": "flight"}]}}
MIGRATION = "flight-cutover-20261221-1829483885020943"
ALIASES = ["flight","flights","flight search","search flight","search flights","find flights","find flight","flight ticket","flight tickets","flight fare","flight fares","book a flight","book flights","flight booking","fligth","fligt","air","air travel","air ticket","air tickets","air fare","air fares","air flight","हवाई टिकट","फ्लाइट","फ्लाइट टिकट","विमान टिकट","ফ্লাইট","বিমানের টিকিট"]
TARGET = BASE | {"keywords": {"L": [{"S": x} for x in ALIASES]}}

def key(flow_id):
    return {"flowId": {"S": flow_id}}

def config_key():
    return {"id": {"S": "flow_triggers_config"}}

def require(condition, message):
    if not condition:
        raise SystemExit("REFUSING: " + message)

def read(db, table, k):
    return db.get_item(TableName=table, Key=k, ConsistentRead=True).get("Item", {})

def verify_lock(cb):
    # Match the existing release lock's latest 20-build check.
    ids = cb.list_builds_for_project(projectName="wecare-release-automation", sortOrder="DESCENDING").get("ids", [])[:20]
    builds = cb.batch_get_builds(ids=ids) if ids else {"builds": []}
    require(not builds.get("buildsNotFound"), "release lock could not be established")
    require(not any(b["buildStatus"] == "IN_PROGRESS" for b in builds["builds"]), "release build in progress")

def config_update(current, desired):
    return {"Update": {"TableName": CONFIG, "Key": config_key(),
                       "UpdateExpression": "SET #cv.#cap = :desired",
                       "ConditionExpression": "#cv.#cap = :current",
                       "ExpressionAttributeNames": {"#cv": "configValue", "#cap": "flight_search"},
                       "ExpressionAttributeValues": {":current": {"M": current}, ":desired": {"M": desired}}}}

def expected_new(now):
    return {k: {"S": v} for k,v in {
        "flowId": NEW, "flowName": NAME, "metaName": NAME, "flowNumber": "F009",
        "flowCode": CODE, "flowType": "flight_search", "submissionPrefix": "WD-FLT",
        "entryMode": "keyword_interactive", "wabaId": WABA, "status": "PUBLISHED",
        "metaStatus": "PUBLISHED", "jsonVersion": "7.3", "dataApiVersion": "3.0",
        "migrationId": MIGRATION}.items()} | {"requiresPayment": {"BOOL": False},
        "createdAt": {"N": str(now)}, "updatedAt": {"N": str(now)}}

def replacement_matches(row):
    expected = expected_new(0)
    return all(row.get(k) == v for k,v in expected.items() if k not in {"createdAt","updatedAt"})

def make_plan(phase, old, new, current, sender_hash, now, expected_old_updated_at):
    disabled = BASE | {"enabled": {"BOOL": False}}
    if phase == "stage":
        require(current == BASE, "Flight trigger changed; re-audit")
        require(not new, "replacement already registered; re-audit")
        require(old.get("updatedAt") == {"N": expected_old_updated_at}, "old registry revision changed")
        for k,v in {"flowCode": CODE, "wabaId": WABA, "status": "PUBLISHED",
                    "metaStatus": "PUBLISHED", "flowType": "flight_search"}.items():
            require(old.get(k) == {"S":v}, "old registry identity changed: " + k)
        return [config_update(current, disabled),
                {"Put": {"TableName": REGISTRY, "Item": expected_new(now),
                         "ConditionExpression": "attribute_not_exists(flowId)"}},
                {"Update": {"TableName": REGISTRY, "Key": key(OLD),
                    "UpdateExpression": "SET #s=:retired, metaStatus=:retired, updatedAt=:now",
                    "ConditionExpression": "#s=:published AND metaStatus=:published AND flowCode=:code AND wabaId=:w AND updatedAt=:old",
                    "ExpressionAttributeNames": {"#s": "status"},
                    "ExpressionAttributeValues": {":retired":{"S":"DEPRECATED"},":published":{"S":"PUBLISHED"},
                        ":code":{"S":CODE},":w":{"S":WABA},":old":{"N":expected_old_updated_at},":now":{"N":str(now)}}}}]
    # These stages only touch the Flight trigger. Never reactivate the old asset.
    if phase == "stop":
        require(current.get("keywords") in (BASE["keywords"], TARGET["keywords"]) and current.get("delivery") == BASE["delivery"],
                "Flight trigger identity changed")
        return [config_update(current, current | {"enabled": {"BOOL": False}})]
    require(replacement_matches(new), "new registry contract does not match")
    # Owner decision 21 Dec 2026: the old WDF-1 registry row is removed completely.
    # Activation requires it to stay absent; historical submissions keep their original IDs.
    require(not old, "old registry row still present; remove it before activation")
    if phase == "test":
        require(current == disabled, "Flight must be paused before restricted activation")
        require(bool(re.fullmatch(r"[a-f0-9]{64}", sender_hash or "")), "approved sender SHA-256 required")
        desired = TARGET | {"audience":{"S":"test"}, "testSenderSha256":{"S":sender_hash}}
    else:
        require(current.get("audience")=={"S":"test"} and current.get("enabled")=={"BOOL": True}
                and current.get("keywords")==TARGET["keywords"] and current.get("delivery")==BASE["delivery"]
                and bool(re.fullmatch(r"[a-f0-9]{64}", current.get("testSenderSha256",{}).get("S",""))),
                "restricted test state is absent")
        desired = TARGET
    return [config_update(current, desired),
            {"ConditionCheck": {"TableName": REGISTRY, "Key":key(NEW),
                "ConditionExpression":"#s=:pub AND metaStatus=:pub AND flowCode=:code AND wabaId=:w",
                "ExpressionAttributeNames":{"#s":"status"},
                "ExpressionAttributeValues":{":pub":{"S":"PUBLISHED"},":code":{"S":CODE},":w":{"S":WABA}}}},
            {"ConditionCheck":{"TableName":REGISTRY,"Key":key(OLD),
                "ConditionExpression":"attribute_not_exists(flowId)"}}]

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--phase", choices=("stage","test","public","stop"), required=True)
    p.add_argument("--apply", action="store_true")
    p.add_argument("--expected-old-updated-at",default="1797764662")
    p.add_argument("--test-sender-sha256")
    p.add_argument("--verified-release",help="Exact verified production commit, required for activation")
    p.add_argument("--handset-accepted",action="store_true",help="Owner acceptance of actual restricted handset journey")
    args=p.parse_args()
    require(boto3.client("sts",region_name=REGION).get_caller_identity()["Account"]==ACCOUNT,
            "unexpected AWS account")
    db=boto3.client("dynamodb",region_name=REGION)
    cb=boto3.client("codebuild",region_name=REGION)
    verify_lock(cb)
    old=read(db,REGISTRY,key(OLD)); new=read(db,REGISTRY,key(NEW))
    current=read(db,CONFIG,config_key()).get("configValue",{}).get("M",{}).get("flight_search",{}).get("M",{})
    if args.phase in ("test","public"):
        require(bool(re.fullmatch(r"[a-f0-9]{40}",args.verified_release or "")), "verified production commit required")
        # This supplements, not replaces, scripts/release_exact_commit.py and deployed-source comparison.
        lam=boto3.client("lambda",region_name=REGION)
        for n, prior in (("wecare-inbound-whatsapp","314"),("wecare-whatsapp-business-api","532")):
            v=lam.get_alias(FunctionName=n,Name="live")
            require(v["FunctionVersion"]!=prior and not v.get("RoutingConfig",{}).get("AdditionalVersionWeights"),
                    n+" not fully switched from pre-cutover version")
    if args.phase=="public":
        require(args.handset_accepted, "owner handset acceptance is required")
    plan=make_plan(args.phase,old,new,current,args.test_sender_sha256,int(time.time()),args.expected_old_updated_at)
    # Do not print sender hashes or existing registry data in a plan.
    print(json.dumps({"phase":args.phase,"mode":"APPLY" if args.apply else "DRY_RUN",
                      "tables":sorted({next(iter(x.values()))["TableName"] for x in plan}),
                      "operations":[next(iter(x)) for x in plan],"flowIds":[OLD,NEW]},indent=2))
    if args.apply:
        verify_lock(cb)
        db.transact_write_items(TransactItems=plan)
        print("Transaction committed; verify the exact registry and runtime state independently.")

if __name__=="__main__":
    main()
