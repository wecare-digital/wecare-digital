"""Live, read-only probes. These are the ONLY source of capability evidence.

Every probe makes real authenticated calls and records ok/failed with a short non-secret detail.
Nothing here writes to a remote service: the OpenAI probe uses the API's validate_only flag.
"""
import subprocess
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
    import ph_bing
    out: List[Evidence] = []
    key = (ctx.secret("wecare/bing/api") or {}).get("api_key", "")
    if not key:
        return [_ev(ctx, "bing-webmaster", "tested", False, "get_user_sites", "no api key")]
    a = ph_bing.BingAdapter(lambda: key, None, ctx.http)
    if _run(ctx, "bing-webmaster", "get_user_sites", lambda: _need(a.sites({}), "no verified site"), out):
        out.append(_ev(ctx, "bing-webmaster", "authenticated", True, "", "API key accepted"))
    _run(ctx, "bing-webmaster", "url_submission_quota", lambda: _need(a.submission_quota({"site_url": "https://www.wecare.digital/"}), "no quota data"), out)
    _run(ctx, "bing-webmaster", "sitemaps", lambda: a.sitemaps({"site_url": "https://www.wecare.digital/"}) is not None, out)
    return out


def probe_schema(ctx: ProbeContext) -> List[Evidence]:
    import ph_schema
    out: List[Evidence] = []
    a = ph_schema.SchemaAdapter()
    r = _run(ctx, "schema-seo", "audit_home", lambda: a.audit_url({"url": SITE}), out)
    if r is not None:
        out.append(_ev(ctx, "schema-seo", "tested", r["summary"]["error"] == 0, "no_schema_errors_home",
                       "%d error(s), %d warning(s), types %s" % (r["summary"]["error"], r["summary"]["warning"], ",".join(r["types"]))))
    return out


def probe_maps(ctx: ProbeContext) -> List[Evidence]:
    key = (ctx.secret("wecare/google-maps") or {}).get("api_key", "")
    out: List[Evidence] = []

    def geocode():
        status, body = ctx.http.request("GET", "https://maps.googleapis.com/maps/api/geocode/json?address=New+Delhi&key=" + key)
        if status != 200 or not isinstance(body, dict) or body.get("status") != "OK":
            raise core.HubError("Geocoding status %s" % (body or {}).get("status", status))
        return len(body.get("results", []))

    if not key:
        return [_ev(ctx, "google-maps", "tested", False, "geocode", "no api key")]
    if _run(ctx, "google-maps", "geocode", geocode, out):
        out.append(_ev(ctx, "google-maps", "authenticated", True, "", "API key accepted"))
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


PROBES: Dict[str, Callable[[ProbeContext], List[Evidence]]] = {
    "google-tag-manager": probe_gtm, "openai-ads": probe_openai, "razorpay": probe_razorpay,
    "aws-core": probe_aws, "github": probe_github, "bing-webmaster": probe_bing, "meta-ads": probe_meta, "schema-seo": probe_schema, "google-maps": probe_maps,
}
