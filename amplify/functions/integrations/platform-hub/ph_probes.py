"""Live, read-only probes. These are the ONLY source of capability evidence.

Every probe makes real authenticated calls and records ok/failed with a short non-secret detail.
Nothing here writes to a remote service: the OpenAI probe uses the API's validate_only flag.
"""
import subprocess
import urllib.parse
import time
from typing import Any, Callable, Dict, List, Optional

import ph_core as core
import ph_gtm
import ph_openai_ads as oai
import ph_razorpay
from ph_capability import Descriptor, Evidence

SITE = "https://wecare.digital/"


class ProbeContext:
    def __init__(self, secret_fn: Callable[[str], Optional[Dict[str, Any]]], tokens=None, aws_session=None,
                 http: Optional[core.Http] = None, now: Optional[int] = None, gh_token_fn=None):
        self.secret, self.tokens, self.aws_session = secret_fn, tokens, aws_session
        self.http = http or core.Http()
        self.now = int(time.time()) if now is None else now
        self.gh_token_fn = gh_token_fn or _gh_token


def _gh_token() -> str:
    r = subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, timeout=20)
    return r.stdout.strip() if r.returncode == 0 else ""


def _ev(ctx, svc, stage, ok, probe="", detail=""):
    return Evidence(svc, stage, ok, ctx.now, "live", probe, detail[:160])


def _run(ctx, svc, probe, fn, out: List[Evidence]):
    """Run one functional probe. Returns its result, or None on failure (recorded, never raised)."""
    try:
        result = fn()
        out.append(_ev(ctx, svc, "tested", True, probe, "ok"))
        return result
    except core.HubError as e:
        out.append(_ev(ctx, svc, "tested", False, probe, str(e)))
    except Exception as e:  # noqa: BLE001
        out.append(_ev(ctx, svc, "tested", False, probe, type(e).__name__))
    return None


def probe_configured(desc: Descriptor, ctx: ProbeContext) -> Optional[Evidence]:
    """None when the service declares no Secrets Manager credentials (identity-based or not built yet)."""
    if not desc.secrets:
        return None
    missing = []
    for name, keys in desc.secrets:
        data = ctx.secret(name)
        if data is None:
            missing.append("%s (absent)" % name)
        else:
            missing += ["%s.%s (empty)" % (name, k) for k in keys if not data.get(k)]
    return _ev(ctx, desc.id, "configured", not missing, "", "ok" if not missing else "missing: " + ", ".join(missing))


# ---- per service -----------------------------------------------------------

def probe_gtm(ctx: ProbeContext) -> List[Evidence]:
    out: List[Evidence] = []
    gtm = ph_gtm.GtmAdapter(ctx.tokens, ctx.http)
    acct = (ctx.secret("wecare/google/cloud") or {}).get("gtm_account_id") or "6372080304"
    containers = _run(ctx, "google-tag-manager", "list_containers",
                      lambda: _need(gtm.list_containers({"account_id": acct}), "no containers visible to this identity"), out)
    if containers is None:
        return out
    out.append(_ev(ctx, "google-tag-manager", "authenticated", True, "", "token accepted by tagmanager.googleapis.com"))
    kinds = {c.get("usageContext", [""])[0] if isinstance(c.get("usageContext"), list) else c.get("usageContext") for c in containers}
    web = next((c for c in containers if "web" in (c.get("usageContext") or [])), None)
    _run(ctx, "google-tag-manager", "live_version",
         lambda: _need(web and gtm.live_version({"container_path": web["path"]}), "web container has no live version"), out)
    _run(ctx, "google-tag-manager", "audit_tracking",
         lambda: _need(web and gtm.audit_tracking({"container_path": web["path"], "site_url": SITE}), "audit unavailable"), out)
    if "server" not in kinds:
        out.append(_ev(ctx, "google-tag-manager", "tested", False, "server_container_visible", "no server container visible"))
    return out


def _need(value, msg):
    if not value:
        raise core.HubError(msg)
    return value


def probe_openai(ctx: ProbeContext) -> List[Evidence]:
    out: List[Evidence] = []
    gtm = ph_gtm.GtmAdapter(ctx.tokens, ctx.http) if ctx.tokens else None

    def audit():
        containers = _need(gtm, "GTM identity unavailable").list_containers({"account_id": "6372080304"})
        web = _need(next((c for c in containers if "web" in (c.get("usageContext") or [])), None), "no web container")
        return gtm.audit_tracking({"container_path": web["path"], "site_url": SITE})

    _run(ctx, "openai-ads", "audit_tracking", audit, out)
    secret = ctx.secret("wecare/openai-conversions-api") or {}
    key = secret.get("api_key", "")
    adapter = oai.OpenAiAdsAdapter(lambda: key, ctx.http)
    event = oai.build_order_event("hubprobe-%d" % ctx.now, 100, "INR", SITE, timestamp_ms=ctx.now * 1000)

    def validate_only():
        if not key:
            raise core.HubError("secret wecare/openai-conversions-api is absent or has no api_key")
        return adapter.validate_events({"pixel_id": oai.DEFAULT_PIXELS[0], "events": [event], "server_validate": True})["serverValidated"]

    if _run(ctx, "openai-ads", "capi_validate_only", validate_only, out):
        out.append(_ev(ctx, "openai-ads", "authenticated", True, "", "CAPI key accepted (validate_only)"))
    return out


def probe_razorpay(ctx: ProbeContext) -> List[Evidence]:
    out: List[Evidence] = []
    adapter = ph_razorpay.RazorpayAdapter(lambda: ctx.secret("wecare/razorpay/api") or {}, ctx.http)
    if _run(ctx, "razorpay", "list_payments", lambda: adapter.list_payments({"count": 1}), out):
        out.append(_ev(ctx, "razorpay", "authenticated", True, "", "API key pair accepted"))
    _run(ctx, "razorpay", "list_settlements", lambda: adapter.list_settlements({"count": 1}), out)
    return out


def probe_aws(ctx: ProbeContext) -> List[Evidence]:
    out: List[Evidence] = []
    s = ctx.aws_session
    if s is None:
        return [_ev(ctx, "aws-core", "tested", False, "sts_identity", "no AWS session")]
    ident = _run(ctx, "aws-core", "sts_identity", lambda: s.client("sts").get_caller_identity()["Account"], out)
    if ident:
        out.append(_ev(ctx, "aws-core", "authenticated", True, "", "STS identity resolved"))
    for probe, fn in (
        ("lambda_list", lambda: s.client("lambda").list_functions(MaxItems=1)["Functions"] is not None),
        ("dynamodb_list", lambda: s.client("dynamodb").list_tables(Limit=1)["TableNames"] is not None),
        ("cloudwatch_alarms", lambda: s.client("cloudwatch").describe_alarms(MaxRecords=1)["MetricAlarms"] is not None),
        ("apigw_list", lambda: s.client("apigatewayv2").get_apis(MaxResults="1")["Items"] is not None),
    ):
        _run(ctx, "aws-core", probe, fn, out)
    return out


def probe_github(ctx: ProbeContext) -> List[Evidence]:
    out: List[Evidence] = []
    token = ctx.gh_token_fn()
    hdr = {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json", "User-Agent": "wecare-platform-hub"}

    def get(path):
        status, body = ctx.http.request("GET", "https://api.github.com/" + path, headers=hdr)
        if status != 200 or body is None:
            raise core.HubError("GitHub HTTP %s for %s" % (status, path.split("/")[0]))
        return body

    if not token:
        return [_ev(ctx, "github", "tested", False, "get_user", "no gh login available")]
    if _run(ctx, "github", "get_user", lambda: get("user")["login"], out):
        out.append(_ev(ctx, "github", "authenticated", True, "", "token accepted"))
    _run(ctx, "github", "get_repo", lambda: get("repos/wecare-digital/wecare-digital")["full_name"], out)
    _run(ctx, "github", "list_workflows", lambda: _need(get("repos/wecare-digital/wecare-digital/actions/workflows")["total_count"], "no workflows"), out)
    return out


def probe_bing(ctx: ProbeContext) -> List[Evidence]:
    out: List[Evidence] = []
    key = (ctx.secret("wecare/bing/api") or {}).get("api_key", "")
    base = "https://ssl.bing.com/webmaster/api.svc/json/"
    def call(method, **q):
        q["apikey"] = key
        status, body = ctx.http.request("GET", "%s%s?%s" % (base, method, urllib.parse.urlencode(q)))
        if status != 200 or not isinstance(body, dict) or "d" not in body:
            raise core.HubError("Bing Webmaster %s HTTP %s" % (method, status))
        return body["d"]
    def sites():
        return len(call("GetUserSites"))
    def verified_site():
        found = [x.get("Url") for x in call("GetUserSites") if isinstance(x, dict) and x.get("IsVerified")]
        return _need(found[0] if found else None, "no verified site")
    def quota(site):
        q = call("GetUrlSubmissionQuota", siteUrl=site)
        if not isinstance(q, dict) or "DailyQuota" not in q:
            raise core.HubError("quota response has no DailyQuota")
        return q["DailyQuota"]
    def sitemaps(site):
        feeds = call("GetFeeds", siteUrl=site)
        if not isinstance(feeds, list):
            raise core.HubError("feeds response is not a list")
        return len(feeds)
    if not key:
        return [_ev(ctx, "bing-webmaster", "tested", False, "get_user_sites", "no api key")]
    if _run(ctx, "bing-webmaster", "get_user_sites", sites, out):
        out.append(_ev(ctx, "bing-webmaster", "authenticated", True, "", "API key accepted"))
        # The API only answers for the exact site URL Bing stores (GetUserSites), so reuse that spelling.
        site = _run(ctx, "bing-webmaster", "verified_site", verified_site, out)
        if site:
            _run(ctx, "bing-webmaster", "url_submission_quota", lambda: quota(site), out)
            _run(ctx, "bing-webmaster", "sitemaps", lambda: sitemaps(site), out)
    return out
def probe_schema(ctx: ProbeContext) -> List[Evidence]:
    """Public GET of the home page through the same adapter the tool uses; no credentials."""
    import ph_schema
    import ph_seo
    out: List[Evidence] = []
    fetch = getattr(ctx, "site_fetch", None)
    def home():
        status, _, html = (fetch or ph_seo._default_fetch)(SITE)
        if status != 200:
            raise core.HubError("home page HTTP %s" % status)
        return ph_schema.audit_html(html, SITE)
    rep = _run(ctx, "schema-seo", "audit_home", home, out)
    if rep is not None:
        errs = rep["summary"]["error"]
        out.append(_ev(ctx, "schema-seo", "tested", errs == 0, "no_schema_errors_home",
                       "%d block(s), %d error(s)" % (rep["blocks"], errs)))
    return out
def probe_meta(ctx: ProbeContext) -> List[Evidence]:
    """Reuses wecare/meta-system-user-token. Meta requires appsecret_proof on server calls."""
    import hashlib
    import hmac
    out: List[Evidence] = []
    sec = ctx.secret("wecare/meta-system-user-token") or {}
    token, app_secret = sec.get("access_token", ""), sec.get("app_secret", "")
    if not token or not app_secret:
        return [_ev(ctx, "meta-ads", "tested", False, "permissions", "token or app_secret missing")]
    proof = hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()

    def get(path):
        status, body = ctx.http.request("GET", "https://graph.facebook.com/v21.0/%s%sappsecret_proof=%s" % (path, "&" if "?" in path else "?", proof),
                                        headers={"Authorization": "Bearer " + token})
        if status != 200 or not isinstance(body, dict):
            raise core.HubError("Meta Graph HTTP %s for %s" % (status, path.split("?")[0]))
        return body

    def perms():
        granted = {p["permission"] for p in get("me/permissions").get("data", []) if p.get("status") == "granted"}
        if "ads_read" not in granted:
            raise core.HubError("ads_read not granted")
        return granted

    if _run(ctx, "meta-ads", "permissions", perms, out):
        out.append(_ev(ctx, "meta-ads", "authenticated", True, "", "system-user token accepted"))
    _run(ctx, "meta-ads", "ad_accounts", lambda: _need(get("me/adaccounts?limit=1").get("data"), "no ad account visible"), out)
    return out



def _probe_ai_key(ctx, svc, secret, fields, url, headers):
    """Free GET /v1/models: proves the stored key authenticates and lists models. No tokens are spent."""
    out: List[Evidence] = []
    body = ctx.secret(secret) or {}
    key = next((body[f] for f in fields if body.get(f)), "")
    if not key:
        return [_ev(ctx, svc, "tested", False, "list_models", "no key in " + secret)]
    def models():
        status, data = ctx.http.request("GET", url, headers=headers(key))
        if status != 200 or not isinstance(data, dict):
            raise core.HubError("HTTP %s from model list" % status)
        return _need(data.get("data"), "no models listed")
    if _run(ctx, svc, "list_models", models, out):
        out.append(_ev(ctx, svc, "authenticated", True, "", "API key accepted"))
    return out
def probe_openai_platform(ctx: ProbeContext) -> List[Evidence]:
    return _probe_ai_key(ctx, "openai-platform", "wecare/ai/openai", ("OPENAI_API_KEY", "api_key"),
                         "https://api.openai.com/v1/models", lambda k: {"Authorization": "Bearer " + k})
def probe_anthropic(ctx: ProbeContext) -> List[Evidence]:
    return _probe_ai_key(ctx, "anthropic-claude", "wecare/ai/anthropic", ("api_key", "ANTHROPIC_API_KEY"),
                         "https://api.anthropic.com/v1/models", lambda k: {"x-api-key": k, "anthropic-version": "2023-06-01"})
def probe_analytics(ctx: ProbeContext) -> List[Evidence]:
    """Governance and catalog only; no query is run by the probe."""
    import ph_analytics
    out: List[Evidence] = []
    if ctx.aws_session is None:
        return [_ev(ctx, "aws-data-analytics", "tested", False, "athena_workgroup_governed", "no AWS session")]
    ad = ph_analytics.AnalyticsAdapter(ctx.aws_session.client("athena"), ctx.aws_session.client("glue"))
    def gov():
        g = ad.governance()
        if g["problems"]:
            raise core.HubError("; ".join(g["problems"]))
        return g
    if _run(ctx, "aws-data-analytics", "athena_workgroup_governed", gov, out):
        out.append(_ev(ctx, "aws-data-analytics", "authenticated", True, "", "Athena workgroup readable"))
    _run(ctx, "aws-data-analytics", "glue_tables", lambda: _need(ad.tables(), "no tables"), out)
    _run(ctx, "aws-data-analytics", "sts_identity", lambda: ctx.aws_session.client("sts").get_caller_identity()["Account"], out)
    return out
PROBES: Dict[str, Callable[[ProbeContext], List[Evidence]]] = {
    "google-tag-manager": probe_gtm, "openai-ads": probe_openai, "razorpay": probe_razorpay,
    "aws-core": probe_aws, "github": probe_github, "bing-webmaster": probe_bing, "schema-seo": probe_schema, "meta-ads": probe_meta,
    "openai-platform": probe_openai_platform, "anthropic-claude": probe_anthropic,
    "aws-data-analytics": probe_analytics,
}
