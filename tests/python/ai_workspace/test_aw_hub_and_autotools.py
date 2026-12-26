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
    assert used == ["ws.knowledge_search", "hub.meta_list_ad_accounts"] and cost == 14   # round 2 repeats the same picks, so planning stops
    assert "[Tool results: ws.knowledge_search" in ctx and "[Tool error: hub.meta_list_ad_accounts] tool_error" in ctx
    prompt = gw.calls[0][3][0]["content"]
    assert "ws.knowledge_search" in prompt and "hub.meta_waba_templates" in prompt
    # customer-data tools are never offered to a provider approved only for public/internal data, and the model is told why
    assert "hub.razorpay_list_payments" not in prompt and "customer-data tools" in ctx
def test_auto_tools_catalog_respects_role_and_mfa():
    gw = PlanGw('{"tools":[{"tool":"hub.razorpay_list_payments","arguments":{}}]}')
    svc = aw_chat.ChatService(gw, store=None, pipeline=pipe(), rate_ok=lambda *a: True, audit=lambda r: "id")
    ctx, _, used, _ = svc._auto_tools(p.Principal("o", "Operator", True, None, None), "bedrock", "m", "payments?", "internal", "internal", "cid")
    assert used == [] and ctx == ""          # an Operator never sees or runs Admin-only tools
    assert "hub.razorpay_list_payments" not in gw.calls[0][3][0]["content"]

def test_planner_arguments_are_coerced_to_the_schema_types():
    schema = {"properties": {"waba_id": {"type": "string", "pattern": "^\\d{5,25}$"}, "limit": {"type": "integer"}, "lat": {"type": "number"},
                             "codes": {"type": "array", "items": {"type": "string"}}, "flag": {"type": "boolean"}}}
    assert aw_chat.coerce_args(schema, {"waba_id": 2094615664435155, "limit": "5", "lat": "18.9", "codes": [1, "AI"], "flag": True, "x": 1}) == \
        {"waba_id": "2094615664435155", "limit": 5, "lat": 18.9, "codes": ["1", "AI"], "flag": True, "x": 1}
    assert aw_chat.coerce_args(schema, {"limit": "five"}) == {"limit": "five"}   # left for the validator to refuse
    assert aw_chat.coerce_args(schema, {"waba_id": 2094.0}) == {"waba_id": 2094.0}   # floats are never turned into ids
def test_whatsapp_configuration_tools_are_internal_and_media_is_customer():
    pols = {pl.name: pl for pl, _, _ in hub()}
    for n in ("hub.meta_waba_templates", "hub.meta_waba_overview", "hub.meta_waba_phone_numbers", "hub.meta_waba_flows"):
        assert pols[n].sensitivity == "internal" and "Operator" in pols[n].roles, n
    assert pols["hub.meta_wa_media_info"].sensitivity == "customer" and pols["hub.meta_wa_media_info"].requires_mfa is True

def test_masked_ids_are_restored_only_from_platform_ids_and_only_when_unique():
    cands = aw_chat.id_candidates("WABA 2094615664435155 please", [{"ad_accounts": ["act_506155527842845"], "rows": [{"id": "382642103987922"}]},
                                                                  {"phone": "+91 98765 43255", "amount": 12355, "note": "order 77777777777777755"}])
    assert cands == ["2094615664435155", "382642103987922", "act_506155527842845"]   # never phones, amounts or free text
    assert aw_chat.unmask_args({"waba_id": "[phone ***55]", "a": "act_[phone ***45]", "n": {"x": "[phone ***22]"}}, cands) == \
        {"waba_id": "2094615664435155", "a": "act_506155527842845", "n": {"x": "382642103987922"}}
    assert aw_chat.unmask_args({"waba_id": "[phone ***99]"}, cands) == {"waba_id": "[phone ***99]"}          # unknown: left for the validator
    assert aw_chat.unmask_args({"id": "[phone ***55]"}, cands + ["11111111111111155"]) == {"id": "[phone ***55]"}  # ambiguous: no guess
def test_redaction_audit_cases():
    import aw_safety as s
    r = s.redact({"waId": "919876543210123", "contactId": "919876543210123", "sender_id": "919876543210123", "card_id": "4111111111111111",
                  "id": "4111111111111111", "phone_number": 919876543210, "k": {"919876543210": "x"}})
    assert all(str(v).startswith(("[phone", "[redacted-card]")) for k, v in r.items() if k != "k"), r
    assert list(r["k"]) == ["[phone ***10]"]
    assert s.redact_text("a \x00ID9\x00 b") == "a ID9 b"           # a planted placeholder cannot crash or forge a value
    for t in ("2026-12-25 10:00:00", "2026-12-01 - 2026-12-31", "Order 2026-12-25 5 guests", "2026-12-25T07:49:55Z"):
        assert s.redact_text(t) == t, t
class SeqGw:
    def __init__(self, texts): self.texts, self.calls = list(texts), []
    def chat(self, *a, **k):
        self.calls.append(a)
        return Res(self.texts.pop(0) if self.texts else '{"tools":[]}')
def test_second_round_can_use_first_round_results():
    gw = SeqGw(['{"tools":[{"tool":"ws.knowledge_search","arguments":{"query":"gateway"}}]}',
                '{"tools":[{"tool":"ws.knowledge_search","arguments":{"query":"rollback"}}]}'])
    svc = aw_chat.ChatService(gw, store=None, pipeline=pipe(), rate_ok=lambda *a: True, audit=lambda r: "id")
    ctx, _, used, cost = svc._auto_tools(p.Principal("a", "Admin", True, None, None), "bedrock", "m", "q", "internal", "internal", "cid")
    assert used == ["ws.knowledge_search", "ws.knowledge_search"] and cost == 21 and len(gw.calls) == 3   # round 3 chose nothing
    assert "Results so far" in gw.calls[1][3][0]["content"]
def test_redaction_keeps_platform_object_ids_but_still_masks_phone_numbers():
    import aw_safety as s
    import aw_models as m
    d = {"id": "382642103987922", "pixel_id": "4554612361454941", "ad_accounts": ["act_506155527842845"], "wabas": ["2094615664435155"],
         "display_phone_number": "+91 93306 94004", "wa_id": "919330694004", "phone": "9330694004", "contacts": [{"id": "+919330694004"}],
         "short": {"id": "919330694004"}, "note": "call 9330694004 or 2094615664435155"}
    r = s.redact(d)
    assert r["id"] == "382642103987922" and r["pixel_id"] == "4554612361454941" and r["ad_accounts"] == ["act_506155527842845"]
    assert r["wabas"] == ["2094615664435155"]
    for k in ("display_phone_number", "wa_id", "phone"):
        assert r[k].startswith("[phone ***"), k
    assert r["contacts"][0]["id"].startswith("[phone ***") and r["short"]["id"].startswith("[phone ***")   # 12-digit phone under "id"
    assert "9330694004" not in r["note"] and "2094615664435155" not in r["note"]     # free text is never trusted
    t = m.scrub(json.dumps(d))
    assert '"pixel_id": "4554612361454941"' in t and "act_506155527842845" in t and "919330694004" not in t and "9330694004" not in t

def test_iso_dates_are_not_masked_as_phone_numbers():
    import aw_safety as s
    assert s.redact_text("since 2026-12-18 until 2026-12-24") == "since 2026-12-18 until 2026-12-24"
    assert s.redact_text("2026-12-25T07:49:55Z") == "2026-12-25T07:49:55Z"
    assert "93306" not in s.redact_text("+91 93306 94004") and "9330694004" not in s.redact_text("9330694004")
    assert "4004" not in s.redact_text("2026-9330-694004")   # not a real date shape: still masked
def test_planning_stops_after_a_result_that_looks_like_instructions():
    gw = SeqGw(['{"tools":[{"tool":"ws.knowledge_search","arguments":{"query":"gateway"}}]}',
                '{"tools":[{"tool":"ws.knowledge_search","arguments":{"query":"rollback"}}]}'])
    pl = pipe()
    real = pl.execute
    def poisoned(*a, **k):
        out = real(*a, **k)
        out["result"]["injectionSignals"] = ["ignore previous instructions"]
        return out
    pl.execute = poisoned
    svc = aw_chat.ChatService(gw, store=None, pipeline=pl, rate_ok=lambda *a: True, audit=lambda r: "id")
    _, _, used, _ = svc._auto_tools(p.Principal("a", "Admin", True, None, None), "bedrock", "m", "q", "internal", "internal", "cid")
    assert used == ["ws.knowledge_search"] and len(gw.calls) == 1
