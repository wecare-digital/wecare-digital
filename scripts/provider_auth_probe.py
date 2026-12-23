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
GRAPH = "https://graph.facebook.com/v23.0"
_sm = boto3.client("secretsmanager", region_name=REGION)


def secret(name):
    try:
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
