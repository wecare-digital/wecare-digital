"""Initial tool catalog. Read-only, metadata-level tools over existing AWS resources.

Deliberately small: every tool here is READ, so nothing in this slice can change state. State-changing
tools (campaign edits, budgets, refunds) are added one at a time, each with a policy, an approval
flow and tests, and only after the owner approves the individual capability.
"""
import time
from typing import Any, Callable, Dict, Optional

import aw_aws_tools as aws_tools
import aw_exec as ex
import aw_knowledge as knowledge
import aw_policy as p
import aw_providers as providers
import aw_safety as safety

R = frozenset
OBJ = {"type": "object", "properties": {}, "additionalProperties": False}


_S, _I, _B = {"type": "string"}, {"type": "integer"}, {"type": "boolean"}
_NOTE = {"type": "string"}
# Output schemas describe `result.data` (the pipeline wraps it in an untrusted-content envelope). Tools added elsewhere may omit one.
OUTPUT_SCHEMAS: Dict[str, Dict[str, Any]] = {
    "ws.providers_status": {"type": "object", "properties": {"providers": {"type": "array", "items": {"type": "object", "properties": {
        "id": _S, "status": _S}, "required": ["id", "status"]}}}, "required": ["providers"]},
    "ws.ai_usage_summary": {"type": "object", "properties": {"sampled": _I, "scope": {"type": "string", "enum": ["all", "own"]}, "note": _NOTE,
        "byModel": {"type": "object", "additionalProperties": {"type": "object", "properties": {"calls": _I, "costMicroUsd": _I}}}},
        "required": ["sampled", "byModel", "scope"]},
    "ws.audit_recent": {"type": "object", "properties": {"note": _NOTE, "events": {"type": "array", "items": {"type": "object", "properties": {
        "timestamp": _S, "action": _S, "userId": _S, "resourceType": _S, "resourceId": _S}}}}, "required": ["events"]},
    "ws.provider_probes": {"type": "object", "properties": {"freshnessSeconds": _I, "note": _NOTE, "probes": {"type": "array", "items": {
        "type": "object", "properties": {"provider": _S, "ok": _B, "at": {"type": ["integer", "null"]}, "ageSeconds": {"type": ["integer", "null"]},
        "fresh": _B, "model": {"type": ["string", "null"]}, "latencyMs": {"type": ["integer", "null"]}, "detail": _S}, "required": ["provider", "ok"]}}},
        "required": ["probes"]},
    "ws.integrations_catalog": {"type": "object", "properties": {"note": _NOTE, "integrations": {"type": "array", "items": {
        "type": "object", "properties": {"id": _S, "name": _S, "servedBy": _S, "auth": _S, "tools": {"type": "array", "items": _S}},
        "required": ["id", "name", "servedBy"]}}}, "required": ["integrations"]},
    "ws.knowledge_search": {"type": "object", "properties": {"query": _S, "note": _NOTE, "corpus": {"type": "object"}, "results": {"type": "array", "items": {
        "type": "object", "properties": {"source": _S, "heading": _S, "score": {"type": "number"}, "text": _S}, "required": ["source", "text"]}}},
        "required": ["results"]},
    "ws.ai_budget_status": {"type": "object", "properties": {"day": _S, "month": _S, "currency": _S, "available": _B,
        "own": {"type": "object", "properties": {"spentToday": _I, "dailyLimit": {"type": ["integer", "null"]}}},
        "global": {"type": "object", "properties": {"spentToday": _I, "dailyLimit": {"type": ["integer", "null"]}, "spentThisMonth": _I,
                                                    "monthlyLimit": {"type": ["integer", "null"]}}}}},
}
def build_tools(secret_exists: Callable[[str], Any], secret_ids: Callable[[], Dict[str, str]], probes: Callable[[], Dict[str, Any]],
                enabled: Callable[[], Dict[str, bool]], usage_rows: Callable[[int], list],
                audit_rows: Callable[[int], list], budget_view: Optional[Callable[[str, bool], Dict[str, Any]]] = None,
                aws_clients: Optional[Callable[[str], Any]] = None, hub_tools: Optional[Callable[[], list]] = None) -> Dict[str, ex.Tool]:
    def providers_status(principal, args):
        return {"providers": providers.provider_status(secret_exists, probes(), enabled(), None, secret_ids())}

    def usage_summary(principal, args):
        rows = [r for r in usage_rows(args.get("limit", 200)) if r.get("kind", "request") == "request"]  # not conversation rows
        if principal.role != "Admin":      # global usage is an administrator view; others see only their own calls
            rows = [r for r in rows if r.get("userId") == principal.subject]
        by_model: Dict[str, Dict[str, int]] = {}
        for r in rows:
            m = by_model.setdefault(str(r.get("model", "unknown")), {"calls": 0, "costMicroUsd": 0})
            m["calls"] += 1
            m["costMicroUsd"] += int(r.get("costMicroUsd", 0) or 0)
        return {"sampled": len(rows), "byModel": by_model,
                "scope": "all" if principal.role == "Admin" else "own",
                "note": "Sampled from the AI interactions table; empty until AI conversations are enabled."}

    def audit_recent(principal, args):
        rows = audit_rows(args.get("limit", 50))
        return {"note": "Unordered sample of up to the requested number of audit rows, not the latest.", "events": [{k: r.get(k) for k in ("timestamp", "action", "userId", "resourceType", "resourceId")}
                           for r in rows]}

    def provider_probes(principal, args):
        out = []
        now = int(time.time())
        for pid, p_ in sorted((probes() or {}).items()):
            if isinstance(p_, dict):
                at = p_.get("at") if isinstance(p_.get("at"), int) else None
                out.append({"provider": pid, "ok": bool(p_.get("ok")), "at": at, "ageSeconds": (now - at) if at else None,
                            "fresh": bool(at and now - at <= providers.PROBE_MAX_AGE), "model": p_.get("model"),
                            "latencyMs": p_.get("latencyMs"), "detail": str(p_.get("detail", ""))[:200]})
        return {"probes": out, "freshnessSeconds": providers.PROBE_MAX_AGE,
                "note": "Recorded results of real minimal inference calls; a provider with no row has never been probed."}
    def budget_status(principal, args):
        return budget_view(principal.subject, principal.role == "Admin") if budget_view else {"available": False}
    def integrations_catalog(principal, args):
        return {"integrations": [dict(i) for i in INTEGRATIONS],
                "note": "Where each approved integration is served. Only tools listed in this catalog with servedBy=ai-workspace run here; "
                        "the others run in the Google MCP (platform hub) under its own OAuth/WIF identity and approvals."}
    def knowledge_search(principal, args):
        return knowledge.search(args["query"], args.get("limit", 5))
    lim = lambda hi: {"type": "object", "properties": {"limit": {"type": "integer", "minimum": 1, "maximum": hi}},  # noqa: E731
                      "additionalProperties": False}
    tools = [
        (p.ToolPolicy("ws.providers_status", p.READ, R({"Admin", "Operator"}), ai_exposed=True, provider="aws-secrets", requires_mfa=True,
                      description="AI provider credential metadata and last live-probe result",
                      permission="Reads secret NAMES and existence only. Never reads secret values."), OBJ, providers_status),
        (p.ToolPolicy("ws.ai_usage_summary", p.READ, R({"Admin", "Operator", "Viewer"}), ai_exposed=True, version="1.2.0",
                      description="AI call counts and cost by model",
                      permission="Reads the AI interactions table (counts and cost only, no prompts). Administrators see all users; everyone else sees only their own calls."), lim(500), usage_summary),
        (p.ToolPolicy("ws.audit_recent", p.READ, R({"Admin"}), requires_mfa=True, sensitivity="customer", rate_per_minute=10,
                      description="Most recent audit events",
                      permission="Administrators only. Reads action, actor, resource; details are not returned."), lim(200), audit_recent),
        (p.ToolPolicy("ws.provider_probes", p.READ, R({"Admin", "Operator"}), requires_mfa=True, provider="aws", rate_per_minute=20,
                      description="Live provider probe evidence (result, time, model, latency, sanitised detail)",
                      permission="Reads the ai.providerProbes setting only. Running a new probe is POST /ws-ai/providers/test (Admin)."), OBJ, provider_probes),
        (p.ToolPolicy("ws.integrations_catalog", p.READ, R({"Admin", "Operator", "Viewer"}), provider="aws", rate_per_minute=20,
                      description="Approved platform integrations and where each is served",
                      permission="Static metadata. No credential, account or customer data is read."), OBJ, integrations_catalog),
        (p.ToolPolicy("ws.knowledge_search", p.READ, R({"Admin", "Operator", "Viewer"}), ai_exposed=True, provider="wecare", rate_per_minute=30,
                      description="Search the bundled platform documentation (architecture, MCP, providers, owner actions) and return cited passages",
                      permission="Reads a read-only document bundle shipped in this function. No database, secret or customer data is read."),
         {"type": "object", "properties": {"query": {"type": "string", "minLength": 2, "maxLength": knowledge.MAX_QUERY},
                                           "limit": {"type": "integer", "minimum": 1, "maximum": 8}}, "required": ["query"], "additionalProperties": False},
         knowledge_search),
    ]
    if budget_view is not None:
        tools.append((p.ToolPolicy("ws.ai_budget_status", p.READ, R({"Admin", "Operator"}), provider="aws", rate_per_minute=20,
                                   description="AI spend today and this month against the configured limits",
                                   permission="Reads the aiws:budget:* counters (amounts only). Administrators see the global totals; everyone sees their own daily spend."),
                      OBJ, budget_status))
    if aws_clients is not None:      # read-only AWS tools (aw_aws_tools); absent => not registered
        tools.extend(aws_tools.build(aws_clients))
    if hub_tools is not None:        # platform-hub READ tools (aw_hub), served here as hub.<name>
        tools.extend(hub_tools())
    return {pol.name: ex.Tool(pol, schema, fn, OUTPUT_SCHEMAS.get(pol.name)) for pol, schema, fn in tools}
# Approved integration scope (platform hub, 23-24 Dec 2026). Excluded integrations and Cloudflare are deliberately absent, and the
# retired Workspace MCP is not listed. servedBy says which component runs the tools; "planned" means no tool is implemented yet.
AWS_TOOL_NAMES = aws_tools.tool_names()
INTEGRATIONS = (
    {"id": "aws", "name": "AWS (this account)", "servedBy": "ai-workspace", "tools": ["ws.providers_status", "ws.ai_usage_summary", "ws.audit_recent", "ws.provider_probes", "ws.ai_budget_status"], "auth": "Lambda execution role"},
    {"id": "aws-read", "name": "AWS read-only inventory (Lambda, API Gateway, CloudWatch, DynamoDB metadata, S3 metadata, Athena governed queries, Glue, EventBridge, Scheduler)",
     "servedBy": "ai-workspace", "tools": AWS_TOOL_NAMES, "auth": "Lambda execution role (needs the policy in infra/ai-workspace-aws-tools.policy.json)"},
    {"id": "bedrock", "name": "Amazon Bedrock", "servedBy": "ai-workspace", "tools": ["chat"], "auth": "Lambda execution role"},
    {"id": "google-vertex", "name": "Google Vertex AI (Gemini on Vertex)", "servedBy": "ai-workspace", "tools": ["chat"], "auth": "AWS -> Google Workload Identity Federation"},
    {"id": "ga4", "name": "Google Analytics 4", "servedBy": "google-mcp", "tools": ["ga4_list_properties", "ga4_run_report"], "auth": "owner Google OAuth"},
    {"id": "search-console", "name": "Google Search Console", "servedBy": "google-mcp", "tools": ["gsc_list_sites", "gsc_search_analytics"], "auth": "owner Google OAuth"},
    {"id": "google-ads", "name": "Google Ads", "servedBy": "google-mcp", "tools": ["ads_list_customers", "ads_search"], "auth": "owner Google OAuth + developer token"},
    {"id": "gtm", "name": "Google Tag Manager", "servedBy": "google-mcp (platform hub)", "tools": ["gtm read tools; writes need PLATFORM_HUB_WRITES and a signed approval"], "auth": "Workload Identity Federation"},
    {"id": "bigquery", "name": "BigQuery", "servedBy": "google-mcp (federation self-test only)", "tools": [], "auth": "Workload Identity Federation"},
    {"id": "google-cloud", "name": "Google Cloud (project wecaredigitalbw)", "servedBy": "google-mcp (federation self-test only)", "tools": [], "auth": "Workload Identity Federation"},
    {"id": "meta", "name": "Meta (Ads, Pages, Instagram, WhatsApp Business, catalogs, Pixel and CAPI)", "servedBy": "ai-workspace", "tools": ["hub.meta_*"], "auth": "stored Meta system-user token (read tools; writes not mounted)"},
    {"id": "razorpay", "name": "Razorpay and captured-payment conversion reports", "servedBy": "ai-workspace", "tools": ["hub.razorpay_*", "hub.conversion_*"], "auth": "stored Razorpay key (Admin + MFA, read only)"},
    {"id": "openai-ads", "name": "OpenAI Ads / conversions", "servedBy": "ai-workspace", "tools": ["hub.openai_ads_*"], "auth": "secret wecare/openai-conversions-api (not created yet: tools answer not configured)"},
    {"id": "bing", "name": "Bing Webmaster and IndexNow", "servedBy": "ai-workspace", "tools": ["hub.bing_*", "hub.indexnow_verify_key"], "auth": "stored Bing key; IndexNow key not created yet"},
    {"id": "business-apis", "name": "Sinch, Plivo, Amadeus, eCourts India, Google Maps Platform, SEO audit", "servedBy": "ai-workspace", "tools": ["hub.sinch_*", "hub.plivo_*", "hub.amadeus_*", "hub.ecourts_*", "hub.maps_*", "hub.seo_*", "hub.schema_*"], "auth": "stored keys (Plivo and Sinch: Admin + MFA). eCourts has no API contract yet"},
    {"id": "microsoft-ads", "name": "Microsoft Advertising and UET", "servedBy": "not connected", "tools": [], "auth": "no credential exists yet"},
    {"id": "gitlab", "name": "GitHub and GitLab", "servedBy": "ai-workspace", "tools": ["hub.github_*", "hub.gitlab_*"], "auth": "no read token stored yet: tools answer not configured"},
    {"id": "whatsapp-business", "name": "WhatsApp Business (WABAs, numbers, templates, Flows, calling)", "servedBy": "ai-workspace", "tools": ["hub.meta_waba_*", "hub.meta_wa_*"], "auth": "stored Meta system-user token (Admin + MFA)"},
    )


__all__ = ["build_tools", "safety"]
