"""Assembles the gateway and exposes MCP-shaped helpers.

Mount into the existing wecare-google-mcp server (no second MCP server, no second OAuth):

    import ph_hub
    HUB = ph_hub.build_gateway()
    # tools/list : gm_tools.TOOLS + HUB.list_tools()
    # tools/call : if name in HUB.tools: ph_hub.mcp_call(HUB, owner, name, arguments)
"""
import json
import os
import time
from typing import Any, Dict, Optional

import ph_core as core
import ph_google_auth as ga
import ph_gtm
import ph_openai_ads
import ph_razorpay
import ph_schema
from ph_core import Gateway, HubError

MAX_RESULT_CHARS = 100_000
SECRET_TTL = 300


class SecretCache:
    def __init__(self, client=None):
        self._client, self._cache = client, {}

    def get(self, name: str) -> Optional[Dict[str, Any]]:
        hit = self._cache.get(name)
        if hit and hit[1] > time.time():
            return hit[0]
        if self._client is None:
            import boto3
            self._client = boto3.client("secretsmanager")
        try:
            raw = self._client.get_secret_value(SecretId=name).get("SecretString") or "{}"
            data = json.loads(raw)
        except Exception as e:  # noqa: BLE001
            if type(e).__name__ == "ResourceNotFoundException":
                return None
            raise HubError("secret %s unavailable" % name)
        self._cache[name] = (data, time.time() + SECRET_TTL)
        return data


def build_gateway(environ=None, secrets: Optional[SecretCache] = None, http: Optional[core.Http] = None,
                  reader_tokens: Optional[ga.TokenProvider] = None, writer_tokens: Optional[ga.TokenProvider] = None,
                  nonce_table=None, audit_sink=None, extra_services: bool = False, site_fetch=None,
                  analytics=None) -> Gateway:
    """Assemble the tool set.

    reader_tokens : token source for READ tools. In the MCP server this is the owner's OAuth token
                    (tagmanager.readonly), so reads need no service account at all.
    writer_tokens : token source for WRITE tools. Only ever a service account via Workload Identity
                    Federation, never the owner token. Write tools are not even listed unless writes
                    are enabled AND an approval key exists AND a writer is configured.
    analytics     : an ph_analytics.AnalyticsAdapter. Left off in the MCP mount until the Lambda role is granted
                    Athena/Glue/S3 read access (owner approval).
    extra_services: also register OpenAI Ads and Razorpay tools (they need secrets the owner-only MCP
                    role does not currently have, so the MCP mount leaves this off).
    """
    env = environ if environ is not None else os.environ
    secrets = secrets or SecretCache()
    http = http or core.Http()
    if writer_tokens is None and env.get("GOOGLE_WIF_AUDIENCE") and env.get("GOOGLE_WIF_SERVICE_ACCOUNT"):
        writer_tokens = ga.WifTokenProvider(env["GOOGLE_WIF_AUDIENCE"], env["GOOGLE_WIF_SERVICE_ACCOUNT"],
                                            env.get("AWS_REGION", "us-east-1"), http)
    wif = writer_tokens
    reader_tokens = reader_tokens or writer_tokens
    writes = env.get("PLATFORM_HUB_WRITES", "disabled") == "enabled"
    key = None
    if writes:  # the approval key is only read when writes are on
        raw = (secrets.get(env.get("PLATFORM_HUB_APPROVAL_SECRET", "wecare/platform-hub/approval-key")) or {}).get("key", "")
        key = raw.encode() if isinstance(raw, str) and len(raw) >= 32 else None
    nonces = core.DynamoNonceStore(nonce_table) if nonce_table is not None else core.NonceStore()
    writes_on = writes and key is not None and writer_tokens is not None
    gw = Gateway(approval_key=key, writes_enabled=writes_on, nonces=nonces, audit=core.AuditLog(audit_sink))
    containers = [c.strip() for c in env.get("GTM_ALLOWED_CONTAINERS", "").split(",") if c.strip()] or list(ph_gtm.DEFAULT_CONTAINERS)
    gtm = None
    if reader_tokens is not None:
        gtm = ph_gtm.GtmReader(reader_tokens, http, containers, site_fetch=site_fetch)
        for t in gtm.tools():
            gw.register(t)
    if wif is not None and isinstance(wif, ga.WifTokenProvider):
        gw.register(federation_check_tool(wif, http))
    if writes_on:
        for t in ph_gtm.GtmWriter(writer_tokens, http, containers).tools():
            gw.register(t)
    for t in ph_schema.SchemaAdapter(site_fetch).tools():  # read-only, no credentials
        gw.register(t)
    if analytics is not None:
        for t in analytics.tools():
            gw.register(t)
    if extra_services:
        import ph_bing
        import ph_meta
        for t in ph_bing.BingAdapter(lambda: (secrets.get("wecare/bing/api") or {}).get("api_key", ""),
                                     lambda: (secrets.get("wecare/indexnow") or {}).get("key", ""), http,
                                     lambda: (secrets.get("wecare/bing/api") or {}).get("site_url", "")).tools():
            gw.register(t)
        for t in ph_meta.MetaAdsAdapter(lambda: secrets.get("wecare/meta-system-user-token") or {}, http).tools():
            gw.register(t)
        oai = ph_openai_ads.OpenAiAdsAdapter(
            lambda: (secrets.get("wecare/openai-conversions-api") or {}).get("api_key", ""), http, gtm)
        for t in oai.tools():
            if t.name == "openai_ads_audit_tracking" and gtm is None:
                continue
            gw.register(t)
        rzp = ph_razorpay.RazorpayAdapter(lambda: secrets.get("wecare/razorpay/api") or {}, http)
        for t in rzp.tools():
            gw.register(t)
        import ph_conversions
        for t in ph_conversions.Reconciler(
                rzp, _attempt_store(env), _conversion_ledger(env), http,
                openai_key_fn=lambda: (secrets.get("wecare/openai-conversions-api") or {}).get("api_key", ""),
                meta_secret_fn=lambda: secrets.get("wecare/meta-system-user-token") or {},
                ga4_secret_fn=lambda: (secrets.get(env["GA4_MP_SECRET"]) or {}) if env.get("GA4_MP_SECRET") else {},
                meta_dataset_id=env.get("META_CAPI_DATASET_ID", ""),
                google_ads_conversion_action=env.get("GOOGLE_ADS_PURCHASE_CONVERSION_ACTION", ""),
                microsoft_conversion_name=env.get("MICROSOFT_UET_PURCHASE_GOAL", "")).tools():
            gw.register(t)
    return gw


class _Unconfigured:
    def by_reference(self, _ref):
        raise HubError("payment attempt table is not configured (env PAYMENT_ATTEMPTS_TABLE)")


def _table(name: str):
    import boto3
    return boto3.resource("dynamodb").Table(name)


def _attempt_store(env):
    import ph_conversions
    name = env.get("PAYMENT_ATTEMPTS_TABLE", "")
    return ph_conversions.DynamoAttemptStore(_table(name)) if name else _Unconfigured()


def _conversion_ledger(env):
    import ph_conversions
    name = env.get("CONVERSIONS_LEDGER_TABLE", "")
    return ph_conversions.DynamoLedger(_table(name)) if name else None


TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo"


def federation_check_tool(wif: ga.TokenProvider, http: core.Http) -> core.ToolSpec:
    """READ tool that proves the AWS role -> Workload Identity Federation -> service account chain works.
    It mints a 15-minute token for the userinfo.email scope only, asks Google who it belongs to and returns the
    service-account email and remaining lifetime. The token itself is never returned or logged."""
    def run(args):
        if args:
            raise HubError("unexpected argument: " + sorted(args)[0])
        token = wif.token(["https://www.googleapis.com/auth/userinfo.email"])
        status, info = http.request("POST", TOKENINFO_URL, form={"access_token": token})
        if status != 200 or not isinstance(info, dict) or not info.get("email"):
            raise HubError("Google did not recognise the federated token (HTTP %s)" % status)
        return {"federated": True, "serviceAccount": info["email"], "scope": info.get("scope"),
                "expiresInSeconds": int(info.get("expires_in", 0))}
    return core.ToolSpec("platform_federation_check", "google-wif",
                         "Prove the AWS role to Google service-account federation works (returns the service account email and token lifetime, never the token).",
                         core.READ, core.object_schema({}), run)


def mcp_call(gw: Gateway, actor: str, name: str, arguments: Any) -> Dict[str, Any]:
    """Run a tool and return an MCP tools/call result. Errors become isError content."""
    args = dict(arguments) if isinstance(arguments, dict) else arguments
    approval = args.pop("approval_token", None) if isinstance(args, dict) else None
    try:
        out = gw.call(actor, name, args, approval)
        text = json.dumps(out, separators=(",", ":"), ensure_ascii=False)
        if len(text) > MAX_RESULT_CHARS:
            text = text[:MAX_RESULT_CHARS] + "\n...[truncated]"
        return {"content": [{"type": "text", "text": text}], "isError": False}
    except HubError as e:
        return {"content": [{"type": "text", "text": str(e)}], "isError": True}
