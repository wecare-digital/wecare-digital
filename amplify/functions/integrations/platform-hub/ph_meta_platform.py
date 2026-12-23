"""Meta platform coverage for the hub: Marketing API, Business Portfolio, Pages/Instagram, Pixel + CAPI, catalogs,
WhatsApp Business management and click-to-WhatsApp reporting.

Same pattern as ph_meta.py: one system-user token (wecare/meta-system-user-token), appsecret_proof on every call,
strict argument schemas, no secret in any result or error.

Scope control: ids are never taken on trust. Ad accounts and WABAs must be in the allow-list built from existing
configuration (env META_ALLOWED_AD_ACCOUNTS / META_ALLOWED_WABAS, the secret fields, wecare/meta/payments waba_accounts).
Business, pixel, catalog, page, Instagram, phone-number and flow ids are accepted only when they are discovered
under an allow-listed account first.

Writes (all dry-run by default, all behind the gateway's signed one-use approval):
  meta_campaign_set_status  BUDGET  pause/resume one campaign
  meta_capi_send_event      WRITE   Conversions API event; PII hashed SHA-256 here; consent flag and event_id required
  meta_wa_template_create   WRITE   message template (reviewed by Meta before use)
There are no delete tools and no send-message tools.
"""
import hashlib
import hmac
import json
import re
import time
import urllib.parse
from typing import Any, Callable, Dict, Iterable, List, Optional, Set

import ph_core as core
from ph_core import HubError, ToolSpec, object_schema

GRAPH = "https://graph.facebook.com/v21.0/"
DEFAULT_AD_ACCOUNTS = ("act_506155527842845",)   # same account scripts/provider_auth_probe.py reads
SECRET_TOKEN = "wecare/meta-system-user-token"
SECRET_PAYMENTS = "wecare/meta/payments"         # waba_accounts: {<waba id>: ...}
_ACT = re.compile(r"^act_\d{5,20}$")
_ID = re.compile(r"^\d{5,25}$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_NAME = re.compile(r"^[a-z0-9_]{1,512}$")
_CURSOR = re.compile(r"^[A-Za-z0-9_=\-]{1,300}$")
LEVELS = ("account", "campaign", "adset", "ad")
INSIGHT_FIELDS = ("spend", "impressions", "clicks", "reach", "frequency", "ctr", "cpc", "cpm", "actions", "action_values",
                  "cost_per_action_type", "purchase_roas", "inline_link_clicks")
BREAKDOWNS = ("age", "gender", "country", "region", "publisher_platform", "platform_position", "device_platform", "impression_device")
CTWA_ACTIONS = ("onsite_conversion.messaging_conversation_started_7d", "onsite_conversion.total_messaging_connection",
                "onsite_conversion.messaging_first_reply", "onsite_conversion.messaging_conversation_started_1d_per_unique_user")
EVENT_NAMES = ("Purchase", "Lead", "CompleteRegistration", "AddToCart", "InitiateCheckout", "ViewContent", "Contact",
               "Schedule", "SubmitApplication", "Subscribe", "Search", "AddPaymentInfo", "StartTrial", "PageView")
ACTION_SOURCES = ("website", "app", "chat", "email", "phone_call", "system_generated", "business_messaging", "physical_store", "other")
CAMPAIGN_STATUSES = ("ACTIVE", "PAUSED")
TEMPLATE_CATEGORIES = ("MARKETING", "UTILITY", "AUTHENTICATION")
_SENSITIVE_OUT = ("access_token", "app_secret", "appsecret_proof", "token")


# ---- argument helpers -----------------------------------------------------------------
def _only(args: Dict[str, Any], allowed: Iterable[str]) -> None:
    extra = set(args) - set(allowed)
    if extra:
        raise HubError("unexpected argument: " + sorted(extra)[0])


def _str(args, key, rx=None, required=True, default=None):
    v = args.get(key, default)
    if v is None:
        if required:
            raise HubError("%s is required" % key)
        return None
    if not isinstance(v, str) or (rx is not None and not rx.match(v)):
        raise HubError("%s is not valid" % key)
    return v


def _enum(args, key, options, default=None, required=False):
    v = args.get(key, default)
    if v is None and not required:
        return None
    if v not in options:
        raise HubError("%s must be one of %s" % (key, ", ".join(options)))
    return v


def _limit(args, default=25):
    v = args.get("limit", default)
    if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= 100:
        raise HubError("limit must be an integer 1..100")
    return v


def _dates(args):
    since, until = args.get("since"), args.get("until")
    if not all(isinstance(x, str) and _DATE.match(x) for x in (since, until)) or since > until:
        raise HubError("since/until must be YYYY-MM-DD with since <= until")
    return since, until


def _bool(args, key, default):
    v = args.get(key, default)
    if not isinstance(v, bool):
        raise HubError("%s must be true or false" % key)
    return v


def norm_hash(kind: str, value: Any) -> str:
    """SHA-256 of a value normalised per Meta's Conversions API rules (hex, lower case)."""
    if not isinstance(value, str) or not value.strip():
        raise HubError("%s must be a non-empty string" % kind)
    v = value.strip().lower()
    if kind == "em":
        if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", v):
            raise HubError("email is not valid")
    elif kind == "ph":
        v = re.sub(r"\D", "", v).lstrip("0")   # digits only, with country code, no leading zeros
        if not 7 <= len(v) <= 15:
            raise HubError("phone must be 7..15 digits including country code")
    elif kind in ("fn", "ln", "ct"):
        v = re.sub(r"[^\w]", "", v, flags=re.UNICODE) if kind == "ct" else v
    elif kind == "st":
        v = re.sub(r"[^a-z]", "", v)
    elif kind == "zp":
        v = v.replace(" ", "").split("-")[0]
    elif kind == "country":
        if not re.match(r"^[a-z]{2}$", v):
            raise HubError("country must be a 2-letter ISO code")
    if not v:
        raise HubError("%s is empty after normalisation" % kind)
    return hashlib.sha256(v.encode("utf-8")).hexdigest()


_USER_DATA_HASHED = {"email": "em", "phone": "ph", "first_name": "fn", "last_name": "ln", "city": "ct", "state": "st",
                     "zip": "zp", "country": "country", "external_id": "external_id"}
_USER_DATA_PLAIN = ("client_ip_address", "client_user_agent", "fbc", "fbp")   # Meta wants these unhashed
_IP = re.compile(r"^[0-9a-fA-F:.]{7,45}$")


def build_user_data(user_data: Any) -> Dict[str, Any]:
    if not isinstance(user_data, dict) or not user_data:
        raise HubError("user_data must be a non-empty object")
    _only(user_data, list(_USER_DATA_HASHED) + list(_USER_DATA_PLAIN))
    out: Dict[str, Any] = {}
    for key, short in _USER_DATA_HASHED.items():
        if key in user_data:
            val = user_data[key]
            if key == "external_id":     # business-scoped / customer ids: hash too (Meta recommends it)
                out["external_id"] = [norm_hash("external_id", val)]
            else:
                out[short if short != "country" else "country"] = [norm_hash(short, val)]
    for key in _USER_DATA_PLAIN:
        if key in user_data:
            v = user_data[key]
            if not isinstance(v, str) or not v or len(v) > 512:
                raise HubError("%s is not valid" % key)
            if key == "client_ip_address" and not _IP.match(v):
                raise HubError("client_ip_address is not valid")
            out[key] = v
    if not any(k in out for k in ("em", "ph", "external_id", "fbc", "fbp")):
        raise HubError("user_data needs at least one of email, phone, external_id, fbc, fbp")
    return out


def _clean(obj: Any) -> Any:
    """Drop anything credential-shaped and Graph pagination URLs (they can embed tokens)."""
    if isinstance(obj, dict):
        return {k: _clean(v) for k, v in obj.items()
                if not any(s in str(k).lower() for s in _SENSITIVE_OUT) and k != "next" and k != "previous"}
    if isinstance(obj, list):
        return [_clean(v) for v in obj]
    return obj


# ---- adapter ---------------------------------------------------------------------------
class MetaPlatformAdapter:
    def __init__(self, secret_fn: Callable[[], Dict[str, Any]], http: Optional[core.Http] = None,
                 payments_fn: Optional[Callable[[], Dict[str, Any]]] = None,
                 ad_accounts: Optional[Iterable[str]] = None, wabas: Optional[Iterable[str]] = None,
                 now: Callable[[], float] = time.time):
        self._secret, self._payments = secret_fn, payments_fn or (lambda: {})
        self.http = http or core.Http()
        self._cfg_accounts = list(ad_accounts) if ad_accounts else None
        self._cfg_wabas = list(wabas) if wabas else None
        self._now = now
        self._cache: Dict[Any, Any] = {}
        self._seen_events: Set[str] = set()

    # -- transport
    def _creds(self):
        s = self._secret() or {}
        token, app_secret = s.get("access_token", ""), s.get("app_secret", "")
        if not token or not app_secret:
            raise HubError("Meta credentials are not configured.")
        return s, token, app_secret

    def _call(self, method: str, path: str, params: Optional[Dict[str, Any]] = None, form: Optional[Dict[str, Any]] = None,
              json_body: Any = None) -> Dict[str, Any]:
        _, token, app_secret = self._creds()
        proof = hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()
        q = urllib.parse.urlencode(dict(params or {}, appsecret_proof=proof))
        headers = {"Authorization": "Bearer " + token}
        kw: Dict[str, Any] = {}
        if form is not None:
            kw["form"] = form
        if json_body is not None:
            kw["json_body"] = json_body
        status, body = self.http.request(method, "%s%s?%s" % (GRAPH, path, q), headers=headers, **kw)
        err = body.get("error", {}) if isinstance(body, dict) else {}
        if status in (401, 403) or err.get("code") in (190, 102, 200, 10):
            raise HubError("Meta rejected the request (HTTP %s, code %s)." % (status, err.get("code")))
        if status != 200 or not isinstance(body, dict):
            raise HubError("Meta Graph request failed (HTTP %s%s)." % (status, ", code %s" % err["code"] if err.get("code") else ""))
        return body

    def _get(self, path, params=None):
        return self._call("GET", path, params)

    def _rows(self, path, params):
        d = self._get(path, params)
        paging = d.get("paging", {}) if isinstance(d.get("paging"), dict) else {}
        cursor = (paging.get("cursors") or {}).get("after") if paging.get("next") else None
        return {"count": len(d.get("data", [])), "rows": _clean(d.get("data", [])), "next_cursor": cursor}

    def _page(self, path, fields, args, extra=None):
        params = {"fields": fields, "limit": str(_limit(args))}
        if args.get("after") is not None:
            params["after"] = _str(args, "after", _CURSOR)
        params.update(extra or {})
        return self._rows(path, params)

    # -- allow-lists and discovery
    def allowed_accounts(self) -> List[str]:
        if self._cfg_accounts:
            return [a for a in self._cfg_accounts if _ACT.match(a)]
        s = self._secret() or {}
        found = [s.get("ad_account_id", "")] + list(s.get("ad_account_ids", []) if isinstance(s.get("ad_account_ids"), list) else [])
        found = [a for a in found if isinstance(a, str) and _ACT.match(a)]
        return found or list(DEFAULT_AD_ACCOUNTS)

    def allowed_wabas(self) -> List[str]:
        if self._cfg_wabas:
            return [w for w in self._cfg_wabas if _ID.match(w)]
        s = self._secret() or {}
        found = [s.get("waba_t_id"), s.get("waba_id")]
        accts = (self._payments() or {}).get("waba_accounts") or {}
        found += list(accts) if isinstance(accts, (dict, list)) else []
        out: List[str] = []
        for w in found:
            if isinstance(w, str) and _ID.match(w) and w not in out:
                out.append(w)
        return out

    def _account(self, args) -> str:
        act = _str(args, "ad_account_id", _ACT)
        if act not in self.allowed_accounts():
            raise HubError("ad_account_id is not in the allow-listed ad accounts")
        return act

    def _waba(self, args) -> str:
        w = _str(args, "waba_id", _ID)
        if w not in self.allowed_wabas():
            raise HubError("waba_id is not in the allow-listed WhatsApp Business accounts")
        return w

    def _discover(self, key, loader: Callable[[], List[str]]) -> List[str]:
        hit = self._cache.get(key)
        if hit and hit[1] > self._now():
            return hit[0]
        val = loader()
        self._cache[key] = (val, self._now() + 60)
        return val

    def _ids(self, path, fields="id", limit="100") -> List[str]:
        return [str(r["id"]) for r in self._get(path, {"fields": fields, "limit": limit}).get("data", []) if r.get("id")]

    def _businesses(self) -> List[str]:
        def load():
            out: List[str] = []
            for act in self.allowed_accounts():
                try:
                    b = (self._get(act, {"fields": "business"}).get("business") or {}).get("id")
                except HubError:
                    b = None
                if b and str(b) not in out:
                    out.append(str(b))
            for w in self.allowed_wabas():
                try:
                    b = (self._get(w, {"fields": "owner_business_info"}).get("owner_business_info") or {}).get("id")
                except HubError:
                    b = None
                if b and str(b) not in out:
                    out.append(str(b))
            return out
        return self._discover("businesses", load)

    def _pixels(self) -> List[str]:
        return self._discover("pixels", lambda: [p for a in self.allowed_accounts() for p in self._ids(a + "/adspixels")])

    def _catalogs(self) -> List[str]:
        return self._discover("catalogs", lambda: [c for b in self._businesses() for c in self._ids(b + "/owned_product_catalogs")])

    def _pages(self) -> List[Dict[str, Any]]:
        """Pages the system user can act on; a system user often has none directly, so fall back to the pages owned by
        the discovered business portfolios."""
        fields = {"fields": "id,name,instagram_business_account{id}", "limit": "100"}
        def load():
            rows = self._get("me/accounts", fields).get("data", [])
            seen = {r.get("id") for r in rows}
            for b in ([] if rows else self._businesses()):
                try:
                    rows += [r for r in self._get(b + "/owned_pages", fields).get("data", []) if r.get("id") not in seen]
                except HubError:
                    continue
            return rows
        return self._discover("pages", load)

    def _phones(self, waba) -> List[str]:
        return self._discover(("phones", waba), lambda: self._ids(waba + "/phone_numbers"))

    def _member(self, args, key, pool, label):
        v = _str(args, key, _ID)
        if v not in pool():
            raise HubError("%s is not under an allow-listed account" % label)
        return v

    # ================= READ: Marketing API =================================================
    def accounts_allowed(self, args):
        _only(args, ())
        return {"ad_accounts": self.allowed_accounts(), "wabas": self.allowed_wabas()}

    def _ads_edge(self, edge, fields, args, extra_allowed=()):
        _only(args, ("ad_account_id", "limit", "after", "campaign_id", "status") + tuple(extra_allowed))
        act = self._account(args)
        extra: Dict[str, Any] = {}
        flt = []
        if args.get("campaign_id") is not None and edge != "campaigns":
            flt.append({"field": "campaign.id", "operator": "EQUAL", "value": _str(args, "campaign_id", _ID)})
        if args.get("status") is not None:
            flt.append({"field": "effective_status", "operator": "IN",
                        "value": [_enum(args, "status", ("ACTIVE", "PAUSED", "ARCHIVED", "WITH_ISSUES", "IN_PROCESS"))]})
        if flt:
            extra["filtering"] = json.dumps(flt, separators=(",", ":"))
        return self._page("%s/%s" % (act, edge), fields, args, extra)

    def campaigns(self, args):
        return self._ads_edge("campaigns", "id,name,status,effective_status,objective,buying_type,daily_budget,lifetime_budget,start_time,stop_time", args)

    def adsets(self, args):
        return self._ads_edge("adsets", "id,name,status,effective_status,campaign_id,daily_budget,lifetime_budget,optimization_goal,billing_event,destination_type,start_time,end_time", args)

    def ads(self, args):
        return self._ads_edge("ads", "id,name,status,effective_status,adset_id,campaign_id,creative{id}", args)

    def creatives(self, args):
        _only(args, ("ad_account_id", "limit", "after"))
        return self._ads_edge("adcreatives", "id,name,status,object_type,call_to_action_type,title,body,thumbnail_url", args)

    def insights(self, args):
        _only(args, ("ad_account_id", "since", "until", "level", "fields", "breakdowns", "limit", "after"))
        act, (since, until) = self._account(args), _dates(args)
        level = _enum(args, "level", LEVELS, "campaign")
        fields = args.get("fields", ["spend", "impressions", "clicks", "reach", "ctr", "actions"])
        bds = args.get("breakdowns", [])
        if not isinstance(fields, list) or not fields or any(f not in INSIGHT_FIELDS for f in fields):
            raise HubError("fields must be a non-empty list from: " + ", ".join(INSIGHT_FIELDS))
        if not isinstance(bds, list) or len(bds) > 2 or any(b not in BREAKDOWNS for b in bds):
            raise HubError("breakdowns must be up to 2 of: " + ", ".join(BREAKDOWNS))
        idf = {"account": "account_id", "campaign": "campaign_id,campaign_name", "adset": "adset_id,adset_name", "ad": "ad_id,ad_name"}[level]
        extra = {"level": level, "time_range": json.dumps({"since": since, "until": until}, separators=(",", ":"))}
        if bds:
            extra["breakdowns"] = ",".join(bds)
        return self._page(act + "/insights", idf + "," + ",".join(fields), args, extra)

    def ctwa(self, args):
        """Click-to-WhatsApp reporting: messaging conversations started per ad/adset/campaign from Ads insights."""
        _only(args, ("ad_account_id", "since", "until", "level", "limit", "after"))
        act, (since, until) = self._account(args), _dates(args)
        level = _enum(args, "level", ("campaign", "adset", "ad"), "ad")
        idf = {"campaign": "campaign_id,campaign_name", "adset": "adset_id,adset_name", "ad": "ad_id,ad_name,adset_id,campaign_id"}[level]
        res = self._page(act + "/insights", idf + ",spend,impressions,clicks,actions,cost_per_action_type", args,
                         {"level": level, "time_range": json.dumps({"since": since, "until": until}, separators=(",", ":"))})
        rows = []
        for r in res["rows"]:
            acts = {a.get("action_type"): a.get("value") for a in r.get("actions", []) if a.get("action_type") in CTWA_ACTIONS}
            cost = {a.get("action_type"): a.get("value") for a in r.get("cost_per_action_type", []) if a.get("action_type") in CTWA_ACTIONS}
            if not acts:
                continue
            row = {k: v for k, v in r.items() if k not in ("actions", "cost_per_action_type")}
            row.update(messaging_actions=acts, cost_per_messaging_action=cost)
            rows.append(row)
        return {"count": len(rows), "rows": rows, "next_cursor": res["next_cursor"],
                "note": "Insights report conversation counts per ad. The per-click ctwa_clid is delivered only in the WhatsApp webhook referral object, not by the Ads API; join it to these rows by ad id (referral.source_id)."}

    # ================= READ: Business portfolio, Pages, Instagram ===========================
    def businesses(self, args):
        _only(args, ("limit", "after"))
        known = set(self._businesses())
        res = self._page("me/businesses", "id,name,verification_status", args)
        res["rows"] = [r for r in res["rows"] if str(r.get("id")) in known]
        res["count"] = len(res["rows"])
        return res

    def business_assets(self, args):
        _only(args, ("business_id", "asset", "limit", "after"))
        biz = self._member(args, "business_id", self._businesses, "business_id")
        asset = _enum(args, "asset", ("owned_ad_accounts", "owned_pages", "owned_pixels", "owned_product_catalogs",
                                      "owned_whatsapp_business_accounts"), required=True)
        fields = {"owned_ad_accounts": "id,name,account_status,currency", "owned_pages": "id,name,category",
                  "owned_pixels": "id,name,last_fired_time", "owned_product_catalogs": "id,name,product_count",
                  "owned_whatsapp_business_accounts": "id,name,currency,account_review_status"}[asset]
        return self._page("%s/%s" % (biz, asset), fields, args)

    def pages(self, args):
        _only(args, ())
        return {"rows": [{"id": p.get("id"), "name": p.get("name"),
                          "instagram_business_account": (p.get("instagram_business_account") or {}).get("id")} for p in self._pages()]}

    def page_posts(self, args):
        _only(args, ("page_id", "limit", "after"))
        page = _str(args, "page_id", _ID)
        if page not in [p.get("id") for p in self._pages()]:
            raise HubError("page_id is not a page this account manages")
        return self._page(page + "/published_posts", "id,created_time,message,permalink_url,is_published", args)

    def ig_account(self, args):
        _only(args, ("ig_user_id",))
        ig = self._ig(args)
        return _clean(self._get(ig, {"fields": "id,username,name,biography,followers_count,follows_count,media_count,website"}))

    def _ig(self, args):
        ig = _str(args, "ig_user_id", _ID)
        if ig not in [(p.get("instagram_business_account") or {}).get("id") for p in self._pages()]:
            raise HubError("ig_user_id is not linked to a managed page")
        return ig

    def ig_media(self, args):
        _only(args, ("ig_user_id", "limit", "after"))
        return self._page(self._ig(args) + "/media", "id,caption,media_type,permalink,timestamp,like_count,comments_count", args)

    # ================= READ: Pixel / dataset ================================================
    def pixels(self, args):
        _only(args, ("ad_account_id", "limit", "after"))
        return self._page(self._account(args) + "/adspixels", "id,name,last_fired_time,is_unavailable,creation_time", args)

    def _pixel(self, args):
        return self._member(args, "pixel_id", self._pixels, "pixel_id")

    def pixel_stats(self, args):
        _only(args, ("pixel_id", "aggregation", "start_time", "end_time"))
        px = self._pixel(args)
        agg = _enum(args, "aggregation", ("event", "pii_keys", "url", "device_type", "host", "event_source", "browser_type"), "event")
        params = {"aggregation": agg}
        for k in ("start_time", "end_time"):
            if args.get(k) is not None:
                params[k] = _str(args, k, re.compile(r"^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}Z)?$"))
        return _clean(self._get(px + "/stats", params))

    def pixel_diagnostics(self, args):
        _only(args, ("pixel_id",))
        px = self._pixel(args)
        info = self._get(px, {"fields": "id,name,last_fired_time,is_unavailable,data_use_setting,automatic_matching_fields,first_party_cookie_status"})
        try:
            diag = self._get(px + "/da_checks", {"limit": "25"}).get("data", [])
        except HubError as e:
            diag = {"unavailable": str(e)}
        return {"pixel": _clean(info), "checks": _clean(diag)}

    # ================= READ: catalogs / commerce ============================================
    def catalogs(self, args):
        _only(args, ("business_id", "limit", "after"))
        biz = self._member(args, "business_id", self._businesses, "business_id")
        return self._page(biz + "/owned_product_catalogs", "id,name,product_count,vertical", args)

    def _catalog(self, args):
        return self._member(args, "catalog_id", self._catalogs, "catalog_id")

    def catalog_products(self, args):
        _only(args, ("catalog_id", "limit", "after"))
        return self._page(self._catalog(args) + "/products", "id,retailer_id,name,availability,price,review_status,visibility", args)

    def catalog_diagnostics(self, args):
        _only(args, ("catalog_id",))
        return _clean(self._get(self._catalog(args) + "/diagnostics", {"limit": "50"}))

    # ================= READ: WhatsApp Business management ===================================
    def wabas(self, args):
        _only(args, ())
        out = []
        for w in self.allowed_wabas():
            try:
                out.append(_clean(self._get(w, {"fields": "id,name,currency,account_review_status,business_verification_status,ownership_type"})))
            except HubError as e:
                out.append({"id": w, "error": str(e)})
        return {"count": len(out), "rows": out}

    def wa_phones(self, args):
        _only(args, ("waba_id", "limit", "after"))
        return self._page(self._waba(args) + "/phone_numbers",
                          "id,display_phone_number,verified_name,quality_rating,status,name_status,messaging_limit_tier,platform_type,code_verification_status", args)

    def wa_templates(self, args):
        _only(args, ("waba_id", "status", "name", "limit", "after"))
        w, extra = self._waba(args), {}
        if args.get("status") is not None:
            extra["status"] = _enum(args, "status", ("APPROVED", "PENDING", "REJECTED", "PAUSED", "DISABLED", "IN_APPEAL"))
        if args.get("name") is not None:
            extra["name"] = _str(args, "name", _NAME)
        return self._page(w + "/message_templates", "id,name,language,status,category,quality_score,rejected_reason", args, extra)

    def wa_media(self, args):
        """Metadata only (type, size, hash). The download URL is dropped; media bytes are never fetched."""
        _only(args, ("waba_id", "phone_number_id", "media_id"))
        w = self._waba(args)
        ph = _str(args, "phone_number_id", _ID)
        if ph not in self._phones(w):
            raise HubError("phone_number_id is not under that WABA")
        d = self._get(_str(args, "media_id", _ID), {"phone_number_id": ph})
        return {k: d.get(k) for k in ("id", "mime_type", "file_size", "sha256")}

    def wa_flows(self, args):
        _only(args, ("waba_id", "limit", "after"))
        return self._page(self._waba(args) + "/flows", "id,name,status,categories,validation_errors", args)

    def wa_flow_preview(self, args):
        _only(args, ("waba_id", "flow_id"))
        w, fl = self._waba(args), _str(args, "flow_id", _ID)
        if fl not in self._ids(w + "/flows"):
            raise HubError("flow_id is not a flow of that WABA")
        d = self._get(fl, {"fields": "id,name,status,preview.invalidate(false)"})
        prev = d.get("preview") or {}
        return {"id": d.get("id"), "name": d.get("name"), "status": d.get("status"),
                "preview_url": prev.get("preview_url"), "expires_at": prev.get("expires_at")}

    def wa_calling(self, args):
        _only(args, ("waba_id", "phone_number_id"))
        w, ph = self._waba(args), _str(args, "phone_number_id", _ID)
        if ph not in self._phones(w):
            raise HubError("phone_number_id is not under that WABA")
        d = self._get(ph + "/settings", {})
        return {"phone_number_id": ph, "calling": _clean(d.get("calling", None)), "calling_present": "calling" in d}

    def wa_marketing_eligibility(self, args):
        _only(args, ("waba_id",))
        w = self._waba(args)
        d = self._get(w, {"fields": "id,marketing_messages_lite_api_status,marketing_messages_onboarding_status,account_review_status"})
        return _clean(d)

    def wa_onboarding(self, args):
        """Embedded-signup / onboarded-account status: review state, verification, ownership, subscribed apps (names)."""
        _only(args, ("waba_id",))
        w = self._waba(args)
        d = self._get(w, {"fields": "id,name,account_review_status,business_verification_status,ownership_type,on_behalf_of_business_info,health_status"})
        try:
            apps = [(a.get("whatsapp_business_api_data") or {}).get("name") for a in self._get(w + "/subscribed_apps", {}).get("data", [])]
        except HubError:
            apps = None
        return {"account": _clean(d), "subscribed_apps": apps}

    # ================= WRITE (dry-run default, approval-gated) ===============================
    def campaign_set_status(self, args):
        _only(args, ("ad_account_id", "campaign_id", "status", "dry_run"))
        act, cid = self._account(args), _str(args, "campaign_id", _ID)
        status, dry = _enum(args, "status", CAMPAIGN_STATUSES, required=True), _bool(args, "dry_run", True)
        rows = self._get(act + "/campaigns", {"fields": "id,name,status,effective_status", "limit": "1", "filtering": json.dumps(
            [{"field": "id", "operator": "EQUAL", "value": cid}], separators=(",", ":"))}).get("data", [])
        if not rows or str(rows[0].get("id")) != cid:
            raise HubError("campaign_id is not a campaign of that ad account")
        cur = rows[0]
        plan = {"campaign_id": cid, "name": cur.get("name"), "from": cur.get("status"), "to": status}
        if dry:
            return {"dry_run": True, "executed": False, "plan": plan}
        if cur.get("status") == status:
            return {"dry_run": False, "executed": False, "plan": plan, "note": "already in that status"}
        res = self._call("POST", cid, form={"status": status})
        return {"dry_run": False, "executed": bool(res.get("success")), "plan": plan}

    def capi_send(self, args):
        _only(args, ("pixel_id", "event_name", "event_id", "event_time", "consent", "action_source", "user_data", "custom_data",
                     "event_source_url", "test_event_code", "dry_run"))
        if args.get("consent") is not True:
            raise HubError("consent must be true: the customer's marketing/measurement consent has to be recorded before any event is sent")
        px = self._pixel(args)
        name = _enum(args, "event_name", EVENT_NAMES, required=True)
        eid = _str(args, "event_id", re.compile(r"^[A-Za-z0-9_.:\-]{8,100}$"))
        src = _enum(args, "action_source", ACTION_SOURCES, "website")
        t = args.get("event_time")
        now = int(self._now())
        if isinstance(t, bool) or not isinstance(t, int) or not now - 7 * 86400 <= t <= now + 300:
            raise HubError("event_time must be a unix timestamp within the last 7 days")
        test = _str(args, "test_event_code", re.compile(r"^TEST[A-Za-z0-9]{1,20}$"), required=False)
        dry = _bool(args, "dry_run", True)
        event: Dict[str, Any] = {"event_name": name, "event_time": t, "event_id": eid, "action_source": src,
                                 "user_data": build_user_data(args.get("user_data"))}
        if args.get("event_source_url") is not None:
            url = _str(args, "event_source_url")
            if not url.startswith("https://") or len(url) > 2000:
                raise HubError("event_source_url must be an https URL")
            event["event_source_url"] = url
        elif src == "website":
            raise HubError("event_source_url is required when action_source is website")
        cd = args.get("custom_data")
        if cd is not None:
            if not isinstance(cd, dict):
                raise HubError("custom_data must be an object")
            _only(cd, ("value", "currency", "content_ids", "content_type", "order_id", "num_items", "content_name", "status"))
            if ("value" in cd) != ("currency" in cd) and name == "Purchase":
                raise HubError("Purchase needs both value and currency")
            if "value" in cd and (isinstance(cd["value"], bool) or not isinstance(cd["value"], (int, float)) or cd["value"] < 0):
                raise HubError("custom_data.value must be a non-negative number")
            if "currency" in cd and not (isinstance(cd["currency"], str) and re.match(r"^[A-Z]{3}$", cd["currency"])):
                raise HubError("custom_data.currency must be an ISO 4217 code")
            event["custom_data"] = cd
        elif name == "Purchase":
            raise HubError("Purchase needs custom_data with value and currency")
        key = "%s|%s|%s" % (px, name, eid)
        if key in self._seen_events:
            raise HubError("event_id was already sent for this pixel and event (deduplication)")
        body = {"data": [event]}
        if test:
            body["test_event_code"] = test
        if dry:
            return {"dry_run": True, "executed": False, "payload": body, "test_mode": bool(test),
                    "pii": "email/phone/names/address/external_id are SHA-256 hashed; raw values are not returned"}
        res = self._call("POST", px + "/events", json_body=body)
        self._seen_events.add(key)
        return {"dry_run": False, "executed": True, "test_mode": bool(test), "events_received": res.get("events_received"),
                "fbtrace_id": res.get("fbtrace_id"), "event_id": eid}

    def template_create(self, args):
        _only(args, ("waba_id", "name", "language", "category", "components", "dry_run"))
        w = self._waba(args)
        name = _str(args, "name", re.compile(r"^[a-z0-9_]{1,512}$"))
        lang = _str(args, "language", re.compile(r"^[a-z]{2}(_[A-Z]{2})?$"))
        cat = _enum(args, "category", TEMPLATE_CATEGORIES, required=True)
        comps = validate_components(args.get("components"))
        dry = _bool(args, "dry_run", True)
        body = {"name": name, "language": lang, "category": cat, "components": comps}
        if dry:
            return {"dry_run": True, "executed": False, "payload": body}
        res = self._call("POST", w + "/message_templates", json_body=body)
        return {"dry_run": False, "executed": True, "id": res.get("id"), "status": res.get("status"), "category": res.get("category")}

    # -- registration
    def tools(self) -> List[ToolSpec]:
        R, W, B = core.READ, core.WRITE, core.BUDGET
        acct = {"ad_account_id": {"type": "string", "description": "Allow-listed ad account, act_<digits>"}}
        pg = {"limit": {"type": "integer", "minimum": 1, "maximum": 100}, "after": {"type": "string"}}
        dates = {"since": {"type": "string"}, "until": {"type": "string"}}
        S = object_schema
        wid = {"waba_id": {"type": "string"}}
        dry = {"dry_run": {"type": "boolean", "default": True, "description": "Default true: validate and show the plan, change nothing."}}

        def t(name, svc, desc, risk, schema, fn):
            return ToolSpec(name, svc, desc, risk, schema, fn)
        return [
            t("meta_allowed_assets", "meta-marketing", "List the allow-listed ad account and WABA ids the Meta tools accept (read-only).", R, S({}), self.accounts_allowed),
            t("meta_mkt_campaigns", "meta-marketing", "Campaigns of an allow-listed ad account (read-only).", R,
              S(dict(acct, status={"type": "string"}, **pg), ("ad_account_id",)), self.campaigns),
            t("meta_mkt_adsets", "meta-marketing", "Ad sets, optionally for one campaign (read-only).", R,
              S(dict(acct, campaign_id={"type": "string"}, status={"type": "string"}, **pg), ("ad_account_id",)), self.adsets),
            t("meta_mkt_ads", "meta-marketing", "Ads, optionally for one campaign (read-only).", R,
              S(dict(acct, campaign_id={"type": "string"}, status={"type": "string"}, **pg), ("ad_account_id",)), self.ads),
            t("meta_mkt_creatives", "meta-marketing", "Ad creatives (read-only).", R, S(dict(acct, **pg), ("ad_account_id",)), self.creatives),
            t("meta_mkt_insights", "meta-marketing", "Reporting by level with field and breakdown choice (read-only).", R,
              S(dict(acct, level={"type": "string", "enum": list(LEVELS)}, fields={"type": "array", "items": {"type": "string", "enum": list(INSIGHT_FIELDS)}},
                     breakdowns={"type": "array", "items": {"type": "string", "enum": list(BREAKDOWNS)}, "maxItems": 2}, **dates, **pg),
                ("ad_account_id", "since", "until")), self.insights),
            t("meta_ctwa_attribution", "meta-ctwa", "Click-to-WhatsApp conversations started per campaign/ad set/ad from Ads insights (read-only).", R,
              S(dict(acct, level={"type": "string", "enum": ["campaign", "adset", "ad"]}, **dates, **pg), ("ad_account_id", "since", "until")), self.ctwa),
            t("meta_businesses", "meta-business-portfolio", "Business portfolios tied to the allow-listed accounts (read-only).", R, S(dict(pg)), self.businesses),
            t("meta_business_assets", "meta-business-portfolio", "Owned ad accounts, pages, pixels, catalogs or WABAs of a discovered business (read-only).", R,
              S(dict(business_id={"type": "string"}, asset={"type": "string", "enum": ["owned_ad_accounts", "owned_pages", "owned_pixels", "owned_product_catalogs", "owned_whatsapp_business_accounts"]}, **pg),
                ("business_id", "asset")), self.business_assets),
            t("meta_pages", "meta-pages-instagram", "Facebook Pages the system user manages, with linked Instagram account ids (read-only).", R, S({}), self.pages),
            t("meta_page_posts", "meta-pages-instagram", "Published posts of a managed page (read-only).", R,
              S(dict(page_id={"type": "string"}, **pg), ("page_id",)), self.page_posts),
            t("meta_ig_account", "meta-pages-instagram", "Basic Instagram business account profile (read-only).", R,
              S({"ig_user_id": {"type": "string"}}, ("ig_user_id",)), self.ig_account),
            t("meta_ig_media", "meta-pages-instagram", "Recent Instagram media (read-only).", R,
              S(dict(ig_user_id={"type": "string"}, **pg), ("ig_user_id",)), self.ig_media),
            t("meta_pixels", "meta-pixel-capi", "Pixels/datasets of an allow-listed ad account (read-only).", R, S(dict(acct, **pg), ("ad_account_id",)), self.pixels),
            t("meta_pixel_stats", "meta-pixel-capi", "Pixel event counts by aggregation (read-only).", R,
              S({"pixel_id": {"type": "string"}, "aggregation": {"type": "string"}, "start_time": {"type": "string"}, "end_time": {"type": "string"}}, ("pixel_id",)), self.pixel_stats),
            t("meta_pixel_diagnostics", "meta-pixel-capi", "Pixel health: last fired, settings and data-quality checks (read-only).", R,
              S({"pixel_id": {"type": "string"}}, ("pixel_id",)), self.pixel_diagnostics),
            t("meta_catalogs", "meta-catalogs", "Product catalogs of a discovered business (read-only).", R, S(dict(business_id={"type": "string"}, **pg), ("business_id",)), self.catalogs),
            t("meta_catalog_products", "meta-catalogs", "Products in a catalog (read-only).", R, S(dict(catalog_id={"type": "string"}, **pg), ("catalog_id",)), self.catalog_products),
            t("meta_catalog_diagnostics", "meta-catalogs", "Catalog diagnostics: feed and item issues (read-only).", R, S({"catalog_id": {"type": "string"}}, ("catalog_id",)), self.catalog_diagnostics),
            t("meta_wa_wabas", "whatsapp-management", "Allow-listed WhatsApp Business accounts with review state (read-only).", R, S({}), self.wabas),
            t("meta_wa_phone_numbers", "whatsapp-management", "Phone numbers, quality and limits of a WABA (read-only).", R, S(dict(wid, **pg), ("waba_id",)), self.wa_phones),
            t("meta_wa_templates", "whatsapp-management", "Message templates with status and quality (read-only).", R,
              S(dict(wid, status={"type": "string"}, name={"type": "string"}, **pg), ("waba_id",)), self.wa_templates),
            t("meta_wa_media_info", "whatsapp-management", "Media metadata (type, size, hash) for a media id; bytes are never fetched (read-only).", R,
              S(dict(wid, phone_number_id={"type": "string"}, media_id={"type": "string"}), ("waba_id", "phone_number_id", "media_id")), self.wa_media),
            t("meta_wa_flows", "whatsapp-management", "WhatsApp Flows of a WABA (read-only).", R, S(dict(wid, **pg), ("waba_id",)), self.wa_flows),
            t("meta_wa_flow_preview", "whatsapp-management", "Preview link for a WhatsApp Flow of that WABA (read-only).", R,
              S(dict(wid, flow_id={"type": "string"}), ("waba_id", "flow_id")), self.wa_flow_preview),
            t("meta_wa_calling_settings", "whatsapp-management", "Calling settings of a phone number (read-only).", R,
              S(dict(wid, phone_number_id={"type": "string"}), ("waba_id", "phone_number_id")), self.wa_calling),
            t("meta_wa_marketing_eligibility", "whatsapp-management", "Marketing Messages API onboarding/eligibility status (read-only).", R, S(dict(wid), ("waba_id",)), self.wa_marketing_eligibility),
            t("meta_wa_onboarding_status", "whatsapp-management", "Embedded-signup / onboarded account status (read-only).", R, S(dict(wid), ("waba_id",)), self.wa_onboarding),
            t("meta_campaign_set_status", "meta-marketing", "Pause or resume ONE campaign. Dry-run by default. Changes live delivery and spend.", B,
              S(dict(acct, campaign_id={"type": "string"}, status={"type": "string", "enum": list(CAMPAIGN_STATUSES)}, **dry),
                ("ad_account_id", "campaign_id", "status")), self.campaign_set_status),
            t("meta_capi_send_event", "meta-pixel-capi",
              "Send ONE Conversions API event. Requires consent=true and a unique event_id; PII is SHA-256 hashed here. Dry-run by default; use test_event_code to land in Test Events only.", W,
              S({"pixel_id": {"type": "string"}, "event_name": {"type": "string", "enum": list(EVENT_NAMES)}, "event_id": {"type": "string"},
                 "event_time": {"type": "integer"}, "consent": {"type": "boolean"}, "action_source": {"type": "string", "enum": list(ACTION_SOURCES)},
                 "user_data": {"type": "object"}, "custom_data": {"type": "object"}, "event_source_url": {"type": "string"},
                 "test_event_code": {"type": "string"}, **dry},
                ("pixel_id", "event_name", "event_id", "event_time", "consent", "user_data")), self.capi_send),
            t("meta_wa_template_create", "whatsapp-management", "Submit a message template for Meta review. Dry-run by default. Never sends a message.", W,
              S(dict(wid, name={"type": "string"}, language={"type": "string"}, category={"type": "string", "enum": list(TEMPLATE_CATEGORIES)},
                     components={"type": "array"}, **dry), ("waba_id", "name", "language", "category", "components")), self.template_create),
        ]


# ---- template component validation ----------------------------------------------------------
_PARAM = re.compile(r"\{\{\d+\}\}")
FLOW_ACTIONS = ("navigate", "data_exchange")


def validate_components(comps: Any) -> List[Dict[str, Any]]:
    if not isinstance(comps, list) or not 1 <= len(comps) <= 4:
        raise HubError("components must be a list of 1..4 items")
    out, seen = [], set()
    for c in comps:
        if not isinstance(c, dict) or not isinstance(c.get("type"), str):
            raise HubError("each component needs a type")
        typ = c["type"].upper()
        if typ in seen:
            raise HubError("duplicate component " + typ)
        seen.add(typ)
        if typ == "HEADER":
            _only(c, ("type", "format", "text", "example"))
            if str(c.get("format", "TEXT")).upper() != "TEXT":
                raise HubError("only TEXT headers are supported by this tool")
            if not isinstance(c.get("text"), str) or not 1 <= len(c["text"]) <= 60:
                raise HubError("header text must be 1..60 characters")
            out.append(dict(c, type="HEADER", format="TEXT"))
        elif typ == "BODY":
            _only(c, ("type", "text", "example"))
            if not isinstance(c.get("text"), str) or not 1 <= len(c["text"]) <= 1024:
                raise HubError("body text must be 1..1024 characters")
            if _PARAM.search(c["text"]) and not c.get("example"):
                raise HubError("body with variables needs example values")
            out.append(dict(c, type="BODY"))
        elif typ == "FOOTER":
            _only(c, ("type", "text"))
            if not isinstance(c.get("text"), str) or not 1 <= len(c["text"]) <= 60:
                raise HubError("footer text must be 1..60 characters")
            out.append(dict(c, type="FOOTER"))
        elif typ == "BUTTONS":
            _only(c, ("type", "buttons"))
            btns = c.get("buttons")
            if not isinstance(btns, list) or not 1 <= len(btns) <= 10:
                raise HubError("buttons must be a list of 1..10")
            out.append({"type": "BUTTONS", "buttons": [_button(b) for b in btns]})
        else:
            raise HubError("unsupported component type " + typ)
    if "BODY" not in seen:
        raise HubError("a BODY component is required")
    return out


def _button(b: Any) -> Dict[str, Any]:
    if not isinstance(b, dict) or not isinstance(b.get("type"), str):
        raise HubError("each button needs a type")
    typ = b["type"].upper()
    if not isinstance(b.get("text"), str) or not 1 <= len(b["text"]) <= 25:
        raise HubError("button text must be 1..25 characters")
    if typ == "QUICK_REPLY":
        _only(b, ("type", "text"))
        return {"type": typ, "text": b["text"]}
    if typ == "URL":
        _only(b, ("type", "text", "url", "example"))
        if not isinstance(b.get("url"), str) or not b["url"].startswith("https://"):
            raise HubError("URL button needs an https url")
        return dict(b, type=typ)
    if typ == "PHONE_NUMBER":
        _only(b, ("type", "text", "phone_number"))
        if not isinstance(b.get("phone_number"), str) or not re.match(r"^\+\d{7,15}$", b["phone_number"]):
            raise HubError("phone_number must be E.164, e.g. +919876543210")
        return dict(b, type=typ)
    if typ == "FLOW":
        _only(b, ("type", "text", "flow_id", "flow_action", "navigate_screen"))
        action = str(b.get("flow_action", "")).lower()
        if action not in FLOW_ACTIONS:
            raise HubError("flow_action must be NAVIGATE or DATA_EXCHANGE")
        if not isinstance(b.get("flow_id"), str) or not _ID.match(b["flow_id"]):
            raise HubError("flow_id is not valid")
        out = {"type": typ, "text": b["text"], "flow_id": b["flow_id"], "flow_action": action}
        if action == "navigate":
            if not isinstance(b.get("navigate_screen"), str) or not b["navigate_screen"]:
                raise HubError("navigate_screen is required for NAVIGATE")
            out["navigate_screen"] = b["navigate_screen"]
        return out
    raise HubError("unsupported button type " + typ)
