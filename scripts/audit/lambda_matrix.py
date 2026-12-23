#!/usr/bin/env python3
"""Lambda reuse matrix (read-only): config, concurrency, aliases/versions, live vs $LATEST sha,
role policy reach (secrets/tables) and API routes. Output: <out>/lambda.json"""
import re
from audit_common import *

DEFAULT = ["wecare-waba-management", "wecare-outbound-whatsapp", "wecare-inbound-whatsapp",
           "wecare-conversation-meta", "wecare-whatsapp-template-management",
           "wecare-whatsapp-business-api", "wecare-whatsapp-analytics-export",
           "wecare-whatsapp-calling", "wecare-whatsapp-voice", "wecare-customer-whatsapp-auth",
           "wecare-marketing-ads", "wecare-razorpay-webhook", "wecare-razorpay-shipping-info",
           "wecare-razorpay-abandoned-checkout", "wecare-google-mcp",
           "wecare-dastavez-sonnet-Draft-updnGsllz0DD"]

def role_reach(iam, role):
    managed, inline, stmts = [], [], []
    for p in paginate(iam, "list_attached_role_policies", "AttachedPolicies", RoleName=role):
        managed.append(p["PolicyName"])
        v = iam.get_policy(PolicyArn=p["PolicyArn"])["Policy"]["DefaultVersionId"]
        doc = iam.get_policy_version(PolicyArn=p["PolicyArn"], VersionId=v)["PolicyVersion"]["Document"]
        stmts += doc["Statement"] if isinstance(doc["Statement"], list) else [doc["Statement"]]
    for n in paginate(iam, "list_role_policies", "PolicyNames", RoleName=role):
        inline.append(n)
        doc = iam.get_role_policy(RoleName=role, PolicyName=n)["PolicyDocument"]
        stmts += doc["Statement"] if isinstance(doc["Statement"], list) else [doc["Statement"]]
    secrets, tables, wild, other = set(), set(), [], set()
    for s in stmts:
        if s.get("Effect") != "Allow":
            continue
        acts = s.get("Action", []); acts = [acts] if isinstance(acts, str) else acts
        res = s.get("Resource", []); res = [res] if isinstance(res, str) else res
        for a in acts:
            svc = a.split(":")[0].lower()
            if svc == "secretsmanager":
                secrets.update(r for r in res)
            elif svc == "dynamodb":
                tables.update(res)
            elif svc not in ("logs", "xray"):
                other.add(svc)
            if a == "*" or a.endswith(":*") and "*" in res:
                wild.append(a + " on " + ",".join(res)[:60])
    shorten = lambda r: re.sub(r"^arn:aws:(secretsmanager|dynamodb):[^:]*:[^:]*:(secret:|table/)?", "", r)
    return {"managed": managed, "inline": inline,
            "secrets": sorted(map(shorten, secrets)), "tables": sorted(map(shorten, tables)),
            "other_services": sorted(other), "wildcards": sorted(set(wild))}

def main():
    p = parser(__doc__); p.add_argument("functions", nargs="*", default=DEFAULT)
    a = p.parse_args(); s = session(a.profile)
    lam, iam, apigw = client(s, "lambda"), client(s, "iam"), client(s, "apigatewayv2")
    integ = {i["IntegrationId"]: i.get("IntegrationUri", "") for i in paginate(apigw, "get_integrations", "Items", ApiId=API_ID)}
    routes = list(paginate(apigw, "get_routes", "Items", ApiId=API_ID))
    out = []
    for fn in a.functions:
        try:
            c = lam.get_function_configuration(FunctionName=fn)
        except lam.exceptions.ResourceNotFoundException:
            out.append({"name": fn, "missing": True}); continue
        r = {"name": fn, "runtime": c.get("Runtime"), "arch": c.get("Architectures"), "memory": c["MemorySize"],
             "timeout": c["Timeout"], "role": c["Role"].split("/")[-1], "latest_sha": c["CodeSha256"],
             "snapstart": c.get("SnapStart", {}).get("ApplyOn"), "last_modified": c["LastModified"],
             "layers": [l["Arn"].split(":")[-2] for l in c.get("Layers", [])],
             "env_keys": sorted(c.get("Environment", {}).get("Variables", {}))}
        r["reserved_concurrency"] = lam.get_function_concurrency(FunctionName=fn).get("ReservedConcurrentExecutions")
        al = {}
        for x in paginate(lam, "list_aliases", "Aliases", FunctionName=fn):
            q = lam.get_function_configuration(FunctionName=fn, Qualifier=x["Name"])
            al[x["Name"]] = {"version": x["FunctionVersion"], "sha": q["CodeSha256"]}
        r["aliases"] = al
        r["versions"] = len([v for v in paginate(lam, "list_versions_by_function", "Versions", FunctionName=fn) if v["Version"] != "$LATEST"])
        live = al.get("live", {}).get("sha")
        r["live_equals_latest"] = (live == r["latest_sha"]) if live else None
        try:
            r["function_url"] = lam.get_function_url_config(FunctionName=fn)["AuthType"]
        except Exception:
            r["function_url"] = None
        try:
            r["reach"] = role_reach(iam, r["role"])
        except Exception as e:
            r["reach"] = {"error": type(e).__name__}
        ids = {i for i, u in integ.items() if (":function:%s" % fn) in u}
        r["routes"] = sorted("%s [%s]" % (x["RouteKey"], x.get("AuthorizationType")) for x in routes
                             if x.get("Target", "").split("/")[-1] in ids)
        out.append(r)
    save(a.out, "lambda.json", {"date": today(), "functions": out})
    for r in out:
        if r.get("missing"): print(r["name"], "MISSING"); continue
        print(r["name"], r["runtime"], r["memory"], r["timeout"], "rc=%s" % r["reserved_concurrency"],
              "live=%s" % r["aliases"].get("live", {}).get("version"), "v=%d" % r["versions"],
              "live==latest:%s" % r["live_equals_latest"], "routes=%d" % len(r["routes"]))

main()
