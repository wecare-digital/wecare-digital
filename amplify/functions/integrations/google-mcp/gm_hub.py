"""Mounts the platform hub (Google Tag Manager tools) into this server. No second MCP server.

Reads run with the OWNER's OAuth token (scope tagmanager.readonly). Writes never do: they exist only
when PLATFORM_HUB_WRITES=enabled, an approval key is present and a Workload Identity Federation
service account is configured, and each call also needs a signed one-use approval.
"""
import os
import urllib.parse
import sys
from urllib.parse import urlparse

_HERE = os.path.dirname(os.path.abspath(__file__))
for _p in (os.path.join(_HERE, "..", "platform-hub"),):  # flat in Lambda, sibling dir in the repo/tests
    if os.path.isdir(_p) and _p not in sys.path:
        sys.path.insert(0, _p)

import gm_aws as aws  # noqa: E402
import gm_common as c  # noqa: E402
import gm_google as g  # noqa: E402
import ph_core  # noqa: E402
import ph_google_auth  # noqa: E402
import ph_gtm  # noqa: E402
import ph_hub  # noqa: E402

RECONNECT_HINT = "Reconnect the connector to grant Tag Manager access"
class OwnerTokens(ph_google_auth.TokenProvider):
    """The owner's already-consented Google access token. Scopes are fixed at consent time."""

    def __init__(self, owner):
        self.owner = owner

    def token(self, scopes):
        if c.TAGMANAGER_READ_SCOPE in scopes or any("/auth/tagmanager" in str(x) for x in scopes):
            rec = aws.get("owner#" + self.owner)
            if not rec or c.TAGMANAGER_READ_SCOPE not in (rec.get("scopes") or []):
                raise ph_core.HubError(RECONNECT_HINT)
        try:
            return g.access_token(self.owner)
        except g.ToolError as e:
            raise ph_core.HubError(str(e))


class GmHttp(ph_core.Http):
    """Routes the hub's outbound calls through gm_common.call_json, the one outbound function of this server."""

    def request(self, method, url, headers=None, json_body=None, form=None, timeout=20):
        if not url.startswith("https://"):
            raise ph_core.HubError("https required")
        return c.call_json(method, url, headers=headers, payload=json_body, form=form, timeout=timeout)


def _site_url(url):
    """The site 301-redirects every extensionless path to its trailing-slash form. Outbound HTTP no longer
    follows redirects, so ask for the canonical form directly (same host, so nothing leaves the allowlist)."""
    parts = urllib.parse.urlsplit(url)
    last = parts.path.rsplit("/", 1)[-1]
    if parts.path and not parts.path.endswith("/") and "." not in last:
        parts = parts._replace(path=parts.path + "/")
    return urllib.parse.urlunsplit(parts)
def _fetch_site(url):
    """Fetch an allowlisted site page. Redirects are refused (the outbound client never follows one): a Location
    could leave the host allowlist, and the allowlist is only checked for the first hop."""
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ph_gtm.SITE_HOSTS:
        raise ph_core.HubError("site host is not allowed")
    status, raw = c.http_request("GET", _site_url(url), {"User-Agent": "wecare-google-mcp/1.0"}, None, 15)
    if 300 <= status < 400:
        raise ph_core.HubError("site fetch refused a redirect (HTTP %s)" % status)
    if status != 200:
        raise ph_core.HubError("site fetch failed (HTTP %s)" % status)
    return raw.decode("utf-8", "replace")
_SECRETS = ph_hub.SecretCache()  # one per container: avoids a Secrets Manager call on every tools/list
_GATEWAYS = {}
_ENV_KEYS = ("PLATFORM_HUB_WRITES", "PLATFORM_HUB_ENV", "PLATFORM_HUB_APPROVAL_KMS_KEY_ID", "PLATFORM_HUB_APPROVALS_TABLE", "GOOGLE_WIF_AUDIENCE",
             "GOOGLE_WIF_SERVICE_ACCOUNT", "GTM_ALLOWED_CONTAINERS")
def reset_cache():
    _GATEWAYS.clear()
    _SECRETS._cache.clear()
def _gateway_cached(owner):
    key = (owner,) + tuple(os.environ.get(k) for k in _ENV_KEYS)
    gw = _GATEWAYS.get(key)
    if gw is None:
        gw = _GATEWAYS[key] = _gateway(owner, _SECRETS)
    return gw
def _gateway(owner, secrets=None):
    gw = ph_hub.build_gateway(os.environ, secrets=secrets, http=GmHttp(), site_fetch=_fetch_site, reader_tokens=OwnerTokens(owner),
                              nonce_table=aws.approvals_table() if c.env("PLATFORM_HUB_WRITES") == "enabled" else None,
                              audit_sink=lambda rec: c.log_event("hub_audit", **{k: v for k, v in rec.items() if k != "event"}))
    return gw


def tool_definitions(owner="definitions"):
    return _gateway_cached(owner).list_tools()


def tool_names(owner="definitions"):
    return set(_gateway_cached(owner).tools)


def call(owner, name, arguments):
    return ph_hub.mcp_call(_gateway_cached(owner), owner, name, arguments)
