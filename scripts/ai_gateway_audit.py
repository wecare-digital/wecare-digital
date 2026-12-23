#!/usr/bin/env python3
"""Unified AI gateway audit. Discovers models dynamically, never hardcodes an inventory, never invokes a model.

  ai_gateway_audit.py [--profile wecare-admin] [--principal-arn ROLE_ARN] [--out docs/platform-hub/ai-gateway-audit.json]

Three separate facts are reported per Bedrock model, because each can differ:
  catalog      listed by bedrock:ListFoundationModels / ListInferenceProfiles in this region
  entitlement  account authorization/agreement state from GetFoundationModelAvailability
  iam_invoke   what the principal's IAM policies allow for bedrock:InvokeModel (policy simulation only)
A real invocation is a paid test and is NOT made here (approval-gated; see docs/platform-hub/OWNER-ACTIONS.md).
Provider keys (OpenAI, Anthropic) are checked with the free GET /v1/models call. Only the HTTP status and a
model count are printed. Key values are never printed or written.
"""
import argparse
import json
import sys
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUT = ROOT / "docs" / "platform-hub" / "ai-gateway-audit.json"
# Secret name -> (JSON field candidates, verify URL, header builder). Names only; no values here.
PROVIDERS = {
    "openai": ("wecare/ai/openai", ("OPENAI_API_KEY", "api_key"), "https://api.openai.com/v1/models",
               lambda k: {"Authorization": f"Bearer {k}"}),
    "anthropic": ("wecare/ai/anthropic", ("api_key", "ANTHROPIC_API_KEY"), "https://api.anthropic.com/v1/models",
                  lambda k: {"x-api-key": k, "anthropic-version": "2023-06-01"}),
}
# Secrets that would back Gemini/Vertex. Presence of a field is reported; contents never are.
GOOGLE_AI_SECRETS = ("wecare/google/cloud", "wecare/seo/google-oauth")


def validate_provider(session, name):
    secret_id, fields, url, headers = PROVIDERS[name]
    sm = session.client("secretsmanager")
    try:
        body = json.loads(sm.get_secret_value(SecretId=secret_id)["SecretString"])
    except Exception as exc:  # noqa: BLE001
        return {"secret": secret_id, "state": "unreadable", "error": type(exc).__name__}
    key = next((body[f] for f in fields if body.get(f)), None)
    if not key:
        return {"secret": secret_id, "state": "no-key-field", "fields_present": sorted(body)}
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=headers(key)), timeout=20) as r:
            data = json.loads(r.read()).get("data", [])
        return {"secret": secret_id, "state": "authenticated", "http": r.status, "models_listed": len(data)}
    except urllib.error.HTTPError as exc:
        return {"secret": secret_id, "state": "rejected", "http": exc.code}
    except Exception as exc:  # noqa: BLE001
        return {"secret": secret_id, "state": "unreachable", "error": type(exc).__name__}


def principal_role_arn(session, override):
    if override:
        return override
    arn = session.client("sts").get_caller_identity()["Arn"]
    if ":assumed-role/" not in arn:
        return arn
    role = arn.split(":assumed-role/")[1].split("/")[0]
    return session.client("iam").get_role(RoleName=role)["Role"]["Arn"]


def invoke_allowed(session, principal, resource_arns):
    """Policy simulation: read-only. One call per ARN, because the simulator folds several ARNs of the same
    resource type into a single result row named with a template, so a batch cannot be mapped back."""
    from concurrent.futures import ThreadPoolExecutor
    from botocore.config import Config
    iam = session.client("iam", config=Config(retries={"max_attempts": 10, "mode": "adaptive"}))

    def one(arn):
        r = iam.simulate_principal_policy(PolicySourceArn=principal, ActionNames=["bedrock:InvokeModel"],
                                          ResourceArns=[arn])
        return arn, r["EvaluationResults"][0]["EvalDecision"]
    with ThreadPoolExecutor(max_workers=2) as pool:
        return dict(pool.map(one, resource_arns))


def bedrock_report(session, principal):
    b = session.client("bedrock")
    models = b.list_foundation_models()["modelSummaries"]
    profiles = b.list_inference_profiles(typeEquals="SYSTEM_DEFINED")["inferenceProfileSummaries"]
    region = session.region_name
    rows = []
    # Only text-output models that are ACTIVE are candidates for routing; the rest are catalogued by count.
    cand = [m for m in models if "TEXT" in m.get("outputModalities", []) and
            m.get("modelLifecycle", {}).get("status") == "ACTIVE"]
    arns = [f"arn:aws:bedrock:{region}::foundation-model/{m['modelId']}" for m in cand]
    decisions = invoke_allowed(session, principal, arns) if arns else {}
    for m, arn in zip(cand, arns):
        try:
            av = b.get_foundation_model_availability(modelId=m["modelId"])
            ent = {"authorization": av.get("authorizationStatus"), "agreement": av.get("agreementAvailability", {}).get("status"),
                   "entitlement": av.get("entitlementAvailability"), "region": av.get("regionAvailability")}
        except Exception as exc:  # noqa: BLE001
            ent = {"error": getattr(exc, "response", {}).get("Error", {}).get("Code", type(exc).__name__)}
        rows.append({"provider": m["providerName"], "model": m["modelId"], "catalog": True, "entitlement": ent,
                     "iam_invoke": decisions.get(arn, "unknown"),
                     "inference_types": m.get("inferenceTypesSupported", [])})
    by_provider = {}
    for r in rows:
        by_provider.setdefault(r["provider"], []).append(r)
    summary = {p: {"candidates": len(v),
                   "entitled": sum(1 for x in v if x["entitlement"].get("authorization") == "AUTHORIZED"),
                   "iam_allowed": sum(1 for x in v if x["iam_invoke"] == "allowed")} for p, v in sorted(by_provider.items())}
    return {"principal": principal, "region": region, "catalog_models": len(models),
            "system_inference_profiles": len(profiles), "text_candidates": len(rows), "by_provider": summary,
            "models": rows, "invocation_verified": False}


def google_ai_report(session):
    sm = session.client("secretsmanager")
    out = {}
    for sid in GOOGLE_AI_SECRETS:
        try:
            body = json.loads(sm.get_secret_value(SecretId=sid)["SecretString"])
            out[sid] = {"readable": True, "fields": sorted(body)}
        except Exception as exc:  # noqa: BLE001
            out[sid] = {"readable": False, "error": type(exc).__name__}
    has_gemini_key = any("gemini" in f.lower() or "generativelanguage" in f.lower()
                         for v in out.values() for f in v.get("fields", []))
    return {"secrets": out, "gemini_api_key_present": has_gemini_key,
            "vertex_path": "Workload Identity Federation -> wecare-google-mcp@wecaredigitalbw (no stored key)",
            "note": "Vertex AI access needs aiplatform.user on the WIF service account; not granted by default."}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--profile", default="wecare-admin")
    ap.add_argument("--region", default="us-east-1")
    ap.add_argument("--principal-arn")
    ap.add_argument("--out", default=str(DEFAULT_OUT))
    a = ap.parse_args(argv)
    import boto3
    s = boto3.Session(profile_name=a.profile, region_name=a.region)
    report = {"providers": {n: validate_provider(s, n) for n in PROVIDERS},
              "bedrock": bedrock_report(s, principal_role_arn(s, a.principal_arn)),
              "google": google_ai_report(s)}
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(report, indent=1, sort_keys=True) + "\n")
    for n, v in report["providers"].items():
        print(f"{n:<10} {v['state']}" + (f" http={v.get('http')}" if v.get("http") else ""))
    b = report["bedrock"]
    print(f"bedrock catalog={b['catalog_models']} profiles={b['system_inference_profiles']} text_candidates={b['text_candidates']}")
    for p, v in b["by_provider"].items():
        print(f"  {p:<14} {v}")
    print("Google AI secret summary written to", a.out, "(field names only; values are never read out)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
