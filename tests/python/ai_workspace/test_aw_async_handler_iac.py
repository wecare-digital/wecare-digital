"""Async chat over the Lambda handler (self-invoke, owner-only status, no HTTP path into the worker) and its IaC grants."""
import importlib.util
import json
import re
import sys
from pathlib import Path
import pytest
from test_aw_handler_routes import BOSS, OPER, OPER2, VIEW, env  # noqa: F401  (fixture re-exported for this module)

ROOT = Path(__file__).resolve().parents[3]
BODY = {"provider": "bedrock", "model": "mdl", "message": "ping", "requestId": "req-async-http1"}


class Ctx:
    invoked_function_arn = "arn:aws:lambda:us-east-1:123456789012:function:wecare-ai-workspace:live"


@pytest.fixture
def aenv(env, monkeypatch):  # noqa: F811
    sent = []

    class FakeLambda:
        def invoke(self, **kw):
            sent.append(kw)
    monkeypatch.setattr(env.h, "_lambda", FakeLambda())
    monkeypatch.setenv("AWS_LAMBDA_FUNCTION_NAME", "wecare-ai-workspace")
    monkeypatch.setattr(env.h.models, "bedrock_stream_adapter",
                        lambda f: (lambda model, system, msgs, mt, on_delta: [on_delta(x) for x in ("po", "ng")] and (10, 5)))

    def run_worker():
        payload = json.loads(sent[-1]["Payload"])
        return env.h.lambda_handler(payload, Ctx())
    env.sent, env.run_worker = sent, run_worker
    return env


def test_post_chat_returns_202_and_invokes_this_function_asynchronously(aenv):
    s, b, _ = aenv.call(OPER, "POST", "/ws-ai/chat", BODY)
    assert s == 202 and b["status"] == "queued" and b["streaming"] is True and aenv.calls == []
    assert len(aenv.sent) == 1 and aenv.sent[0]["InvocationType"] == "Event"
    payload = json.loads(aenv.sent[0]["Payload"])
    assert payload["source"] == aenv.h.CHAT_TURN_SOURCE and payload["turnKey"].startswith("aiws#req#") and set(payload) == {"source", "turnKey"}
    assert "ping" not in aenv.sent[0]["Payload"].decode()          # the prompt never travels in the invoke payload


def test_the_worker_event_completes_the_turn_and_only_the_owner_reads_it(aenv):
    aenv.call(OPER, "POST", "/ws-ai/chat", BODY)
    aenv.h.lambda_handler({"source": "x"}, Ctx())                   # an unrelated event is not a chat turn
    assert aenv.run_worker() == {"ok": True, "status": "completed", "costMicroUsd": 105}
    s, st, _ = aenv.call(OPER, "GET", "/ws-ai/chat/status", qs={"requestId": BODY["requestId"], "offset": "0"})
    assert s == 200 and st["status"] == "completed" and st["text"] == "pong" and st["delta"] == "pong" and st["offset"] == 4
    s, st2, _ = aenv.call(OPER, "GET", "/ws-ai/chat/status", qs={"requestId": BODY["requestId"], "offset": "4"})
    assert st2["delta"] == "" and st2["done"] is True
    assert aenv.call(OPER2, "GET", "/ws-ai/chat/status", qs={"requestId": BODY["requestId"]})[0] == 404
    assert aenv.call(None, "GET", "/ws-ai/chat/status", qs={"requestId": BODY["requestId"]})[0] == 401
    assert aenv.call(VIEW, "GET", "/ws-ai/chat/status", qs={"requestId": BODY["requestId"]})[0] == 403
    assert aenv.call(OPER2, "POST", "/ws-ai/chat/cancel", {"requestId": BODY["requestId"]})[0] == 404


def test_a_retried_post_is_one_turn(aenv):
    first = aenv.call(OPER, "POST", "/ws-ai/chat", BODY)[1]
    again = aenv.call(OPER, "POST", "/ws-ai/chat", BODY)
    assert again[0] == 202 and again[1]["replayed"] is True and len(aenv.sent) == 1 and first["requestId"] == again[1]["requestId"]


def test_a_http_shaped_event_can_never_reach_the_worker(aenv):
    aenv.call(OPER, "POST", "/ws-ai/chat", BODY)
    key = json.loads(aenv.sent[0]["Payload"])["turnKey"]
    forged = {"source": aenv.h.CHAT_TURN_SOURCE, "turnKey": key, "headers": {}, "requestContext": {"http": {"method": "POST", "path": "/ws-ai/nothing"}}}
    r = aenv.h.lambda_handler(forged, Ctx())
    assert r["statusCode"] in (401, 404)                             # an ordinary HTTP request to an unknown route, not a worker run
    assert aenv.call(OPER, "GET", "/ws-ai/chat/status", qs={"requestId": BODY["requestId"]})[1]["status"] == "queued"


def test_dispatch_failure_over_http_is_a_503_and_not_a_stuck_turn(aenv, monkeypatch):
    class Boom:
        def invoke(self, **kw):
            raise RuntimeError("AccessDenied")
    monkeypatch.setattr(aenv.h, "_lambda", Boom())
    s, b, _ = aenv.call(OPER, "POST", "/ws-ai/chat", BODY)
    assert s == 503 and b["error"] == "dispatch_failed"
    assert aenv.call(OPER, "GET", "/ws-ai/chat/status", qs={"requestId": BODY["requestId"]})[1]["status"] == "failed"


def test_executions_use_the_audit_index_when_present_and_scan_otherwise(aenv):
    aenv.call(OPER, "POST", "/ws-ai/chat", {**BODY, "async": False})
    audit = aenv.tables.t["audit"]
    assert [r["outcome"] for r in aenv.call(OPER, "GET", "/ws-ai/executions")[1]["executions"]] == ["ok"]      # scan fallback
    audit.indexes = {aenv.h.store.INDEX_AUDIT_USER: ("userId", "timestamp")}
    assert [r["outcome"] for r in aenv.call(OPER, "GET", "/ws-ai/executions")[1]["executions"]] == ["ok"] and audit.queries == 1
    assert aenv.call(OPER2, "GET", "/ws-ai/executions")[1]["executions"] == []


# ---- IaC ---------------------------------------------------------------------------------------------------------
def _yml():
    return (ROOT / "infra" / "ai-workspace.yml").read_text()


def _stmt(sid):
    text = _yml().split("      Policies:")[1]
    start = text.index("- Sid: " + sid)
    nxt = text.find("              - Sid:", start + 10)
    return text[start: nxt if nxt != -1 else len(text)]


def test_lambda_invoke_is_scoped_to_this_function_only_and_there_is_no_function_url():
    block = _stmt("StartOwnChatWorker")
    assert "Action: lambda:InvokeFunction" in block and block.count("Action:") == 1
    arns = re.findall(r"function:([\w*:-]+)'", block)
    assert arns == ["wecare-ai-workspace", "wecare-ai-workspace:*"]
    assert _yml().split("      Policies:")[1].count("Action: lambda:") == 1 and "FunctionUrl" not in _yml() and "lambda:InvokeFunctionUrl" not in _yml()
    assert "FunctionUrl" not in (ROOT / "scripts" / "provision_ai_workspace.py").read_text()


def test_streaming_bedrock_and_index_queries_are_narrow():
    assert "bedrock:InvokeModelWithResponseStream" in _stmt("BedrockConverse") and "Action: bedrock:*" not in _stmt("BedrockConverse")
    queries = [m for m in re.finditer(r"Action: dynamodb:Query\n\s+Resource: (.+)", _yml())]
    assert len(queries) == 3
    assert all("/index/" in q.group(1) and "*" not in q.group(1) for q in queries)
    assert sorted(re.search(r"index/([\w-]+)'", q.group(1)).group(1) for q in queries) == sorted(
        ["userId-updatedAt-index", "userId-timestamp-index", "kind-createdAt-index"])


def test_index_names_in_code_match_the_role_template_and_the_runbook():
    sys.path.insert(0, str(ROOT / "amplify/functions/integrations/ai-workspace"))
    import aw_store
    runbook = (ROOT / "docs/platform-hub/AI-WORKSPACE-DEPLOY.md").read_text()
    for name in (aw_store.INDEX_CONVERSATIONS, aw_store.INDEX_AUDIT_USER, aw_store.INDEX_APPROVALS):
        assert name in _yml() and name in runbook
    assert runbook.count("aws dynamodb update-table") >= 3


def test_provisioner_gives_the_function_the_long_timeout_and_no_async_retries():
    spec = importlib.util.spec_from_file_location("provision_ai_workspace_async", ROOT / "scripts" / "provision_ai_workspace.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["provision_ai_workspace_async"] = mod
    spec.loader.exec_module(mod)
    assert mod.TIMEOUT == 300 and mod.ROUTE_THROTTLES["GET /ws-ai/chat/status"][0] >= 5.0
    calls = []

    class Lam:
        def get_function_configuration(self, **kw):
            return {"Timeout": 29}

        def update_function_configuration(self, **kw):
            calls.append(("update", kw))

        def get_waiter(self, n):
            return type("W", (), {"wait": staticmethod(lambda **kw: None)})

        def put_function_event_invoke_config(self, **kw):
            calls.append(("event", kw))
    plan = type("P", (), {"apply": True, "add": lambda self, *a: None})()
    mod.ensure_async_settings(Lam(), plan)
    assert calls == [("update", {"FunctionName": mod.FUNCTION_NAME, "Timeout": 300}),
                     ("event", {"FunctionName": mod.FUNCTION_NAME, "MaximumRetryAttempts": 0, "MaximumEventAgeInSeconds": 300}),
                     ("event", {"FunctionName": mod.FUNCTION_NAME, "Qualifier": mod.ALIAS_NAME, "MaximumRetryAttempts": 0,
                                "MaximumEventAgeInSeconds": 300})]
    calls.clear()
    plan.apply = False
    mod.ensure_async_settings(Lam(), plan)
    assert calls == []
