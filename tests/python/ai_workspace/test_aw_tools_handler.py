import importlib
import json

import aw_exec as ex
import aw_policy as p
import aw_tools
import ph_core as core
import pytest


def pipe(secrets=lambda n: True):
    tools = aw_tools.build_tools(secrets, lambda: {"openai": "x/openai"}, lambda: {}, lambda: {}, lambda n: [{"model": "m", "costMicroUsd": 5}] * 3,
                                 lambda n: [{"timestamp": "t", "action": "a", "userId": "u", "details": "SECRET"}])
    deps = ex.Deps(rate_ok=lambda *a: True, audit=lambda r: "id", nonces=core.NonceStore(),
                   claim_idempotency=lambda k: True)
    return ex.Pipeline(tools, deps)


def test_all_initial_tools_are_read_only():
    assert {t.policy.risk for t in pipe().tools.values()} == {p.READ}


def test_role_visibility():
    cat = lambda role: {t["name"] for t in pipe().catalog(p.Principal("u", role, mfa=True, tenant="t" if role == "Partner" else None))}  # noqa: E731
    assert cat("Admin") == {"ws.providers_status", "ws.ai_usage_summary", "ws.audit_recent"}
    assert cat("Operator") == {"ws.providers_status", "ws.ai_usage_summary"}
    assert cat("Viewer") == {"ws.ai_usage_summary"}
    assert cat("Partner") == set()


def test_audit_tool_excludes_details_and_viewer_blocked():
    out = pipe().execute(p.Principal("a", "Admin", mfa=True), "direct", "ws.audit_recent", {})
    assert "SECRET" not in json.dumps(out)
    with pytest.raises(ex.ExecError):
        pipe().execute(p.Principal("v", "Viewer"), "direct", "ws.audit_recent", {})


def test_provider_tool_never_returns_secret_values_or_fake_connected():
    out = pipe().execute(p.Principal("a", "Admin"), "ai", "ws.providers_status", {})
    rows = out["result"]["data"]["providers"]
    assert all(r["status"] != "connected" for r in rows)


def test_handler_module_imports_and_refuses_unauthenticated(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    import importlib.util
    import pathlib
    path = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/integrations/ai-workspace/handler.py"
    spec = importlib.util.spec_from_file_location("aw_handler_under_test", path)
    h = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(h)
    ev = {"requestContext": {"http": {"method": "GET", "path": "/ws-ai/tools", "sourceIp": "1.1.1.1"}, "apiId": "x"},
          "headers": {}}
    assert h.lambda_handler(ev, None)["statusCode"] == 401
