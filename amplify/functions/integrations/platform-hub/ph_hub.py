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
                  nonce_table=None, audit_sink=None, extra_services: bool = False, site_fetch=None) -> Gateway:
    """Assemble the tool set.

    reader_tokens : token source for READ tools. In the MCP server this is the owner's OAuth token
                    (tagmanager.readonly), so reads need no service account at all.
    writer_tokens : token source for WRITE tools. Only ever a service account via Workload Identity
                    Federation, never the owner token. Write tools are not even listed unless writes
                    are enabled AND an approval key exists AND a writer is configured.
    extra_services: also register OpenAI Ads and Razorpay tools (they need secrets the owner-only MCP
                    role does not currently have, so the MCP mount leaves this off).
    """
    env = environ if environ is not None else os.environ
    secrets = secrets or SecretCache()
    http = http or core.Http()
    if writer_tokens is None and env.get("GOOGLE_WIF_AUDIENCE") and env.get("GOOGLE_WIF_SERVICE_ACCOUNT"):
        writer_tokens = ga.WifTokenProvider(env["GOOGLE_WIF_AUDIENCE"], env["GOOGLE_WIF_SERVICE_ACCOUNT"],
                                            env.get("AWS_REGION", "us-east-1"), http)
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
    if writes_on:
        for t in ph_gtm.GtmWriter(writer_tokens, http, containers).tools():
            gw.register(t)
    if extra_services:
        oai = ph_openai_ads.OpenAiAdsAdapter(
            lambda: (secrets.get("wecare/openai-conversions-api") or {}).get("api_key", ""), http, gtm)
        for t in oai.tools():
            if t.name == "openai_ads_audit_tracking" and gtm is None:
                continue
            gw.register(t)
        for t in ph_razorpay.RazorpayAdapter(lambda: secrets.get("wecare/razorpay/api") or {}, http).tools():
            gw.register(t)
    return gw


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
