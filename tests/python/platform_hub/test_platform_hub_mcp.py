import json

import ph_core as core
import ph_google_auth as ga
import ph_hub
from hub_fakes import FakeHttp

from hub_fakes import FakeKms
OWNER = "owner@example.com"
KMS = FakeKms()
SIGNER = core.KmsSigner(KMS, "alias/test")
WS = "accounts/6372080304/containers/261596462/workspaces/15"
WEB = "accounts/6372080304/containers/261596462"
ENVV = {"PLATFORM_HUB_WRITES": "enabled", "PLATFORM_HUB_ENV": "prod"}
class Secrets:
    def __init__(self, data): self.data = data
    def get(self, name): return self.data.get(name)
class Table:
    def __init__(self): self.items = {}
    def put_item(self, Item, ConditionExpression):
        if Item["pk"] in self.items:
            raise type("C", (Exception,), {"response": {"Error": {"Code": "ConditionalCheckFailedException"}}})()
        self.items[Item["pk"]] = Item
def mint(tool, args, owner=OWNER, env="prod"):
    return core.mint_approval(SIGNER, tool, args, "alice", owner, env)
def build(env, reader=True, writer=None, http=None, table="default", **kw):
    table = Table() if table == "default" else table
    kw.setdefault("verifier", core.KmsVerifier(KMS, "alias/test"))
    return ph_hub.build_gateway(env, Secrets({}), http or FakeHttp(), ga.StaticTokenProvider("t") if reader else None,
                                writer, table, lambda r: None, **kw)
def names(g):
    return set(g.tools)
def test_default_is_read_only_and_lists_no_write_tools():
    g = build({})
    assert len(g.tools) == 16 and all(t.risk == core.READ for t in g.tools.values())
    assert g.writes_enabled is False
    res = ph_hub.mcp_call(g, OWNER, "gtm_delete_entity", {"workspace_path": WS, "kind": "tags", "id": "1", "dry_run": False})
    assert res["isError"] and "unknown tool" in res["content"][0]["text"]
def test_writes_need_flag_verifier_env_table_and_a_separate_writer_identity():
    wr = ga.StaticTokenProvider("w")
    def has_writes(g): return any(n.startswith("gtm_create") for n in names(g))
    assert not has_writes(build(ENVV))                                        # no writer identity
    assert not has_writes(build(ENVV, writer=wr, verifier=None))              # no KMS verifier (and no key id in env)
    assert not has_writes(build({"PLATFORM_HUB_WRITES": "enabled"}, writer=wr))  # no PLATFORM_HUB_ENV
    assert not has_writes(build({}, writer=wr))                               # flag off
    assert not has_writes(build(ENVV, writer=wr, table=None))                 # approvals table unset: writes OFF, no memory fallback
    g = build(ENVV, writer=wr)
    assert g.writes_enabled and {"gtm_create_entity", "gtm_publish_version", "gtm_rollback", "gtm_delete_entity"} <= names(g)
def test_table_unset_means_no_write_tool_is_listed_or_callable():
    g = build(ENVV, writer=ga.StaticTokenProvider("w"), table=None)
    assert g.writes_enabled is False and all(t.risk == core.READ for t in g.tools.values()) and g.nonces is None
    r = ph_hub.mcp_call(g, OWNER, "gtm_create_entity", {"workspace_path": WS, "kind": "tags", "body": {}, "dry_run": True})
    assert r["isError"] and "unknown tool" in r["content"][0]["text"]
def test_kms_verifier_is_built_from_env_key_id_and_injected_client():
    kms = FakeKms()
    g = build(dict(ENVV, PLATFORM_HUB_APPROVAL_KMS_KEY_ID="alias/x"), writer=ga.StaticTokenProvider("w"), verifier=None, kms_client=kms)
    args = {"workspace_path": WS, "kind": "tags", "body": {"name": "n", "type": "html"}, "dry_run": False}
    tok = core.mint_approval(core.KmsSigner(kms, "alias/x"), "gtm_create_entity", args, "a", OWNER, "prod")
    ph_hub.mcp_call(g, OWNER, "gtm_create_entity", dict(args, approval_token=tok))
    assert kms.verify_calls == ["alias/x"]
def test_owner_token_is_never_used_for_writes():
    http = FakeHttp({("GET", "https://tagmanager.googleapis.com/"): (200, {}), ("POST", "https://tagmanager.googleapis.com/"): (200, {"tagId": "1"})})
    g = ph_hub.build_gateway(ENVV, Secrets({}), http, ga.StaticTokenProvider("OWNER"), ga.StaticTokenProvider("SERVICEACCT"),
                             Table(), lambda r: None, verifier=core.KmsVerifier(KMS, "k"))
    args = {"workspace_path": WS, "kind": "tags", "body": {"name": "n", "type": "html"}, "dry_run": False}
    ph_hub.mcp_call(g, OWNER, "gtm_create_entity", dict(args, approval_token=mint("gtm_create_entity", args)))
    assert http.calls and all(c["headers"]["Authorization"] == "Bearer SERVICEACCT" for c in http.calls)
    ph_hub.mcp_call(g, OWNER, "gtm_live_version", {"container_path": WEB})
    assert http.calls[-1]["headers"]["Authorization"] == "Bearer OWNER"
def test_write_without_or_with_wrong_approval_is_denied_and_nothing_is_called():
    http = FakeHttp()
    g = build(ENVV, writer=ga.StaticTokenProvider("w"), http=http)
    args = {"workspace_path": WS, "kind": "tags", "body": {"name": "n", "type": "html"}, "dry_run": False}
    assert ph_hub.mcp_call(g, OWNER, "gtm_create_entity", args)["isError"]
    other = mint("gtm_create_entity", dict(args, dry_run=True))
    r = ph_hub.mcp_call(g, OWNER, "gtm_create_entity", dict(args, approval_token=other))
    assert r["isError"] and "does not match" in r["content"][0]["text"] and http.calls == []
    mine = mint("gtm_create_entity", args)
    r = ph_hub.mcp_call(g, "someone-else@example.com", "gtm_create_entity", dict(args, approval_token=mine))
    assert r["isError"] and "different owner" in r["content"][0]["text"] and http.calls == []
    r = ph_hub.mcp_call(g, OWNER, "gtm_create_entity", dict(args, approval_token=mint("gtm_create_entity", args, env="staging")))
    assert r["isError"] and "different environment" in r["content"][0]["text"] and http.calls == []
def test_dry_run_default_needs_no_approval_and_burns_no_nonce():
    table = Table()
    g = build(ENVV, writer=ga.StaticTokenProvider("w"), table=table)
    args = {"workspace_path": WS, "name": "v"}
    res = ph_hub.mcp_call(g, OWNER, "gtm_create_version", args)
    assert res["isError"] is False and json.loads(res["content"][0]["text"])["dryRun"] is True
    assert table.items == {}
def test_mcp_call_strips_approval_token_before_hashing_and_is_single_use():
    table = Table()
    http = FakeHttp({("POST", "https://tagmanager.googleapis.com/"): (200, {"containerVersion": {"containerVersionId": "9"}})})
    g = build(ENVV, writer=ga.StaticTokenProvider("w"), table=table, http=http)
    args = {"workspace_path": WS, "name": "v", "dry_run": False}
    tok = mint("gtm_create_version", args)
    res = ph_hub.mcp_call(g, OWNER, "gtm_create_version", dict(args, approval_token=tok))
    assert res["isError"] is False and len(table.items) == 1
    again = ph_hub.mcp_call(g, OWNER, "gtm_create_version", dict(args, approval_token=tok))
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


def test_federation_check_reports_service_account_without_leaking_token():
    aud = "//iam.googleapis.com/projects/756034744787/locations/global/workloadIdentityPools/wecare-platform-pool/providers/aws-lambda"
    sa = "wecare-google-mcp@wecaredigitalbw.iam.gserviceaccount.com"
    http = FakeHttp({("POST", ga.STS_URL): (200, {"access_token": "fed"}),
                     ("POST", "https://iamcredentials.googleapis.com/"): (200, {"accessToken": "ya29.SECRET"}),
                     ("POST", ph_hub.TOKENINFO_URL): (200, {"email": sa, "scope": "https://www.googleapis.com/auth/userinfo.email", "expires_in": "899"})})
    wif = ga.WifTokenProvider(aud, sa, "us-east-1", http, credentials_fn=lambda: __import__("botocore.credentials", fromlist=["x"]).ReadOnlyCredentials("AKIDEXAMPLE", "secret", "tok"))
    g = ph_hub.build_gateway({}, Secrets({}), http, ga.StaticTokenProvider("owner"), wif, None, lambda r: None)
    res = ph_hub.mcp_call(g, "o", "platform_federation_check", {})
    out = json.loads(res["content"][0]["text"])
    assert not res["isError"] and out["serviceAccount"] == sa and out["expiresInSeconds"] == 899
    assert "ya29.SECRET" not in res["content"][0]["text"]
    impersonation = [c for c in http.calls if "iamcredentials" in c["url"]][0]
    assert impersonation["json"]["scope"] == ["https://www.googleapis.com/auth/userinfo.email"]  # nothing wider than needed


def test_federation_check_absent_without_wif_and_errors_are_safe():
    assert "platform_federation_check" not in build({}).tools
    aud = "//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/p/providers/x"
    http = FakeHttp({("POST", ga.STS_URL): (400, {})})
    wif = ga.WifTokenProvider(aud, "s@p.iam.gserviceaccount.com", "us-east-1", http, credentials_fn=lambda: __import__("botocore.credentials", fromlist=["x"]).ReadOnlyCredentials("A", "B", "C"))
    g = ph_hub.build_gateway({}, Secrets({}), http, ga.StaticTokenProvider("o"), wif, None, lambda r: None)
    r = ph_hub.mcp_call(g, "o", "platform_federation_check", {})
    assert r["isError"] and "STS rejected" in r["content"][0]["text"]
