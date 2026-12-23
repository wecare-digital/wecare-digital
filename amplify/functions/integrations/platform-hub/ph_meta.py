"""Meta Ads reporting (read-only). Reuses wecare/meta-system-user-token; Meta requires appsecret_proof on server calls.

The stored system-user token ALSO holds ads_management, so this module exposes reads only. Budget and campaign
changes would need a `budget`-risk tool behind the approval gateway; none exists.
"""
import hashlib
import hmac
import re
import urllib.parse
from typing import Any, Dict, Optional

import ph_core as core
from ph_core import HubError, ToolSpec, object_schema

GRAPH = "https://graph.facebook.com/v21.0/"
_ACT = re.compile(r"^act_\d{5,20}$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
LEVELS = ("account", "campaign", "adset", "ad")
FIELDS = ("spend", "impressions", "clicks", "reach", "ctr", "cpc", "actions", "action_values", "purchase_roas")


class MetaAdsAdapter:
    def __init__(self, secret_fn, http: Optional[core.Http] = None):
        self._secret, self.http = secret_fn, http or core.Http()

    def _get(self, path: str, params: Dict[str, str]) -> Any:
        s = self._secret() or {}
        token, app_secret = s.get("access_token", ""), s.get("app_secret", "")
        if not token or not app_secret:
            raise HubError("Meta credentials are not configured.")
        proof = hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()
        q = urllib.parse.urlencode(dict(params, appsecret_proof=proof))
        status, body = self.http.request("GET", "%s%s?%s" % (GRAPH, path, q), headers={"Authorization": "Bearer " + token})
        if status in (401, 403) or (isinstance(body, dict) and body.get("error", {}).get("code") in (190, 102)):
            raise HubError("Meta rejected the token (HTTP %s)." % status)
        if status != 200 or not isinstance(body, dict):
            raise HubError("Meta Graph request failed (HTTP %s)." % status)
        return body

    def ad_accounts(self, args):
        if args:
            raise HubError("unexpected argument: " + sorted(args)[0])
        d = self._get("me/adaccounts", {"fields": "account_id,name,currency,account_status", "limit": "25"})
        return [{k: a.get(k) for k in ("id", "name", "currency", "account_status")} for a in d.get("data", [])]

    def insights(self, args):
        extra = set(args) - {"ad_account_id", "since", "until", "level"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        act, since, until, level = args.get("ad_account_id"), args.get("since"), args.get("until"), args.get("level", "campaign")
        if not isinstance(act, str) or not _ACT.match(act):
            raise HubError("ad_account_id must look like act_1234567890")
        if not all(isinstance(x, str) and _DATE.match(x) for x in (since, until)) or since > until:
            raise HubError("since/until must be YYYY-MM-DD with since <= until")
        if level not in LEVELS:
            raise HubError("level must be one of " + ", ".join(LEVELS))
        d = self._get("%s/insights" % act, {"fields": ",".join(FIELDS), "level": level, "limit": "100",
                                            "time_range": '{"since":"%s","until":"%s"}' % (since, until)})
        return {"count": len(d.get("data", [])), "rows": d.get("data", [])[:100]}

    def tools(self):
        return [
            ToolSpec("meta_list_ad_accounts", "meta-ads", "List Meta ad accounts (read-only).", core.READ, object_schema({}), self.ad_accounts),
            ToolSpec("meta_insights", "meta-ads", "Spend, clicks, conversions and ROAS by level for a date range (read-only).", core.READ,
                     object_schema({"ad_account_id": {"type": "string"}, "since": {"type": "string"}, "until": {"type": "string"},
                                    "level": {"type": "string", "enum": list(LEVELS)}}, ("ad_account_id", "since", "until")), self.insights),
        ]
