"""Read-only live probes for the remaining approved providers.

Each probe makes the cheapest authenticated READ the provider offers and records ok/failed with a short,
non-secret detail. None of them sends a message, creates a conversion, changes a campaign or spends money.
Google probes use whatever token provider the context holds (operator path: the stored service account).
"""
import base64
import hashlib
import hmac
import re
import urllib.parse
from typing import List
import ph_core as core
import ph_meta
from ph_capability import Evidence
from ph_probes import ProbeContext, _ev, _need, _run

GRAPH = "https://graph.facebook.com/v21.0/"
SITE = "https://wecare.digital/"
G_READ = ("https://www.googleapis.com/auth/webmasters.readonly", "https://www.googleapis.com/auth/analytics.readonly",
          "https://www.googleapis.com/auth/bigquery.readonly", "https://www.googleapis.com/auth/cloud-platform.read-only",
          "https://www.googleapis.com/auth/content", "https://www.googleapis.com/auth/business.manage")


def _get(ctx, url, headers=None, what="request"):
    status, body = ctx.http.request("GET", url, headers=headers or {})
    if status != 200 or body is None:
        raise core.HubError("%s HTTP %s" % (what, status))
    return body


# ---- Meta / WhatsApp ---------------------------------------------------------
def _meta(ctx):
    sec = ctx.secret("wecare/meta-system-user-token") or {}
    token, app_secret = sec.get("access_token", ""), sec.get("app_secret", "")
    if not token or not app_secret:
        return None, None
    proof = hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()
    return token, proof


def _graph(ctx, token, proof, path):
    sep = "&" if "?" in path else "?"
    return _get(ctx, GRAPH + path + sep + "appsecret_proof=" + proof, {"Authorization": "Bearer " + token},
                "Graph " + path.split("?")[0].split("/")[-1])


def _adapter(ctx):
    return ph_meta.MetaAdsAdapter(lambda: ctx.secret("wecare/meta-system-user-token") or {}, ctx.http)
def _business_ids(ad):
    return [b["id"] for b in ad.businesses({})["rows"]]
def _assets(ad, asset):
    """Ids of one asset type across every visible Business Portfolio (first 50 per portfolio)."""
    ids = []
    for b in _business_ids(ad):
        ids += [r["id"] for r in ad.business_assets({"business_id": b, "asset": asset})[asset]["rows"] if r.get("id")]
    return list(dict.fromkeys(ids))
def probe_meta_devtools(ctx: ProbeContext) -> List[Evidence]:
    """debug_token: validity, token type, expiry and granted scopes (names only)."""
    out: List[Evidence] = []
    token, proof = _meta(ctx)
    if not token:
        return [_ev(ctx, "meta-devtools", "tested", False, "permissions", "token or app_secret missing")]

    def debug():
        d = _graph(ctx, token, proof, "debug_token?input_token=" + urllib.parse.quote(token)).get("data", {})
        if not d.get("is_valid"):
            raise core.HubError("token not valid")
        return "%s, expires=%s, %d scopes" % (d.get("type"), d.get("expires_at") or "never", len(d.get("scopes", [])))
    detail = _run(ctx, "meta-devtools", "permissions", debug, out)
    if detail:
        out.append(_ev(ctx, "meta-devtools", "authenticated", True, "", detail))
        ad = _adapter(ctx)
        _run(ctx, "meta-devtools", "businesses", lambda: _need(ad.businesses({})["rows"], "no Business Portfolio visible"), out)
        _run(ctx, "meta-devtools", "business_assets", lambda: _need(
            sum(v["count"] for b in _business_ids(ad) for v in ad.business_assets({"business_id": b}).values()), "no assets listed"), out)
    return out


def probe_whatsapp(ctx: ProbeContext) -> List[Evidence]:
    """Per WABA listed in wecare/meta/payments: phone-number status/quality and template list (read)."""
    out: List[Evidence] = []
    token, proof = _meta(ctx)
    wabas = [w for w in ((ctx.secret("wecare/meta/payments") or {}).get("waba_accounts") or {}) if str(w).isdigit()]
    if not token or not wabas:
        return [_ev(ctx, "whatsapp-business", "tested", False, "phone_numbers", "token or WABA list missing")]

    def numbers():
        states = []
        for w in wabas:
            data = _graph(ctx, token, proof, w + "/phone_numbers?fields=status,quality_rating").get("data", [])
            states += ["%s/%s" % (p.get("status"), p.get("quality_rating")) for p in data]
        return _need(states, "no phone numbers visible")
    st = _run(ctx, "whatsapp-business", "phone_numbers", numbers, out)
    if st:
        out.append(_ev(ctx, "whatsapp-business", "authenticated", True, "", "%d WABA, numbers %s" % (len(wabas), ",".join(st))))
    _run(ctx, "whatsapp-business", "templates_read",
         lambda: [_graph(ctx, token, proof, w + "/message_templates?limit=1&fields=status") for w in wabas], out)
    ad = _adapter(ctx)
    _run(ctx, "whatsapp-business", "flows_read", lambda: [ad.waba_flows({"waba_id": w, "limit": 5}) for w in wabas], out)
    _run(ctx, "whatsapp-business", "waba_health", lambda: [_need(ad.waba_overview({"waba_id": w})["can_send_message"], "no health status") for w in wabas], out)
    def calling():
        rows = [p for w in wabas for p in ad.waba_phone_numbers({"waba_id": w})["rows"]]
        return _need([p for p in rows if (p.get("calling") or {}).get("status")], "no phone number returned calling settings")
    _run(ctx, "whatsapp-business", "calling_settings", calling, out)
    return out


# ---- Pages, Instagram, catalogs, pixel/CAPI (reads through the Business Portfolio) --------------------
def _probe_assets(ctx, svc, asset, listed_probe, calls):
    """List the asset ids, then run each (probe name, fn(adapter, first_id)). Reads only."""
    out: List[Evidence] = []
    ad = _adapter(ctx)
    if not (ctx.secret("wecare/meta-system-user-token") or {}).get("access_token"):
        return [_ev(ctx, svc, "tested", False, listed_probe, "token missing")]
    ids = _run(ctx, svc, listed_probe, lambda: _need(_assets(ad, asset), "no %s visible" % asset), out)
    if not ids:
        return out
    out.append(_ev(ctx, svc, "authenticated", True, "", "%d %s listed" % (len(ids), asset)))
    for name, fn in calls:
        _run(ctx, svc, name, lambda fn=fn: fn(ad, ids[0]), out)
    return out
def probe_facebook_pages(ctx):
    return _probe_assets(ctx, "facebook-pages", "owned_pages", "pages_listed", (
        ("page_info", lambda ad, i: ad.page_info({"page_id": i})),
        ("page_posts", lambda ad, i: ad.page_posts({"page_id": i, "limit": 3}))))
def probe_instagram(ctx):
    return _probe_assets(ctx, "instagram", "owned_instagram_accounts", "accounts_listed", (
        ("account_read", lambda ad, i: ad.instagram_account({"instagram_id": i})),
        ("media_read", lambda ad, i: ad.instagram_media({"instagram_id": i, "limit": 3})),
        ("insights_read", lambda ad, i: _need(ad.instagram_insights({"instagram_id": i, "metric": "reach"})["rows"], "no insight returned"))))
def probe_catalogs(ctx):
    return _probe_assets(ctx, "meta-catalogs", "owned_product_catalogs", "catalogs_listed", (
        ("feeds_read", lambda ad, i: ad.catalog_feeds({"catalog_id": i})),
        ("diagnostics_read", lambda ad, i: ad.catalog_diagnostics({"catalog_id": i}))))
def probe_pixel_capi(ctx):
    return _probe_assets(ctx, "meta-pixel-capi", "owned_pixels", "pixels_listed", (
        ("pixel_stats", lambda ad, i: ad.pixel_stats({"pixel_id": i, "aggregation": "event_source"})),
        ("pixel_diagnostics", lambda ad, i: _need(ad.pixel_diagnostics({"pixel_id": i})["rows"], "no diagnostics returned"))))
# ---- messaging, travel --------------------------------------------------------
def probe_plivo(ctx: ProbeContext) -> List[Evidence]:
    """Account, owned numbers and call records, all GET with limit 1. Nothing is sent or dialled. The message resource is not
    probed: repo policy keeps Plivo off the SMS path."""
    import ph_plivo
    out: List[Evidence] = []
    p = ctx.secret("wecare/plivo/api") or {}
    if not p.get("auth_id") or not p.get("auth_token"):
        return [_ev(ctx, "plivo", "tested", False, "account_get", "auth_id/auth_token missing")]
    adapter = ph_plivo.PlivoAdapter(lambda: p, ctx.http)
    if _run(ctx, "plivo", "account_get", lambda: _need(adapter.account({}), "empty account"), out):
        out.append(_ev(ctx, "plivo", "authenticated", True, "", "auth id/token accepted"))
        _run(ctx, "plivo", "list_numbers", lambda: len(adapter.numbers({"limit": 1})["numbers"]), out)
        _run(ctx, "plivo", "list_calls", lambda: len(adapter.calls({"limit": 1})["calls"]), out)
    return out
def probe_sinch(ctx: ProbeContext) -> List[Evidence]:
    """Sinch SMS has no read endpoint, so only the RCS token exchange (authentication, no message) can be probed.
    A 401 here is gap G-15: the stored credential type is unconfirmed. Endpoints and the secret id are configuration
    (see ph_sinch.ENDPOINT_ENV); the secret id is the one the registry declares."""
    import os
    import ph_registry
    import ph_sinch
    out: List[Evidence] = []
    rcs = ctx.secret(next(n for n, _ in ph_registry.BY_ID["sinch"].secrets if n.endswith("/rcs"))) or {}
    adapter = ph_sinch.SinchAdapter(lambda: {}, lambda: rcs, ctx.http, endpoints={k: os.environ.get(v, "") for k, v in ph_sinch.ENDPOINT_ENV.items()})
    def auth():
        adapter._rcs_token(adapter._rcs_credentials())
        return "token issued"
    if _run(ctx, "sinch", "rcs_auth", auth, out):
        out.append(_ev(ctx, "sinch", "authenticated", True, "", "RCS token exchange accepted"))
    return out
def probe_amadeus(ctx: ProbeContext) -> List[Evidence]:
    """The secret is a bare API key string (X-API-Key). Airline reference lookup is free and read-only."""
    out: List[Evidence] = []
    sec = ctx.secret("wecare/amadeus-travel-builder") or {}
    key = sec.get("_raw") or sec.get("api_key", "")   # stored as a bare key string
    if not key:
        return [_ev(ctx, "amadeus", "tested", False, "reference_airlines", "no key")]
    if _run(ctx, "amadeus", "reference_airlines",
            lambda: _need(_get(ctx, "https://api.amadeus.com/v1/reference-data/airlines?airlineCodes=AI",
                               {"X-API-Key": key.strip()}, "Amadeus").get("data"), "no airline returned"), out):
        out.append(_ev(ctx, "amadeus", "authenticated", True, "", "API key accepted"))
    return out


# ---- Google, operator identity -------------------------------------------------
def _gtoken(ctx):
    if ctx.tokens is None:
        raise core.HubError("no Google token provider")
    return {"Authorization": "Bearer " + ctx.tokens.token(G_READ)}


def _google(ctx, svc, probe, url, pick, method="GET", body=None):
    out: List[Evidence] = []

    def call():
        if method == "GET":
            data = _get(ctx, url, _gtoken(ctx), svc)
        else:
            status, data = ctx.http.request(method, url, headers=_gtoken(ctx), json_body=body)
            if status != 200 or data is None:
                raise core.HubError("%s HTTP %s" % (svc, status))
        return pick(data)
    res = _run(ctx, svc, probe, call, out)
    if res is not None:
        out.append(_ev(ctx, svc, "authenticated", True, "", "operator service account: %s" % res))
    return out


def probe_search_console(ctx):
    return _google(ctx, "google-search-console", "list_sites", "https://searchconsole.googleapis.com/webmasters/v3/sites",
                   lambda d: "%d sites" % len(_need(d.get("siteEntry"), "no sites")))


def probe_ga4(ctx):
    pid = (ctx.secret("wecare/google/cloud") or {}).get("ga4_property_id", "")
    if not re.fullmatch(r"\d+", str(pid)):
        return [_ev(ctx, "google-ga4", "tested", False, "run_report", "ga4_property_id missing")]
    return _google(ctx, "google-ga4", "run_report", "https://analyticsdata.googleapis.com/v1beta/properties/%s:runReport" % pid,
                   lambda d: "report rows=%d" % len(d.get("rows", [])), "POST",
                   {"dateRanges": [{"startDate": "7daysAgo", "endDate": "yesterday"}], "metrics": [{"name": "sessions"}]})


def _adapter_probe(ctx, svc, build, checks, label="operator service account"):
    """Run each (probe name, fn(adapter) -> detail) through the real adapter; one authenticated row if any passed."""
    out: List[Evidence] = []
    adapter = build()
    details = [d for d in (_run(ctx, svc, name, lambda fn=fn: fn(adapter), out) for name, fn in checks) if d is not None]
    if details:
        out.append(_ev(ctx, svc, "authenticated", True, "", "%s: %s" % (label, "; ".join(map(str, details)))))
    return out


def probe_bigquery(ctx):
    import ph_bigquery as bq
    return _adapter_probe(ctx, "google-bigquery", lambda: bq.BigQueryAdapter(ctx.tokens, ctx.http), (
        ("list_datasets", lambda a: "%d datasets" % len(a.list_datasets({})["datasets"])),
        ("dry_run_select", lambda a: "dry run %d bytes" % _need_int(a.query({"sql": "SELECT 1 AS one", "dry_run_only": True})["estimatedBytes"]))))


def _need_int(v):
    if not isinstance(v, int):
        raise core.HubError("no byte estimate")
    return v


def probe_vertex(ctx):
    import ph_vertex as vx
    return _adapter_probe(ctx, "google-vertex", lambda: vx.VertexAdapter(ctx.tokens, ctx.http), (
        ("list_endpoints", lambda a: "%d endpoints (read permission only; no prediction made)" % len(a.endpoints({})["endpoints"])),
        ("list_publisher_models", lambda a: "%d publisher models" % len(_need(a.publisher_models({"page_size": 5})["publisherModels"], "no publisher models")))))


def probe_merchant(ctx):
    import ph_merchant as mc
    return _adapter_probe(ctx, "google-merchant", lambda: mc.MerchantAdapter(ctx.tokens, ctx.http), (
        ("list_accounts", lambda a: "%d accounts" % len(_need(a.accounts({})["accounts"], "no Merchant Center account visible"))),))


def probe_business_profile(ctx):
    import ph_business_profile as bp
    return _adapter_probe(ctx, "google-business-profile", lambda: bp.BusinessProfileAdapter(ctx.tokens, ctx.http), (
        ("list_accounts", lambda a: "%d accounts" % len(_need(a.accounts({})["accounts"], "no Business Profile account visible"))),))


def probe_maps(ctx):
    import ph_maps as mp
    lat, lng = 28.6139, 77.2090  # New Delhi: a fixed public point, no customer data
    pt = {"latitude": lat, "longitude": lng}
    adapter_fn = lambda: mp.MapsAdapter(lambda: (ctx.secret("wecare/google-maps") or {}).get("api_key", ""), ctx.http)  # noqa: E731
    return _adapter_probe(ctx, "google-maps", adapter_fn, (
        ("geocode", lambda a: "%d results" % len(_need(a.geocode({"address": "Connaught Place, New Delhi"}).get("results"), "no result"))),
        ("places_search", lambda a: "%d places" % len(_need(a.places_search({"query": "India Gate", "max_results": 1}).get("places"), "no place"))),
        ("compute_route", lambda a: "%d routes" % len(_need(a.route({"origin": {"address": "India Gate, New Delhi"}, "destination": {"address": "Red Fort, Delhi"}}).get("routes"), "no route"))),
        ("weather", lambda a: "ok" if _need(a.weather_current(pt), "no data") else ""),
        ("air_quality", lambda a: "ok" if _need(a.air_quality(pt), "no data") else ""),
        ("pollen", lambda a: "ok" if _need(a.pollen({"latitude": 51.5072, "longitude": -0.1276, "days": 1}), "no data") else "")), label="API key from Secrets Manager")


def probe_indexing(ctx):
    import ph_indexing as ix
    return _adapter_probe(ctx, "google-indexing", lambda: ix.IndexingAdapter(ctx.tokens, ctx.http), (
        ("get_metadata", lambda a: "metadata read ok" if _need(a.metadata({"url": SITE}), "no response") else ""),))


def probe_pagespeed(ctx):
    """PageSpeed Insights with the stored restricted key. Free; one mobile performance run."""
    out: List[Evidence] = []
    key = (ctx.secret("wecare/google/cloud") or {}).get("api_key", "")
    q = urllib.parse.urlencode({"url": SITE, "strategy": "mobile", "category": "performance", "key": key})

    def run():
        d = _get(ctx, "https://pagespeedonline.googleapis.com/pagespeedonline/v5/runPagespeed?" + q,
                 {"Referer": SITE}, "PageSpeed")
        return "mobile performance %d" % round(d["lighthouseResult"]["categories"]["performance"]["score"] * 100)
    detail = _run(ctx, "google-pagespeed", "run_pagespeed", run, out)
    if detail:
        out.append(_ev(ctx, "google-pagespeed", "authenticated", True, "", detail))
    return out

# ---- Amazon Bedrock (catalog, entitlement and IAM are separate facts; nothing is invoked) -----
def probe_bedrock(ctx: ProbeContext) -> List[Evidence]:
    out: List[Evidence] = []
    sess = ctx.aws_session
    if sess is None:
        return [_ev(ctx, "amazon-bedrock", "tested", False, "list_models", "no AWS session")]
    b = sess.client("bedrock")
    state = {}

    def catalog():
        models = [m for m in b.list_foundation_models()["modelSummaries"]
                  if "TEXT" in m.get("outputModalities", []) and m.get("modelLifecycle", {}).get("status") == "ACTIVE"]
        state["models"] = _need(models, "no ACTIVE text models in this region")
        return "%d ACTIVE text models" % len(models)
    if _run(ctx, "amazon-bedrock", "list_models", catalog, out):
        out.append(_ev(ctx, "amazon-bedrock", "authenticated", True, "", "bedrock:ListFoundationModels allowed"))
    if not state.get("models"):
        return out
    sample = state["models"][:5]

    def entitlement():
        ok = [m["modelId"] for m in sample
              if b.get_foundation_model_availability(modelId=m["modelId"]).get("authorizationStatus") == "AUTHORIZED"]
        return "%d/%d sampled models AUTHORIZED" % (len(_need(ok, "no sampled model authorized")), len(sample))
    _run(ctx, "amazon-bedrock", "entitlement", entitlement, out)

    def iam():
        arn = sess.client("sts").get_caller_identity()["Arn"]
        if ":assumed-role/" in arn:
            arn = sess.client("iam").get_role(RoleName=arn.split(":assumed-role/")[1].split("/")[0])["Role"]["Arn"]
        region = sess.region_name or "us-east-1"
        res = sess.client("iam").simulate_principal_policy(
            PolicySourceArn=arn, ActionNames=["bedrock:InvokeModel"],
            ResourceArns=["arn:aws:bedrock:%s::foundation-model/%s" % (region, sample[0]["modelId"])])
        decision = res["EvaluationResults"][0]["EvalDecision"]
        if decision != "allowed":
            raise core.HubError("InvokeModel %s for the operator role" % decision)
        return "InvokeModel allowed for the operator role (simulation; the gateway Lambda role is not checked here)"
    _run(ctx, "amazon-bedrock", "iam_invoke_simulation", iam, out)
    return out


PROBES = {
    "meta-devtools": probe_meta_devtools, "whatsapp-business": probe_whatsapp, "plivo": probe_plivo, "sinch": probe_sinch,
    "amadeus": probe_amadeus, "google-search-console": probe_search_console, "google-ga4": probe_ga4,
    "google-bigquery": probe_bigquery, "google-vertex": probe_vertex, "google-merchant": probe_merchant,
    "google-business-profile": probe_business_profile, "google-pagespeed": probe_pagespeed,
    "amazon-bedrock": probe_bedrock, "facebook-pages": probe_facebook_pages, "instagram": probe_instagram,
    "meta-catalogs": probe_catalogs, "meta-pixel-capi": probe_pixel_capi,
    "google-maps": probe_maps, "google-indexing": probe_indexing,
}
