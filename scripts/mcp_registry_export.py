#!/usr/bin/env python3
"""Export the unified MCP tool registry (docs/platform-hub/TOOL-REGISTRY.json and .md).

One row per tool that EXISTS IN CODE today, across the three serving components:
  hub         platform-hub tools (mounted in wecare-google-mcp; extra services are built here for the export only)
  google-mcp  the six owner-OAuth Google tools (gm_tools.TOOLS)
  ai-workspace the ws.* tools (aw_tools.build_tools) with their ToolPolicy governance fields

Nothing is invented: a field the code does not enforce is exported as null, not as a default that would read like a control.
Health and last-success come from docs/platform-hub/evidence.json (live probes) and describe the SERVICE, because probes call the
provider API, not the tool itself. A tool is never labelled "operational" here; the capability matrix owns that word.

Offline and credential-free: it builds the gateways with stub secrets, stub HTTP and stub tokens and never calls a provider.
  python3 scripts/mcp_registry_export.py            write both files
  python3 scripts/mcp_registry_export.py --check    exit 1 when the committed files are stale
"""
import argparse
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
for sub in ("amplify/functions/shared", "amplify/functions/integrations/platform-hub",
            "amplify/functions/integrations/google-mcp", "amplify/functions/integrations/ai-workspace"):
    sys.path.insert(0, os.path.join(ROOT, sub))
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")

import ph_core as core  # noqa: E402
import ph_google_auth as ga  # noqa: E402
import ph_hub  # noqa: E402
import ph_registry  # noqa: E402

OUT_JSON = os.path.join(ROOT, "docs/platform-hub/TOOL-REGISTRY.json")
OUT_MD = os.path.join(ROOT, "docs/platform-hub/TOOL-REGISTRY.md")
EVIDENCE = os.path.join(ROOT, "docs/platform-hub/evidence.json")
MATRIX = os.path.join(ROOT, "docs/platform-hub/capability-matrix.json")
SCHEMA_VERSION = 1
GENERIC_OUTPUT = {"type": "object", "description": "JSON object. No per-tool output schema is declared in code yet."}
# adapter id used by ToolSpec -> capability-matrix service id and where the credential lives (names only, never values)
ADAPTER_SERVICE = {
    "google-tag-manager": "google-tag-manager", "google-wif": "google-cloud", "schema-org": "schema-seo",
    "bing-webmaster": "bing-webmaster", "indexnow": "indexnow", "meta-ads": "meta-ads", "openai-ads": "openai-ads",
    "razorpay": "razorpay", "google-analytics": "google-ga4", "google-search-console": "google-search-console",
    "google-ads": "google-ads", "athena": "aws-data-analytics",
}
CREDENTIAL_OVERRIDE = {
    "google-tag-manager": "owner OAuth (tagmanager.readonly) for reads; WIF service account wecare-google-mcp@ for writes",
    "google-cloud": "AWS role wecare-google-mcp-role -> Google Workload Identity Federation (no key)",
    "schema-seo": "none (public HTTP, host allow-list)",
    "indexnow": "secret wecare/indexnow {key} + key file on the site",
    "google-ga4": "owner OAuth (secret wecare/google/mcp-oauth holds only the client secret)",
    "google-search-console": "owner OAuth (secret wecare/google/mcp-oauth holds only the client secret)",
    "google-ads": "owner OAuth + developer token (secret wecare/google/ads)",
    "aws-data-analytics": "Lambda execution role (workgroup wecare-analytics-governed only)",
}


def _stub_gateway():
    class Secrets:
        def get(self, name):
            return {"key": "x" * 40} if "approval" in name else {}

    class Tokens(ga.TokenProvider):
        def token(self, scopes):  # pragma: no cover - never called
            raise RuntimeError("registry export never calls a provider")

    class Verifier:  # never called: the export only lists tools
        def verify(self, message, signature):  # pragma: no cover
            return False
    return ph_hub.build_gateway(environ={"PLATFORM_HUB_WRITES": "enabled", "PLATFORM_HUB_ENV": "registry-export"}, secrets=Secrets(),
                                http=object(), reader_tokens=Tokens(), writer_tokens=Tokens(), extra_services=True,
                                google_services=True, verifier=Verifier(), nonce_store=core.NonceStore())


def _deployed_gateway():
    """The tool set `wecare-google-mcp` actually mounts: the same builder call as gm_hub._gateway, with the live environment's
    switches (no PLATFORM_HUB_* flags, WIF variables set). Every other hub tool exists in code but is not served."""
    class Tokens(ga.TokenProvider):
        def token(self, scopes):  # pragma: no cover - never called
            raise RuntimeError("registry export never calls a provider")
    return ph_hub.build_gateway(environ={"GOOGLE_WIF_AUDIENCE": "//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/p/providers/q", "GOOGLE_WIF_SERVICE_ACCOUNT": "export@export.iam.gserviceaccount.com"},
                                secrets=type("S", (), {"get": lambda self, n: {}})(), http=object(), reader_tokens=Tokens())
def _service_index():
    desc = {d.id: d for d in ph_registry.DESCRIPTORS}
    matrix = {}
    if os.path.exists(MATRIX):
        for r in json.load(open(MATRIX)):
            matrix[r["id"]] = r
    return desc, matrix


def _evidence_last_ok():
    last = {}
    if os.path.exists(EVIDENCE):
        for e in json.load(open(EVIDENCE)):
            if e.get("ok") and e.get("kind") == "live" and e.get("stage") in ("authenticated", "tested"):
                last[e["service"]] = max(last.get(e["service"], 0), int(e["at"]))
    return last


def _health(service, matrix, last_ok):
    row = matrix.get(service)
    if not row:
        return {"service": service, "stage": "unknown", "lastLiveProbeOkAt": None, "blockers": ["service not in capability matrix"]}
    return {"service": service, "stage": row["stage"], "lastLiveProbeOkAt": last_ok.get(service),
            "blockers": row["blockers"][:2]}


def _credential(service, desc):
    if service in CREDENTIAL_OVERRIDE:
        return CREDENTIAL_OVERRIDE[service]
    d = desc.get(service)
    if d is not None and d.secrets:
        return "Secrets Manager: " + ", ".join(s[0] for s in d.secrets)
    return d.auth_mode if d is not None else None


def _deployment(mounted):
    return {"mounted": bool(mounted), "note": "served by the live Lambda" if mounted else
            "code only: not mounted on the live Lambda (needs an owner-approved environment flag, secret access or IAM)"}
def build_registry():
    desc, matrix = _service_index()
    last_ok = _evidence_last_ok()
    rows = []
    gw = _stub_gateway()
    mounted = set(_deployed_gateway().tools)
    for name, spec in _deployed_gateway().tools.items():
        gw.tools.setdefault(name, spec)   # a tool mounted live must be in the registry even if the full export gateway lacks it
    for spec in gw.tools.values():
        service = ADAPTER_SERVICE.get(spec.adapter, spec.adapter)
        mcp = spec.mcp_definition()
        rows.append({
            "id": spec.name, "provider": service, "servedBy": "google-mcp (platform hub)",
            "description": spec.description, "inputSchema": mcp["inputSchema"], "outputSchema": GENERIC_OUTPUT,
            "credentialLocator": _credential(service, desc),
            "permissions": "owner-only MCP session (OAuth); write classes need PLATFORM_HUB_WRITES=enabled",
            "classification": "read" if spec.risk == core.READ else "write", "risk": spec.risk,
            "approval": {"required": spec.risk != core.READ, "kind": None if spec.risk == core.READ else "signed one-use token bound to tool + exact arguments (5 min)"},
            "rateLimit": None, "costControl": None,
            "health": _health(service, matrix, last_ok),
            "lastSuccessfulExecution": {"scope": "service probe (provider API), not this tool", "at": last_ok.get(service)},
            "audit": {"correlationId": False, "sink": "hub AuditLog (tool, risk, argument hash, decision, outcome)"},
            "modes": ["direct"],
            "deployment": _deployment(spec.name in mounted),
        })
    import gm_tools
    gm_map = {"ga4": "google-ga4", "gsc": "google-search-console", "ads": "google-ads"}
    for t in gm_tools.TOOLS:
        service = gm_map[t["name"].split("_", 1)[0]]
        rows.append({
            "id": t["name"], "provider": service, "servedBy": "google-mcp",
            "description": t.get("description", ""), "inputSchema": t["inputSchema"], "outputSchema": GENERIC_OUTPUT,
            "credentialLocator": _credential(service, desc),
            "permissions": "owner Google OAuth session; arguments validated before any Google call",
            "classification": "read", "risk": "read", "approval": {"required": False, "kind": None},
            "rateLimit": None, "costControl": None,
            "health": _health(service, matrix, last_ok),
            "lastSuccessfulExecution": {"scope": "service probe (operator service account), not this tool", "at": last_ok.get(service)},
            "audit": {"correlationId": False, "sink": "Lambda log event per call"},
            "modes": ["direct"],
            "deployment": _deployment(True),
        })
    import aw_tools
    import aw_hub
    class _NoSecrets:
        def get(self, name):
            return {}
        def get_text(self, name):
            return ""
    ws = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [], budget_view=lambda s, a: {},
                              aws_clients=lambda svc: None, hub_tools=lambda: aw_hub.build(lambda: aw_hub.build_gateway(_NoSecrets(), object())))
    for name, tool in sorted(ws.items()):
        pol = tool.policy
        mfa = pol.requires_mfa if pol.requires_mfa is not None else pol.risk != "read"
        service = "aws-core"
        rows.append({
            "id": name, "provider": pol.provider or "aws", "servedBy": "ai-workspace",
            "description": pol.description, "inputSchema": tool.schema, "outputSchema": GENERIC_OUTPUT,
            "credentialLocator": "Lambda execution role wecare-ai-workspace-role (no secret read)",
            "permissions": pol.permission, "roles": sorted(pol.roles), "requiresMfa": bool(mfa),
            "classification": "read" if pol.risk == "read" else "write", "risk": pol.risk,
            "approval": {"required": pol.risk != "read", "kind": None if pol.risk == "read" else "DynamoDB approval, human Admin + MFA, not the requester"},
            "rateLimit": {"perMinute": getattr(pol, "rate_per_minute", None), "scope": "per user"},
            "costControl": None,
            "health": _health(service, matrix, last_ok),
            "lastSuccessfulExecution": {"scope": "see /ws-ai/executions (audit log)", "at": None},
            "audit": {"correlationId": True, "sink": "AuditLogsTable via record_audit, intent row first"},
            "modes": ["ai" if pol.ai_exposed else None, "direct", "workflow"],
        })
        rows[-1]["modes"] = [m for m in rows[-1]["modes"] if m]
        rows[-1]["deployment"] = _deployment(True)
    rows.sort(key=lambda r: (r["provider"], r["id"]))
    return {"schemaVersion": SCHEMA_VERSION, "count": len(rows), "tools": rows,
            "notFound": "Providers with no tool yet are listed in docs/platform-hub/MCP-COMPLETION-20261224.md (gap list)."}


def render_md(reg):
    out = ["# Unified MCP tool registry", "",
           "Generated by `scripts/mcp_registry_export.py` from code. %d tools. Fields the code does not enforce are `null`, never a default. `Live = no` means the tool exists in code but the deployed Lambda does not serve it." % reg["count"], "",
           "| Tool | Provider | Served by | Live | Class | Risk | Approval | MFA | Rate/min | Service stage |",
           "|---|---|---|---|---|---|---|---|---|---|"]
    for r in reg["tools"]:
        out.append("| `%s` | %s | %s | %s | %s | %s | %s | %s | %s | %s |" % (
            r["id"], r["provider"], r["servedBy"], "yes" if r["deployment"]["mounted"] else "no", r["classification"], r["risk"], "yes" if r["approval"]["required"] else "no",
            {True: "yes", False: "no", None: "n/a"}[r.get("requiresMfa")], (r.get("rateLimit") or {}).get("perMinute") or "-", r["health"]["stage"]))
    return "\n".join(out) + "\n"


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args(argv)
    reg = build_registry()
    js, md = json.dumps(reg, indent=1, sort_keys=True) + "\n", render_md(reg)
    if args.check:
        stale = [p for p, c in ((OUT_JSON, js), (OUT_MD, md)) if not os.path.exists(p) or open(p).read() != c]
        if stale:
            print("stale: " + ", ".join(os.path.relpath(p, ROOT) for p in stale))
            return 1
        return 0
    open(OUT_JSON, "w").write(js)
    open(OUT_MD, "w").write(md)
    print("wrote %d tools" % reg["count"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
