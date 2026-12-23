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
    assert "accounts.google.com" in r["headers"]["Location"]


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


def test_refresh_rotation_and_reuse_revokes_family(net, table):
    cid, t1 = full_flow(net)
    r = _tok({"grant_type": "refresh_token", "client_id": cid, "refresh_token": t1["refresh_token"]})
    assert r["statusCode"] == 200
    t2 = body(r)
    assert t2["refresh_token"] != t1["refresh_token"]
    assert rpc(t2["access_token"], "ping")["statusCode"] == 200
    # reuse of rotated token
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


def test_tools_list_six_readonly(net, table):
    _, t = full_flow(net)
    tools = body(rpc(t["access_token"], "tools/list"))["result"]["tools"]
    assert sorted(x["name"] for x in tools) == sorted([
        "ga4_list_properties", "ga4_run_report", "gsc_list_sites",
        "gsc_search_analytics", "ads_list_customers", "ads_search"])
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
    assert call("GET", "/api" + P + "/.well-known/oauth-protected-resource")["statusCode"] == 200
