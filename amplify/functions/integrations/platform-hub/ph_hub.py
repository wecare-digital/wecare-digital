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
    def get_text(self, name: str) -> str:
        """A secret stored as a bare string (not JSON), e.g. the Amadeus key. Empty when absent. Never logged."""
        if self._client is None:
            import boto3
            self._client = boto3.client("secretsmanager")
        try:
            return (self._client.get_secret_value(SecretId=name).get("SecretString") or "").strip()
        except Exception as e:  # noqa: BLE001
            if type(e).__name__ == "ResourceNotFoundException":
                return ""
            raise HubError("secret %s unavailable" % name)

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
                  verifier=None, nonce_store: Optional[core.NonceStore] = None, kms_client=None,
                  analytics=None, google_services: bool = False) -> Gateway:
    """Assemble the tool set.

    reader_tokens : token source for READ tools. In the MCP server this is the owner's OAuth token
                    (tagmanager.readonly), so reads need no service account at all.
    writer_tokens : token source for WRITE tools. Only ever a service account via Workload Identity
                    Federation, never the owner token. Write tools are not even listed unless writes
                    are enabled AND a KMS verifier, environment name, nonce table and writer are configured.
    analytics     : an ph_analytics.AnalyticsAdapter. Left off in the MCP mount until the Lambda role is granted
                    Athena/Glue/S3 read access (owner approval).
    google_services: also register the Google read tools (BigQuery, Merchant Center, Business Profile, Vertex AI model
                    discovery, Maps Platform, Indexing). Off unless the argument or PLATFORM_HUB_GOOGLE_SERVICES=enabled
                    is set, so the owner-only MCP mount is unchanged. The service-account tools use only the WIF
                    token provider (`writer_tokens` / GOOGLE_WIF_*), never the owner OAuth token; if none is
                    configured they are not registered. Maps reads its key from secret wecare/google-maps by name.
    extra_services: also register OpenAI Ads and Razorpay tools (they need secrets the owner-only MCP
                    role does not currently have, so the MCP mount leaves this off).
    """
    env = environ if environ is not None else os.environ
    google_services = google_services or env.get("PLATFORM_HUB_GOOGLE_SERVICES", "disabled") == "enabled"
    secrets = secrets or SecretCache()
    http = http or core.Http()
    if writer_tokens is None and env.get("GOOGLE_WIF_AUDIENCE") and env.get("GOOGLE_WIF_SERVICE_ACCOUNT"):
        writer_tokens = ga.WifTokenProvider(env["GOOGLE_WIF_AUDIENCE"], env["GOOGLE_WIF_SERVICE_ACCOUNT"],
                                            env.get("AWS_REGION", "us-east-1"), http)
    wif = writer_tokens
    reader_tokens = reader_tokens or writer_tokens
    writes = env.get("PLATFORM_HUB_WRITES", "disabled") == "enabled"
    # Approvals are verified with a KMS asymmetric key (kms:Verify only; the function cannot sign).
    # Writes need ALL of: flag, verifier, environment name, a one-use nonce table, a writer identity.
    # `verifier` / `nonce_store` are explicit injection points for tests; production code never
    # falls back to an in-memory nonce store.
    hub_env = env.get("PLATFORM_HUB_ENV", "")
    if writes and verifier is None and env.get("PLATFORM_HUB_APPROVAL_KMS_KEY_ID"):
        if kms_client is None:
            import boto3
            kms_client = boto3.client("kms")
        verifier = core.KmsVerifier(kms_client, env["PLATFORM_HUB_APPROVAL_KMS_KEY_ID"])
    nonces = nonce_store if nonce_store is not None else (core.DynamoNonceStore(nonce_table) if nonce_table is not None else None)
    writes_on = writes and verifier is not None and bool(hub_env) and nonces is not None and writer_tokens is not None
    gw = Gateway(approval_verifier=verifier if writes_on else None, env_name=hub_env, writes_enabled=writes_on, nonces=nonces, audit=core.AuditLog(audit_sink))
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
    if google_services:
        import ph_bigquery
        import ph_business_profile
        import ph_indexing
        import ph_maps
        import ph_merchant
        import ph_vertex
        for t in ph_maps.MapsAdapter(lambda: (secrets.get("wecare/google-maps") or {}).get("api_key", ""), http).tools():
            gw.register(t)
        if wif is not None:
            for adapter in (ph_bigquery.BigQueryAdapter, ph_merchant.MerchantAdapter, ph_business_profile.BusinessProfileAdapter,
                            ph_vertex.VertexAdapter, ph_indexing.IndexingAdapter):
                for t in adapter(wif, http).tools():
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
        import ph_meta_platform
        meta_platform = ph_meta_platform.MetaPlatformAdapter(
            lambda: secrets.get("wecare/meta-system-user-token") or {}, http,
            lambda: secrets.get("wecare/meta/payments") or {},
            [a.strip() for a in env.get("META_ALLOWED_AD_ACCOUNTS", "").split(",") if a.strip()],
            [w.strip() for w in env.get("META_ALLOWED_WABAS", "").split(",") if w.strip()])
        for t in meta_platform.tools():
            if t.risk == core.READ or writes_on:   # write tools are not even listed unless writes are enabled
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
        # Conversion core: sends are WRITE (approval + dry-run). Idempotency rides the approval nonce table when
        # one is mounted (pk prefix conv#), otherwise it is per-container memory (dry-run safe, not durable).
        idem = ph_conversions.DynamoIdempotencyStore(nonce_table) if nonce_table is not None else None
        conv = ph_conversions.ConversionService(
            http, idem, rzp.list_payments,
            openai_key_fn=lambda: (secrets.get("wecare/openai-conversions-api") or {}).get("api_key", ""),
            ga4_fn=lambda: secrets.get("wecare/ga4/measurement-protocol") or {},
            meta_fn=lambda: secrets.get("wecare/meta-system-user-token") or {})
        for t in conv.tools():
            gw.register(t)
        import ph_business  # Sinch, Plivo, Amadeus, eCourts, SEO tools, GitHub, GitLab
        ph_business.mount(gw, secrets, http, env, writes_on)
    return gw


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
