"""v5: live probes, test-connection route, real credential registry in _verified(), scheduled refresh, budget view, DynamoDB
error diagnostics, Gemini thinking-token accounting."""
import json
import time
import pytest
from botocore.exceptions import ClientError
import aw_models as models
import aw_probes as pr
import aw_store as store
import aw_testkit as kit
from test_aw_handler_routes import BOSS, OPER, VIEW, env  # noqa: F401 - fixture reuse
# ---- aw_probes --------------------------------------------------------------------------------------------------
def test_probe_success_records_real_timestamp_latency_tokens_and_model():
    clock = iter([10.0, 10.25])
    r = pr.run_probe("bedrock", "m1", lambda m, s, msgs, mt: ("OK", 12, 3), now=lambda: 1_700_000_000.9, mono=lambda: next(clock))
    assert r == {"ok": True, "at": 1_700_000_000, "model": "m1", "latencyMs": 250, "inputTokens": 12, "outputTokens": 3,
                 "detail": "inference ok (12 in, 3 out tokens)"}
def test_probe_uses_a_fixed_tiny_prompt_and_bounded_output():
    seen = {}
    pr.run_probe("openai", "m", lambda m, s, msgs, mt: seen.update(msgs=msgs, mt=mt, s=s) or ("OK", 1, 1))
    assert seen == {"msgs": pr.PROBE_PROMPT, "mt": pr.PROBE_MAX_TOKENS, "s": None} and pr.PROBE_MAX_TOKENS <= 256
def test_probe_failure_is_recorded_as_failure_with_sanitised_detail():
    def boom(*a):
        raise models.GatewayError("provider_auth", "provider rejected the platform credential or role", 502)
    r = pr.run_probe("vertex", "g", boom, reason=lambda: {"stage": "sts_exchange", "http": 400, "code": "invalid_grant"})
    assert r["ok"] is False and r["detail"] == "provider_auth (HTTP 502); stage=sts_exchange; upstream HTTP 400; invalid_grant"
def test_empty_reply_is_not_a_success():
    assert pr.run_probe("openai", "m", lambda *a: ("  ", 5, 0))["ok"] is False
def test_unexpected_exception_text_never_reaches_the_record():
    def boom(*a):
        raise RuntimeError("sk-live-SECRET arn:aws:iam::775261844268:role/x")
    r = pr.run_probe("openai", "m", boom)
    assert r["detail"] == "unexpected RuntimeError" and "SECRET" not in json.dumps(r)
def test_record_merges_per_provider_and_never_clobbers_others():
    t = kit.FakeTable("id")
    pr.record(t, "bedrock", {"ok": True, "at": 1})
    pr.record(t, "openai", {"ok": False, "at": 2})
    assert json.loads(t.rows["ai.providerProbes"]["value"]) == {"bedrock": {"ok": True, "at": 1}, "openai": {"ok": False, "at": 2}}
def test_record_refuses_to_overwrite_a_corrupt_row():
    t = kit.FakeTable("id")
    t.rows["ai.providerProbes"] = {"id": "ai.providerProbes", "value": "not json"}
    with pytest.raises(RuntimeError):
        pr.record(t, "bedrock", {"ok": True, "at": 1})
def test_model_must_be_allow_listed():
    cfg = models.Config({"bedrock": ["a", "b"]}, {}, {}, 1, {})
    assert pr.pick_model(cfg, "bedrock") == "a" and pr.pick_model(cfg, "bedrock", "b") == "b"
    with pytest.raises(pr.ProbeError):
        pr.pick_model(cfg, "bedrock", "expensive-model")
    with pytest.raises(pr.ProbeError):
        pr.pick_model(cfg, "openai")
def test_schedule_rules():
    now = 1_000_000
    assert pr.due("x", {}, now)
    assert not pr.due("x", {"x": {"ok": True, "at": now - 3600}}, now)
    assert pr.due("x", {"x": {"ok": True, "at": now - pr.SCHEDULED_REFRESH_AFTER}}, now)
    assert pr.due("x", {"x": {"ok": False, "at": now - pr.SCHEDULED_RETRY_AFTER}}, now)
    assert pr.SCHEDULED_REFRESH_AFTER < 24 * 3600                      # refreshed before the 24 h freshness window closes
    assert pr.scheduled_providers({}) == [] and pr.scheduled_providers({"scheduled": ["bedrock", "evil"]}) == ["bedrock"]
# ---- Gemini accounting ------------------------------------------------------------------------------------------
def test_gemini_thinking_tokens_are_billed_as_output():
    resp = {"candidates": [{"content": {"parts": [{"text": "OK"}]}, "finishReason": "STOP"}],
            "usageMetadata": {"promptTokenCount": 7, "candidatesTokenCount": 1, "thoughtsTokenCount": 40}}
    call = models.vertex_adapter(lambda: "tok", "wecaredigitalbw", "global", post=lambda u, h, b: resp)
    assert call("gemini-3.8-flash", None, [{"role": "user", "content": "hi"}], 64) == ("OK", 7, 41)
# ---- DynamoDB diagnostics ---------------------------------------------------------------------------------------
def test_dynamodb_errors_are_logged_with_code_and_operation_only():
    logs = []
    e = ClientError({"Error": {"Code": "AccessDeniedException", "Message": "User: arn:aws:sts::775261844268:assumed-role/r/s is not authorized"}}, "Scan")
    err = store.unavailable(e, "Scan", "stack-wecare-digital-AuditLogsTable", log=logs.append)
    assert str(err) == "AccessDeniedException"
    assert json.loads(logs[0]) == {"event": "ai_workspace_dynamodb_error", "op": "Scan", "table": "AuditLogsTable", "index": "", "code": "AccessDeniedException"}
    assert "775261844268" not in logs[0]
    assert store.error_code(ValueError("x")) == "ValueError"
    assert store.error_code(ClientError({"Error": {"Code": "Bad Code; drop"}}, "Q")) == "ClientError"
# ---- handler wiring ---------------------------------------------------------------------------------------------
def _now_probe(ok=True, at=None):
    return {"ok": ok, "at": int(time.time()) if at is None else at, "detail": "x"}
def test_verified_uses_the_real_credential_registry_and_secret_metadata(env, monkeypatch):  # noqa: F811
    h = env.h
    env.tables.config("ai.providerProbes", {"openai": _now_probe(), "bedrock": _now_probe(), "anthropic": _now_probe()})
    env.tables.config("ai.providerSecrets", {"openai": "wecare/ai/openai"})          # anthropic has no registered credential
    checked = []
    monkeypatch.setattr(h, "_secret_exists", lambda sid: checked.append(sid) or True)
    v = h._verified()
    assert v["openai"] is True and v["bedrock"] is True and v["anthropic"] is False and checked == ["wecare/ai/openai"]
    monkeypatch.setattr(h, "_secret_exists", lambda sid: False)                      # secret deleted: no longer verified
    assert h._verified()["openai"] is False
    env.tables.config("ai.providerProbes", {"bedrock": _now_probe(at=int(time.time()) - 25 * 3600)})
    assert h._verified()["bedrock"] is False                                          # 24 h freshness preserved
def test_google_token_is_no_longer_a_stub(env):  # noqa: F811
    with pytest.raises(LookupError) as e:
        env.h._google_token()                                                       # no ai.google row: off, no network
    assert "not_configured" in str(e.value) and "not configured" not in str(e.value).replace("not_configured", "")
def test_test_connection_requires_admin_mfa_and_records_a_real_probe(env):  # noqa: F811
    assert env.call(None, "POST", "/ws-ai/providers/test", {"provider": "bedrock"})[0] == 401
    assert env.call(VIEW, "POST", "/ws-ai/providers/test", {"provider": "bedrock"})[0] == 403
    assert env.call(OPER, "POST", "/ws-ai/providers/test", {"provider": "bedrock"})[0] == 403
    assert env.call({**BOSS, "mfaEnrolled": False}, "POST", "/ws-ai/providers/test", {"provider": "bedrock"})[0] == 403
    assert env.call(BOSS, "POST", "/ws-ai/providers/test", {"provider": "bedrock"}, auth_time=int(time.time()) - 7200)[0] == 401
    assert env.call(BOSS, "POST", "/ws-ai/providers/test", {"provider": "bedrock", "model": "not-allowed"})[0] == 403
    assert env.calls == []                                                         # nothing above reached the provider
    s, b, _ = env.call(BOSS, "POST", "/ws-ai/providers/test", {"provider": "bedrock"})
    assert s == 200 and b["probe"]["ok"] is True and b["probe"]["model"] == "mdl" and len(env.calls) == 1
    stored = json.loads(env.tables.t["cfg"].rows["ai.providerProbes"]["value"])["bedrock"]
    assert stored["ok"] is True and abs(stored["at"] - time.time()) < 5
    s, b, _ = env.call(BOSS, "POST", "/ws-ai/providers/test", {"provider": "bedrock"})
    assert s == 429 and len(env.calls) == 1                                        # one paid call per provider per minute
    actions = [json.loads(r["details"]).get("outcome") for r in env.tables.t["audit"].rows.values()
               if json.loads(r["details"]).get("action") == "ai_workspace.provider_test"]
    assert actions == ["pending", "ok"]
def test_failed_test_connection_is_stored_as_failure_and_provider_stays_unverified(env, monkeypatch):  # noqa: F811
    env.tables.config("ai.google", {"project": "someone-else", "location": "global"})
    s, b, _ = env.call(BOSS, "POST", "/ws-ai/providers/test", {"provider": "gemini"})
    assert s == 200 and b["probe"]["ok"] is False and "config_invalid" in b["probe"]["detail"]
    assert env.h._verified()["gemini"] is False
def test_scheduled_refresh_is_opt_in_and_never_http_reachable(env):  # noqa: F811
    h = env.h
    assert h.run_probes({"source": h.PROBE_SOURCE}) == {"ok": True, "providers": {}} and env.calls == []
    env.tables.config("ai.probes", {"scheduled": ["bedrock"]})
    assert h.run_probes({"source": h.PROBE_SOURCE})["providers"] == {"bedrock": "ok"}
    assert h.run_probes({"source": h.PROBE_SOURCE})["providers"] == {"bedrock": "fresh"} and len(env.calls) == 1
    assert h.run_probes({"source": h.PROBE_SOURCE, "requestContext": {}}) is None
    assert h.run_probes({"source": h.PROBE_SOURCE, "headers": {}}) is None
def test_new_catalog_tools_execute(env):  # noqa: F811
    env.tables.config("ai.providerProbes", {"bedrock": {**_now_probe(), "model": "mdl", "latencyMs": 9}})
    s, b, _ = env.call(BOSS, "POST", "/ws-ai/tools/call", {"tool": "ws.provider_probes", "arguments": {}})
    assert s == 200 and "bedrock" in json.dumps(b["result"])
    s, b, _ = env.call(VIEW, "POST", "/ws-ai/tools/call", {"tool": "ws.integrations_catalog", "arguments": {}})
    blob = json.dumps(b["result"]).lower()
    assert s == 200 and "google-ads" in blob and "cloudflare" not in blob and "workspace mcp" not in blob
    s, b, _ = env.call(BOSS, "POST", "/ws-ai/tools/call", {"tool": "ws.ai_budget_status", "arguments": {}})
    assert s == 200 and "monthlyLimit" in json.dumps(b["result"])
    s, b, _ = env.call(OPER, "POST", "/ws-ai/tools/call", {"tool": "ws.ai_budget_status", "arguments": {}})
    assert s == 200 and "monthlyLimit" not in json.dumps(b["result"])               # global totals are admin-only
    assert env.call(VIEW, "POST", "/ws-ai/tools/call", {"tool": "ws.ai_budget_status", "arguments": {}})[0] == 403
