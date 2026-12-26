import json
import logging

import pytest

import gm_common
from conftest import (GOOGLE_ACCESS, GOOGLE_REFRESH, GOOGLE_SECRET, OWNER, REDIRECT, VERIFIER,
                      auth_query, call, full_flow, qs, register_client, rpc)

P = "/integrations/google"


def body(r):
    return json.loads(r["body"])


def test_mcp_without_token_401(table):
    r = call("POST", P + "/mcp", body={"jsonrpc": "2.0", "id": 1, "method": "ping"})
    assert r["statusCode"] == 401
    assert r["headers"]["WWW-Authenticate"] == (
        'Bearer resource_metadata="https://wecare.digital/api/integrations/google/.well-known/oauth-protected-resource"')


def test_mcp_bad_token_401(table):
    assert rpc("nope", "ping")["statusCode"] == 401


def test_get_mcp_405(table):
    assert call("GET", P + "/mcp")["statusCode"] == 405


def test_metadata_shapes(table):
    pr = body(call("GET", P + "/.well-known/oauth-protected-resource"))
    assert pr["resource"] == gm_common.MCP_URL and pr["authorization_servers"] == [gm_common.PUBLIC_BASE]
    a = body(call("GET", P + "/.well-known/oauth-authorization-server"))
    assert a["issuer"] == gm_common.PUBLIC_BASE
    assert a["code_challenge_methods_supported"] == ["S256"]
    assert a["token_endpoint_auth_methods_supported"] == ["none"]
    for k in ("authorization_endpoint", "token_endpoint", "registration_endpoint"):
        assert a[k].startswith(gm_common.PUBLIC_BASE + "/oauth/")
    assert body(call("GET", P + "/.well-known/openid-configuration")) == a


def test_dcr_ok_and_rejects(table):
    assert register_client()
    for uris in (["https://evil.example/cb"], ["http://chatgpt.com/connector/oauth/x"], [], "x"):
        r = call("POST", P + "/oauth/register", body={"redirect_uris": uris})
        assert r["statusCode"] == 400
    r = call("POST", P + "/oauth/register", body={"redirect_uris": [REDIRECT], "token_endpoint_auth_method": "client_secret_basic"})
    assert r["statusCode"] == 400
    r = call("POST", P + "/oauth/register", body={"redirect_uris": ["https://chatgpt.com/connector/oauth/abc123"]})
    assert r["statusCode"] == 201


def test_authorize_redirects_to_google(table):
    cid = register_client()
    r = call("GET", P + "/oauth/authorize", query=auth_query(cid))
    assert r["statusCode"] == 302
    loc = r["headers"]["Location"]
    assert loc.startswith("https://accounts.google.com/o/oauth2/v2/auth?")
    q = qs(loc)
    assert q["access_type"] == "offline" and q["prompt"] == "consent" and q["code_challenge_method"] == "S256"
    assert q["scope"] == gm_common.GOOGLE_SCOPES


@pytest.mark.parametrize("over,err", [
    ({"code_challenge": "short"}, "invalid_request"),
    ({"code_challenge_method": "plain"}, "invalid_request"),
    ({"response_type": "token"}, "unsupported_response_type"),
    ({"state": None}, "invalid_request"),
    ({"resource": "https://evil.example/mcp"}, "invalid_target"),
])
def test_authorize_rejects_bad_params(table, over, err):
    cid = register_client()
    r = call("GET", P + "/oauth/authorize", query=auth_query(cid, **over))
    assert r["statusCode"] == 302 and qs(r["headers"]["Location"])["error"] == err
    assert not any(k.startswith("pending#") for k in table.items)


def test_authorize_rejects_bad_client_and_redirect(table):
    cid = register_client()
    assert call("GET", P + "/oauth/authorize", query=auth_query("unknown"))["statusCode"] == 400
    r = call("GET", P + "/oauth/authorize", query=auth_query(cid, redirect_uri="https://evil.example/cb"))
    assert r["statusCode"] == 400 and "Location" not in r["headers"]


def test_authorize_accepts_matching_resource(table):
    cid = register_client()
    r = call("GET", P + "/oauth/authorize", query=auth_query(cid, resource=gm_common.MCP_URL))
    assert r["headers"]["Location"].startswith("https://accounts.google.com/o/oauth2/v2/auth?")


def _start(cid):
    r = call("GET", P + "/oauth/authorize", query=auth_query(cid))
    return qs(r["headers"]["Location"])["state"]


def test_callback_success_stores_encrypted_refresh(net, table):
    full_flow(net)
    owner = table.items["owner#" + OWNER]
    assert GOOGLE_REFRESH not in json.dumps(owner)
    assert owner["encryptedGoogleRefreshToken"]


def test_callback_replayed_state(net, table):
    cid = register_client()
    st = _start(cid)
    assert call("GET", P + "/oauth/callback", query={"state": st, "code": "g"})["statusCode"] == 302
    assert call("GET", P + "/oauth/callback", query={"state": st, "code": "g"})["statusCode"] == 400


def test_callback_unknown_state(net):
    assert call("GET", P + "/oauth/callback", query={"state": "zzz", "code": "g"})["statusCode"] == 400


def test_callback_non_owner(net, table):
    net.userinfo = {"email": "attacker@example.com", "email_verified": True}
    st = _start(register_client())
    r = call("GET", P + "/oauth/callback", query={"state": st, "code": "g"})
    assert r["statusCode"] == 403
    assert not any(k.startswith(("owner#", "code#")) for k in table.items)


def test_callback_unverified_email(net, table):
    net.userinfo = {"email": OWNER, "email_verified": False}
    st = _start(register_client())
    assert call("GET", P + "/oauth/callback", query={"state": st, "code": "g"})["statusCode"] == 403
    assert not any(k.startswith("owner#") for k in table.items)


def test_callback_missing_scope(net, table):
    net.code_scope = "openid email https://www.googleapis.com/auth/analytics.readonly"
    st = _start(register_client())
    assert call("GET", P + "/oauth/callback", query={"state": st, "code": "g"})["statusCode"] == 403
    assert not any(k.startswith("owner#") for k in table.items)


def test_callback_user_denied(net, table):
    st = _start(register_client())
    r = call("GET", P + "/oauth/callback", query={"state": st, "error": "access_denied"})
    assert qs(r["headers"]["Location"])["error"] == "access_denied"


def _code(cid):
    st = _start(cid)
    r = call("GET", P + "/oauth/callback", query={"state": st, "code": "g"})
    return qs(r["headers"]["Location"])["code"]


def _tok(form):
    return call("POST", P + "/oauth/token", form=form)


def test_token_pkce_mismatch(net, table):
    cid = register_client()
    code = _code(cid)
    r = _tok({"grant_type": "authorization_code", "client_id": cid, "code": code,
              "redirect_uri": REDIRECT, "code_verifier": "x" * 64})
    assert r["statusCode"] == 400 and body(r)["error"] == "invalid_grant"
    # code is consumed even on failure
    r = _tok({"grant_type": "authorization_code", "client_id": cid, "code": code,
              "redirect_uri": REDIRECT, "code_verifier": VERIFIER})
    assert r["statusCode"] == 400


def test_token_code_replay_and_client_mismatch(net, table):
    cid = register_client()
    code = _code(cid)
    form = {"grant_type": "authorization_code", "client_id": cid, "code": code,
            "redirect_uri": REDIRECT, "code_verifier": VERIFIER}
    assert _tok(form)["statusCode"] == 200
    assert _tok(form)["statusCode"] == 400
    code2 = _code(cid)
    assert _tok({**form, "code": code2, "client_id": "other"})["statusCode"] == 400


def test_only_hashes_stored(net, table):
    _, t = full_flow(net)
    dump = json.dumps(table.items)
    assert t["access_token"] not in dump and t["refresh_token"] not in dump
    assert "at#" + gm_common.sha256_hex(t["access_token"]) in table.items


def _advance(monkeypatch, seconds):
    import time
    real = time.time()
    monkeypatch.setattr(gm_common, "now", lambda: int(real) + seconds)


def test_refresh_rotation_and_reuse_revokes_family(net, table, monkeypatch):
    cid, t1 = full_flow(net)
    r = _tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t1["refresh_token"]})
    assert r["statusCode"] == 200
    t2 = body(r)
    assert t2["refresh_token"] != t1["refresh_token"]
    assert rpc(t2["access_token"], "ping")["statusCode"] == 200
    # reuse of rotated token after the grace window
    _advance(monkeypatch, 31)
    r = _tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t1["refresh_token"]})
    assert r["statusCode"] == 400
    # whole family dead: new refresh and access tokens
    assert _tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t2["refresh_token"]})["statusCode"] == 400
    assert rpc(t2["access_token"], "ping")["statusCode"] == 401
    assert rpc(t1["access_token"], "ping")["statusCode"] == 401


def test_token_unsupported_grant(table):
    assert _tok({"grant_type": "password"})["statusCode"] == 400


def test_initialize_ping_and_notification(net, table):
    _, t = full_flow(net)
    at = t["access_token"]
    r = rpc(at, "initialize", {"protocolVersion": "2025-03-26"})
    res = body(r)["result"]
    assert res["protocolVersion"] == "2025-03-26" and res["serverInfo"]["name"] == "wecare-google-mcp"
    assert body(rpc(at, "initialize", {"protocolVersion": "1999"}))["result"]["protocolVersion"] == "2025-06-18"
    assert body(rpc(at, "ping"))["result"] == {}
    r = rpc(at, "notifications/initialized", rid=None)
    assert r["statusCode"] == 202 and r["body"] == ""
    assert body(rpc(at, "bogus"))["error"]["code"] == -32601


def test_origin_check(net, table):
    _, t = full_flow(net)
    assert rpc(t["access_token"], "ping", headers={"origin": "https://evil.example"})["statusCode"] == 403
    assert rpc(t["access_token"], "ping", headers={"origin": "https://chatgpt.com"})["statusCode"] == 200


def test_cors_preflight(table):
    r = call("OPTIONS", P + "/mcp", headers={"origin": "https://chatgpt.com"})
    assert r["statusCode"] == 204
    assert r["headers"]["Access-Control-Allow-Origin"] == "https://chatgpt.com"
    assert call("OPTIONS", P + "/mcp", headers={"origin": "https://evil.example"})["statusCode"] == 403


def test_tools_list_readonly_google_and_gtm(net, table):
    _, t = full_flow(net)
    tools = body(rpc(t["access_token"], "tools/list"))["result"]["tools"]
    assert sorted(x["name"] for x in tools) == sorted([
        "ga4_list_properties", "ga4_run_report", "gsc_list_sites",
        "gsc_search_analytics", "ads_list_customers", "ads_search",
        "gtm_list_accounts", "gtm_list_containers", "gtm_get_container", "gtm_list_workspaces",
        "gtm_workspace_status", "gtm_list_entities", "gtm_get_entity", "gtm_list_versions",
        "gtm_get_version", "gtm_live_version", "gtm_audit_tracking", "gtm_audit_consent",
        "gtm_diagnose_conversions", "gtm_gateway_status", "gtm_gateway_health", "schema_audit_url"])
    assert all(x["annotations"]["readOnlyHint"] is True for x in tools)


def _tool(t, name, args):
    return body(rpc(t["access_token"], "tools/call", {"name": name, "arguments": args}))


@pytest.fixture
def tok(net, table):
    return full_flow(net)[1]


@pytest.mark.parametrize("query", [
    "mutate campaigns", "UPDATE x", "SELECT campaign.id FROM campaign; SELECT 1",
    "SELECT campaign.id FROM campaign WHERE a = 'mutate'", "", "  DELETE FROM x",
    "SELECT 1 FROM campaign; ", "x" * 4001,
])
def test_ads_search_rejects(net, tok, query):
    before = len(net.calls)
    out = _tool(tok, "ads_search", {"customer_id": "1234567890", "query": query})
    assert out["result"]["isError"] is True
    assert len(net.calls) == before


def test_ads_search_bad_customer(net, tok):
    assert _tool(tok, "ads_search", {"customer_id": "12", "query": "SELECT campaign.id FROM campaign"})["result"]["isError"]


def test_ads_search_ok(net, tok):
    out = _tool(tok, "ads_search", {"customer_id": "123-456-7890", "query": "select campaign.id from campaign"})
    assert out["result"]["isError"] is False
    m, url, h, b = net.calls[-1]
    assert url.endswith("/customers/1234567890/googleAds:search") and h["developer-token"] == "devtok"
    assert h["login-customer-id"] == "1234567890"


def test_ads_list_customers(net, tok):
    assert _tool(tok, "ads_list_customers", {})["result"]["isError"] is False
    assert net.calls[-1][1].endswith("/customers:listAccessibleCustomers")


def test_api_error_surfaces_only_sanitized_code(net, tok, monkeypatch, caplog):
    caplog.set_level(logging.INFO)
    secret_msg = "SUPER_SECRET_BODY_VALUE"
    ads_err = {"error": {"status": "PERMISSION_DENIED", "message": secret_msg,
                         "details": [{"errors": [{"errorCode": {"authorizationError": "DEVELOPER_TOKEN_NOT_APPROVED"},
                                                  "message": secret_msg}]}]}}
    monkeypatch.setattr(gm_common, "http_request",
                        lambda *a, **k: (403, json.dumps(ads_err).encode()) if "googleAds:search" in a[1] else net(*a, **k))
    out = _tool(tok, "ads_search", {"customer_id": "1234567890", "query": "SELECT customer.id FROM customer LIMIT 1"})
    text = out["result"]["content"][0]["text"]
    assert out["result"]["isError"] is True
    assert text == "Google API request failed (HTTP 403, authorizationError:DEVELOPER_TOKEN_NOT_APPROVED)."
    assert secret_msg not in text and secret_msg not in caplog.text
    assert "authorizationError:DEVELOPER_TOKEN_NOT_APPROVED" in caplog.text

    std_err = {"error": {"status": "RESOURCE_EXHAUSTED", "message": secret_msg}}
    monkeypatch.setattr(gm_common, "http_request",
                        lambda *a, **k: (429, json.dumps(std_err).encode()) if "sites" in a[1] else net(*a, **k))
    out2 = _tool(tok, "gsc_list_sites", {})
    assert out2["result"]["content"][0]["text"] == "Google API request failed (HTTP 429, RESOURCE_EXHAUSTED)."
    assert secret_msg not in caplog.text


@pytest.mark.parametrize("args", [
    {"property_id": "abc", "start_date": "2024-01-01", "end_date": "2024-01-31", "metrics": ["sessions"]},
    {"property_id": "123", "start_date": "bad", "end_date": "2024-01-31", "metrics": ["sessions"]},
    {"property_id": "123", "start_date": "2024-01-01", "end_date": "2024-01-31", "metrics": []},
    {"property_id": "123", "start_date": "2024-01-01", "end_date": "2024-01-31", "metrics": ["m"] * 11},
    {"property_id": "123", "start_date": "2024-01-01", "end_date": "2024-01-31", "metrics": ["sessions"], "dimensions": ["d"] * 10},
    {"property_id": "123", "start_date": "2024-01-01", "end_date": "2024-01-31", "metrics": ["sessions"], "limit": 10001},
    {"property_id": "123", "start_date": "2024-01-01", "end_date": "2024-01-31", "metrics": ["bad name"]},
    {"property_id": "123", "start_date": "2024-01-01", "end_date": "2024-01-31", "metrics": ["sessions"], "extra": 1},
])
def test_ga4_run_report_validation(net, tok, args):
    assert _tool(tok, "ga4_run_report", args)["result"]["isError"] is True


def test_ga4_run_report_ok(net, tok):
    out = _tool(tok, "ga4_run_report", {"property_id": "properties/123", "start_date": "30daysAgo",
                                        "end_date": "today", "metrics": ["sessions"], "dimensions": ["date"]})
    assert out["result"]["isError"] is False
    assert net.calls[-1][1].endswith("/properties/123:runReport")
    sent = json.loads(net.calls[-1][3])
    assert sent["limit"] == 1000 and sent["metrics"] == [{"name": "sessions"}]


def test_gsc_tools(net, tok):
    assert _tool(tok, "gsc_list_sites", {})["result"]["isError"] is False
    ok = _tool(tok, "gsc_search_analytics", {"site_url": "sc-domain:wecare.digital", "start_date": "2024-01-01",
                                             "end_date": "2024-01-31", "dimensions": ["query"]})
    assert ok["result"]["isError"] is False
    assert "sites/sc-domain%3Awecare.digital/searchAnalytics/query" in net.calls[-1][1]
    for bad in ({"site_url": "ftp://x", "start_date": "2024-01-01", "end_date": "2024-01-31"},
                {"site_url": "https://a.com/", "start_date": "2024-01-01", "end_date": "2024-01-31", "dimensions": ["nope"]},
                {"site_url": "https://a.com/", "start_date": "2024-01-01", "end_date": "2024-01-31", "row_limit": 25001}):
        assert _tool(tok, "gsc_search_analytics", bad)["result"]["isError"] is True


def test_unknown_tool_and_result_truncation(net, tok, monkeypatch):
    assert "error" in _tool(tok, "gmail_send", {})
    monkeypatch.setattr(gm_common, "http_request",
                        lambda *a, **k: (200, json.dumps({"x": "a" * 300000}).encode()) if "sites" in a[1] else net(*a, **k))
    out = _tool(tok, "gsc_list_sites", {})
    text = out["result"]["content"][0]["text"]
    assert len(text) < 100100 and text.endswith("[truncated]")


def test_google_refresh_failure_is_tool_error(net, tok):
    import gm_google
    gm_google.reset_cache()
    net.refresh_ok = False
    out = _tool(tok, "gsc_list_sites", {})
    assert out["result"]["isError"] is True


def test_no_secrets_in_logs(net, table, caplog):
    caplog.set_level(logging.DEBUG)
    cid, t = full_flow(net)
    _tool(t, "gsc_list_sites", {})
    _tool(t, "ads_search", {"customer_id": "1234567890", "query": "mutate"})
    net.userinfo = {"email": "bad@example.com", "email_verified": True}
    st = _start(cid)
    call("GET", P + "/oauth/callback", query={"state": st, "code": "g"})
    text = caplog.text
    for secret in (GOOGLE_SECRET, GOOGLE_REFRESH, GOOGLE_ACCESS, t["access_token"], t["refresh_token"],
                   "devtok", OWNER):
        assert secret not in text
    assert caplog.records  # something was logged


def test_unknown_route_404(table):
    assert call("GET", P + "/nope")["statusCode"] == 404


def test_api_prefix_tolerated(table):
    assert call("GET", P + "/.well-known/oauth-protected-resource", raw_prefix="/api")["statusCode"] == 200


# ---- review fixes -----------------------------------------------------------

STAGE_ROUTES = [
    ("GET", P + "/.well-known/oauth-protected-resource", 200),
    ("GET", P + "/.well-known/oauth-authorization-server", 200),
    ("GET", P + "/.well-known/openid-configuration", 200),
    ("POST", P + "/mcp", 401),
    ("GET", P + "/mcp", 405),
]


@pytest.mark.parametrize("prefix", ["/prod", "/prod/api", "/api", "/api/prod"])
@pytest.mark.parametrize("method,path,status", STAGE_ROUTES)
def test_routes_with_stage_prefixed_rawpath(table, prefix, method, path, status):
    assert call(method, path, raw_prefix=prefix)["statusCode"] == status


def test_route_key_wins_over_rawpath_and_proxy_route_uses_rawpath(table):
    import handler
    ev = {"routeKey": "POST /integrations/google/mcp", "rawPath": "/prod/integrations/google/mcp",
          "headers": {}, "requestContext": {"stage": "prod", "http": {"method": "POST"}}}
    assert handler.lambda_handler(ev, None)["statusCode"] == 401
    ev = {"routeKey": "OPTIONS /integrations/google/{proxy+}", "rawPath": "/prod/integrations/google/mcp",
          "headers": {"origin": "https://chatgpt.com"}, "requestContext": {"stage": "prod", "http": {"method": "OPTIONS"}}}
    assert handler.lambda_handler(ev, None)["statusCode"] == 204
    ev = {"routeKey": "$default", "rawPath": "/prod/nope", "headers": {}, "requestContext": {"http": {"method": "GET"}}}
    assert handler.lambda_handler(ev, None)["statusCode"] == 404


def test_full_flow_through_prod_prefix(net, table, monkeypatch):
    real_call = call

    def prefixed(method, path, **kw):
        return real_call(method, path, raw_prefix="/prod", **kw)
    monkeypatch.setitem(full_flow.__globals__, "call", prefixed)
    cid, t = full_flow(net)
    assert prefixed("POST", P + "/mcp", body={"jsonrpc": "2.0", "id": 1, "method": "ping"},
                    headers={"authorization": "Bearer " + t["access_token"]})["statusCode"] == 200


@pytest.mark.parametrize("uri,ok", [
    ("https://chatgpt.com/connector_platform_oauth_redirect", True),
    ("https://chatgpt.com/connector/oauth/abc_DEF-123", True),
    ("https://chatgpt.com/connector/oauth/" + "a" * 128, True),
    ("https://chatgpt.com/connector/oauth/" + "a" * 129, False),
    ("https://chatgpt.com/connector/oauth/", False),
    ("https://chatgpt.com/connector/oauth/a/b", False),
    ("https://chatgpt.com/connector/oauth/../../x", False),
    ("https://chatgpt.com/connector/oauth/a?x=1", False),
    ("https://chatgpt.com/connector/oauth/a#frag", False),
    ("https://chatgpt.com/connector/oauth/a\\b", False),
    ("https://chatgpt.com/connector/oauth/%2e%2e", False),
    ("https://chatgpt.com/connector/oauth/a\n", False),
    ("https://chatgpt.com/connector/oauth/\u0661", False),
    ("https://chatgpt.com/connector_platform_oauth_redirect/", False),
    ("https://chatgpt.com/connector_platform_oauth_redirect/x", False),
    ("https://chatgpt.com@evil.example/connector/oauth/a", False),
    ("http://chatgpt.com/connector/oauth/a", False),
])
def test_redirect_allowlist_strict(uri, ok):
    assert gm_common.redirect_allowed(uri) is ok


def test_redirect_allowlist_env_entries_are_exact(monkeypatch):
    monkeypatch.setenv("ALLOWED_CLIENT_REDIRECTS", "https://a.example/cb,https://a.example/p/{id}")
    assert gm_common.redirect_allowed("https://a.example/cb")
    assert not gm_common.redirect_allowed("https://a.example/cb/x")
    assert gm_common.redirect_allowed("https://a.example/p/x1")
    assert not gm_common.redirect_allowed("https://chatgpt.com/connector_platform_oauth_redirect")


def test_owner_removed_revokes_access_and_refresh(net, table, monkeypatch):
    cid, t = full_flow(net)
    assert rpc(t["access_token"], "ping")["statusCode"] == 200
    monkeypatch.setenv("OWNER_EMAILS", "someone-else@example.com")
    assert rpc(t["access_token"], "ping")["statusCode"] == 401
    r = _tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t["refresh_token"]})
    assert r["statusCode"] == 400 and body(r)["error"] == "invalid_grant"


def test_owner_removed_between_callback_and_token(net, table, monkeypatch):
    cid = register_client()
    gstate = qs(call("GET", P + "/oauth/authorize", query=auth_query(cid))["headers"]["Location"])["state"]
    code = qs(call("GET", P + "/oauth/callback", query={"state": gstate, "code": "gc"})["headers"]["Location"])["code"]
    monkeypatch.setenv("OWNER_EMAILS", "someone-else@example.com")
    r = _tok({"grant_type": "authorization_code", "client_id": cid, "code": code,
              "redirect_uri": REDIRECT, "code_verifier": VERIFIER})
    assert r["statusCode"] == 400


def test_owner_sub_pinned_and_changes_fail_closed(net, table):
    full_flow(net)
    assert table.items["owner#" + OWNER]["googleSub"] == "sub-owner-1"
    before = dict(table.items["owner#" + OWNER])
    net.userinfo = {"email": OWNER, "email_verified": True, "sub": "sub-attacker"}
    cid = register_client()
    gstate = qs(call("GET", P + "/oauth/authorize", query=auth_query(cid))["headers"]["Location"])["state"]
    r = call("GET", P + "/oauth/callback", query={"state": gstate, "code": "gc"})
    assert r["statusCode"] == 403
    assert table.items["owner#" + OWNER] == before
    assert not any(k.startswith("code#") for k in table.items)


def test_callback_requires_sub(net, table):
    net.userinfo = {"email": OWNER, "email_verified": True}
    cid = register_client()
    gstate = qs(call("GET", P + "/oauth/authorize", query=auth_query(cid))["headers"]["Location"])["state"]
    assert call("GET", P + "/oauth/callback", query={"state": gstate, "code": "gc"})["statusCode"] == 403
    assert "owner#" + OWNER not in table.items


def test_grant_has_absolute_30_day_lifetime(net, table, monkeypatch):
    import time
    real = int(time.time())
    cid, t = full_flow(net)
    # Refresh repeatedly, 20 days apart: the second refresh lands after day 30 of the family.
    _advance(monkeypatch, 20 * 86400)
    r = _tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t["refresh_token"]})
    assert r["statusCode"] == 200
    t2 = body(r)
    rt_item = table.items["rt#" + gm_common.sha256_hex(t2["refresh_token"])]
    assert rt_item["expiresAt"] <= real + 30 * 86400 + 5  # capped at family end, not now+30d
    _advance(monkeypatch, 31 * 86400)
    assert _tok({"grant_type": "refresh_token", "client_id": cid,
                 "refresh_token": t2["refresh_token"]})["statusCode"] == 400
    assert rpc(t2["access_token"], "ping")["statusCode"] == 401


def test_refresh_reuse_inside_grace_does_not_revoke_family(net, table, monkeypatch):
    cid, t1 = full_flow(net)
    t2 = body(_tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t1["refresh_token"]}))
    r = _tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t1["refresh_token"]})
    assert r["statusCode"] == 400 and body(r)["error"] == "invalid_grant"
    assert not any(k.startswith("family#") and v.get("revoked") for k, v in table.items.items())
    assert rpc(t2["access_token"], "ping")["statusCode"] == 200
    assert _tok({"grant_type": "refresh_token", "client_id": cid,
                 "refresh_token": t2["refresh_token"]})["statusCode"] == 200


def test_refresh_reuse_after_grace_revokes_family(net, table, monkeypatch):
    cid, t1 = full_flow(net)
    t2 = body(_tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t1["refresh_token"]}))
    _advance(monkeypatch, 31)
    assert _tok({"grant_type": "refresh_token", "client_id": cid,
                 "refresh_token": t1["refresh_token"]})["statusCode"] == 400
    assert rpc(t2["access_token"], "ping")["statusCode"] == 401


def test_client_ttl_30_days_and_refreshed_at_authorize(table, monkeypatch):
    cid = register_client()
    rec = table.items["client#" + cid]
    assert rec["expiresAt"] - rec["createdAt"] == 30 * 86400
    _advance(monkeypatch, 10 * 86400)
    call("GET", P + "/oauth/authorize", query=auth_query(cid))
    assert table.items["client#" + cid]["expiresAt"] >= rec["createdAt"] + 10 * 86400 + 30 * 86400 - 5


def test_dcr_caps(table):
    uris = ["https://chatgpt.com/connector/oauth/a%d" % i for i in range(6)]
    assert call("POST", P + "/oauth/register", body={"redirect_uris": uris})["statusCode"] == 400
    assert call("POST", P + "/oauth/register", body={"redirect_uris": uris[:5]})["statusCode"] == 201
    big = {"redirect_uris": [REDIRECT], "client_name": "x" * 100, "padding": "y" * 9000}
    assert call("POST", P + "/oauth/register", body=big)["statusCode"] == 400


@pytest.mark.parametrize("value", ["1234567890\n", "\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669\u0660"])
def test_ads_customer_id_ascii_only(net, tok, value):
    out = _tool(tok, "ads_search", {"customer_id": value, "query": "SELECT campaign.id FROM campaign"})
    assert out["result"]["isError"] is True


@pytest.mark.parametrize("args", [
    {"property_id": "123\n", "start_date": "2024-01-01", "end_date": "2024-01-02", "metrics": ["sessions"]},
    {"property_id": "\u0661\u0662\u0663", "start_date": "2024-01-01", "end_date": "2024-01-02", "metrics": ["sessions"]},
    {"property_id": "123", "start_date": "2024-01-01\n", "end_date": "2024-01-02", "metrics": ["sessions"]},
    {"property_id": "123", "start_date": "\u0662024-01-01", "end_date": "2024-01-02", "metrics": ["sessions"]},
])
def test_ga4_validators_ascii_and_no_trailing_newline(net, tok, args):
    assert _tool(tok, "ga4_run_report", args)["result"]["isError"] is True


def test_template_key_policy_root_has_admin_actions_only():
    yaml = pytest.importorskip("yaml")
    from pathlib import Path

    class L(yaml.SafeLoader):
        pass
    L.add_multi_constructor("!", lambda loader, suffix, node: "<%s>" % suffix)
    path = Path(__file__).resolve().parents[3] / "infra" / "google-mcp.yml"
    tpl = yaml.load(path.read_text(), Loader=L)
    stmts = tpl["Resources"]["Key"]["Properties"]["KeyPolicy"]["Statement"]
    by_sid = {st["Sid"]: st for st in stmts}
    admin = by_sid["AccountRootAdministration"]["Action"]
    assert "kms:*" not in admin
    for crypto in ("Encrypt", "Decrypt", "GenerateDataKey", "ReEncrypt", "CreateGrant"):
        assert not any(a.startswith("kms:" + crypto) or a == "kms:*" for a in admin), crypto
    grant = by_sid["DynamoDbSseGrantViaDynamoDb"]
    assert "kms:CreateGrant" in grant["Action"]
    assert grant["Condition"]["Bool"]["kms:GrantIsForAWSResource"] == "true"
    assert "kms:ViaService" in grant["Condition"]["StringEquals"]
    for st in stmts:  # nothing but admin/grant may name crypto actions without the role condition
        acts = st["Action"] if isinstance(st["Action"], list) else [st["Action"]]
        if any(a.split(":")[1].startswith(("Encrypt", "Decrypt", "GenerateDataKey", "ReEncrypt")) for a in acts):
            cond = st["Condition"]
            assert "aws:PrincipalArn" in {**cond.get("ArnEquals", {}), **cond.get("ArnLike", {})}, st["Sid"]
            if st["Sid"] == "DeployerTableCreationViaDynamoDbOnly":  # the deployer exception is ViaService-only
                assert "kms:ViaService" in cond["StringEquals"] and "kms:EncryptionContext:purpose" not in cond["StringEquals"]


def test_deployer_exception_cannot_open_sealed_tokens_directly():
    yaml = pytest.importorskip("yaml")
    from pathlib import Path

    class L(yaml.SafeLoader):
        pass
    L.add_multi_constructor("!", lambda loader, suffix, node: "<%s>" % suffix)
    tpl = yaml.load((Path(__file__).resolve().parents[3] / "infra" / "google-mcp.yml").read_text(), Loader=L)
    st = {x["Sid"]: x for x in tpl["Resources"]["Key"]["Properties"]["KeyPolicy"]["Statement"]}["DeployerTableCreationViaDynamoDbOnly"]
    assert "kms:ViaService" in st["Condition"]["StringEquals"]            # unmatched by any direct kms:Decrypt call
    assert "kms:Encrypt" not in st["Action"] and "kms:ReEncrypt*" not in st["Action"]


# ---- internal WIF self-test (direct invoke only) ---------------------------------------------
import gm_wif  # noqa: E402
import handler  # noqa: E402

WIF_ENV = {"GOOGLE_WIF_AUDIENCE": "//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/p/providers/aws-lambda",
           "GOOGLE_WIF_SERVICE_ACCOUNT": "svc@proj-x.iam.gserviceaccount.com", "AWS_REGION": "us-east-1"}


class _Sts:
    def get_caller_identity(self):
        return {"Account": "123456789012", "Arn": "arn:aws:sts::123456789012:assumed-role/wecare-google-mcp-role/wecare-google-mcp"}


class _Creds:
    access_key, secret_key, token = "AKIAFAKE", "fakesecret", "faketoken"

    def get_frozen_credentials(self):
        return self


def _wif_net(monkeypatch, sts=(200, {"access_token": "FED-SECRET"}), imp=(200, {"accessToken": "SA-SECRET"}),
             su=(200, {"services": [{"config": {"name": "bigquery.googleapis.com"}}]}),
             bq=(200, {"datasets": [{"datasetReference": {"datasetId": "ds1"}}]})):
    calls = []

    def fake(method, url, headers=None, body=None, timeout=10):
        calls.append((method, url, dict(headers or {})))
        table = {"sts.googleapis.com": sts, "iamcredentials.googleapis.com": imp,
                 "serviceusage.googleapis.com": su, "bigquery.googleapis.com": bq}
        status, payload = table[url.split("/")[2]]
        return status, json.dumps(payload).encode()
    monkeypatch.setattr(gm_common, "http_request", fake)
    return calls


def _run(**kw):
    return gm_wif.run(env=WIF_ENV, credentials_fn=lambda: _Creds(), sts_client=_Sts())


def test_wif_selftest_event_shape_is_strict():
    assert gm_wif.is_selftest_event({"action": "wif-selftest"})
    assert not gm_wif.is_selftest_event({"action": "other"})
    assert not gm_wif.is_selftest_event({})
    assert not gm_wif.is_selftest_event(None)
    for k in ("requestContext", "routeKey", "rawPath", "headers", "httpMethod", "version", "body"):
        assert not gm_wif.is_selftest_event({"action": "wif-selftest", k: {}}), k


def test_wif_selftest_unreachable_from_api_gateway(table, monkeypatch):
    called = []
    monkeypatch.setattr(gm_wif, "run", lambda *a, **k: called.append(1) or {})
    ev = {"action": "wif-selftest", "routeKey": "POST /integrations/google/mcp", "rawPath": "/integrations/google/mcp",
          "headers": {}, "requestContext": {"http": {"method": "POST"}}, "body": '{"action":"wif-selftest"}'}
    assert handler.lambda_handler(ev, None)["statusCode"] == 401
    assert handler.lambda_handler({"routeKey": "$default", "rawPath": "/x", "headers": {},
                                   "requestContext": {"http": {"method": "GET"}}, "body": "wif-selftest"}, None)["statusCode"] == 404
    assert not called


def test_wif_selftest_direct_invoke_runs(monkeypatch):
    monkeypatch.setattr(gm_wif, "run", lambda *a, **k: {"selftest": "wif-selftest", "ok": True})
    assert handler.lambda_handler({"action": "wif-selftest"}, None) == {"selftest": "wif-selftest", "ok": True}


def test_wif_selftest_success_report_is_read_only_and_secret_free(monkeypatch):
    calls = _wif_net(monkeypatch)
    r = _run()
    assert r["ok"] is True
    assert r["steps"]["aws_identity"]["role"] == "wecare-google-mcp-role"
    assert r["steps"]["sts_exchange"] == {"http": 200, "federated_token": True}
    assert r["steps"]["generate_access_token"]["scope"].endswith("cloud-platform.read-only")
    assert r["steps"]["serviceusage_list_enabled"]["enabled"] == ["bigquery.googleapis.com"]
    assert r["steps"]["bigquery_list_datasets"]["datasets"] == ["ds1"]
    text = json.dumps(r)
    for secret in ("FED-SECRET", "SA-SECRET", "fakesecret", "faketoken", "AKIAFAKE"):
        assert secret not in text
    # only token exchange POSTs plus GETs; the project comes from the service-account email
    assert [m for m, _, _ in calls] == ["POST", "POST", "GET", "GET"]
    assert all("/projects/proj-x/" in u for m, u, _ in calls if m == "GET")
    assert calls[2][2]["Authorization"] == "Bearer SA-SECRET"


def test_wif_selftest_sts_rejection_stops_and_reports(monkeypatch):
    calls = _wif_net(monkeypatch, sts=(400, {"error": "unauthorized_client",
                                            "error_description": "The given credential is rejected by the attribute condition."}))
    r = _run()
    assert r["ok"] is False
    assert r["steps"]["sts_exchange"]["http"] == 400 and r["steps"]["sts_exchange"]["status"] == "unauthorized_client"
    assert "generate_access_token" not in r["steps"] and len(calls) == 1


def test_wif_selftest_impersonation_denied_and_api_403_are_reported(monkeypatch):
    _wif_net(monkeypatch, imp=(403, {"error": {"status": "PERMISSION_DENIED", "message": "denied"}}))
    r = _run()
    assert r["ok"] is False and r["steps"]["generate_access_token"]["status"] == "PERMISSION_DENIED"
    _wif_net(monkeypatch, su=(403, {"error": {"status": "PERMISSION_DENIED", "message": "no list"}}))
    r = _run()
    assert r["ok"] is True and r["steps"]["serviceusage_list_enabled"]["http"] == 403
    assert r["steps"]["bigquery_list_datasets"]["dataset_count"] == 1


def test_wif_selftest_never_raises(monkeypatch):
    def boom(*a, **k):
        raise OSError("network down with detail")
    monkeypatch.setattr(gm_common, "http_request", boom)
    r = _run()
    assert r["ok"] is False and r["error"] == "OSError" and "detail" not in json.dumps(r)
