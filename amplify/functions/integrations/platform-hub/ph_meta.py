"""Meta Business reads (read-only). Reuses wecare/meta-system-user-token; Meta requires appsecret_proof on server calls.
The stored system-user token ALSO holds ads_management, catalog_management, pages_manage_posts and
whatsapp_business_messaging, so this module exposes reads only and every tool is READ risk. Any campaign, budget,
template, catalog, Page, Instagram or WhatsApp send would need a WRITE/BUDGET-risk tool behind the approval gateway;
none exists here. Outputs are projected onto fixed field allow-lists: tokens, Page access tokens, SIP credentials,
message bodies and media are never requested.

Tools (live evidence per tool: docs/platform-hub/META-SURFACE.md):
  devtools   meta_permissions
  portfolio  meta_businesses, meta_business_assets
  ads        meta_list_ad_accounts, meta_ads_list, meta_insights, meta_ctwa_ads
  pages      meta_page_info, meta_page_posts          (need the system user assigned to the Page)
  instagram  meta_instagram_account, meta_instagram_media, meta_instagram_insights
  whatsapp   meta_waba_overview, meta_waba_phone_numbers, meta_waba_templates, meta_waba_flows
  catalogs   meta_catalog_feeds, meta_catalog_diagnostics
  pixel/capi meta_pixel_stats, meta_pixel_diagnostics
"""
import datetime
import hashlib
import hmac
import re
import urllib.parse
from typing import Any, Dict, List, Optional, Sequence
import ph_core as core
from ph_core import HubError, ToolSpec, object_schema
GRAPH = "https://graph.facebook.com/v21.0/"
_ACT = re.compile(r"^act_\d{5,20}$")
_ID = re.compile(r"^\d{5,20}$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
LEVELS = ("account", "campaign", "adset", "ad")
FIELDS = ("spend", "impressions", "clicks", "reach", "ctr", "cpc", "actions", "action_values", "purchase_roas")
# Everything an insights caller may ask for. Anything else is rejected before a request is made.
INSIGHT_FIELDS = FIELDS + ("frequency", "cpm", "cost_per_action_type", "inline_link_clicks", "unique_clicks", "conversions")
MAX_RANGE_DAYS = 90
MAX_PIXEL_RANGE_DAYS = 31
MAX_LIMIT = 50
# Per-asset edge on a Business Portfolio and the only fields requested from it.
BUSINESS_ASSETS = {
    "owned_ad_accounts": ("owned_ad_accounts", "id,name,account_status,currency"),
    "client_ad_accounts": ("client_ad_accounts", "id,name,account_status,currency"),
    "owned_pages": ("owned_pages", "id,name,category,verification_status"),
    "owned_whatsapp_business_accounts": ("owned_whatsapp_business_accounts", "id,name,account_review_status,currency"),
    "client_whatsapp_business_accounts": ("client_whatsapp_business_accounts", "id,name,account_review_status,currency"),
    "owned_product_catalogs": ("owned_product_catalogs", "id,name,product_count,vertical"),
    "owned_pixels": ("owned_pixels", "id,name,last_fired_time,is_unavailable,creation_time"),
    "owned_instagram_accounts": ("owned_instagram_accounts", "id,username"),
}
ADS_LISTS = {  # kind -> (edge, fields). Creatives expose ids, names and thumbnail URLs only (no body/story/link data).
    "campaigns": ("campaigns", "id,name,status,effective_status,objective"),
    "adsets": ("adsets", "id,name,status,effective_status,campaign_id,optimization_goal,destination_type"),
    "ads": ("ads", "id,name,status,effective_status,campaign_id,adset_id,creative{id,name,thumbnail_url}"),
    "creatives": ("adcreatives", "id,name,thumbnail_url"),
}
EFFECTIVE_STATUS = ("ACTIVE", "PAUSED", "ARCHIVED", "DELETED", "PENDING_REVIEW", "DISAPPROVED", "WITH_ISSUES", "CAMPAIGN_PAUSED", "ADSET_PAUSED")
IG_METRICS = ("reach", "profile_views", "accounts_engaged", "total_interactions", "likes", "comments", "shares", "saves", "views", "website_clicks")
PIXEL_AGGREGATIONS = ("event", "event_source", "event_total_counts", "event_detection_method", "event_processing_results", "host", "device_type")
TEMPLATE_STATUS = ("APPROVED", "PENDING", "REJECTED", "PAUSED", "DISABLED", "IN_APPEAL", "FLAGGED")
_CTWA_DEST = "WHATSAPP"


def _top(fields: str) -> List[str]:
    """Top-level field names of a Graph `fields` string (nested {..} groups are skipped)."""
    out, depth, cur = [], 0, ""
    for ch in fields:
        if ch == "{":
            depth += 1
        elif ch == "}":
            depth -= 1
        elif ch == "," and depth == 0:
            out.append(cur)
            cur = ""
            continue
        if depth == 0 and ch != "}":
            cur += ch
    return out + ([cur] if cur else [])


def _pick(row: Any, fields: str) -> Dict[str, Any]:
    row = row if isinstance(row, dict) else {}
    return {k: row.get(k) for k in _top(fields)}


def _no_args(args, allowed: Sequence[str] = ()):
    extra = set(args or {}) - set(allowed)
    if extra:
        raise HubError("unexpected argument: " + sorted(extra)[0])


def _id(args, key: str, pattern=_ID, label: str = "numeric Graph id") -> str:
    v = args.get(key)
    if not isinstance(v, str) or not pattern.match(v):
        raise HubError("%s must be a %s" % (key, label))
    return v


def _limit(args, default: int = 25) -> str:
    n = args.get("limit", default)
    if isinstance(n, bool) or not isinstance(n, int) or not 1 <= n <= MAX_LIMIT:
        raise HubError("limit must be an integer 1..%d" % MAX_LIMIT)
    return str(n)


def _dates(args, max_days: int, required: bool = True):
    since, until = args.get("since"), args.get("until")
    if since is None and until is None and not required:
        return None
    try:
        if not all(isinstance(x, str) and _DATE.match(x) for x in (since, until)):
            raise ValueError
        a, b = datetime.date.fromisoformat(since), datetime.date.fromisoformat(until)
    except ValueError:
        raise HubError("since/until must be valid YYYY-MM-DD dates")
    if a > b:
        raise HubError("since/until must be YYYY-MM-DD with since <= until")
    if (b - a).days + 1 > max_days:
        raise HubError("date range may not exceed %d days" % max_days)
    return since, until


class MetaAdsAdapter:
    def __init__(self, secret_fn, http: Optional[core.Http] = None):
        self._secret, self.http = secret_fn, http or core.Http()

    # ---- transport -----------------------------------------------------------
    def _get(self, path: str, params: Dict[str, str]) -> Any:
        s = self._secret() or {}
        token, app_secret = s.get("access_token", ""), s.get("app_secret", "")
        if not token or not app_secret:
            raise HubError("Meta credentials are not configured.")
        proof = hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()
        q = urllib.parse.urlencode(dict(params, appsecret_proof=proof))
        status, body = self.http.request("GET", "%s%s?%s" % (GRAPH, path, q), headers={"Authorization": "Bearer " + token})
        err = body.get("error", {}) if isinstance(body, dict) and isinstance(body.get("error"), dict) else {}
        if status in (401, 403) and err.get("code") not in (10, 200, 210) or err.get("code") in (190, 102):
            raise HubError("Meta rejected the token (HTTP %s)." % status)
        if err:  # Meta's message is safe to show (it never echoes credentials); strip the token anyway
            msg = str(err.get("message", "")).replace(token, "[token]").replace(app_secret, "[secret]")[:160]
            raise HubError("Meta denied or failed the request (HTTP %s, code %s): %s" % (status, err.get("code"), msg))
        if status != 200 or not isinstance(body, dict):
            raise HubError("Meta Graph request failed (HTTP %s)." % status)
        return body

    def _rows(self, path: str, fields: str, limit: str = "25", extra: Optional[Dict[str, str]] = None) -> Dict[str, Any]:
        d = self._get(path, dict({"fields": fields, "limit": limit}, **(extra or {})))
        rows = [_pick(r, fields) for r in d.get("data", [])][:MAX_LIMIT * 4]
        return {"count": len(rows), "rows": rows, "hasMore": bool((d.get("paging") or {}).get("next"))}

    def _node(self, node_id: str, fields: str) -> Dict[str, Any]:
        return _pick(self._get(node_id, {"fields": fields}), fields)

    # ---- devtools ------------------------------------------------------------
    def permissions(self, args):
        _no_args(args)
        token = (self._secret() or {}).get("access_token", "")
        d = self._get("debug_token", {"input_token": token}).get("data")
        d = d if isinstance(d, dict) else {}
        granular = [{"scope": g.get("scope"), "targetCount": len(g.get("target_ids", []))} for g in d.get("granular_scopes", [])]
        return {"valid": bool(d.get("is_valid")), "type": d.get("type"), "appId": d.get("app_id"), "expiresAt": d.get("expires_at"),
                "scopes": sorted(d.get("scopes", [])), "granularScopes": granular,
                "pageScopesWithTargets": sorted(g["scope"] for g in granular if str(g["scope"]).startswith("pages_") and g["targetCount"])}

    # ---- portfolio -----------------------------------------------------------
    def businesses(self, args):
        _no_args(args)
        found: Dict[str, Dict[str, Any]] = {}
        for b in self._get("me/businesses", {"fields": "id,name", "limit": "25"}).get("data", []):
            found[b["id"]] = {"id": b["id"], "name": b.get("name")}
        # A system user usually sees no businesses of its own; its ad accounts name the owning portfolio.
        for a in self._get("me/adaccounts", {"fields": "business{id,name}", "limit": "50"}).get("data", []):
            b = a.get("business") or {}
            if b.get("id"):
                found.setdefault(b["id"], {"id": b["id"], "name": b.get("name")})
        out = []
        for b in found.values():
            try:
                out.append(dict(b, verification_status=self._node(b["id"], "verification_status").get("verification_status")))
            except HubError as e:
                out.append(dict(b, verification_status=None, error=str(e)))
        return {"count": len(out), "rows": out}

    def business_assets(self, args):
        _no_args(args, ("business_id", "asset", "limit"))
        bid, lim = _id(args, "business_id"), _limit(args)
        asset = args.get("asset")
        if asset is not None and asset not in BUSINESS_ASSETS:
            raise HubError("asset must be one of " + ", ".join(BUSINESS_ASSETS))
        out = {}
        for name in ([asset] if asset else list(BUSINESS_ASSETS)):
            edge, fields = BUSINESS_ASSETS[name]
            try:
                out[name] = self._rows("%s/%s" % (bid, edge), fields, lim)
            except HubError as e:
                out[name] = {"count": 0, "rows": [], "error": str(e)}
        return out

    # ---- ads -----------------------------------------------------------------
    def ad_accounts(self, args):
        _no_args(args)
        d = self._get("me/adaccounts", {"fields": "account_id,name,currency,account_status", "limit": "25"})
        return [{k: a.get(k) for k in ("id", "name", "currency", "account_status")} for a in d.get("data", [])]

    def ads_list(self, args):
        _no_args(args, ("ad_account_id", "kind", "effective_status", "limit"))
        act = _id(args, "ad_account_id", _ACT, "id like act_1234567890")
        kind = args.get("kind", "campaigns")
        if kind not in ADS_LISTS:
            raise HubError("kind must be one of " + ", ".join(ADS_LISTS))
        extra = {}
        st = args.get("effective_status")
        if st is not None:
            if kind == "creatives" or st not in EFFECTIVE_STATUS:
                raise HubError("effective_status must be one of %s (not for creatives)" % ", ".join(EFFECTIVE_STATUS))
            extra["effective_status"] = '["%s"]' % st
        edge, fields = ADS_LISTS[kind]
        return self._rows("%s/%s" % (act, edge), fields, _limit(args), extra)

    def insights(self, args):
        _no_args(args, ("ad_account_id", "since", "until", "level", "fields"))
        act, level = _id(args, "ad_account_id", _ACT, "id like act_1234567890"), args.get("level", "campaign")
        since, until = _dates(args, MAX_RANGE_DAYS)
        if level not in LEVELS:
            raise HubError("level must be one of " + ", ".join(LEVELS))
        fields = args.get("fields", list(FIELDS))
        if not isinstance(fields, list) or not fields or len(fields) > 12 or any(f not in INSIGHT_FIELDS for f in fields):
            raise HubError("fields must be 1..12 items from: " + ", ".join(INSIGHT_FIELDS))
        d = self._get("%s/insights" % act, {"fields": ",".join(dict.fromkeys(fields)), "level": level, "limit": "100",
                                            "time_range": '{"since":"%s","until":"%s"}' % (since, until)})
        return {"count": len(d.get("data", [])), "rows": d.get("data", [])[:100]}

    def ctwa_ads(self, args):
        """Ads whose ad set sends people to WhatsApp (click-to-WhatsApp), with conversation-start counts when dates are given."""
        _no_args(args, ("ad_account_id", "since", "until"))
        act = _id(args, "ad_account_id", _ACT, "id like act_1234567890")
        dates = _dates(args, MAX_RANGE_DAYS, required=False)
        d = self._get("%s/ads" % act, {"fields": "id,name,effective_status,campaign_id,adset{id,destination_type},creative{id,name,thumbnail_url}",
                                      "limit": "100"})
        ads = [{"id": a.get("id"), "name": a.get("name"), "effective_status": a.get("effective_status"), "campaign_id": a.get("campaign_id"),
                "adset_id": (a.get("adset") or {}).get("id"), "creative": a.get("creative")}
               for a in d.get("data", []) if (a.get("adset") or {}).get("destination_type") == _CTWA_DEST]
        if dates and ads:
            ins = self._get("%s/insights" % act, {"fields": "ad_id,spend,impressions,clicks,actions", "level": "ad", "limit": "200",
                                                  "time_range": '{"since":"%s","until":"%s"}' % dates})
            by_ad = {r.get("ad_id"): r for r in ins.get("data", [])}
            for a in ads:
                r = by_ad.get(a["id"]) or {}
                msg = [x for x in r.get("actions", []) if "messaging" in str(x.get("action_type"))]
                a["insights"] = {"spend": r.get("spend"), "impressions": r.get("impressions"), "clicks": r.get("clicks"),
                                 "messagingActions": [{"action_type": x.get("action_type"), "value": x.get("value")} for x in msg]}
        return {"count": len(ads), "rows": ads, "note": "Matched on ad set destination_type == WHATSAPP; Meta cannot filter on it server-side."}

    # ---- pages ---------------------------------------------------------------
    def page_info(self, args):
        _no_args(args, ("page_id",))
        return self._node(_id(args, "page_id"), "id,name,category,fan_count,followers_count,link,verification_status,instagram_business_account{id,username}")

    def page_posts(self, args):
        """Public post metadata only. Page inbox, conversations and comments are never requested."""
        _no_args(args, ("page_id", "limit"))
        return self._rows("%s/posts" % _id(args, "page_id"), "id,created_time,permalink_url,status_type,message", _limit(args, 10))

    # ---- instagram -----------------------------------------------------------
    def instagram_account(self, args):
        _no_args(args, ("instagram_id",))
        return self._node(_id(args, "instagram_id"), "id,username,name,followers_count,follows_count,media_count")

    def instagram_media(self, args):
        _no_args(args, ("instagram_id", "limit"))
        return self._rows("%s/media" % _id(args, "instagram_id"),
                          "id,media_type,timestamp,permalink,like_count,comments_count,caption", _limit(args, 10))

    def instagram_insights(self, args):
        _no_args(args, ("instagram_id", "metric", "since", "until"))
        ig, metric = _id(args, "instagram_id"), args.get("metric")
        if metric not in IG_METRICS:
            raise HubError("metric must be one of " + ", ".join(IG_METRICS))
        params = {"metric": metric, "period": "day", "metric_type": "total_value"}
        dates = _dates(args, 30, required=False)
        if dates:
            params.update(since=dates[0], until=dates[1])
        rows = [{"name": m.get("name"), "period": m.get("period"), "value": (m.get("total_value") or {}).get("value")}
                for m in self._get("%s/insights" % ig, params).get("data", [])]
        return {"count": len(rows), "rows": rows}

    # ---- whatsapp business ---------------------------------------------------
    def waba_overview(self, args):
        _no_args(args, ("waba_id",))
        waba = _id(args, "waba_id")
        d = self._get(waba, {"fields": "id,name,account_review_status,business_verification_status,currency,timezone_id,ownership_type,"
                                       "is_enabled_for_insights,marketing_messages_lite_api_status,health_status"})
        h = d.get("health_status") or {}
        out = {k: d.get(k) for k in ("id", "name", "account_review_status", "business_verification_status", "currency", "timezone_id",
                                     "ownership_type", "is_enabled_for_insights", "marketing_messages_lite_api_status")}
        out["can_send_message"] = h.get("can_send_message")
        out["health_entities"] = [{"entity_type": e.get("entity_type"), "can_send_message": e.get("can_send_message")} for e in h.get("entities", [])]
        subs = self._get("%s/subscribed_apps" % waba, {}).get("data", [])
        out["subscribed_app_count"] = len(subs)
        return out

    def waba_phone_numbers(self, args):
        _no_args(args, ("waba_id",))
        fields = "id,display_phone_number,verified_name,status,quality_rating,name_status,messaging_limit_tier,platform_type"
        res = self._rows("%s/phone_numbers" % _id(args, "waba_id"), fields, "25")
        for row in res["rows"]:
            try:  # calling settings: status flags only (the SIP block holds credentials and is never copied)
                c = self._get("%s/settings" % row["id"], {}).get("calling") or {}
                row["calling"] = {k: c.get(k) for k in ("status", "call_icon_visibility", "callback_permission_status", "call_permission_mode")}
            except HubError as e:
                row["calling"] = {"error": str(e)}
        return res

    def waba_templates(self, args):
        _no_args(args, ("waba_id", "status", "limit"))
        extra = {}
        if args.get("status") is not None:
            if args["status"] not in TEMPLATE_STATUS:
                raise HubError("status must be one of " + ", ".join(TEMPLATE_STATUS))
            extra["status"] = args["status"]
        return self._rows("%s/message_templates" % _id(args, "waba_id"), "id,name,status,category,language,quality_score", _limit(args), extra)

    def waba_flows(self, args):
        _no_args(args, ("waba_id", "limit"))
        return self._rows("%s/flows" % _id(args, "waba_id"), "id,name,status,categories", _limit(args))

    # ---- catalogs ------------------------------------------------------------
    def catalog_feeds(self, args):
        _no_args(args, ("catalog_id",))
        cat = _id(args, "catalog_id")
        out = {"catalog": self._node(cat, "id,name,product_count,feed_count,vertical")}
        out["feeds"] = self._rows("%s/product_feeds" % cat, "id,name,schedule,latest_upload{start_time,end_time,error_count,num_detected_items,num_persisted_items}", "25")
        return out

    def catalog_diagnostics(self, args):
        _no_args(args, ("catalog_id",))
        return self._rows("%s/diagnostics" % _id(args, "catalog_id"), "type,title,severity,count,description", "25")

    # ---- pixel and conversions API ---------------------------------------------
    def pixel_stats(self, args):
        """Event counts. aggregation=event_source separates browser pixel from server (Conversions API) events."""
        _no_args(args, ("pixel_id", "aggregation", "since", "until"))
        px, agg = _id(args, "pixel_id"), args.get("aggregation", "event")
        if agg not in PIXEL_AGGREGATIONS:
            raise HubError("aggregation must be one of " + ", ".join(PIXEL_AGGREGATIONS))
        params = {"aggregation": agg}
        dates = _dates(args, MAX_PIXEL_RANGE_DAYS, required=False)
        if dates:
            params.update(start_time=dates[0], end_time=dates[1])
        d = self._get("%s/stats" % px, params)
        return {"pixel": self._node(px, "id,name,last_fired_time"), "aggregation": agg, "count": len(d.get("data", [])), "rows": d.get("data", [])[:200]}

    def pixel_diagnostics(self, args):
        _no_args(args, ("pixel_id",))
        return self._rows("%s/da_checks" % _id(args, "pixel_id"), "key,title,result,description", "50")

    # ---- registration --------------------------------------------------------
    def tools(self):
        R, S = core.READ, object_schema
        s = lambda **k: {"type": "string", **k}  # noqa: E731
        idp = {"type": "string", "pattern": r"^\d{5,20}$"}
        actp = {"type": "string", "pattern": r"^act_\d{5,20}$"}
        lim = {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT}
        d_since = s(pattern=r"^\d{4}-\d{2}-\d{2}$")
        return [
            ToolSpec("meta_list_ad_accounts", "meta-ads", "List Meta ad accounts (read-only).", R, S({}), self.ad_accounts),
            ToolSpec("meta_insights", "meta-ads", "Spend, clicks, conversions and ROAS by level for a date range of at most %d days (read-only)." % MAX_RANGE_DAYS, R,
                     S({"ad_account_id": actp, "since": d_since, "until": d_since, "level": {"type": "string", "enum": list(LEVELS)},
                        "fields": {"type": "array", "items": {"type": "string", "enum": list(INSIGHT_FIELDS)}, "maxItems": 12}},
                       ("ad_account_id", "since", "until")), self.insights),
            ToolSpec("meta_permissions", "meta-devtools", "Token validity, type, expiry and granted scope names for the Meta system user (never the token).", R, S({}), self.permissions),
            ToolSpec("meta_businesses", "meta-devtools", "Business Portfolios visible to the system user (via me/businesses and its ad accounts).", R, S({}), self.businesses),
            ToolSpec("meta_business_assets", "meta-devtools", "Assets of one Business Portfolio: ad accounts, Pages, WABAs, catalogs, pixels, Instagram accounts (read-only).", R,
                     S({"business_id": idp, "asset": {"type": "string", "enum": list(BUSINESS_ASSETS)}, "limit": lim}, ("business_id",)), self.business_assets),
            ToolSpec("meta_ads_list", "meta-ads", "List campaigns, ad sets, ads or creatives (ids, names, status, thumbnail URLs only) for an ad account.", R,
                     S({"ad_account_id": actp, "kind": {"type": "string", "enum": list(ADS_LISTS)},
                        "effective_status": {"type": "string", "enum": list(EFFECTIVE_STATUS)}, "limit": lim}, ("ad_account_id",)), self.ads_list),
            ToolSpec("meta_ctwa_ads", "meta-ads", "Click-to-WhatsApp ads (ad set destination WHATSAPP) with optional conversation-start insights for a date range of at most %d days." % MAX_RANGE_DAYS, R,
                     S({"ad_account_id": actp, "since": d_since, "until": d_since}, ("ad_account_id",)), self.ctwa_ads),
            ToolSpec("meta_page_info", "facebook-pages", "Facebook Page profile and linked Instagram account. Needs the Page assigned to the system user.", R,
                     S({"page_id": idp}, ("page_id",)), self.page_info),
            ToolSpec("meta_page_posts", "facebook-pages", "Recent public Page post metadata (no inbox, conversations or comments). Needs the Page assigned to the system user.", R,
                     S({"page_id": idp, "limit": lim}, ("page_id",)), self.page_posts),
            ToolSpec("meta_instagram_account", "instagram", "Linked Instagram business account profile counts.", R, S({"instagram_id": idp}, ("instagram_id",)), self.instagram_account),
            ToolSpec("meta_instagram_media", "instagram", "Recent Instagram media metadata (type, time, permalink, counts, caption). No DMs or comments.", R,
                     S({"instagram_id": idp, "limit": lim}, ("instagram_id",)), self.instagram_media),
            ToolSpec("meta_instagram_insights", "instagram", "One Instagram account insight metric as a total (optional range of at most 30 days).", R,
                     S({"instagram_id": idp, "metric": {"type": "string", "enum": list(IG_METRICS)}, "since": d_since, "until": d_since}, ("instagram_id", "metric")), self.instagram_insights),
            ToolSpec("meta_waba_overview", "whatsapp-business", "WhatsApp Business Account review/verification/health status and Marketing Messages Lite onboarding status.", R,
                     S({"waba_id": idp}, ("waba_id",)), self.waba_overview),
            ToolSpec("meta_waba_phone_numbers", "whatsapp-business", "WhatsApp phone numbers: status, quality, messaging tier, calling status flags.", R,
                     S({"waba_id": idp}, ("waba_id",)), self.waba_phone_numbers),
            ToolSpec("meta_waba_templates", "whatsapp-business", "WhatsApp message template names, status, category, language, quality (no template bodies).", R,
                     S({"waba_id": idp, "status": {"type": "string", "enum": list(TEMPLATE_STATUS)}, "limit": lim}, ("waba_id",)), self.waba_templates),
            ToolSpec("meta_waba_flows", "whatsapp-business", "WhatsApp Flows: ids, names, status, categories (no flow JSON).", R,
                     S({"waba_id": idp, "limit": lim}, ("waba_id",)), self.waba_flows),
            ToolSpec("meta_catalog_feeds", "meta-catalogs", "Product catalog summary (product and feed counts) and product feed upload status.", R,
                     S({"catalog_id": idp}, ("catalog_id",)), self.catalog_feeds),
            ToolSpec("meta_catalog_diagnostics", "meta-catalogs", "Catalog diagnostics (issues Meta found in the catalog).", R, S({"catalog_id": idp}, ("catalog_id",)), self.catalog_diagnostics),
            ToolSpec("meta_pixel_stats", "meta-pixel-capi", "Pixel last-fired time and event counts for up to %d days; aggregation=event_source splits browser from server (Conversions API) events." % MAX_PIXEL_RANGE_DAYS, R,
                     S({"pixel_id": idp, "aggregation": {"type": "string", "enum": list(PIXEL_AGGREGATIONS)}, "since": d_since, "until": d_since}, ("pixel_id",)), self.pixel_stats),
            ToolSpec("meta_pixel_diagnostics", "meta-pixel-capi", "Pixel / Conversions API health checks (pass/fail per check).", R, S({"pixel_id": idp}, ("pixel_id",)), self.pixel_diagnostics),
        ]
