#!/usr/bin/env python3
"""Authenticated READ-ONLY provider tests using credentials from AWS Secrets Manager.
Secrets are read in-process and never printed, logged or written. Output holds only status codes,
counts, non-secret ids, permission names and expiry dates. GET/list calls only: no sends, no writes,
no inference. Output: <out>/providers.json
  --only meta,razorpay,openai,anthropic,bedrock,github,bing,plivo,sinch,amadeus"""
import base64, hashlib, hmac, json, time, urllib.parse, urllib.request, urllib.error
from audit_common import *

import pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
from meta_graph_version import graph_base
GRAPH = graph_base()
WABAS = {"waba1": "2094615664435155", "waba2": "2513394156072604"}  # ids documented in repo memory/docs

def http(method, url, headers=None, timeout=25):
    req = urllib.request.Request(url, method=method, headers=dict(headers or {}, **{"User-Agent": "wecare-audit-readonly/1"}))
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            raw = r.read()
            status = r.status
    except urllib.error.HTTPError as e:
        raw, status = e.read(), e.code
    except Exception as e:
        return type(e).__name__, None
    try:
        return status, json.loads(raw)
    except ValueError:
        return status, None

def secret(sm, name):
    try:
        v = sm.get_secret_value(SecretId=name)["SecretString"]
    except Exception as e:
        return None
    try:
        return json.loads(v)
    except ValueError:
        return v.strip()

def err(body):
    e = (body or {}).get("error") if isinstance(body, dict) else None
    if isinstance(e, dict):
        return scrub("%s/%s %s" % (e.get("code"), e.get("error_subcode", ""), str(e.get("message", ""))[:120]))
    return scrub(str(e)[:120]) if e else ""

def basic(u, p):
    return {"Authorization": "Basic " + base64.b64encode(("%s:%s" % (u, p)).encode()).decode()}

# ---------------------------------------------------------------- Meta
def graph(path, token, app_secret=None, **params):
    params["access_token"] = token
    if app_secret:
        params["appsecret_proof"] = hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()
    return http("GET", "%s/%s?%s" % (GRAPH, path, urllib.parse.urlencode(params)))

def graph_count(path, token, app_secret, field=None, **params):
    """Count items (and optionally group by a field) following paging, capped at 20 pages."""
    from collections import Counter
    n, groups, url = 0, Counter(), None
    params.update(limit=100)
    s, b = graph(path, token, app_secret, **params)
    for _ in range(20):
        if s != 200 or not isinstance(b, dict):
            return s, None, err(b)
        for it in b.get("data", []):
            n += 1
            if field:
                groups[str(it.get(field))] += 1
        nxt = (b.get("paging") or {}).get("next")
        if not nxt:
            break
        s, b = http("GET", nxt)
    return 200, {"count": n, "by": dict(groups)}, ""

def test_meta(sm, R):
    d = secret(sm, "wecare/meta-system-user-token")
    if not isinstance(d, dict):
        R["meta"] = {"credential": False}; return
    # app access token is app_id|app_secret; the stored `app_token` field is tried second
    app_tok = ("%s|%s" % (d.get("app_id"), d.get("app_secret")) if d.get("app_id") and d.get("app_secret") else d.get("app_token"))
    out = {"credential": True, "has_app_secret": bool(d.get("app_secret")), "has_app_secret_waba2": bool(d.get("app_secret_waba2")), "tokens": {}}
    for label, tk, asec in (("primary", d.get("access_token"), d.get("app_secret")), ("waba2", d.get("access_token_waba2"), d.get("app_secret_waba2"))):
        if not tk:
            out["tokens"][label] = {"present": False}; continue
        t = {"present": True}
        for inspector in (app_tok, d.get("app_token"), tk):  # app token, stored app_token, then the token inspecting itself
            if not inspector:
                continue
            s, b = http("GET", "%s/debug_token?%s" % (GRAPH, urllib.parse.urlencode({"input_token": tk, "access_token": inspector})))
            if s == 200:
                break
        if True:
            x = (b or {}).get("data", {}) if isinstance(b, dict) else {}
            exp = x.get("expires_at")
            dexp = x.get("data_access_expires_at")
            t["debug_token"] = {"http": s, "is_valid": x.get("is_valid"), "type": x.get("type"), "app_id": x.get("app_id"),
                "expires_at": ("never" if exp == 0 else time.strftime("%Y-%m-%d", time.gmtime(exp)) if exp else None),
                "data_access_expires_at": (time.strftime("%Y-%m-%d", time.gmtime(dexp)) if dexp else None),
                "scopes": sorted(x.get("scopes", [])), "error": err(b) if s != 200 else ""}
        s, b = graph("me", tk, asec, fields="id,name")
        t["me"] = {"http": s, "id": (b or {}).get("id") if isinstance(b, dict) else None, "error": err(b) if s != 200 else ""}
        s, b = graph("me/permissions", tk, asec)
        t["permissions"] = {"http": s, "granted": sorted(p["permission"] for p in (b or {}).get("data", []) if p.get("status") == "granted") if isinstance(b, dict) and s == 200 else None}
        s, b = graph("me/businesses", tk, asec, fields="id,verification_status")
        t["businesses"] = {"http": s, "items": [{"id": x["id"], "verification": x.get("verification_status")} for x in (b or {}).get("data", [])] if s == 200 and isinstance(b, dict) else None, "error": err(b) if s != 200 else ""}
        s, b = graph("me/adaccounts", tk, asec, fields="id,account_status,currency", limit=100)
        accts = [x for x in (b or {}).get("data", [])] if s == 200 and isinstance(b, dict) else None
        t["ad_accounts"] = {"http": s, "items": [{"id": x["id"], "status": x.get("account_status"), "currency": x.get("currency")} for x in accts] if accts is not None else None, "error": err(b) if s != 200 else ""}
        t["campaigns"], t["pixels"] = {}, {}
        for x in (accts or [])[:5]:
            c = graph_count(x["id"] + "/campaigns", tk, asec, "effective_status")
            t["campaigns"][x["id"]] = {"http": c[0], "count": c[1] and c[1]["count"], "by_status": c[1] and c[1]["by"], "error": c[2]}
            s, b = graph(x["id"] + "/adspixels", tk, asec, fields="id,name,is_unavailable")
            t["pixels"][x["id"]] = {"http": s, "items": [{"id": p["id"], "name": p.get("name")} for p in (b or {}).get("data", [])] if s == 200 and isinstance(b, dict) else None, "error": err(b) if s != 200 else ""}
        out["tokens"][label] = t
    # WABAs / phones / templates with each token; keep the first token that can read the WABA
    out["wabas"] = {}
    for wl, wid in WABAS.items():
        res = {"id": wid}
        for label, tk, asec in (("primary", d.get("access_token"), d.get("app_secret")), ("waba2", d.get("access_token_waba2"), d.get("app_secret_waba2"))):
            if not tk: continue
            s, b = graph(wid, tk, asec, fields="id,name,currency,account_review_status,business_verification_status")
            if s != 200:
                res.setdefault("tried", {})[label] = {"http": s, "error": err(b)}; continue
            res["token_used"] = label
            res["waba"] = {k: b.get(k) for k in ("name", "currency", "account_review_status", "business_verification_status")}
            s, b = graph(wid + "/phone_numbers", tk, asec, fields="id,display_phone_number,verified_name,quality_rating,status,name_status,messaging_limit_tier,platform_type")
            res["phones"] = [{k: p.get(k) for k in ("id", "display_phone_number", "verified_name", "quality_rating", "status", "name_status", "messaging_limit_tier")} for p in (b or {}).get("data", [])] if s == 200 and isinstance(b, dict) else {"http": s, "error": err(b)}
            c = graph_count(wid + "/message_templates", tk, asec, "status")
            res["templates"] = {"http": c[0], "count": c[1] and c[1]["count"], "by_status": c[1] and c[1]["by"], "error": c[2]}
            break
        out["wabas"][wl] = res
    R["meta"] = out

# ---------------------------------------------------------------- others
def test_razorpay(sm, R):
    d = secret(sm, "wecare/razorpay/api")
    if not isinstance(d, dict) or not d.get("key_id") or not d.get("key_secret"):
        R["razorpay"] = {"credential": False}; return
    h = basic(d["key_id"], d["key_secret"])
    out = {"credential": True, "mode_field": d.get("mode"), "key_prefix_mode": d["key_id"].split("_")[1] if d["key_id"].count("_") >= 2 else None}
    for ep in ("payments", "settlements"):
        s, b = http("GET", "https://api.razorpay.com/v1/%s?count=1" % ep, h)
        out[ep] = {"http": s, "items_returned": len(b.get("items", [])) if isinstance(b, dict) else None,
                   "error": (b or {}).get("error", {}).get("description", "")[:100] if isinstance(b, dict) and s != 200 else ""}
    R["razorpay"] = out

def test_openai(sm, R):
    d = secret(sm, "wecare/ai/openai"); k = isinstance(d, dict) and d.get("OPENAI_API_KEY")
    if not k: R["openai"] = {"credential": False}; return
    s, b = http("GET", "https://api.openai.com/v1/models", {"Authorization": "Bearer " + k})
    R["openai"] = {"credential": True, "http": s, "models": len(b.get("data", [])) if isinstance(b, dict) and s == 200 else None, "error": err(b) if s != 200 else ""}

def test_anthropic(sm, R):
    d = secret(sm, "wecare/ai/anthropic"); k = isinstance(d, dict) and d.get("api_key")
    if not k: R["anthropic"] = {"credential": False}; return
    s, b = http("GET", "https://api.anthropic.com/v1/models?limit=100", {"x-api-key": k, "anthropic-version": "2023-06-01"})
    R["anthropic"] = {"credential": True, "http": s, "models": len(b.get("data", [])) if isinstance(b, dict) and s == 200 else None, "error": err(b) if s != 200 else ""}

def test_bedrock(sess, R):
    b = client(sess, "bedrock"); out = {}
    try:
        fm = b.list_foundation_models()["modelSummaries"]
        out["foundation_models"] = len(fm); out["providers"] = sorted({m["providerName"] for m in fm})
    except Exception as e: out["foundation_models_error"] = type(e).__name__
    try:
        ip = list(paginate(b, "list_inference_profiles", "inferenceProfileSummaries"))
        out["inference_profiles"] = len(ip)
    except Exception as e: out["inference_profiles_error"] = type(e).__name__
    try:
        out["custom_models"] = len(b.list_custom_models()["modelSummaries"])
        out["guardrails"] = len(b.list_guardrails()["guardrails"])
    except Exception as e: out["custom_error"] = type(e).__name__
    R["bedrock"] = out

def test_github(sm, R):
    d = secret(sm, "wecare/github/actions-read")
    tok = (d.get("token") if isinstance(d, dict) else d) or ""
    out = {"secret_exists": d is not None, "token_present": bool(tok), "note_key_present": isinstance(d, dict) and "note" in d}
    if tok:
        s, b = http("GET", "https://api.github.com/repos/wecare-digital/wecare-digital", {"Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json"})
        out["authenticated_http"] = s
        out["message"] = (b or {}).get("message") if isinstance(b, dict) and s != 200 else ""
    s, b = http("GET", "https://api.github.com/repos/wecare-digital/wecare-digital", {"Accept": "application/vnd.github+json"})
    out["unauthenticated_repo_http"] = s
    out["default_branch"] = (b or {}).get("default_branch") if isinstance(b, dict) else None
    out["private"] = (b or {}).get("private") if isinstance(b, dict) else None
    R["github"] = out

def _bing_host(u):
    """Compare Bing sites by host: ignore scheme, `www.`, case and trailing slash."""
    h = urllib.parse.urlparse(u if "://" in str(u) else "https://" + str(u)).hostname or ""
    return h.lower().rstrip(".").removeprefix("www.")
def test_bing(sm, R):
    d = secret(sm, "wecare/bing/api"); k = isinstance(d, dict) and d.get("api_key")
    if not k: R["bing"] = {"credential": False}; return
    s, b = http("GET", "https://ssl.bing.com/webmaster/api.svc/json/GetUserSites?apikey=" + urllib.parse.quote(k))
    sites = b.get("d") if isinstance(b, dict) else None
    R["bing"] = {"credential": True, "http": s, "sites": len(sites) if isinstance(sites, list) else None, "configured_site_in_list": bool(isinstance(sites, list) and d.get("site_url") and any(_bing_host(d["site_url"]) == _bing_host(x.get("Url", "")) for x in sites)),
                 "error": ("%s" % (b or {}).get("Message", ""))[:100] if isinstance(b, dict) and s != 200 else ""}

def test_plivo(sm, R):
    d = secret(sm, "wecare/plivo/api")
    if not isinstance(d, dict) or not d.get("auth_id") or not d.get("auth_token"): R["plivo"] = {"credential": False}; return
    s, b = http("GET", "https://api.plivo.com/v1/Account/%s/" % d["auth_id"], basic(d["auth_id"], d["auth_token"]))
    R["plivo"] = {"credential": True, "http": s, "account_type": (b or {}).get("account_type") if isinstance(b, dict) else None,
                  "state": (b or {}).get("state") if isinstance(b, dict) else None}

def test_sinch(sm, R):
    d = secret(sm, "wecare/sinch/rcs")
    sms = secret(sm, "wecare/sinch/sms")
    out = {"rcs_credential": isinstance(d, dict), "sms_credential": isinstance(sms, dict),
           "rcs_has_webhook_secret": isinstance(d, dict) and bool(d.get("webhook_secret")), "sms_read_endpoint": "none safe (send-only GET API); not called"}
    if isinstance(d, dict) and d.get("project_id") and d.get("app_id"):
        out["conversation_app_get"] = {}
        for region in ("us", "eu", "br"):
            s, b = http("GET", "https://%s.conversation.api.sinch.com/v1/projects/%s/apps/%s" % (region, d["project_id"], d["app_id"]), basic(d.get("username", ""), d.get("password", "")))
            out["conversation_app_get"][region] = s
            if s == 200:
                out["channels"] = sorted({c.get("channel") for c in (b or {}).get("channel_credentials", [])}); break
    R["sinch"] = out

def test_amadeus(sm, R):
    k = secret(sm, "wecare/amadeus-travel-builder")
    if not isinstance(k, str) or not k: R["amadeus"] = {"credential": False}; return
    # Travel Builder uses a static X-API-Key (no OAuth token endpoint). One reference-data lookup is the minimal read.
    s, b = http("GET", "https://api.amadeus.com/v1/reference-data/airlines?airlineCodes=AI", {"X-API-Key": k, "Accept": "application/json"})
    R["amadeus"] = {"credential": True, "token_endpoint": "n/a (static X-API-Key)", "http": s, "error": err(b) if s != 200 else "", "data_len": len((b or {}).get("data", [])) if isinstance(b, dict) else None}

def main():
    p = parser(__doc__); p.add_argument("--only", default="")
    a = p.parse_args(); sess = session(a.profile); sm = client(sess, "secretsmanager")
    want = set(filter(None, a.only.split(",")))
    R = {"date": today()}
    for name, fn, arg in (("meta", test_meta, sm), ("razorpay", test_razorpay, sm), ("openai", test_openai, sm), ("anthropic", test_anthropic, sm),
                          ("bedrock", test_bedrock, sess), ("github", test_github, sm), ("bing", test_bing, sm), ("plivo", test_plivo, sm),
                          ("sinch", test_sinch, sm), ("amadeus", test_amadeus, sm)):
        if want and name not in want: continue
        try: fn(arg, R)
        except Exception as e: R[name] = {"error": type(e).__name__}
    save(a.out, "providers.json", R)
    print(scrub(json.dumps(R, indent=1, sort_keys=True, default=str)))

main()
