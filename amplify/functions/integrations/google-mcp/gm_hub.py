"""Mounts the platform hub (Google Tag Manager tools) into this server. No second MCP server.

Reads run with the OWNER's OAuth token (scope tagmanager.readonly). Writes never do: they exist only
when PLATFORM_HUB_WRITES=enabled, an approval key is present and a Workload Identity Federation
service account is configured, and each call also needs a signed one-use approval.
"""
import os
import urllib.parse
import sys

_HERE = os.path.dirname(os.path.abspath(__file__))
for _p in (os.path.join(_HERE, "..", "platform-hub"),):  # flat in Lambda, sibling dir in the repo/tests
    if os.path.isdir(_p) and _p not in sys.path:
        sys.path.insert(0, _p)

import gm_aws as aws  # noqa: E402
import gm_common as c  # noqa: E402
import gm_google as g  # noqa: E402
import ph_core  # noqa: E402
import ph_google_auth  # noqa: E402
import ph_hub  # noqa: E402

class OwnerTokens(ph_google_auth.TokenProvider):
    """The owner's already-consented Google access token. Scopes are fixed at consent time."""

    def __init__(self, owner):
        self.owner = owner

    def token(self, scopes):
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
    status, raw = c.http_request("GET", _site_url(url), {"User-Agent": "wecare-google-mcp/1.0"}, None, 15)
    if status != 200:
        raise ph_core.HubError("site fetch failed (HTTP %s)" % status)
    return raw.decode("utf-8", "replace")


def _gateway(owner):
    gw = ph_hub.build_gateway(os.environ, http=GmHttp(), site_fetch=_fetch_site, reader_tokens=OwnerTokens(owner),
                              nonce_table=aws.table() if c.env("PLATFORM_HUB_WRITES") == "enabled" else None,
                              audit_sink=lambda rec: c.log_event("hub_audit", **{k: v for k, v in rec.items() if k != "event"}))
    return gw


def tool_definitions(owner="definitions"):
    return _gateway(owner).list_tools()


def tool_names(owner="definitions"):
    return set(_gateway(owner).tools)


def call(owner, name, arguments):
    return ph_hub.mcp_call(_gateway(owner), owner, name, arguments)
