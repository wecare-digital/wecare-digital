#!/usr/bin/env python3
"""Limited production OpenTelemetry canary for ONE Lambda function.

Publishes a separate version of the function with the AWS Lambda Layer for OpenTelemetry
(tracing only: OTEL_AWS_APPLICATION_SIGNALS_ENABLED=false, spans go to X-Ray through the
function's existing Active tracing). The `live` alias is never moved, so no customer request
reaches the canary; $LATEST is restored to its exact previous Layers/Environment straight after
publishing, so a later release cannot carry the canary settings to `live`.

The canary and the current live version are then invoked with the same harmless probes
(an unauthenticated API Gateway-shaped GET -> 401, and an internal FAQ query -> 200), and
cold/warm duration, memory, function errors and X-Ray trace arrival are compared.

Usage: python scripts/otel_lambda_canary.py [--function wecare-faq-handler] [--layer-version 35]
Cleanup: aws lambda delete-function --function-name <fn> --qualifier <canary version>
"""
from __future__ import annotations

import argparse
import base64
import json
import re
import time

import boto3

REGION = "us-east-1"
LAYER = "arn:aws:lambda:us-east-1:615299751070:layer:AWSOpenTelemetryDistroPython"
OTEL_ENV = {"AWS_LAMBDA_EXEC_WRAPPER": "/opt/otel-instrument",
            "OTEL_AWS_APPLICATION_SIGNALS_ENABLED": "false"}

lam = boto3.client("lambda", region_name=REGION)
xray = boto3.client("xray", region_name=REGION)


def probes(path: str) -> list[dict]:
    api = {"httpMethod": "GET", "path": path, "headers": {},
           "requestContext": {"apiId": "zllr9lrg7j", "domainName": "probe.invalid",
                              "http": {"method": "GET", "sourceIp": "192.0.2.1", "path": path}}}
    internal = {"httpMethod": "GET", "path": path, "queryStringParameters": {"query": "invoice", "maxResults": "1"}}
    return [(api, 401), (internal, 200)]


def invoke(fn: str, qualifier: str, event: dict) -> dict:
    r = lam.invoke(FunctionName=fn, Qualifier=qualifier, LogType="Tail", Payload=json.dumps(event).encode())
    tail = base64.b64decode(r["LogResult"]).decode(errors="replace")
    body = json.loads(r["Payload"].read() or b"{}")
    rep = re.search(r"REPORT .*?Duration: ([\d.]+) ms.*?Max Memory Used: (\d+) MB(?:.*?Init Duration: ([\d.]+) ms)?", tail, re.S)
    return {"status": body.get("statusCode") if isinstance(body, dict) else None,
            "functionError": r.get("FunctionError"),
            "durationMs": float(rep.group(1)) if rep else None,
            "maxMemoryMb": int(rep.group(2)) if rep else None,
            "initMs": float(rep.group(3)) if rep and rep.group(3) else None,
            "logErrors": [l[:200] for l in tail.splitlines() if re.search(r"Traceback|ERROR|Exception", l)]}


def run(fn: str, qualifier: str, path: str) -> list[dict]:
    out = []
    for i in range(3):
        for event, expected in probes(path):
            res = invoke(fn, qualifier, event)
            res.update(round=i, expected=expected)
            out.append(res)
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--function", default="wecare-faq-handler")
    ap.add_argument("--layer-version", type=int, default=35)
    ap.add_argument("--path", default="/faq")
    args = ap.parse_args()
    fn = args.function
    live = lam.get_function_configuration(FunctionName=fn, Qualifier="live")
    latest = lam.get_function_configuration(FunctionName=fn)
    if latest["CodeSha256"] != live["CodeSha256"] or latest["Role"] != live["Role"]:
        raise SystemExit("$LATEST differs from live (code or role); release first")
    if live.get("TracingConfig", {}).get("Mode") != "Active":
        raise SystemExit("X-Ray tracing must be Active on the function")
    before_layers = [l["Arn"] for l in latest.get("Layers") or []]
    before_env = dict((latest.get("Environment") or {}).get("Variables") or {})
    layer = f"{LAYER}:{args.layer_version}"

    lam.update_function_configuration(FunctionName=fn, Layers=before_layers + [layer],
                                      Environment={"Variables": {**before_env, **OTEL_ENV}})
    lam.get_waiter("function_updated_v2").wait(FunctionName=fn)
    try:
        canary = lam.publish_version(FunctionName=fn, CodeSha256=live["CodeSha256"],
                                     Description=f"OTel canary (layer v{args.layer_version}); never aliased live")["Version"]
    finally:
        lam.update_function_configuration(FunctionName=fn, Layers=before_layers,
                                          Environment={"Variables": before_env})
        lam.get_waiter("function_updated_v2").wait(FunctionName=fn)
    restored = lam.get_function_configuration(FunctionName=fn)
    assert [l["Arn"] for l in restored.get("Layers") or []] == before_layers
    assert dict((restored.get("Environment") or {}).get("Variables") or {}) == before_env
    lam.get_waiter("published_version_active").wait(FunctionName=fn, Qualifier=canary)
    assert lam.get_alias(FunctionName=fn, Name="live")["FunctionVersion"] == live["Version"]

    started = time.time()
    results = {"function": fn, "liveVersion": live["Version"], "canaryVersion": canary, "layer": layer,
               "runtime": live["Runtime"], "live": run(fn, live["Version"], args.path),
               "canary": run(fn, canary, args.path)}
    time.sleep(30)
    traces = xray.get_trace_summaries(StartTime=started - 5, EndTime=time.time() + 5,
                                      FilterExpression=f'service("{fn}")')["TraceSummaries"]
    results["xrayTraces"] = len(traces)
    results["latestRestored"] = True
    results["liveAliasUnchanged"] = True
    print(json.dumps(results, indent=1))
    ok = all(r["functionError"] is None and r["status"] == r["expected"] and not r["logErrors"]
             for r in results["canary"])
    print("CANARY", "PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
