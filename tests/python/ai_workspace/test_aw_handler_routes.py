"""The Lambda handler end to end on in-memory tables: routing, auth, approvals over HTTP, chat, history, workflows."""
import base64
import importlib.util
import json
import pathlib
import time
import pytest
import aw_exec as ex
import aw_policy as p
import aw_testkit as kit
R = frozenset
PATH = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/integrations/ai-workspace/handler.py"
class Tables:
    def __init__(self):
        self.t = {n: kit.FakeTable(k) for n, k in (("cfg", "id"), ("ai", "id"), ("audit", "id"), ("appr", "planHash"), ("rate", "id"))}
        self.names = {"SystemConfigTable": "cfg", "AIInteractionsTable": "ai", "AuditLogsTable": "audit",
                      "AgentApprovalsTable": "appr", "RateLimitTable": "rate"}
    def Table(self, name):  # noqa: N802
        return self.t[next(v for k, v in self.names.items() if name.endswith(k))]
    def config(self, key, value):
        self.t["cfg"].rows[key] = {"id": key, "value": json.dumps(value)}
@pytest.fixture
def env(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    spec = importlib.util.spec_from_file_location("aw_handler_routes_under_test", PATH)
    h = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(h)
    tables = Tables()
    monkeypatch.setattr(h, "_ddb", tables)
    real_pipeline = h._pipeline
    def audit(row):
        i = "a%d" % len(tables.t["audit"].rows)
        tables.t["audit"].rows[i] = {"id": i, "userId": row["actor"], "resourceType": "ai_tool", "resourceId": row["tool"],
                                     "timestamp": "2026-12-24T10:00:%02d" % len(tables.t["audit"].rows), "details": json.dumps(row)}
        return i
    monkeypatch.setattr(h, "_audit", audit)
    ran = []
    def pipeline():
        pipe = real_pipeline()
        pipe.tools["campaign.note_write"] = ex.Tool(
            p.ToolPolicy("campaign.note_write", p.WRITE, R({"Admin", "Operator"})),
            {"type": "object", "properties": {"note": {"type": "string"}, "campaignId": {"type": "string"}}, "additionalProperties": False},
            lambda principal, a: ran.append((principal.subject, a)) or {"saved": True})
        return pipe
    monkeypatch.setattr(h, "_pipeline", pipeline)
    who = {}
    def auth(e, r=None, **k):
        if "user" not in who:
            return h.cors_response(401, {"error": "unauthorized"}, "")
        e["_auth"] = dict(who["user"])
        return None
    monkeypatch.setattr(h.middleware, "require_auth", auth)
    tables.config("ai.approvers", ["boss"])
    tables.config("ai.models", {"allow": {"bedrock": ["mdl"], "gemini": ["gem"]}, "dataClasses": {"bedrock": ["internal"], "gemini": ["internal"]}})
    tables.config("ai.prices", {"mdl": {"inPerMTok": 3_000_000, "outPerMTok": 15_000_000}})
    tables.config("ai.budget", {"dailyMicro": 100_000_000})
    tables.config("ai.providersEnabled", {"bedrock": True, "gemini": True})
    calls = []
    monkeypatch.setattr(h.models, "bedrock_adapter", lambda f: (lambda model, system, msgs, mt: calls.append(msgs) or ("pong", 10, 5)))
    def call(user, method, path, body=None, qs=None, headers=None, auth_time="now", claims=None):
        who.clear()
        if user:
            who["user"] = user
        headers = dict(headers or {})
        if auth_time is not None and "Authorization" not in headers:
            c = dict(claims or {})
            c["auth_time"] = int(time.time()) if auth_time == "now" else auth_time
            seg = lambda o: base64.urlsafe_b64encode(json.dumps(o).encode()).rstrip(b"=").decode()  # noqa: E731
            headers["Authorization"] = "Bearer %s.%s.sig" % (seg({"alg": "none"}), seg(c))
        ev = {"requestContext": {"apiId": "zllr9lrg7j", "http": {"method": method, "path": "/prod" + path}}, "headers": headers, "queryStringParameters": qs}
        if body is not None:
            ev["body"] = json.dumps(body)
        r = h.lambda_handler(ev, None)
        return r["statusCode"], (json.loads(r["body"]) if r.get("body") else None), r.get("headers", {})
    return type("E", (), {"h": h, "tables": tables, "call": staticmethod(call), "ran": ran, "calls": calls})
OPER = {"username": "oli", "role": "Operator", "mfaEnrolled": True}
OPER2 = {"username": "omar", "role": "Operator", "mfaEnrolled": True}
BOSS = {"username": "boss", "role": "Admin", "mfaEnrolled": True}
VIEW = {"username": "vi", "role": "Viewer", "mfaEnrolled": True}
def test_unauthenticated_and_unknown_routes_fail_closed(env):
    assert env.call(None, "GET", "/ws-ai/tools")[0] == 401
    assert env.call(None, "POST", "/ws-ai/chat", {})[0] == 401
    assert env.call(OPER, "GET", "/ws-ai/nothing")[0] == 404
    assert env.call({"username": "x", "role": "Root"}, "GET", "/ws-ai/approvals")[0] == 401
    assert env.call({"username": "", "role": "Admin", "mfaEnrolled": True}, "GET", "/ws-ai/executions")[0] == 401
def test_every_response_is_uncacheable(env):
    for status, _, headers in (env.call(OPER, "GET", "/ws-ai/tools"), env.call(OPER, "GET", "/ws-ai/nothing"), env.call(OPER, "GET", "/ws-ai/approvals")):
        assert headers.get("Cache-Control") == "no-store"
def test_catalog_exposes_governance_fields_and_is_read_only_by_default(env):
    pristine = env.h.aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [])
    assert all(t.policy.read_only for t in pristine.values())
    _, body, _ = env.call(BOSS, "GET", "/ws-ai/tools")
    t = next(x for x in body["tools"] if x["name"] == "ws.audit_recent")
    for k in ("provider", "version", "inputSchema", "roles", "permission", "tenantScoped", "readOnly", "risk", "needsApproval",
              "timeoutSeconds", "ratePerMinute", "costClass", "idempotencyRequired", "audited", "sensitivity", "needsMfa"):
        assert k in t, k
    assert t["readOnly"] is True and t["audited"] is True
def test_write_over_http_needs_a_second_person_and_exact_arguments(env):
    args = {"note": "zz-note-marker", "campaignId": "c1"}
    hdr = {"Idempotency-Key": "idem-http-0001"}
    s, b, _ = env.call(OPER, "POST", "/ws-ai/tools/call", {"tool": "campaign.note_write", "arguments": args}, headers=hdr)
    assert s == 202 and b["status"] == "approval_pending" and env.ran == []
    aid = b["approval"]["id"]
    assert env.call(OPER, "POST", "/ws-ai/tools/call", {"tool": "campaign.note_write", "arguments": args, "approvalId": aid}, headers=hdr)[0] == 403
    assert env.call(OPER, "POST", "/ws-ai/approvals/decide", {"approvalId": aid, "decision": "approve"})[0] == 403        # not an admin
    assert env.call(VIEW, "POST", "/ws-ai/approvals/decide", {"approvalId": aid, "decision": "approve"})[0] == 403
    s, inbox, _ = env.call(OPER, "GET", "/ws-ai/approvals")
    assert [r["id"] for r in inbox["approvals"]] == [aid] and inbox["approvals"][0]["canDecide"] is False
    assert [r["id"] for r in env.call(OPER2, "GET", "/ws-ai/approvals")[1]["approvals"]] == []                               # other staff see nothing
    s, inbox, _ = env.call(BOSS, "GET", "/ws-ai/approvals")
    assert inbox["approvals"][0]["canDecide"] is True
    assert env.call({**BOSS, "mfaEnrolled": False}, "POST", "/ws-ai/approvals/decide", {"approvalId": aid, "decision": "approve"})[0] == 403
    assert env.call(BOSS, "POST", "/ws-ai/approvals/decide", {"approvalId": aid, "decision": "approve"})[0] == 200
    assert env.call(BOSS, "POST", "/ws-ai/approvals/decide", {"approvalId": aid, "decision": "approve"})[0] == 409          # already decided
    tampered = {"tool": "campaign.note_write", "arguments": {**args, "note": "other"}, "approvalId": aid}
    assert env.call(OPER, "POST", "/ws-ai/tools/call", tampered, headers=hdr)[0] == 403 and env.ran == []
    assert env.call(OPER2, "POST", "/ws-ai/tools/call", {"tool": "campaign.note_write", "arguments": args, "approvalId": aid}, headers=hdr)[0] == 403
    s, b, _ = env.call(OPER, "POST", "/ws-ai/tools/call", {"tool": "campaign.note_write", "arguments": args, "approvalId": aid}, headers=hdr)
    assert s == 200 and env.ran == [("oli", args)]
    assert env.call(OPER, "POST", "/ws-ai/tools/call", {"tool": "campaign.note_write", "arguments": args, "approvalId": aid}, headers=hdr)[0] == 403
    assert len(env.ran) == 1
    rows = [json.loads(r["details"]) for r in env.tables.t["audit"].rows.values()]
    assert any(r.get("action") == "ai_workspace.approval" and r["actor"] == "boss" for r in rows)
    assert "zz-note-marker" not in json.dumps(rows)                                                                                        # arguments are only hashed
def test_viewer_cannot_mutate_and_requester_admin_cannot_self_approve(env):
    hdr = {"Idempotency-Key": "idem-http-0002"}
    body = {"tool": "campaign.note_write", "arguments": {"note": "x"}}
    assert env.call(VIEW, "POST", "/ws-ai/tools/call", body, headers=hdr)[0] == 403 and env.ran == []
    s, b, _ = env.call(BOSS, "POST", "/ws-ai/tools/call", body, headers=hdr)
    assert s == 202
    assert env.call(BOSS, "POST", "/ws-ai/approvals/decide", {"approvalId": b["approval"]["id"], "decision": "approve"})[0] == 403
def test_write_without_idempotency_key_is_rejected(env):
    assert env.call(OPER, "POST", "/ws-ai/tools/call", {"tool": "campaign.note_write", "arguments": {}})[0] == 400
def test_chat_history_search_and_executions_over_http(env):
    s, b, _ = env.call(OPER, "POST", "/ws-ai/chat", {"provider": "bedrock", "model": "mdl", "message": "ping", "requestId": "req-http-0001", "async": False})
    assert s == 200 and b["reply"] == "pong" and b["streaming"] is False
    s, lst, _ = env.call(OPER, "GET", "/ws-ai/conversations", qs={"q": "ping"})
    assert [c["id"] for c in lst["conversations"]] == [b["conversationId"]]
    assert env.call(OPER2, "GET", "/ws-ai/conversations", qs={"q": "ping"})[1]["conversations"] == []
    assert env.call(OPER2, "GET", "/ws-ai/conversation", qs={"id": b["conversationId"]})[0] == 404
    assert env.call(OPER, "GET", "/ws-ai/conversation", qs={"id": b["conversationId"]})[1]["messages"][1]["content"] == "pong"
    assert env.call(OPER, "GET", "/ws-ai/chat/status", qs={"requestId": "req-http-0001"})[1]["status"] == "completed"
    assert env.call(OPER, "POST", "/ws-ai/chat/cancel", {"requestId": "req-http-0001"})[0] == 409
    s, ex_, _ = env.call(OPER, "GET", "/ws-ai/executions")
    assert [r["outcome"] for r in ex_["executions"]] == ["ok"] and ex_["executions"][0]["tool"] == "chat" and ex_["executions"][0]["costMicroUsd"] == 105
    assert env.call(OPER2, "GET", "/ws-ai/executions")[1]["executions"] == []
def test_chat_denied_for_viewer_and_for_models_not_on_the_allow_list(env):
    base = {"provider": "bedrock", "model": "mdl", "message": "ping", "requestId": "req-http-0002"}
    assert env.call(VIEW, "POST", "/ws-ai/chat", base)[0] == 403
    assert env.call(OPER, "POST", "/ws-ai/chat", {**base, "model": "not-listed"})[0] == 403
    assert env.call(OPER, "POST", "/ws-ai/chat", {**base, "provider": "gemini", "model": "gem", "requestId": "req-http-0003"})[1]["error"] == "provider_unverified"
    assert env.calls == []
    assert env.call(OPER, "POST", "/ws-ai/chat", "not-an-object")[0] in (400, 403)
def test_missing_allow_list_or_budget_config_refuses_every_chat(env):
    env.tables.t["cfg"].rows.pop("ai.models")
    assert env.call(OPER, "POST", "/ws-ai/chat", {"provider": "bedrock", "model": "mdl", "message": "x", "requestId": "req-http-0004"})[1]["error"] == "model_not_allowed"
    env.tables.config("ai.models", {"allow": {"bedrock": ["mdl"]}, "dataClasses": {"bedrock": ["internal"]}})
    env.tables.t["cfg"].rows.pop("ai.budget")
    assert env.call(OPER, "POST", "/ws-ai/chat", {"provider": "bedrock", "model": "mdl", "message": "x", "requestId": "req-http-0005"})[1]["error"] == "budget_exhausted"
    assert env.calls == []
def test_model_catalog_reads_the_allow_list_from_config_and_hides_unverified_google(env):
    s, b, _ = env.call(OPER, "GET", "/ws-ai/models")
    rows = {r["id"]: r for r in b["providers"]}
    assert rows["bedrock"]["selectable"] and rows["bedrock"]["models"] == ["mdl"]
    assert rows["gemini"]["enabled"] and not rows["gemini"]["selectable"] and rows["gemini"]["models"] == []
    assert rows["openai"]["models"] == [] and all(r["status"] != "connected" for r in rows.values())
    assert env.call(VIEW, "GET", "/ws-ai/models")[0] == 403
    env.tables.config("ai.providerProbes", {"gemini": {"ok": True, "at": __import__("time").time()}})
    env.tables.config("ai.providerSecrets", {"gemini": "wecare/ai/gemini"})   # the Developer API is key-based, so a probe alone is not enough
    env.h._secret_exists = lambda name: name == "wecare/ai/gemini"
    rows = {r["id"]: r for r in env.call(OPER, "GET", "/ws-ai/models")[1]["providers"]}
    assert rows["gemini"]["selectable"] and rows["gemini"]["status"] == "connected"
# ---- scheduled / event-driven entry point -----------------------------------------------------------------
def wf(env, **ev):
    return env.h.lambda_handler({"source": "wecare.ai-workspace.workflow", **ev}, None)
def test_workflow_runs_a_configured_read_tool_through_the_same_pipeline_as_a_service_identity(env):
    env.tables.config("ai.workflows", {"nightly-usage": {"enabled": True, "tool": "ws.ai_usage_summary", "arguments": {"limit": 5}, "asRole": "Viewer"}})
    out = wf(env, workflow="nightly-usage")
    assert out["ok"] and out["status"] == "completed"
    row = [json.loads(r["details"]) for r in env.tables.t["audit"].rows.values()][-1]
    assert row["mode"] == "workflow" and row["actor"] == "svc:nightly-usage" and row["tool"] == "ws.ai_usage_summary"
def test_workflow_refuses_unknown_disabled_and_forbidden_work(env):
    env.tables.config("ai.workflows", {"off": {"enabled": False, "tool": "ws.ai_usage_summary"},
                                       "admin-only": {"enabled": True, "tool": "ws.audit_recent", "asRole": "Admin"},
                                       "writer": {"enabled": True, "tool": "campaign.note_write", "arguments": {"note": "x"}, "asRole": "Operator"},
                                       "bad": {"enabled": True, "tool": 5}})
    for name in ("off", "missing", "bad", None, 7):
        assert wf(env, workflow=name) == {"ok": False, "error": "unknown_or_disabled_workflow"}
    assert wf(env, workflow="admin-only") == {"ok": False, "error": "forbidden"}               # asRole can only be Viewer/Operator, never Admin
    assert wf(env, workflow="writer") == {"ok": False, "error": "mfa_required"}                 # a service identity has no MFA: writes cannot be scheduled
    assert env.ran == []
def test_http_shaped_or_wrong_source_events_never_take_the_workflow_path(env):
    env.tables.config("ai.workflows", {"w": {"enabled": True, "tool": "ws.ai_usage_summary"}})
    assert env.h.run_workflow({"source": "aws.events", "workflow": "w"}) is None
    assert env.h.run_workflow({"source": "wecare.ai-workspace.workflow", "workflow": "w", "requestContext": {"http": {}}}) is None
    assert env.h.run_workflow({"source": "wecare.ai-workspace.workflow", "workflow": "w", "headers": {}}) is None
    s, b, _ = env.call(None, "POST", "/ws-ai/tools/call", {"tool": "ws.ai_usage_summary"})
    assert s == 401
def test_workflow_bad_idempotency_key_is_ignored_and_never_crashes(env):
    env.tables.config("ai.workflows", {"w": {"enabled": True, "tool": "ws.ai_usage_summary"}})
    assert wf(env, workflow="w", idempotencyKey=5)["ok"] is True



# ---- regressions from the 23 Dec security review -------------------------------------------------------------
def test_forged_auth_on_direct_invoke_is_refused(env):
    ev = {"_auth": {"username": "x", "role": "Admin", "mfaEnrolled": True},
          "requestContext": {"http": {"method": "GET", "path": "/prod/ws-ai/approvals"}}, "headers": {}}
    assert env.h.lambda_handler(ev, None)["statusCode"] == 401


def test_forged_auth_is_discarded_even_with_api_context(env, monkeypatch):
    # require_auth skips some events (exempt paths) without setting _auth; a forged one must not survive that
    monkeypatch.setattr(env.h.middleware, "require_auth", lambda e, r=None, **k: None)
    ev = {"_auth": dict(BOSS), "requestContext": {"apiId": "zllr9lrg7j", "http": {"method": "GET", "path": "/prod/ws-ai/approvals"}},
          "headers": {}}
    assert env.h.lambda_handler(ev, None)["statusCode"] == 401


def test_read_routes_are_rate_limited(env, monkeypatch):
    monkeypatch.setattr(env.h, "READ_PER_MINUTE", 2)
    codes = [env.call(OPER, "GET", "/ws-ai/executions")[0] for _ in range(4)]
    assert codes[:2] == [200, 200] and codes[2:] == [429, 429]


def test_chat_config_read_failure_fails_closed(env, monkeypatch):
    orig = env.tables.Table

    class Broken:
        def get_item(self, **k):
            raise RuntimeError("ddb down")

    def table(name):
        return Broken() if name.endswith("SystemConfigTable") else orig(name)

    monkeypatch.setattr(env.tables, "Table", table)
    status, body, _ = env.call(OPER, "POST", "/ws-ai/chat", {"provider": "bedrock", "model": "mdl",
                                                             "messages": [{"role": "user", "content": "hi"}]})
    assert status == 503 and not env.calls


def test_operator_mfa_is_resolved_when_not_in_token(env, monkeypatch):
    seen = []
    monkeypatch.setattr(env.h.middleware, "_has_enrolled_mfa", lambda u: seen.append(u) or True)
    p = env.h._principal({"_auth": {"username": "oli", "role": "Operator"}})
    assert p.mfa is True and seen == ["oli"]


def test_provider_secret_must_belong_to_that_provider(env):
    env.tables.config("ai.providerSecrets", {"openai": "wecare/ai/anthropic"})
    import pytest as _pt
    with _pt.raises(LookupError):
        env.h._api_key("openai")()



def test_read_limit_covers_path_variants_and_is_per_user(env, monkeypatch):
    monkeypatch.setattr(env.h, "READ_PER_MINUTE", 1)
    assert env.call(OPER, "GET", "/ws-ai/executions")[0] == 200
    assert env.call(OPER, "GET", "/ws-ai/executions/")[0] == 429
    assert env.call(OPER2, "GET", "/ws-ai/executions")[0] == 200


def test_missing_chat_config_keeps_safe_defaults(env):
    env.tables.t["cfg"].rows.pop("ai.chat", None)
    status, _, _ = env.call(OPER, "GET", "/ws-ai/conversations")
    assert status == 200


def test_store_failure_returns_a_readable_reason_and_logs_it(env, capsys):
    def boom(**kw):
        raise RuntimeError("down")
    env.tables.t["audit"].scan = boom
    env.tables.t["audit"].query = boom
    status, body, _ = env.call(OPER, "GET", "/ws-ai/executions")
    assert status == 503 and body["error"] == "store_unavailable"
    assert "Workspace storage could not be read or written" in body["message"] and "down" not in body["message"].lower()
    logged = capsys.readouterr().out
    assert '"event": "ai_workspace_store_unavailable"' in logged and '"/ws-ai/executions"' in logged
class _Sm:
    def __init__(self, secret):
        self.secret = secret
    def get_secret_value(self, SecretId):  # noqa: N803
        return {"SecretString": self.secret}
@pytest.mark.parametrize("provider,secret,expected", [
    ("openai", "sk-plain-key\n", "sk-plain-key"),
    ("openai", json.dumps({"OPENAI_API_KEY": " sk-json-key "}), "sk-json-key"),
    ("anthropic", json.dumps({"api_key": "ak-json-key"}), "ak-json-key"),
    ("anthropic", json.dumps({"ANTHROPIC_API_KEY": "ak-json-key2"}), "ak-json-key2"),
])
def test_provider_secret_accepts_plain_text_and_the_json_shape_the_hub_uses(env, monkeypatch, provider, secret, expected):
    env.tables.config("ai.providerSecrets", {provider: "wecare/ai/" + provider})
    monkeypatch.setattr(env.h, "_sm", _Sm(secret))
    assert env.h._api_key(provider)() == expected
@pytest.mark.parametrize("secret", ['{"other": "x"}', '{"api_key": ""}', '{"api_key": 5}', '["a"]', "{broken"])
def test_provider_secret_json_without_the_expected_field_is_refused_without_leaking_it(env, monkeypatch, secret):
    env.tables.config("ai.providerSecrets", {"anthropic": "wecare/ai/anthropic"})
    monkeypatch.setattr(env.h, "_sm", _Sm(secret))
    with pytest.raises(LookupError) as e:
        env.h._api_key("anthropic")()
    assert "broken" not in str(e.value) and "other" not in str(e.value)
def test_chat_service_passes_the_monthly_cap_to_the_ledger(env):
    env.tables.config("ai.budget", {"dailyMicro": 10_000_000, "perUserDailyMicro": 3_000_000, "monthlyMicro": 100_000_000})
    svc = env.h._chat_service(env.h._pipeline())
    assert (svc.gw.ledger.per_user, svc.gw.ledger.monthly) == (3_000_000, 100_000_000)
    env.tables.config("ai.budget", {"dailyMicro": 10_000_000, "monthlyMicro": -5})
    assert env.h._chat_service(env.h._pipeline()).gw.ledger.monthly is None
