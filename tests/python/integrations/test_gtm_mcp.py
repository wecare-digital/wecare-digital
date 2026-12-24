"""Google Tag Manager read tools inside the existing wecare-google-mcp server (owner OAuth, tagmanager.readonly)."""
import json

import pytest

import gm_common
from conftest import GOOGLE_ACCESS, OWNER, auth_query, call, full_flow, qs, register_client, rpc

ACCT = "accounts/6372080304"
WEB = ACCT + "/containers/261596462"
SRV = ACCT + "/containers/266564216"
TM = "https://tagmanager.googleapis.com/tagmanager/v2/"
SITE = 'oaiq("init",{pixelId:"SeJnm9pfoyex1LyNkDzsbM",debug:false}); GTM-TXZ8JT78'
LIVE = {"containerVersionId": "13", "container": {"publicId": "GTM-TXZ8JT78"}, "tag": [
    {"tagId": "32", "name": "base", "type": "html", "firingTriggerId": ["33"], "parameter": [{"key": "html", "type": "template",
        "value": 'oaiq("init",{pixelId:"SeJnm9pfoyex1LyNkDzsbM",debug:true});'}]},
    {"tagId": "9", "name": "capi", "type": "cvt_X", "firingTriggerId": ["1"], "parameter": [{"key": "apiAccessToken", "value": "EAAB-live-token"}]}]}


@pytest.fixture
def gtm(net, monkeypatch):
    routes = {
        TM + "accounts": {"account": [{"path": ACCT, "accountId": "6372080304", "name": "WECARE.DIGITAL"}, {"path": "accounts/1", "accountId": "1"}]},
        TM + ACCT + "/containers": {"container": [{"path": WEB, "publicId": "GTM-TXZ8JT78", "usageContext": ["web"]},
                                                  {"path": SRV, "publicId": "GTM-NPR6TB98", "usageContext": ["server"]}]},
        TM + WEB + "/versions:live": LIVE,
        TM + SRV + "/versions:live": LIVE,
    }
    def route(method, url, headers=None, body=None, timeout=10, **kw):
        net.calls.append((method, url, headers or {}, body))
        if url.startswith(TM):
            key = url.split("?")[0]
            return (200, json.dumps(routes[key]).encode()) if key in routes else (404, b"{}")
        if url == "https://wecare.digital/":
            return 200, SITE.encode()
        return type(net).__call__(net, method, url, headers, body, timeout)
    net.routes = routes
    monkeypatch.setattr(gm_common, "http_request", route)
    return net


def tool(token, name, args=None):
    r = rpc(token["access_token"], "tools/call", {"name": name, "arguments": args or {}})
    return json.loads(r["body"])["result"]


def test_authorize_requests_tagmanager_readonly_and_nothing_wider(table):
    cid = register_client()
    r = call("GET", "/integrations/google/oauth/authorize", query=auth_query(cid))
    scopes = qs(r["headers"]["Location"])["scope"].split()
    assert "https://www.googleapis.com/auth/tagmanager.readonly" in scopes
    assert not [s for s in scopes if "tagmanager" in s and not s.endswith(".readonly")]
    assert not [s for s in scopes if s.endswith(("edit.containers", "publish", "edit.containerversions", "manage.accounts", "manage.users", "delete.containers"))]


def _without_tagmanager(net):
    net.code_scope = " ".join(["openid", "email", *gm_common.REQUIRED_DATA_SCOPES])


def test_tagmanager_is_requested_but_not_required_at_signin(net, table):
    assert gm_common.TAGMANAGER_READ_SCOPE in gm_common.GOOGLE_SCOPES.split()
    assert gm_common.TAGMANAGER_READ_SCOPE not in gm_common.REQUIRED_DATA_SCOPES
    _without_tagmanager(net)
    cid = register_client()
    r = call("GET", "/integrations/google/oauth/authorize", query=auth_query(cid))
    r = call("GET", "/integrations/google/oauth/callback", query={"state": qs(r["headers"]["Location"])["state"], "code": "c"})
    assert r["statusCode"] == 302 and "code=" in r["headers"]["Location"]


def test_missing_base_scope_still_blocks_signin(net, table):
    net.code_scope = " ".join(["openid", "email", *gm_common.REQUIRED_DATA_SCOPES[:-1]])  # no adwords
    cid = register_client()
    r = call("GET", "/integrations/google/oauth/authorize", query=auth_query(cid))
    r = call("GET", "/integrations/google/oauth/callback", query={"state": qs(r["headers"]["Location"])["state"], "code": "c"})
    assert r["statusCode"] == 403


def test_gtm_tools_say_reconnect_without_calling_google_and_base_tools_work(gtm):
    _without_tagmanager(gtm)
    tok = full_flow(gtm)[1]
    out = tool(tok, "gtm_list_accounts")
    assert out["isError"] is True and out["content"][0]["text"] == "Reconnect the connector to grant Tag Manager access"
    assert not [c for c in gtm.calls if c[1].startswith(TM)]
    ga4 = tool(tok, "ga4_list_properties")
    assert ga4["isError"] is False


def test_gtm_tools_work_when_the_grant_includes_tagmanager(gtm):
    tok = full_flow(gtm)[1]
    assert tool(tok, "gtm_list_accounts")["isError"] is False


def test_list_accounts_and_containers_use_owner_token_and_filter(gtm):
    tok = full_flow(gtm)[1]
    accts = json.loads(tool(tok, "gtm_list_accounts")["content"][0]["text"])
    assert [a["accountId"] for a in accts] == ["6372080304"]
    cons = json.loads(tool(tok, "gtm_list_containers")["content"][0]["text"])
    assert {c["publicId"] for c in cons} == {"GTM-TXZ8JT78", "GTM-NPR6TB98"}
    tm_calls = [c for c in gtm.calls if c[1].startswith(TM)]
    assert tm_calls and all(c[2]["Authorization"] == "Bearer " + GOOGLE_ACCESS and c[0] == "GET" for c in tm_calls)


def test_both_containers_inspectable_and_other_containers_blocked(gtm):
    tok = full_flow(gtm)[1]
    for path in (WEB, SRV):
        assert tool(tok, "gtm_live_version", {"container_path": path})["isError"] is False
    n = len(gtm.calls)
    out = tool(tok, "gtm_live_version", {"container_path": ACCT + "/containers/42"})
    assert out["isError"] is True and "allowlist" in out["content"][0]["text"] and len(gtm.calls) == n


def test_tokens_in_tag_parameters_never_reach_the_client(gtm):
    gtm.routes[TM + WEB + "/workspaces/15/tags"] = {"tag": LIVE["tag"]}
    gtm.routes[TM + WEB + "/versions/13"] = LIVE
    tok = full_flow(gtm)[1]
    blob = json.dumps([tool(tok, "gtm_list_entities", {"workspace_path": WEB + "/workspaces/15", "kind": "tags"}),
                       tool(tok, "gtm_get_version", {"container_path": WEB, "version": "13"})])
    assert "EAAB-live-token" not in blob and "[redacted]" in blob


def test_audit_tool_reports_the_duplicate_pixel_through_the_mcp(gtm):
    tok = full_flow(gtm)[1]
    out = json.loads(tool(tok, "gtm_audit_tracking", {"container_path": WEB, "site_url": "https://wecare.digital/"})["content"][0]["text"])
    codes = {f["code"] for f in out["findings"]}
    assert {"OPENAI_SITE_AND_GTM_BOTH", "OPENAI_DEBUG_ENABLED"} <= codes
    assert tool(tok, "gtm_audit_tracking", {"container_path": WEB, "site_url": "https://evil.example/"})["isError"] is True


def test_no_write_tools_exist_in_the_deployed_default(gtm):
    tok = full_flow(gtm)[1]
    names = {t["name"] for t in json.loads(rpc(tok["access_token"], "tools/list")["body"])["result"]["tools"]}
    assert not {n for n in names if n.startswith(("gtm_create", "gtm_update", "gtm_publish", "gtm_rollback", "gtm_delete", "gtm_set"))}
    r = rpc(tok["access_token"], "tools/call", {"name": "gtm_publish_version", "arguments": {"version_path": WEB + "/versions/1", "dry_run": False}})
    assert "error" in json.loads(r["body"])


def test_google_denial_is_a_safe_tool_error(gtm):
    gtm.routes.pop(TM + WEB + "/versions:live")
    tok = full_flow(gtm)[1]
    out = tool(tok, "gtm_live_version", {"container_path": WEB})
    assert out["isError"] is True and GOOGLE_ACCESS not in json.dumps(out)


def test_no_token_means_no_gtm_access(gtm):
    r = call("POST", "/integrations/google/mcp", body={"jsonrpc": "2.0", "id": 1, "method": "tools/call",
                                                      "params": {"name": "gtm_list_accounts", "arguments": {}}})
    assert r["statusCode"] == 401 and not [c for c in gtm.calls if c[1].startswith(TM)]


def test_ads_login_customer_id_falls_back_to_the_stored_manager_customer_id(monkeypatch):
    """wecare/google/ads stores `manager_customer_id`, not `login_customer_id`; manager access needs the header."""
    import gm_aws
    import gm_google
    monkeypatch.setattr(gm_aws, "ads_secret", lambda: {"developer_token": "x" * 22, "manager_customer_id": "123-456-7890"})
    assert gm_google._ads_headers() == {"developer-token": "x" * 22, "login-customer-id": "1234567890"}
    monkeypatch.setattr(gm_aws, "ads_secret", lambda: {"developer_token": "x" * 22, "login_customer_id": "9876543210", "manager_customer_id": "1"})
    assert gm_google._ads_headers()["login-customer-id"] == "9876543210"


# ---- hardening: redirects, insufficient scope, hub construction failures ----
def _wrap_net(monkeypatch, handler):
    inner = gm_common.http_request

    def route(method, url, headers=None, body=None, timeout=10, **kw):
        hit = handler(method, url, kw)
        return hit if hit is not None else inner(method, url, headers, body, timeout, **kw)
    monkeypatch.setattr(gm_common, "http_request", route)


def test_site_fetch_refuses_redirects_and_never_follows(gtm, monkeypatch):
    seen = []

    def handler(method, url, kw):
        if url == "https://wecare.digital/":
            seen.append(kw)
            return 302, b""
    _wrap_net(monkeypatch, handler)
    tok = full_flow(gtm)[1]
    out = tool(tok, "gtm_audit_tracking", {"container_path": WEB, "site_url": "https://wecare.digital/"})
    assert out["isError"] is True and "redirect" in out["content"][0]["text"]
    assert len(seen) == 1  # one request, never a second hop (the outbound client itself refuses redirects)


def test_site_fetch_revalidates_host_before_any_request(monkeypatch):
    import gm_hub
    import ph_core
    calls = []
    monkeypatch.setattr(gm_common, "http_request", lambda *a, **k: calls.append(a) or (200, b""))
    for url in ("https://evil.example/", "http://wecare.digital/", "https://wecare.digital.evil.example/"):
        with pytest.raises(ph_core.HubError):
            gm_hub._fetch_site(url)
    assert calls == []



def test_insufficient_scope_403_says_reconnect(gtm, monkeypatch):
    def handler(method, url, kw):
        if url.startswith(TM + "accounts") and "containers" not in url:
            return 403, json.dumps({"error": {"code": 403, "message": "Request had insufficient authentication scopes.",
                                              "status": "PERMISSION_DENIED"}}).encode()
    _wrap_net(monkeypatch, handler)
    tok = full_flow(gtm)[1]
    out = tool(tok, "gtm_list_accounts")
    assert out["isError"] is True and out["content"][0]["text"] == "Reconnect the connector to grant Tag Manager access"


def test_tools_list_and_unknown_tool_survive_hub_construction_failure(gtm, monkeypatch):
    import gm_hub
    import ph_core
    tok = full_flow(gtm)[1]

    def boom(*a, **k):
        raise ph_core.HubError("secret unavailable")
    monkeypatch.setattr(gm_hub, "_gateway", boom)
    gm_hub.reset_cache()
    listed = json.loads(rpc(tok["access_token"], "tools/list")["body"])["result"]["tools"]
    names = {t["name"] for t in listed}
    assert "ga4_list_properties" in names or any(not n.startswith("gtm_") for n in names)
    assert not any(n.startswith("gtm_") for n in names)
    r = json.loads(rpc(tok["access_token"], "tools/call", {"name": "gtm_list_accounts", "arguments": {}})["body"])
    assert r["error"]["message"] == "Unknown tool"
    r = json.loads(rpc(tok["access_token"], "tools/call", {"name": "nope", "arguments": {}})["body"])
    assert r["error"]["message"] == "Unknown tool"


def test_gateway_and_secret_cache_are_built_once_per_container(gtm, monkeypatch):
    import gm_hub
    tok = full_flow(gtm)[1]
    built = []
    real = gm_hub._gateway
    monkeypatch.setattr(gm_hub, "_gateway", lambda owner, secrets=None: built.append(secrets) or real(owner, secrets))
    gm_hub.reset_cache()
    for _ in range(3):
        rpc(tok["access_token"], "tools/list")
        tool(tok, "gtm_list_accounts")
    assert len(built) == 2 and all(b is gm_hub._SECRETS for b in built)  # tools/list placeholder owner + the real owner, once each


@pytest.mark.parametrize("exc", [RuntimeError("secret value leak"), KeyError("k"), ValueError("v")])
def test_any_hub_construction_error_degrades_to_base_tools_and_logs_type_only(gtm, monkeypatch, caplog, exc):
    import gm_hub
    tok = full_flow(gtm)[1]
    def boom(*a, **k):
        raise exc
    monkeypatch.setattr(gm_hub, "_gateway", boom)
    gm_hub.reset_cache()
    caplog.clear()
    r = rpc(tok["access_token"], "tools/list")
    names = {t["name"] for t in json.loads(r["body"])["result"]["tools"]}
    assert r["statusCode"] == 200 and "ga4_list_properties" in names and not any(n.startswith("gtm_") for n in names)
    assert "secret value leak" not in caplog.text and type(exc).__name__ in caplog.text
    r = json.loads(rpc(tok["access_token"], "tools/call", {"name": "gtm_list_accounts", "arguments": {}})["body"])
    assert r["error"]["message"] == "Unknown tool"
