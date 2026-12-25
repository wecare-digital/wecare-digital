#!/usr/bin/env python3
"""Read-only provider authentication probe. Run in the AWS shell (profile wecare-admin, us-east-1).

    AWS_PROFILE=wecare-admin python3 scripts/provider_auth_probe.py [--json out.json]

Only GET requests. Secrets are read in memory and never printed or written; output holds statuses, counts
and non-secret identifiers. A provider is "authenticated" only when a live call returned 2xx.
Stages reported per provider: credential_available, authenticated, read_tested (what was read).
"""
import argparse
import hashlib
import hmac
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

import boto3

REGION = "us-east-1"
from meta_graph_version import graph_base
GRAPH = graph_base()
AD_ACCOUNT = "act_506155527842845"
_sm = None


def secret(name):
    global _sm
    try:
        _sm = _sm or boto3.client("secretsmanager", region_name=REGION)
        return json.loads(_sm.get_secret_value(SecretId=name)["SecretString"])
    except Exception as e:  # noqa: BLE001
        return {"__error": type(e).__name__}


def get(url, headers=None):
    req = urllib.request.Request(url, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read(2_000_000) or b"{}")
    except urllib.error.HTTPError as e:
        try:
            body = json.loads(e.read(20000) or b"{}")
        except Exception:  # noqa: BLE001
            body = {}
        err = body.get("error") if isinstance(body.get("error"), dict) else {}
        return e.code, {"error_type": err.get("type") or body.get("type"), "error_code": err.get("code"),
                        "error_subcode": err.get("error_subcode")}
    except Exception as e:  # noqa: BLE001
        return 0, {"error_type": type(e).__name__}


def graph(path, token, app_secret, **params):
    proof = hmac.new(app_secret.encode(), token.encode(), hashlib.sha256).hexdigest()
    q = urllib.parse.urlencode({**params, "access_token": token, "appsecret_proof": proof})
    return get("%s/%s?%s" % (GRAPH, path, q))



# ---- pure helpers (unit-tested; never include tokens, URLs or error messages in their output) ----
ERROR_HINTS = {
    10: "permission not granted to token: add the scope (e.g. ads_read, whatsapp_business_management, pages_show_list, instagram_basic) and assign the asset to the system user",
    100: "invalid parameter, field or node: field not available for this object or object id not visible to this token",
    190: "access token invalid/expired: regenerate the system user token",
    200: "permission/asset: system user lacks the required permission on this asset (assign asset in Business Settings)",
    204: "permission/asset: calling not enabled or no access to this asset",
    299: "permission/asset: missing permission on this asset",
    368: "action blocked temporarily by Meta policy",
    4: "app rate limit reached", 17: "user rate limit reached", 32: "page rate limit reached", 80004: "ads management rate limit reached",
    3: "capability not enabled for this app/asset (e.g. calling API not enabled on this number)",
    2500: "invalid request for this endpoint (often wrong node type)",
}
def explain_error(status, body):
    """Compact denied-call record: http, Graph code/subcode/type and the missing permission/asset it maps to."""
    code = body.get("error_code") if isinstance(body, dict) else None
    rec = {"denied": True, "http": status, "error_code": code,
           "error_subcode": (body or {}).get("error_subcode"), "error_type": (body or {}).get("error_type")}
    if status == 0:
        rec["maps_to"] = "network/transport failure, not a permission result"
    else:
        rec["maps_to"] = ERROR_HINTS.get(code, "unmapped Graph error: check code in Meta error reference")
    return rec
def count_by(items, key):
    out = {}
    for i in items:
        k = str(i.get(key)) if i.get(key) is not None else "UNKNOWN"
        out[k] = out.get(k, 0) + 1
    return dict(sorted(out.items()))
def fetch_all(fetch, path, max_pages=50, **params):
    """Page through a Graph edge using cursors only (paging.next carries the access token and is never used)."""
    rows, after, pages = [], None, 0
    while pages < max_pages:
        q = dict(params)
        if after:
            q["after"] = after
        st, d = fetch(path, **q)
        pages += 1
        if st != 200:
            return rows, explain_error(st, d), pages
        rows.extend(d.get("data", []))
        paging = d.get("paging") or {}
        after = (paging.get("cursors") or {}).get("after") if paging.get("next") else None
        if not after:
            return rows, None, pages
    return rows, {"truncated_at_pages": max_pages}, pages
def summarize_campaigns(rows):
    return {"total": len(rows), "by_effective_status": count_by(rows, "effective_status"),
            "by_configured_status": count_by(rows, "status")}
def summarize_insights(rows):
    if not rows:
        return {"rows": 0, "note": "no delivery in window"}
    r = rows[0]
    return {"rows": len(rows), "date_start": r.get("date_start"), "date_stop": r.get("date_stop"),
            **{k: r.get(k) for k in ("spend", "impressions", "clicks", "reach", "ctr")}}
def summarize_pixels(rows):
    return [{"id": p.get("id"), "name": p.get("name"), "last_fired_time": p.get("last_fired_time")} for p in rows]
def summarize_templates(rows):
    return {"total": len(rows), "by_status": count_by(rows, "status"), "by_category": count_by(rows, "category")}
def summarize_flows(rows):
    return {"total": len(rows), "by_status": count_by(rows, "status")}
def summarize_phone(p):
    keys = ("id", "display_phone_number", "quality_rating", "quality_score", "messaging_limit_tier", "throughput",
            "health_status", "name_status", "status", "platform_type", "code_verification_status")
    out = {k: p.get(k) for k in keys if k in p}
    hs = p.get("health_status")
    if isinstance(hs, dict):
        out["health_status"] = {"can_send_message": hs.get("can_send_message"),
                                "entities": [{"entity_type": e.get("entity_type"), "can_send_message": e.get("can_send_message"),
                                              "errors": [{"error_code": x.get("error_code")} for x in e.get("errors", [])]}
                                             for e in hs.get("entities", [])]}
    return out
def summarize_profile(rows):
    p = rows[0] if rows else {}
    return {"fields_present": sorted(k for k, v in p.items() if v not in (None, "", [])),
            "websites": len(p.get("websites") or []), "vertical": p.get("vertical")}
def summarize_pages(rows):
    return [{"id": p.get("id"), "name": p.get("name"),
             "instagram_business_account_id": (p.get("instagram_business_account") or {}).get("id")} for p in rows]
def derive_business_id(*candidates):
    for c in candidates:
        if isinstance(c, dict) and c.get("id"):
            return str(c["id"])
    return None

def probe_meta_extended(out, tok, app, waba, fetch=None):
    """All GET. `fetch(path, **params) -> (status, body)`; defaults to signed Graph calls."""
    fetch = fetch or (lambda path, **p: graph(path, tok, app, **p))
    ads = {"ad_account": AD_ACCOUNT}
    st, d = fetch(AD_ACCOUNT, fields="id,name,account_status,currency,business")
    biz = None
    if st == 200:
        ads["account"] = {"status": d.get("account_status"), "currency": d.get("currency")}
        biz = derive_business_id(d.get("business"))
    else:
        ads["account"] = explain_error(st, d)
    rows, err, _ = fetch_all(fetch, AD_ACCOUNT + "/campaigns", fields="id,status,effective_status", limit=200)
    ads["campaigns"] = summarize_campaigns(rows) if not err or rows else err
    if err and rows:
        ads["campaigns"]["error"] = err
    st, d = fetch(AD_ACCOUNT + "/insights", date_preset="last_7d", fields="spend,impressions,clicks,reach,ctr")
    ads["insights_last_7d"] = summarize_insights(d.get("data", [])) if st == 200 else explain_error(st, d)
    rows, err, _ = fetch_all(fetch, AD_ACCOUNT + "/adspixels", fields="id,name,last_fired_time", limit=100)
    ads["pixels"] = err if err and not rows else summarize_pixels(rows)
    out["meta_ads_active"] = ads
    wa = {}
    if waba:
        st, d = fetch(waba, fields="owner_business_info")
        wa_biz = derive_business_id(d.get("owner_business_info")) if st == 200 else None
        if st != 200:
            wa["owner_business_info"] = explain_error(st, d)
        biz = biz or wa_biz
        rows, err, _ = fetch_all(fetch, waba + "/phone_numbers", fields="id", limit=50)
        phones = []
        for r in rows:
            pid = r.get("id")
            st, d = fetch(pid, fields="display_phone_number,quality_rating,quality_score,messaging_limit_tier,throughput,health_status,name_status,status,platform_type")
            phones.append(summarize_phone(d) if st == 200 else {"id": pid, **explain_error(st, d)})
            st, d = fetch(pid + "/whatsapp_business_profile", fields="about,address,description,email,vertical,websites,profile_picture_url")
            wa.setdefault("business_profile", {})[pid] = summarize_profile(d.get("data", [])) if st == 200 else explain_error(st, d)
            st, d = fetch(pid + "/settings")
            wa.setdefault("calling_settings", {})[pid] = (
                {"calling_present": "calling" in d, "calling_status": (d.get("calling") or {}).get("status")}
                if st == 200 else explain_error(st, d))
        wa["phone_numbers"] = err if err and not rows else phones
        rows, err, pages = fetch_all(fetch, waba + "/message_templates", fields="id,status,category", limit=100)
        wa["templates"] = {**summarize_templates(rows), "pages": pages, **({"error": err} if err else {})}
        rows, err, pages = fetch_all(fetch, waba + "/flows", fields="id,status", limit=100)
        wa["flows"] = err if err and not rows else summarize_flows(rows)
        out["whatsapp_extended"] = wa
    rows, err, _ = fetch_all(fetch, "me/accounts", fields="id,name,instagram_business_account{id}", limit=100)
    out["pages_instagram"] = err if err and not rows else {"count": len(rows), "pages": summarize_pages(rows)}
    if biz:
        rows, err, _ = fetch_all(fetch, biz + "/owned_product_catalogs", fields="id,name", limit=100)
        out["catalogs"] = {"business_id": biz, **({"result": err} if err and not rows else
                           {"count": len(rows), "catalogs": [{"id": c.get("id"), "name": c.get("name")} for c in rows]})}
    else:
        out["catalogs"] = {"result": "business id not derivable from ad account business or WABA owner_business_info"}

def probe_meta(out):
    s = secret("wecare/meta-system-user-token")
    if "__error" in s:
        out["meta"] = {"credential_available": False, "reason": s["__error"]}
        return
    for tag, tok, app in (("waba1", s.get("access_token"), s.get("app_secret")),
                          ("waba2", s.get("access_token_waba2"), s.get("app_secret_waba2"))):
        r = {"credential_available": bool(tok and app)}
        if not r["credential_available"]:
            out["meta_" + tag] = r
            continue
        st, d = graph("debug_token", tok, app, input_token=tok)
        if st == 200:
            x = d.get("data", {})
            exp = x.get("expires_at", 0)
            r.update(authenticated=bool(x.get("is_valid")), type=x.get("type"), app_id=x.get("app_id"),
                     scopes=sorted(x.get("scopes", [])), never_expires=exp == 0,
                     days_to_expiry=None if exp == 0 else round((exp - time.time()) / 86400, 1))
        else:
            r.update(authenticated=False, http=st, **d)
        st, d = graph("me/businesses", tok, app, fields="id,name,verification_status", limit=10)
        r["businesses"] = [{"id": b.get("id"), "name": b.get("name"), "verification": b.get("verification_status")}
                           for b in d.get("data", [])] if st == 200 else {"http": st, **d}
        st, d = graph("me/adaccounts", tok, app, fields="id,name,account_status,currency", limit=10)
        r["ad_accounts"] = [{"id": a.get("id"), "status": a.get("account_status"), "currency": a.get("currency")}
                            for a in d.get("data", [])] if st == 200 else {"http": st, **d}
        out["meta_" + tag] = r
    waba = s.get("waba_t_id")
    if waba and s.get("access_token") and s.get("app_secret"):
        tok, app = s["access_token"], s["app_secret"]
        r = {"waba_id": waba}
        st, d = graph(waba, tok, app, fields="name,currency,message_template_namespace,account_review_status,business_verification_status")
        r["account"] = d if st == 200 else {"http": st, **d}
        st, d = graph(waba + "/phone_numbers", tok, app, fields="id,display_phone_number,quality_rating,verified_name,code_verification_status,platform_type", limit=20)
        r["phone_numbers"] = d.get("data", []) if st == 200 else {"http": st, **d}
        st, d = graph(waba + "/message_templates", tok, app, fields="status", limit=100)
        if st == 200:
            counts = {}
            for t in d.get("data", []):
                counts[t.get("status")] = counts.get(t.get("status"), 0) + 1
            r["templates_first_page_by_status"] = counts
        else:
            r["templates"] = {"http": st, **d}
        st, d = graph(waba + "/subscribed_apps", tok, app)
        r["webhook_subscribed_apps"] = [a.get("whatsapp_business_api_data", {}).get("name") for a in d.get("data", [])] if st == 200 else {"http": st, **d}
        out["whatsapp"] = r
        probe_meta_extended(out, tok, app, waba)


def probe_razorpay(out):
    s = secret("wecare/razorpay/api")
    kid = next((s[k] for k in ("key_id", "KEY_ID", "RAZORPAY_KEY_ID") if k in s), None)
    ksec = next((s[k] for k in ("key_secret", "KEY_SECRET", "RAZORPAY_KEY_SECRET") if k in s), None)
    if not (kid and ksec):
        out["razorpay"] = {"credential_available": False, "fields": sorted(s)}
        return
    import base64
    auth = "Basic " + base64.b64encode(("%s:%s" % (kid, ksec)).encode()).decode()
    r = {"credential_available": True, "mode": "live" if kid.startswith("rzp_live") else "test"}
    st, d = get("https://api.razorpay.com/v1/payments?count=5", {"Authorization": auth})
    r["authenticated"] = st == 200
    if st == 200:
        r["recent_payment_statuses"] = sorted({p.get("status") for p in d.get("items", [])})
    else:
        r.update(http=st, **d)
    out["razorpay"] = r


def probe_ai(out):
    o = secret("wecare/ai/openai")
    k = o.get("OPENAI_API_KEY") or o.get("api_key")
    if k:
        st, d = get("https://api.openai.com/v1/models", {"Authorization": "Bearer " + k})
        out["openai"] = {"credential_available": True, "authenticated": st == 200, "http": st,
                         "model_count": len(d.get("data", [])) if st == 200 else None}
    else:
        out["openai"] = {"credential_available": False}
    a = secret("wecare/ai/anthropic")
    k = a.get("api_key") or a.get("ANTHROPIC_API_KEY")
    if k:
        st, d = get("https://api.anthropic.com/v1/models?limit=100", {"x-api-key": k, "anthropic-version": "2023-06-01"})
        out["anthropic"] = {"credential_available": True, "authenticated": st == 200, "http": st,
                            "model_count": len(d.get("data", [])) if st == 200 else None}
    else:
        out["anthropic"] = {"credential_available": False}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--json")
    args = ap.parse_args()
    out = {"at": int(time.time()), "note": "read-only; no secret values; mocked tests are not evidence"}
    for fn in (probe_meta, probe_razorpay, probe_ai):
        try:
            fn(out)
        except Exception as e:  # noqa: BLE001
            out[fn.__name__] = {"probe_error": type(e).__name__}
    text = json.dumps(out, indent=2, sort_keys=True)
    print(text)
    if args.json:
        with open(args.json, "w") as f:
            f.write(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
