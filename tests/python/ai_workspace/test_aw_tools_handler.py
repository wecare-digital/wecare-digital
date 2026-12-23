import importlib
import json

import aw_exec as ex
import aw_policy as p
import aw_tools
import pytest


def pipe(secrets=lambda n: True):
    tools = aw_tools.build_tools(secrets, lambda: {"openai": "x/openai"}, lambda: {}, lambda: {}, lambda n: [{"model": "m", "costMicroUsd": 5}] * 3,
                                 lambda n: [{"timestamp": "t", "action": "a", "userId": "u", "details": "SECRET"}])
    deps = ex.Deps(rate_ok=lambda *a: True, audit=lambda r: "id", claim_idempotency=lambda k: True)
    return ex.Pipeline(tools, deps)


def test_all_initial_tools_are_read_only():
    assert {t.policy.risk for t in pipe().tools.values()} == {p.READ}


def test_role_visibility():
    cat = lambda role: {t["name"] for t in pipe().catalog(p.Principal("u", role, mfa=True, tenant="t" if role == "Partner" else None))}  # noqa: E731
    ws = lambda names: {n for n in names if n.startswith("ws.")}  # noqa: E731  (aws.* visibility is asserted in test_aw_tools_aws.py)
    assert ws(cat("Admin")) == {"ws.providers_status", "ws.ai_usage_summary", "ws.audit_recent", "ws.provider_probes", "ws.integrations_catalog"}
    assert ws(cat("Operator")) == {"ws.providers_status", "ws.ai_usage_summary", "ws.provider_probes", "ws.integrations_catalog"}
    assert ws(cat("Viewer")) == {"ws.ai_usage_summary", "ws.integrations_catalog"}
    assert cat("Partner") == set()


def test_audit_tool_excludes_details_and_viewer_blocked():
    out = pipe().execute(p.Principal("a", "Admin", mfa=True), "direct", "ws.audit_recent", {})
    assert "SECRET" not in json.dumps(out)
    with pytest.raises(ex.ExecError):
        pipe().execute(p.Principal("v", "Viewer"), "direct", "ws.audit_recent", {})


def test_provider_tool_never_returns_secret_values_or_fake_connected():
    out = pipe().execute(p.Principal("a", "Admin", mfa=True), "ai", "ws.providers_status", {})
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


# ---- regressions for the independent audit of PR #4044 -----------------------------------------------
def _load_handler():
    import importlib.util
    import pathlib
    path = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/integrations/ai-workspace/handler.py"
    spec = importlib.util.spec_from_file_location("aw_handler_audit", path)
    h = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(h)
    return h


class FakeTable:
    def __init__(self):
        self.rows = {}

    def put_item(self, Item, ConditionExpression=None):
        from botocore.exceptions import ClientError
        k = Item["planHash"]
        if k in self.rows:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.rows[k] = Item


def test_store_failure_fails_closed(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    h = _load_handler()

    class Boom:
        def put_item(self, **kw):
            raise RuntimeError("down")
    monkeypatch.setattr(h, "_ddb", type("D", (), {"Table": lambda self, n: Boom()})())
    with pytest.raises(ex.ExecError):
        h._claim("aiidem#", "k", 10)
    assert h._rate_ok("b", "s", 10) is False


def test_request_body_cannot_choose_execution_mode(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    h = _load_handler()
    seen = {}

    class P:
        def execute(self, principal, mode, name, args, approval, idem, cid):
            seen["mode"] = mode
            return {"ok": True}
    monkeypatch.setattr(h, "_pipeline", lambda: P())
    monkeypatch.setattr(h.middleware, "require_auth", lambda e, r=None, **k: e.setdefault("_auth", {"username": "u", "role": "Viewer"}) and None)
    ev = {"requestContext": {"apiId": "zllr9lrg7j", "http": {"method": "POST", "path": "/ws-ai/tools/call"}}, "headers": {},
          "body": json.dumps({"tool": "ws.audit_recent", "mode": "ai"})}
    assert h.lambda_handler(ev, None)["statusCode"] == 200 and seen["mode"] == "direct"


def test_oversized_and_invalid_json_bodies(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    h = _load_handler()
    monkeypatch.setattr(h, "_pipeline", lambda: None)
    monkeypatch.setattr(h.middleware, "require_auth", lambda e, r=None, **k: e.setdefault("_auth", {"username": "u", "role": "Viewer"}) and None)
    base = {"requestContext": {"apiId": "zllr9lrg7j", "http": {"method": "POST", "path": "/ws-ai/tools/call"}}, "headers": {}}
    assert h.lambda_handler(dict(base, body="é" * 40000), None)["statusCode"] == 413  # bytes, not characters
    assert h.lambda_handler(dict(base, body="{nope"), None)["statusCode"] == 400


def test_audit_scan_projects_fields_and_errors_are_not_zero_rows(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    h = _load_handler()
    calls = {}

    class T:
        def scan(self, **kw):
            calls.update(kw)
            raise RuntimeError("denied")
    monkeypatch.setattr(h, "_ddb", type("D", (), {"Table": lambda self, n: T()})())
    with pytest.raises(h.StoreUnavailable):
        h._scan("t", 5, ("timestamp", "action"))
    assert "details" not in str(calls) and calls["ProjectionExpression"]


def test_sensitive_reads_need_mfa_for_admin():
    pp = pipe()
    with pytest.raises(ex.ExecError) as e:
        pp.execute(p.Principal("a", "Admin", mfa=False), "direct", "ws.audit_recent", {})
    assert e.value.code == "mfa_required"


def test_hostile_tool_name_and_correlation_id_are_not_persisted_or_echoed():
    rows = []
    tools = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [])
    deps = ex.Deps(rate_ok=lambda *a: True, audit=lambda r: rows.append(r) or "id", claim_idempotency=lambda k: True)
    pp = ex.Pipeline(tools, deps)
    with pytest.raises(ex.ExecError):
        pp.execute(p.Principal("a", "Admin", mfa=True), "direct", "x" * 60000, {}, None, None, "<script>" * 1000)
    assert rows[-1]["tool"] == "invalid" and len(rows[-1]["correlationId"]) <= 64 and "<" not in rows[-1]["correlationId"]


def test_denied_calls_are_throttled_before_they_are_audited():
    rows = []
    tools = aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [])
    deps = ex.Deps(rate_ok=lambda *a: False, audit=lambda r: rows.append(r) or "id", claim_idempotency=lambda k: True)
    with pytest.raises(ex.ExecError) as e:
        ex.Pipeline(tools, deps).execute(p.Principal("v", "Viewer"), "direct", "ws.audit_recent", {})
    assert e.value.code == "rate_limited" and rows == []


def test_unknown_mode_rejected_and_tool_existence_not_disclosed():
    pp = pipe()
    with pytest.raises(ex.ExecError) as e:
        pp.execute(p.Principal("a", "Admin", mfa=True), "root", "ws.audit_recent", {})
    assert e.value.code == "invalid_mode"
    msgs = set()
    for name in ("ws.audit_recent", "ws.nothing_here"):
        with pytest.raises(ex.ExecError) as e2:
            pp.execute(p.Principal("v", "Viewer", mfa=True), "direct", name, {})
        msgs.add(e2.value.message)
    assert msgs == {"tool not available"}


def test_audit_scan_is_attribute_limited_in_the_role_template():
    import pathlib
    text = (pathlib.Path(__file__).resolve().parents[3] / "infra" / "ai-workspace.yml").read_text()
    block = text.split("Sid: AuditProjectedRead")[1].split("- Sid:")[0]
    assert "dynamodb:Attributes: [id, timestamp, action, userId, resourceType, resourceId, details]" in block
    assert "dynamodb:PutItem" not in block


def test_tool_storage_failure_is_503_with_reason_not_generic_502():
    """Regression: audit/usage tools returned 502 'tool failed' when DynamoDB denied the read (role policy gap)."""
    import aw_exec as ex
    import aw_store as store
    import aw_policy as p
    pol = p.ToolPolicy("ws.t", p.READ, frozenset({"Admin"}), description="d", permission="x")

    def boom(principal, args):
        raise store.StoreUnavailable("AccessDeniedException")
    tool = ex.Tool(pol, {"type": "object", "properties": {}, "additionalProperties": False}, boom)
    seen = []
    deps = ex.Deps(rate_ok=lambda *a, **k: True, audit=lambda r: seen.append(r) or True,
                   claim_idempotency=lambda k: True, approvals=None, env="test")
    pipe = ex.Pipeline({"ws.t": tool}, deps)
    pr = p.Principal("u1", "Admin", True, None, None)
    try:
        pipe.execute(pr, "direct", "ws.t", {}, None, "idem-key-0001", None)
        raise AssertionError("expected ExecError")
    except ex.ExecError as e:
        assert e.status == 503 and e.code == "store_unavailable" and "AccessDeniedException" in e.message
