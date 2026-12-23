import pytest

import ph_core as core
import ph_google_auth as ga
import ph_gtm
import ph_tracking_audit as audit
from ph_core import HubError
from hub_fakes import FakeHttp

ACCT, WEB, SRV = "accounts/6372080304", "accounts/6372080304/containers/261596462", "accounts/6372080304/containers/266564216"
WS = WEB + "/workspaces/15"
TAG = WS + "/tags/36"
B = ph_gtm.BASE


class Tokens(ga.TokenProvider):
    def __init__(self): self.scopes = []
    def token(self, scopes):
        self.scopes.append(sorted(scopes)); return "tok"


def _html(body):
    return {"key": "html", "type": "template", "value": body}


# Shape and content copied from the real published container (v13) on 2026-12-23.
LIVE = {"containerVersionId": "13", "fingerprint": "f", "container": {"publicId": "GTM-TXZ8JT78"}, "tag": [
    {"tagId": "32", "name": "OpenAI Ads - Base Pixel", "type": "html", "firingTriggerId": ["33"], "parameter": [_html(
        '<script>(function(w,d){if(w.oaiq)return;var q=function(){};w.oaiq=q;var js=d.createElement("script");'
        'js.src="https://bzrcdn.openai.com/sdk/oaiq.min.js";})(window,document);\noaiq("init", {\n pixelId: "SeJnm9pfoyex1LyNkDzsbM",\n debug: true\n});</script>')]},
    {"tagId": "36", "name": "Openai", "type": "html", "firingTriggerId": ["33", "35"], "parameter": [_html(
        '!function(w,d,s,u){if(w.oaiq)return;w.oaiq=1;}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");'
        'oaiq("init",{pixelId:"SeJnm9pfoyex1LyNkDzsbM",debug:false});oaiq("init",{pixelId:"RQbAvk8osPsNoQvWJBtJWE",debug:false});')]},
    {"tagId": "34", "name": "Page View", "type": "html", "firingTriggerId": ["33"], "parameter": [_html('oaiq("measure", "page_viewed", {type:"contents"});')]},
    {"tagId": "3", "name": "Google tag", "type": "googtag", "firingTriggerId": ["2147479553"], "parameter": [{"key": "tagId", "value": "AW-18396505964"}]},
    {"tagId": "29", "name": "FB cfg", "type": "googtag", "paused": True, "parameter": [{"key": "tagId", "value": "G-X"}]},
]}
SITE_HTML = 'oaiq("init",{pixelId:"SeJnm9pfoyex1LyNkDzsbM",debug:false});\noaiq("init",{pixelId:"RQbAvk8osPsNoQvWJBtJWE",debug:false}); GTM-TXZ8JT78'


def adapter(routes=None, site=SITE_HTML):
    http = FakeHttp(routes or {})
    tk = Tokens()
    return ph_gtm.GtmReader(tk, http, site_fetch=lambda url: site), http, tk


def writer(routes=None):
    http = FakeHttp(routes or {})
    tk = Tokens()
    return ph_gtm.GtmWriter(tk, http), http, tk


def codes(findings):
    return {f["code"] for f in findings}


def test_audit_flags_the_real_double_init_and_debug_problems():
    f = audit.analyze_version(LIVE, audit.extract_site_signals(SITE_HTML))
    c = codes(f)
    assert {"OPENAI_DUPLICATE_INIT", "OPENAI_SITE_AND_GTM_BOTH", "OPENAI_DEBUG_ENABLED", "OPENAI_DUPLICATE_LOADER"} <= c
    dup = next(x for x in f if x["code"] == "OPENAI_DUPLICATE_INIT")
    assert "SeJnm9pfoyex1LyNkDzsbM" in dup["message"] and len(dup["refs"]) == 2
    assert "OPENAI_NO_PURCHASE_EVENT_IN_GTM" in c and "PAUSED_TAGS" in c


def test_audit_clean_container_has_no_errors():
    v = {"container": {"publicId": "GTM-X"}, "tag": [{"tagId": "1", "name": "p", "type": "html", "firingTriggerId": ["1"], "parameter": [_html(
        'oaiq("init",{pixelId:"AAAAAAAAAAAA",debug:false});oaiq("measure","order_created",{});')]}]}
    assert [f for f in audit.analyze_version(v) if f["severity"] in ("error", "warning")] == []


def test_audit_flags_tag_without_trigger_and_duplicate_google_tag():
    v = {"tag": [{"tagId": "1", "type": "googtag", "parameter": [{"key": "tagId", "value": "G-1"}]},
                 {"tagId": "2", "type": "googtag", "firingTriggerId": ["1"], "parameter": [{"key": "tagId", "value": "G-1"}]}]}
    assert {"GOOGLE_TAG_DUPLICATE", "TAG_NEVER_FIRES"} <= codes(audit.analyze_version(v))


def test_extract_site_signals():
    s = audit.extract_site_signals("fbq('init','1234567890123'); " + SITE_HTML.replace("debug:false", "debug:true", 1))
    assert s["openai_pixels"] == ["RQbAvk8osPsNoQvWJBtJWE", "SeJnm9pfoyex1LyNkDzsbM"] and s["meta_pixels"] == ["1234567890123"]
    assert s["gtm_containers"] == ["GTM-TXZ8JT78"] and s["openai_debug_on_site"] == ["true"]


def test_reads_use_readonly_scope_and_list_containers_shapes_output():
    a, http, tk = adapter({("GET", B + ACCT + "/containers"): (200, {"container": [
        {"path": WEB, "publicId": "GTM-TXZ8JT78", "name": "W", "usageContext": ["web"], "extra": 1},
        {"path": SRV, "publicId": "GTM-NPR6TB98", "name": "S", "usageContext": ["server"]}]})})
    out = a.list_containers({})
    assert [c["usageContext"] for c in out] == [["web"], ["server"]] and "extra" not in out[0]
    assert tk.scopes == [[ga.SCOPE_GTM_READ]] and http.calls[0]["headers"]["Authorization"] == "Bearer tok"


def test_audit_tool_fetches_live_version_and_allowlisted_site():
    a, _, _ = adapter({("GET", B + WEB + "/versions:live"): (200, LIVE)})
    out = a.audit_tracking({"container_path": WEB, "site_url": "https://wecare.digital/"})
    assert out["summary"]["error"] >= 2 and out["liveVersion"] == "13"
    with pytest.raises(HubError, match="host"):
        a.audit_tracking({"container_path": WEB, "site_url": "https://internal.example/"})
    with pytest.raises(HubError, match="https"):
        a.audit_tracking({"container_path": WEB, "site_url": "http://wecare.digital/"})


@pytest.mark.parametrize("bad", ["accounts/1/containers/2/../3", "accounts/x/containers/2", "../../etc", "accounts/1/containers/2/workspaces/3"])
def test_container_path_validation_blocks_traversal(bad):
    a, http, _ = adapter()
    with pytest.raises(HubError, match="invalid"):
        a.live_version({"container_path": bad})
    assert http.calls == []


def test_unknown_args_and_kinds_rejected():
    a, _, _ = adapter()
    with pytest.raises(HubError, match="unexpected"):
        a.live_version({"container_path": WEB, "x": 1})
    with pytest.raises(HubError, match="kind"):
        a.list_entities({"workspace_path": WS, "kind": "secrets"})


def test_http_errors_are_translated():
    a, _, _ = adapter({("GET", B + WEB + "/versions:live"): (403, None)})
    with pytest.raises(HubError, match="403"):
        a.live_version({"container_path": WEB})
    a, _, _ = adapter({("GET", B + WEB + "/versions:live"): (404, None)})
    with pytest.raises(HubError, match="not found"):
        a.live_version({"container_path": WEB})


def test_allowlist_rejects_other_containers_and_accounts():
    a, http, _ = adapter()
    with pytest.raises(HubError, match="allowlist"):
        a.live_version({"container_path": "accounts/6372080304/containers/999"})
    with pytest.raises(HubError, match="not allowed"):
        a.list_containers({"account_id": "1111"})
    assert http.calls == []


def test_both_known_containers_are_allowed():
    a, _, _ = adapter({("GET", B + WEB + "/versions:live"): (200, LIVE), ("GET", B + SRV + "/versions:live"): (200, LIVE)})
    assert a.live_version({"container_path": WEB}) and a.live_version({"container_path": SRV})


def test_list_accounts_and_containers_filter_to_allowlist():
    a, _, _ = adapter({("GET", B + "accounts"): (200, {"account": [{"path": ACCT, "accountId": "6372080304", "name": "W"}, {"path": "accounts/1", "accountId": "1"}]}),
                       ("GET", B + ACCT + "/containers"): (200, {"container": [{"path": WEB, "publicId": "GTM-TXZ8JT78"}, {"path": "accounts/6372080304/containers/5", "publicId": "GTM-X"}]})})
    assert [x["accountId"] for x in a.list_accounts({})] == ["6372080304"]
    assert [c["publicId"] for c in a.list_containers({})] == ["GTM-TXZ8JT78"]


def test_inspection_tools_cover_workspaces_entities_versions():
    a, http, tk = adapter({
        ("GET", B + WEB + "/workspaces"): (200, {"workspace": [{"path": WS, "workspaceId": "15", "name": "Default Workspace"}]}),
        ("GET", B + WS + "/status"): (200, {"workspaceChange": [{"changeStatus": "updated", "tag": {}}]}),
        ("GET", B + WS + "/tags/36"): (200, {"tagId": "36", "type": "html"}),
        ("GET", B + WS + "/triggers"): (200, {"trigger": [{"triggerId": "33"}]}),
        ("GET", B + WS + "/variables"): (200, {"variable": [{"variableId": "1"}]}),
        ("GET", B + WEB + "/version_headers"): (200, {"containerVersionHeader": [{"path": WEB + "/versions/13", "containerVersionId": "13", "numTags": 6}]}),
        ("GET", B + WEB + "/versions:live"): (200, LIVE),
        ("GET", B + WEB + "/version_headers:latest"): (200, {"containerVersionId": "13"}),
        ("GET", B + WEB + "/versions/13"): (200, LIVE),
        ("GET", B + WEB): (200, {"path": WEB, "publicId": "GTM-TXZ8JT78", "usageContext": ["web"]})})
    assert a.get_container({"container_path": WEB})["publicId"] == "GTM-TXZ8JT78"
    assert a.list_workspaces({"container_path": WEB})[0]["workspaceId"] == "15"
    assert a.workspace_status({"workspace_path": WS})["changes"] == 1
    assert a.get_entity({"workspace_path": WS, "kind": "tags", "id": "36"})["type"] == "html"
    assert a.list_entities({"workspace_path": WS, "kind": "triggers"})["count"] == 1
    assert a.list_entities({"workspace_path": WS, "kind": "variables"})["count"] == 1
    assert a.list_versions({"container_path": WEB})[0]["containerVersionId"] == "13"
    for sel in ("live", "latest", "13"):
        assert a.get_version({"container_path": WEB, "version": sel})["counts"]["tag"] == 5
    assert {s[0] for s in tk.scopes} == {ga.SCOPE_GTM_READ} and all(c["method"] == "GET" for c in http.calls)


def test_server_container_kinds_supported():
    a, _, _ = adapter({("GET", B + SRV + "/workspaces/5/clients"): (200, {"client": [{"clientId": "1"}]}),
                       ("GET", B + SRV + "/workspaces/5/transformations"): (200, {"transformation": []})})
    assert a.list_entities({"workspace_path": SRV + "/workspaces/5", "kind": "clients"})["count"] == 1
    assert a.list_entities({"workspace_path": SRV + "/workspaces/5", "kind": "transformations"})["count"] == 0


def test_credentials_in_tag_parameters_are_redacted():
    tag = {"tagId": "9", "type": "cvt_NCN6S", "parameter": [{"key": "apiAccessToken", "type": "TEMPLATE", "value": "EAAB-secret-token"},
                                                          {"key": "pixelId", "type": "TEMPLATE", "value": "4554612361454941"},
                                                          {"key": "opts", "type": "LIST", "list": [{"type": "MAP", "map": [{"key": "client_secret", "value": "s3"}]}]}]}
    a, _, _ = adapter({("GET", B + SRV + "/workspaces/5/tags"): (200, {"tag": [tag]}), ("GET", B + SRV + "/versions:live"): (200, {"tag": [tag], "containerVersionId": "4"}),
                       ("GET", B + SRV + "/workspaces/5/tags/9"): (200, tag)})
    blob = str([a.list_entities({"workspace_path": SRV + "/workspaces/5", "kind": "tags"}),
                a.get_entity({"workspace_path": SRV + "/workspaces/5", "kind": "tags", "id": "9"}),
                a.get_version({"container_path": SRV, "version": "live"})])
    assert "EAAB-secret-token" not in blob and "s3" not in blob.replace("s3'", "") and "4554612361454941" in blob
    assert "[redacted]" in blob


@pytest.mark.parametrize("bad", ["accounts/1/containers/2/../3", "accounts/x/containers/2", "../../etc", "accounts/1/containers/2/workspaces/3"])
def test_container_path_validation_blocks_traversal(bad):
    a, http, _ = adapter()
    with pytest.raises(HubError, match="invalid"):
        a.live_version({"container_path": bad})
    assert http.calls == []


def test_unknown_args_kinds_and_ids_rejected():
    a, _, _ = adapter()
    with pytest.raises(HubError, match="unexpected"):
        a.live_version({"container_path": WEB, "x": 1})
    with pytest.raises(HubError, match="kind"):
        a.list_entities({"workspace_path": WS, "kind": "secrets"})
    with pytest.raises(HubError, match="invalid id"):
        a.get_entity({"workspace_path": WS, "kind": "tags", "id": "1/../2"})
    with pytest.raises(HubError, match="version"):
        a.get_version({"container_path": WEB, "version": "../x"})


def test_http_errors_are_translated():
    a, _, _ = adapter({("GET", B + WEB + "/versions:live"): (403, None)})
    with pytest.raises(HubError, match="403"):
        a.live_version({"container_path": WEB})
    a, _, _ = adapter({("GET", B + WEB + "/versions:live"): (404, None)})
    with pytest.raises(HubError, match="not found"):
        a.live_version({"container_path": WEB})


def test_reader_tools_are_all_read_and_exclude_writes():
    a, _, _ = adapter()
    tools = a.tools()
    assert {t.risk for t in tools} == {core.READ} and len(tools) == 11
    assert not any(t.name.startswith(("gtm_create", "gtm_update", "gtm_publish", "gtm_delete", "gtm_rollback")) for t in tools)
    assert not hasattr(a, "publish_version")


# ---- writer ----------------------------------------------------------------

def test_writes_are_dry_run_by_default_and_never_mutate():
    w, http, _ = writer({("GET", B + WEB + "/versions:live"): (200, {"containerVersionId": "13"})})
    assert w.create_entity({"workspace_path": WS, "kind": "tags", "body": {"name": "n", "type": "html"}})["dryRun"] is True
    assert w.update_entity({"workspace_path": WS, "kind": "tags", "id": "36", "patch": {"notes": "x"}})["dryRun"] is True
    assert w.create_version({"workspace_path": WS, "name": "v"})["dryRun"] is True
    assert w.publish_version({"version_path": WEB + "/versions/14"})["previousLiveVersionId"] == "13"
    assert w.delete_entity({"workspace_path": WS, "kind": "tags", "id": "36"})["dryRun"] is True
    assert all(c["method"] == "GET" for c in http.calls)


def test_create_entity_scopes_paused_tags_and_kinds():
    w, http, tk = writer({("POST", B + WS + "/tags"): (200, {"tagId": "99"}), ("POST", B + WS + "/triggers"): (200, {"triggerId": "5"}),
                          ("POST", B + WS + "/variables"): (200, {"variableId": "6"})})
    w.create_entity({"workspace_path": WS, "kind": "tags", "body": {"name": "n", "type": "html"}, "dry_run": False})
    assert http.calls[0]["json"]["paused"] is True and tk.scopes[-1] == [ga.SCOPE_GTM_EDIT]
    w.create_entity({"workspace_path": WS, "kind": "triggers", "body": {"name": "t", "type": "pageview"}, "dry_run": False})
    assert "paused" not in http.calls[1]["json"]
    w.create_entity({"workspace_path": WS, "kind": "variables", "body": {"name": "v", "type": "c"}, "dry_run": False})
    for bad in ({}, {"name": "", "type": "html"}, {"name": "x"}, {"name": "x", "type": "html", "big": "z" * 60000}):
        with pytest.raises(HubError):
            w.create_entity({"workspace_path": WS, "kind": "tags", "body": bad})
    with pytest.raises(HubError, match="kind"):
        w.create_entity({"workspace_path": WS, "kind": "folders", "body": {"name": "n", "type": "t"}})


def test_update_entity_is_fingerprint_checked_and_cannot_change_identity():
    w, http, _ = writer({("GET", B + WS + "/triggers/33"): (200, {"triggerId": "33", "fingerprint": "fp9", "name": "old"}),
                         ("PUT", B + WS + "/triggers/33"): (200, {"name": "new"})})
    w.update_entity({"workspace_path": WS, "kind": "triggers", "id": "33", "patch": {"name": "new"}, "dry_run": False})
    put = http.calls[-1]
    assert put["url"].endswith("?fingerprint=fp9") and put["json"]["name"] == "new" and put["json"]["triggerId"] == "33"
    for bad in ({"fingerprint": "x"}, {"tagId": "1"}, {}, {"path": "p"}):
        with pytest.raises(HubError):
            w.update_entity({"workspace_path": WS, "kind": "triggers", "id": "33", "patch": bad})


def test_version_publish_uses_own_scopes_and_returns_rollback_target():
    w, http, tk = writer({("POST", B + WS + ":create_version"): (200, {"containerVersion": {"path": WEB + "/versions/14"}}),
                          ("GET", B + WEB + "/versions:live"): (200, {"containerVersionId": "13"}),
                          ("POST", B + WEB + "/versions/14:publish"): (200, {})})
    assert w.create_version({"workspace_path": WS, "name": "v", "dry_run": False})["versionPath"] == WEB + "/versions/14"
    assert tk.scopes[-1] == [ga.SCOPE_GTM_VERSIONS]
    out = w.publish_version({"version_path": WEB + "/versions/14", "dry_run": False})
    assert tk.scopes[-1] == [ga.SCOPE_GTM_PUBLISH] and out["previousLiveVersionId"] == "13" and "version_id=13" in out["rollback"]


def test_rollback_verifies_exists_and_not_already_live():
    w, http, tk = writer({("GET", B + WEB + "/versions/12"): (200, {}), ("GET", B + WEB + "/versions:live"): (200, {"containerVersionId": "13"}),
                          ("POST", B + WEB + "/versions/12:publish"): (200, {})})
    assert w.rollback({"container_path": WEB, "version_id": "12"})["dryRun"] is True
    assert w.rollback({"container_path": WEB, "version_id": "12", "dry_run": False})["rolledBackTo"] == "12"
    with pytest.raises(HubError, match="already live"):
        w2, _, _ = writer({("GET", B + WEB + "/versions/13"): (200, {}), ("GET", B + WEB + "/versions:live"): (200, {"containerVersionId": "13"})})
        w2.rollback({"container_path": WEB, "version_id": "13", "dry_run": False})
    w3, _, _ = writer({("GET", B + WEB + "/versions/99"): (404, None)})
    with pytest.raises(HubError):
        w3.rollback({"container_path": WEB, "version_id": "99", "dry_run": False})


def test_set_tag_paused_and_delete():
    w, http, tk = writer({("GET", B + TAG): (200, {"tagId": "36", "fingerprint": "fp1", "paused": False}),
                          ("PUT", B + TAG): (200, {"paused": True}), ("DELETE", B + TAG): (204, None)})
    w.set_tag_paused({"tag_path": TAG, "paused": True, "dry_run": False})
    assert http.calls[-1]["url"].endswith("?fingerprint=fp1") and http.calls[-1]["json"]["paused"] is True
    assert w.delete_entity({"workspace_path": WS, "kind": "tags", "id": "36", "dry_run": False}) == {"deleted": TAG}


def test_writer_enforces_allowlist_too():
    w, http, _ = writer()
    with pytest.raises(HubError, match="allowlist"):
        w.create_entity({"workspace_path": "accounts/6372080304/containers/999/workspaces/1", "kind": "tags", "body": {"name": "n", "type": "t"}, "dry_run": False})
    assert http.calls == []


def test_writer_tool_risks():
    w, _, _ = writer()
    risk = {t.name: t.risk for t in w.tools()}
    assert risk["gtm_create_entity"] == core.WRITE and risk["gtm_update_entity"] == core.WRITE and risk["gtm_create_version"] == core.WRITE
    assert risk["gtm_publish_version"] == core.DEPLOY and risk["gtm_rollback"] == core.DEPLOY and risk["gtm_delete_entity"] == core.DESTRUCTIVE


# ---- OpenAI migration plan ---------------------------------------------------

def test_plan_pauses_gtm_initialisers_and_simulates_a_clean_result():
    import ph_openai_plan as plan
    live = {**LIVE, "tag": [dict(t) for t in LIVE["tag"]]}
    live["tag"][2] = dict(live["tag"][2], firingTriggerId=["2147479553", "9", "33", "8"])  # page view fires on many triggers
    live["trigger"] = [{"triggerId": "9", "name": "Custom_Event", "type": "customEvent"}, {"triggerId": "35", "name": "Page View 1", "type": "pageview"},
                       {"triggerId": "33", "name": "Page View", "type": "pageview"}]
    p = plan.build_plan(live, WEB, ["SeJnm9pfoyex1LyNkDzsbM", "RQbAvk8osPsNoQvWJBtJWE"])
    tools = [s["tool"] for s in p["steps"]]
    assert tools == ["gtm_set_tag_paused", "gtm_set_tag_paused", "gtm_update_entity", "gtm_create_version", "gtm_publish_version"]
    assert {s["args"]["tag_path"].rsplit("/", 1)[1] for s in p["steps"] if s["tool"] == "gtm_set_tag_paused"} == {"32", "36"}
    upd = next(s for s in p["steps"] if s["tool"] == "gtm_update_entity")
    assert upd["args"]["id"] == "34" and upd["args"]["patch"] == {"firingTriggerId": ["33"]}
    assert "OPENAI_SITE_AND_GTM_BOTH" in p["findingsBefore"] and p["cleanAfter"] is True and p["remaining"] == []
    assert p["steps"][-1]["rollback"]["args"]["version_id"] == "13"          # rollback target = the version live now
    assert all(s["risk"] in ("write", "deploy") for s in p["steps"])         # nothing here is read-only: all need approval


def test_plan_is_empty_of_pause_steps_when_gtm_has_no_initialisers():
    import ph_openai_plan as plan
    clean = {"containerVersionId": "2", "container": {"publicId": "GTM-X"}, "tag": [
        {"tagId": "1", "type": "html", "firingTriggerId": ["33"], "parameter": [{"key": "html", "value": 'oaiq("measure","page_viewed",{});'}]}]}
    p = plan.build_plan(clean, WEB, ["SeJnm9pfoyex1LyNkDzsbM"])
    assert [s["tool"] for s in p["steps"]] == ["gtm_create_version", "gtm_publish_version"] and p["cleanAfter"]
