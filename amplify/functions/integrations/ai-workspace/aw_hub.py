"""Platform-hub READ tools served natively by the AI Workspace as `hub.<tool>`.
The hub adapters (Meta, WhatsApp, Instagram, catalogs, Pixel/CAPI diagnostics, Razorpay, Bing, OpenAI Ads, conversions reports,
Google Maps Platform, Sinch, Plivo, Amadeus, eCourts, SEO audit, GitHub, GitLab) are built with writes OFF, so only READ tools
exist. Each one is wrapped in a normal workspace ToolPolicy: the workspace pipeline authorizes (role, MFA, rate limit), validates
the arguments against the tool's schema, audits with a correlation id, and wraps the result as untrusted data. Tools that need the
owner's Google OAuth (Tag Manager, GA4, Search Console, Ads) stay in the Google MCP; Google service-account tools (BigQuery,
Merchant, Business Profile, Indexing, Vertex discovery) are not mounted here because this function's Google identity is the
inference-only service account.
Secrets are read lazily by NAME (Secrets Manager GetSecretValue on the exact ids in the role policy) when a tool runs.
"""
import os
from typing import Any, Callable, Dict, List, Tuple
import aw_exec as ex
import aw_policy as p
R = frozenset
# Same configuration the existing production integrations use (names and public endpoints only, never values).
DEFAULT_ENV = {
    "SINCH_SMS_SECRET": "wecare/sinch/sms", "SINCH_RCS_SECRET": "wecare/sinch/rcs",
    "SINCH_RCS_AUTH_URL": "https://auth.aclwhatsapp.com/realms/ipmessaging/protocol/openid-connect/token",
    "SINCH_RCS_API_BASE": "https://convapi.aclwhatsapp.com/v1/projects",
    "PLIVO_SECRET": "wecare/plivo/api",
    "AMADEUS_SECRET": "wecare/amadeus-travel-builder", "AMADEUS_GATEWAY_URL": "https://api.amadeus.com",
    "GITHUB_TOKEN_SECRET": "wecare/github-mcp-token",   # read-only fine-grained token {"token"}; tools say "not configured" until it exists
    "PLATFORM_HUB_ENV": "ai-workspace",
}
# Adapters whose output can contain customer, payment or call data: Admin with MFA only, data class "customer".
SENSITIVE_ADAPTERS = frozenset({"razorpay", "conversions", "plivo", "sinch"})
# WhatsApp account configuration (numbers, templates, Flows) is internal; message media is customer data.
SENSITIVE_TOOLS = frozenset({"meta_wa_media_info", "openai_ads_validate_events"})   # media is customer data; event validation can send customer events out
# Paid or quota-bound per call: marked metered so bulk "verify" runs skip them and the Explorer shows the cost class.
METERED_ADAPTERS = frozenset({"google-maps", "amadeus", "openai-ads"})
# Never mounted here (they need an identity this function does not have, or they are writes).
SKIP_ADAPTERS = frozenset({"google-tag-manager", "google-wif", "athena"})
PREFIX = "hub."
def _env() -> Dict[str, str]:
    env = dict(DEFAULT_ENV)
    env.update({k: v for k, v in os.environ.items() if k.startswith(("SINCH_", "PLIVO_", "AMADEUS_", "GITHUB_", "GITLAB_", "META_ALLOWED_"))})
    # Writes are never enabled in this mount, whatever the environment says.
    env["PLATFORM_HUB_WRITES"] = "disabled"
    env["PLATFORM_HUB_DIRECT_SMS"] = "disabled"
    env["PLATFORM_HUB_GOOGLE_SERVICES"] = "enabled"
    env.pop("GOOGLE_WIF_AUDIENCE", None)
    env.pop("GOOGLE_WIF_SERVICE_ACCOUNT", None)
    return env
def build_gateway(secrets=None, http=None):
    import ph_hub
    return ph_hub.build_gateway(_env(), secrets=secrets or ph_hub.SecretCache(), http=http, extra_services=True, google_services=True)
def _policy(spec) -> p.ToolPolicy:
    sensitive = spec.adapter in SENSITIVE_ADAPTERS or spec.name in SENSITIVE_TOOLS or spec.name.startswith(("razorpay_", "conversion", "plivo_", "sinch_"))
    return p.ToolPolicy(
        PREFIX + spec.name, p.READ, R({"Admin"}) if sensitive else R({"Admin", "Operator"}), ai_exposed=True,
        requires_mfa=True if sensitive else None, provider=spec.adapter, rate_per_minute=10 if sensitive else 20, timeout_s=20,
        sensitivity="customer" if sensitive else "internal", version="1.0.0",
        cost_class="metered" if spec.adapter in METERED_ADAPTERS else "free",
        description=spec.description[:300],
        permission="Platform hub read tool (%s). Read-only: write tools are not mounted. Credentials are read by name from Secrets Manager." % spec.adapter)
def build(gateway_factory: Callable[[], Any] = build_gateway) -> List[Tuple[p.ToolPolicy, Dict[str, Any], Callable]]:
    """(policy, schema, handler) triples. The gateway is built once per container; no secret is read and no network call is made
    while building. A tool whose name the workspace policy refuses is left out rather than renamed."""
    gw = gateway_factory()
    out = []
    for name, spec in sorted(gw.tools.items()):
        if spec.risk != "read" or spec.adapter in SKIP_ADAPTERS:
            continue
        try:
            pol = _policy(spec)
        except ValueError:
            continue
        def run(principal, args, _name=name):
            return gw.call(principal.subject, _name, dict(args or {}))   # a principal without a subject is a bug: fail loudly
        schema = dict(spec.input_schema)
        schema.setdefault("type", "object")
        schema.setdefault("properties", {})
        out.append((pol, schema, run))
    return out
def tool_names() -> List[str]:
    return [pl.name for pl, _, _ in build()]
__all__ = ["build", "build_gateway", "tool_names", "PREFIX", "ex"]
