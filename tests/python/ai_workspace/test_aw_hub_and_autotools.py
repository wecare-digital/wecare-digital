"""Platform-hub READ tools served as hub.<tool>, and chat's model-chosen tools (autoTools)."""
import json
import aw_chat
import aw_exec as ex
import aw_hub
import aw_policy as p
import aw_tools
class NoSecrets:
    def get(self, n): return {}
    def get_text(self, n): return ""
def hub():
    return aw_hub.build(lambda: aw_hub.build_gateway(NoSecrets(), object()))
def pipe(audit=None):
    tools = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [], hub_tools=hub)
    deps = ex.Deps(rate_ok=lambda *a: True, audit=audit or (lambda r: "id"), claim_idempotency=lambda k: True, approvals=None, env="test")
    return ex.Pipeline(tools, deps)
def test_only_read_tools_are_mounted_and_writes_never_exist():
    names = {pl.name for pl, _, _ in hub()}
    assert len(names) >= 60 and all(n.startswith("hub.") for n in names)
    for forbidden in ("hub.meta_campaign_set_status", "hub.meta_capi_send_event", "hub.meta_wa_template_create", "hub.sinch_rcs_send_text",
                      "hub.indexnow_submit", "hub.gtm_create_entity", "hub.conversion_send", "hub.sinch_sms_send", "hub.plivo_send_sms"):
        assert forbidden not in names, forbidden
    assert all(pl.risk == p.READ for pl, _, _ in hub())
    assert not any(n.startswith(("hub.gtm_", "hub.bigquery_", "hub.merchant_", "hub.gbp_", "hub.indexing_", "hub.vertex_")) for n in names)
def test_payment_call_and_message_tools_need_admin_with_mfa():
    pols = {pl.name: pl for pl, _, _ in hub()}
    for n in ("hub.razorpay_list_payments", "hub.plivo_list_calls", "hub.sinch_rcs_message_status", "hub.conversion_reconcile_captured"):
        assert pols[n].roles == frozenset({"Admin"}) and pols[n].requires_mfa is True and pols[n].sensitivity == "customer", n
    pl = pipe()
    try:
        pl.execute(p.Principal("o", "Operator", True, None, None), "direct", "hub.razorpay_list_payments", {}, None, None, "c")
        assert False
    except ex.ExecError as e:
        assert e.code == "forbidden"
    try:
        pl.execute(p.Principal("a", "Admin", False, None, None), "direct", "hub.razorpay_list_payments", {}, None, None, "c")
        assert False
    except ex.ExecError as e:
        assert e.code in ("mfa_required", "step_up_required")
def test_unconfigured_provider_is_a_readable_tool_error_and_audited():
    rows = []
    pl = pipe(lambda r: rows.append(r) or "id")
    try:
        pl.execute(p.Principal("a", "Admin", True, None, None), "direct", "hub.meta_list_ad_accounts", {}, None, None, "c1")
        assert False
    except ex.ExecError as e:
        assert e.code == "tool_error" and "Meta" in e.message
    assert any(r.get("tool") == "hub.meta_list_ad_accounts" for r in rows)
def test_writes_stay_off_even_if_the_environment_enables_them(monkeypatch):
    monkeypatch.setenv("PLATFORM_HUB_WRITES", "enabled")
    monkeypatch.setenv("PLATFORM_HUB_DIRECT_SMS", "enabled")
    assert aw_hub._env()["PLATFORM_HUB_WRITES"] == "disabled" and aw_hub._env()["PLATFORM_HUB_DIRECT_SMS"] == "disabled"
def test_parse_plan_keeps_only_known_tools_with_object_arguments():
    allowed = {"ws.knowledge_search": {}, "hub.maps_geocode": {}}
    text = 'Sure: {"tools":[{"tool":"ws.knowledge_search","arguments":{"query":"gtm"}},{"tool":"rm_rf","arguments":{}},' \
           '{"tool":"hub.maps_geocode","arguments":"x"},{"tool":"hub.maps_geocode","arguments":{"address":"Mumbai"}},' \
           '{"tool":"ws.knowledge_search","arguments":{"query":"gtm"}}]}'
    assert aw_chat.parse_plan(text, allowed) == [{"tool": "ws.knowledge_search", "arguments": {"query": "gtm"}},
                                                 {"tool": "hub.maps_geocode", "arguments": {"address": "Mumbai"}}]
    assert aw_chat.parse_plan("no json here", allowed) == [] and aw_chat.parse_plan('{"tools": "x"}', allowed) == []
    many = json.dumps({"tools": [{"tool": "ws.knowledge_search", "arguments": {"query": str(i)}} for i in range(9)]})
    assert len(aw_chat.parse_plan(many, allowed)) == aw_chat.MAX_TOOLS
class Res:
    def __init__(self, text, cost=7):
        self.text, self.cost_micro_usd = text, cost
class PlanGw:
    def __init__(self, text): self.text, self.calls = text, []
    def chat(self, *a, **k):
        self.calls.append(a)
        return Res(self.text)
def test_auto_tools_runs_chosen_tools_in_ai_mode_and_reports_tool_errors_inline():
    gw = PlanGw('{"tools":[{"tool":"ws.knowledge_search","arguments":{"query":"tag gateway"}},{"tool":"hub.meta_list_ad_accounts","arguments":{}}]}')
    svc = aw_chat.ChatService(gw, store=None, pipeline=pipe(), rate_ok=lambda *a: True, audit=lambda r: "id")
    ctx, floor, used, cost = svc._auto_tools(p.Principal("a", "Admin", True, None, None), "bedrock", "m", "where is the tag gateway?", "internal", "internal", "cid")
    assert used == ["ws.knowledge_search", "hub.meta_list_ad_accounts"] and cost == 7
    assert "[Tool results: ws.knowledge_search" in ctx and "[Tool error: hub.meta_list_ad_accounts] tool_error" in ctx
    prompt = gw.calls[0][3][0]["content"]
    assert "hub.razorpay_list_payments" in prompt and "ws.knowledge_search" in prompt
def test_auto_tools_catalog_respects_role_and_mfa():
    gw = PlanGw('{"tools":[{"tool":"hub.razorpay_list_payments","arguments":{}}]}')
    svc = aw_chat.ChatService(gw, store=None, pipeline=pipe(), rate_ok=lambda *a: True, audit=lambda r: "id")
    ctx, _, used, _ = svc._auto_tools(p.Principal("o", "Operator", True, None, None), "bedrock", "m", "payments?", "internal", "internal", "cid")
    assert used == [] and ctx == ""          # an Operator never sees or runs Admin-only tools
    assert "hub.razorpay_list_payments" not in gw.calls[0][3][0]["content"]
