import json

import ph_core as core
import ph_google_auth as ga
import ph_hub
from hub_fakes import FakeHttp

KEY = "k" * 40
WS = "accounts/6372080304/containers/261596462/workspaces/15"
WEB = "accounts/6372080304/containers/261596462"


class Secrets:
    def __init__(self, data): self.data = data
    def get(self, name): return self.data.get(name)


def build(env, secrets=None, reader=True, writer=None, **kw):
    return ph_hub.build_gateway(env, Secrets(secrets or {}), FakeHttp(), ga.StaticTokenProvider("t") if reader else None,
                                writer, None, lambda r: None, **kw)


def names(g):
    return set(g.tools)


def test_default_is_read_only_and_lists_no_write_tools():
    g = build({})
    assert len(g.tools) == 11 and all(t.risk == core.READ for t in g.tools.values())
    assert g.writes_enabled is False
    res = ph_hub.mcp_call(g, "o", "gtm_delete_entity", {"workspace_path": WS, "kind": "tags", "id": "1", "dry_run": False})
    assert res["isError"] and "unknown tool" in res["content"][0]["text"]


def test_writes_need_flag_key_and_a_separate_writer_identity():
    sec = {"wecare/platform-hub/approval-key": {"key": KEY}}
    wr = ga.StaticTokenProvider("w")
    assert not any(n.startswith("gtm_create") for n in names(build({"PLATFORM_HUB_WRITES": "enabled"}, sec)))  # no writer identity
    assert not any(n.startswith("gtm_create") for n in names(build({"PLATFORM_HUB_WRITES": "enabled"}, {}, writer=wr)))  # no key
    assert not any(n.startswith("gtm_create") for n in names(build({"PLATFORM_HUB_WRITES": "enabled"}, {"wecare/platform-hub/approval-key": {"key": "short"}}, writer=wr)))
    assert not any(n.startswith("gtm_create") for n in names(build({}, sec, writer=wr)))  # flag off
    g = build({"PLATFORM_HUB_WRITES": "enabled"}, sec, writer=wr)
    assert g.writes_enabled and {"gtm_create_entity", "gtm_publish_version", "gtm_rollback", "gtm_delete_entity"} <= names(g)


def test_owner_token_is_never_used_for_writes():
    sec = {"wecare/platform-hub/approval-key": {"key": KEY}}
    http = FakeHttp({("GET", "https://tagmanager.googleapis.com/"): (200, {}), ("POST", "https://tagmanager.googleapis.com/"): (200, {"tagId": "1"})})
    g = ph_hub.build_gateway({"PLATFORM_HUB_WRITES": "enabled"}, Secrets(sec), http, ga.StaticTokenProvider("OWNER"),
                             ga.StaticTokenProvider("SERVICEACCT"), None, lambda r: None)
    args = {"workspace_path": WS, "kind": "tags", "body": {"name": "n", "type": "html"}, "dry_run": False}
    ph_hub.mcp_call(g, "o", "gtm_create_entity", dict(args, approval_token=core.mint_approval(KEY.encode(), "gtm_create_entity", args, "alice")))
    assert http.calls and all(c["headers"]["Authorization"] == "Bearer SERVICEACCT" for c in http.calls)
    ph_hub.mcp_call(g, "o", "gtm_live_version", {"container_path": WEB})
    assert http.calls[-1]["headers"]["Authorization"] == "Bearer OWNER"


def test_write_without_or_with_wrong_approval_is_denied_and_nothing_is_called():
    sec = {"wecare/platform-hub/approval-key": {"key": KEY}}
    http = FakeHttp()
    g = ph_hub.build_gateway({"PLATFORM_HUB_WRITES": "enabled"}, Secrets(sec), http, ga.StaticTokenProvider("o"),
                             ga.StaticTokenProvider("w"), None, lambda r: None)
    args = {"workspace_path": WS, "kind": "tags", "body": {"name": "n", "type": "html"}, "dry_run": False}
    assert ph_hub.mcp_call(g, "o", "gtm_create_entity", args)["isError"]
    other = core.mint_approval(KEY.encode(), "gtm_create_entity", dict(args, dry_run=True), "alice")
    r = ph_hub.mcp_call(g, "o", "gtm_create_entity", dict(args, approval_token=other))
    assert r["isError"] and "does not match" in r["content"][0]["text"] and http.calls == []


def test_mcp_call_strips_approval_token_before_hashing_and_is_single_use():
    sec = {"wecare/platform-hub/approval-key": {"key": KEY}}
    g = build({"PLATFORM_HUB_WRITES": "enabled"}, sec, writer=ga.StaticTokenProvider("w"))
    args = {"workspace_path": WS, "name": "v"}
    tok = core.mint_approval(KEY.encode(), "gtm_create_version", args, "alice")
    res = ph_hub.mcp_call(g, "owner", "gtm_create_version", dict(args, approval_token=tok))
    assert res["isError"] is False and json.loads(res["content"][0]["text"])["dryRun"] is True
    again = ph_hub.mcp_call(g, "owner", "gtm_create_version", dict(args, approval_token=tok))
    assert again["isError"] and "already used" in again["content"][0]["text"]


def test_extra_services_are_opt_in():
    assert "razorpay_list_payments" not in names(build({}))
    g = build({}, extra_services=True)
    assert {"razorpay_list_payments", "openai_ads_validate_events", "openai_ads_audit_tracking"} <= names(g)
    g = ph_hub.build_gateway({}, Secrets({}), FakeHttp(), None, None, None, lambda r: None, extra_services=True)
    assert not any(n.startswith("gtm_") for n in g.tools) and "openai_ads_audit_tracking" not in g.tools


def test_allowlist_env_overrides_containers():
    http = FakeHttp({("GET", "https://tagmanager.googleapis.com/"): (200, {"containerVersionId": "1", "tag": []})})
    g = ph_hub.build_gateway({"GTM_ALLOWED_CONTAINERS": "accounts/6372080304/containers/266564216"}, Secrets({}), http,
                             ga.StaticTokenProvider("t"), None, None, lambda r: None)
    assert ph_hub.mcp_call(g, "o", "gtm_live_version", {"container_path": WEB})["isError"]
    assert not ph_hub.mcp_call(g, "o", "gtm_live_version", {"container_path": "accounts/6372080304/containers/266564216"})["isError"]


def test_unknown_tool_and_bad_arguments_are_errors_not_exceptions():
    g = build({})
    assert ph_hub.mcp_call(g, "o", "nope", {})["isError"]
    assert ph_hub.mcp_call(g, "o", "gtm_live_version", "str")["isError"]


def test_wif_provider_built_from_env_for_writer():
    g = ph_hub.build_gateway({"GOOGLE_WIF_AUDIENCE": "//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/p/providers/x",
                              "GOOGLE_WIF_SERVICE_ACCOUNT": "s@p.iam.gserviceaccount.com"}, Secrets({}), FakeHttp(), None, None, None, lambda r: None)
    assert "gtm_list_containers" in g.tools  # reader falls back to the WIF identity outside the owner-OAuth server
