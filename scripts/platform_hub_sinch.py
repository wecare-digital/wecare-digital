"""Operator-only Sinch India RCS read probe (scripts/platform_hub.py). Lives in scripts/ on purpose: the provider
allow-list (scripts/provider_allowlist.py) confines Sinch transport hosts and the wecare/sinch/* secrets to the RCS modules,
so the hub package (which ships in the Google MCP Lambda) must not carry them.
Credential type: Keycloak password grant (client ipmessaging-client) on auth.aclwhatsapp.com with the username/password
in wecare/sinch/rcs. Reads only: token grant, apps list, templates list. Never calls messages:send.
"""
import os
import sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "amplify", "functions", "integrations", "platform-hub"))
import re
from typing import Any, Dict, List, Optional
import ph_core as core
from ph_core import HubError
from ph_capability import Evidence
from ph_probes import ProbeContext, _ev, _need, _run

SECRET_ID = "wecare/sinch/rcs"

RCS_AUTH = "https://auth.aclwhatsapp.com/realms/ipmessaging/protocol/openid-connect/token"
RCS_API = "https://convapi.aclwhatsapp.com/v1/projects/"
RCS_TEMPLATES = "https://api.aclwhatsapp.com/access-api/v1/rcs/"
_ID = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")


def _only(args, allowed):
    extra = set(args) - set(allowed)
    if extra:
        raise HubError("unexpected argument: " + sorted(extra)[0])


def _status_check(who, status, body):
    if status in (401, 403):
        raise HubError("%s rejected the credentials (HTTP %s)." % (who, status))
    if status != 200 or not isinstance(body, (dict, list)):
        raise HubError("%s request failed (HTTP %s)." % (who, status))
    return body


class SinchRcsAdapter:
    """Credential type: Keycloak password grant (client ipmessaging-client) with the username/password in
    wecare/sinch/rcs. The sandboxed hub only reads: it never calls messages:send."""

    def __init__(self, secret_fn, http: Optional[core.Http] = None):
        self._secret, self.http = secret_fn, http or core.Http()

    def _token(self, s: Dict[str, Any]) -> str:
        if not s.get("username") or not s.get("password"):
            raise HubError("Sinch RCS credentials are not configured.")
        status, body = self.http.request("POST", RCS_AUTH, form={"grant_type": "password", "client_id": "ipmessaging-client",
                                                                  "username": s["username"], "password": s["password"]})
        _status_check("Sinch RCS auth", status, body)
        token = body.get("access_token") if isinstance(body, dict) else None
        if not token:
            raise HubError("Sinch RCS auth returned no token.")
        return token

    def _get(self, url: str):
        s = self._secret() or {}
        status, body = self.http.request("GET", url, headers={"Authorization": "Bearer " + self._token(s), "Accept": "application/json"})
        return _status_check("Sinch RCS", status, body), s

    def status(self, args):
        _only(args, ())
        s = self._secret() or {}
        if not _ID.match(str(s.get("project_id") or "")) or not _ID.match(str(s.get("bot_id") or "")):
            raise HubError("Sinch RCS project_id/bot_id are not configured.")
        token = self._token(s)
        h = {"Authorization": "Bearer " + token, "Accept": "application/json"}
        status, apps = self.http.request("GET", RCS_API + s["project_id"] + "/apps", headers=h)
        _status_check("Sinch RCS apps", status, apps)
        status, tpl = self.http.request("GET", RCS_TEMPLATES + s["bot_id"] + "/templates", headers=h)
        _status_check("Sinch RCS templates", status, tpl)
        return {"authenticated": True, "apps": len((apps or {}).get("apps", [])) if isinstance(apps, dict) else 0,
                "templates": len(tpl) if isinstance(tpl, list) else len((tpl or {}).get("templates", []))}

    def templates(self, args):
        _only(args, ())
        s = self._secret() or {}
        if not _ID.match(str(s.get("bot_id") or "")):
            raise HubError("Sinch RCS bot_id is not configured.")
        body, _ = self._get(RCS_TEMPLATES + s["bot_id"] + "/templates")
        items = body if isinstance(body, list) else body.get("templates", [])
        rows = [{"name": t.get("name"), "type": t.get("type"), "orientation": t.get("orientation")} for t in items][:100]
        return {"count": len(items), "templates": rows}


def probe_sinch(ctx: ProbeContext) -> List[Evidence]:
    """RCS only. Sinch India SMS (aclgateway.com, appid/userId/pass) documents no read-only endpoint, so it has no probe."""
    out: List[Evidence] = []
    ad = SinchRcsAdapter(lambda: ctx.secret(SECRET_ID) or {}, ctx.http)
    st = _run(ctx, "sinch", "rcs_token_and_apps", lambda: _need(ad.status({}), "no status"), out)
    if st:
        out.append(_ev(ctx, "sinch", "authenticated", True, "", "RCS password grant accepted; apps=%d templates=%d" % (st["apps"], st["templates"])))
    return out


PROBES = {"sinch": probe_sinch}
