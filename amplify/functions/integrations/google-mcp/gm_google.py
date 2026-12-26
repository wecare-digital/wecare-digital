"""Read-only Google API access (GA4, Search Console, Ads)."""
import re
from urllib.parse import quote

import gm_aws as aws
import gm_common as c

_access_cache = {}


class ToolError(Exception):
    """Safe-to-show error message."""


def reset_cache():
    _access_cache.clear()


def access_token(owner):
    hit = _access_cache.get(owner)
    if hit and hit[1] > c.now() + 60:
        return hit[0]
    rec = aws.get("owner#" + owner)
    if not rec:
        raise ToolError("Google account not connected. Reconnect the connector.")
    refresh = aws.decrypt_refresh(rec["encryptedGoogleRefreshToken"], owner)
    status, body = c.call_json("POST", c.GOOGLE_TOKEN_URL, form={
        "client_id": c.env("GOOGLE_CLIENT_ID"), "client_secret": aws.google_client_secret(),
        "refresh_token": refresh, "grant_type": "refresh_token"})
    if status != 200 or not isinstance(body, dict) or not body.get("access_token"):
        raise ToolError("Google authorization expired or revoked. Reconnect the connector.")
    _access_cache[owner] = (body["access_token"], c.now() + int(body.get("expires_in", 3600)))
    return body["access_token"]


_CODE_RE = re.compile(r"[A-Z][A-Z0-9_]{0,63}\Z")
_KEY_RE = re.compile(r"[a-zA-Z][a-zA-Z0-9_]{0,40}\Z")


def _safe_error_code(body):
    """Extract only strict enum error codes from a Google REST/Ads error body (never messages or ids)."""
    if not isinstance(body, dict):
        return None
    err = body.get("error")
    if not isinstance(err, dict):
        return None
    codes = []
    for det in err.get("details") or []:
        if not isinstance(det, dict):
            continue
        for item in det.get("errors") or []:
            if not isinstance(item, dict) or not isinstance(item.get("errorCode"), dict):
                continue
            for k, v in item["errorCode"].items():
                if isinstance(k, str) and _KEY_RE.match(k) and isinstance(v, str) and _CODE_RE.match(v):
                    codes.append("%s:%s" % (k, v))
                    if len(codes) >= 3:
                        return ",".join(codes)
    if codes:
        return ",".join(codes)
    status = err.get("status")
    if isinstance(status, str) and _CODE_RE.match(status):
        return status
    return None


def api(owner, method, url, payload=None, extra_headers=None):
    headers = {"Authorization": "Bearer " + access_token(owner)}
    headers.update(extra_headers or {})
    status, body = c.call_json(method, url, headers=headers, payload=payload, timeout=20)
    if status == 401:
        _access_cache.pop(owner, None)
    if status != 200 or body is None:
        err_code = _safe_error_code(body)
        fields = {"status": status, "host": url.split("/")[2]}
        if err_code:
            fields["error_code"] = err_code
        c.log_event("google_api_error", **fields)
        if err_code:
            raise ToolError("Google API request failed (HTTP %s, %s)." % (status, err_code))
        raise ToolError("Google API request failed (HTTP %s)." % status)
    return body


def ga4_list_properties(owner):
    return api(owner, "GET", "https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200")


def ga4_run_report(owner, a):
    return api(owner, "POST", "https://analyticsdata.googleapis.com/v1beta/properties/%s:runReport" % a["property_id"], {
        "dateRanges": [{"startDate": a["start_date"], "endDate": a["end_date"]}],
        "metrics": [{"name": m} for m in a["metrics"]],
        "dimensions": [{"name": d} for d in a["dimensions"]],
        "limit": a["limit"]})


def gsc_list_sites(owner):
    return api(owner, "GET", "https://www.googleapis.com/webmasters/v3/sites")


def gsc_search_analytics(owner, a):
    url = "https://www.googleapis.com/webmasters/v3/sites/%s/searchAnalytics/query" % quote(a["site_url"], safe="")
    return api(owner, "POST", url, {"startDate": a["start_date"], "endDate": a["end_date"],
                                    "dimensions": a["dimensions"], "rowLimit": a["row_limit"]})


def _ads_headers():
    s = aws.ads_secret()
    if not s.get("developer_token"):
        raise ToolError("Google Ads developer token is not configured.")
    h = {"developer-token": s["developer_token"]}
    # The stored secret names the manager account `manager_customer_id`; accept both spellings.
    login = s.get("login_customer_id") or s.get("manager_customer_id")
    if login:
        h["login-customer-id"] = re.sub(r"\D", "", str(login))
    return h


def _ads_base():
    return "https://googleads.googleapis.com/" + c.env("GOOGLE_ADS_API_VERSION", "v26")


def ads_list_customers(owner):
    return api(owner, "GET", _ads_base() + "/customers:listAccessibleCustomers", None, _ads_headers())


def ads_search(owner, a):
    return api(owner, "POST", "%s/customers/%s/googleAds:search" % (_ads_base(), a["customer_id"]),
               {"query": a["query"]}, _ads_headers())
