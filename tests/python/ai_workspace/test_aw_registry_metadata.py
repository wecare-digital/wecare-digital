"""Unified MCP registry metadata in GET /ws-ai/tools and the per-tool health counter."""
import importlib.util
import pathlib
import pytest
import aw_exec as ex
import aw_policy as p
import aw_testkit as kit
import aw_tools
PATH = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/integrations/ai-workspace/handler.py"
ADMIN = p.Principal("a", "Admin", mfa=True)
FIELDS = ("id", "provider", "version", "inputSchema", "outputSchema", "credentialLocator", "requiredPermissions", "classification",
          "risk", "needsApproval", "ratePerMinute", "costClass", "healthStatus", "lastSuccessAt", "correlation")
def tools():
    return aw_tools.build_tools(lambda n: True, lambda: {}, lambda: {}, lambda: {}, lambda n: [], lambda n: [], budget_view=lambda s, a: {})
def pipe(**deps):
    return ex.Pipeline(tools(), ex.Deps(rate_ok=lambda *a: True, audit=lambda r: "id", claim_idempotency=lambda k: True, **deps))
def test_every_tool_exposes_all_registry_fields_and_real_output_schemas():
    cat = pipe().catalog(ADMIN)
    assert len([t for t in cat if t["name"].startswith("ws.")]) == 6
    for t in cat:
        for k in FIELDS:
            assert k in t, (t["name"], k)
        assert t["id"] == t["name"] and t["classification"] == "read"
        assert t["outputSchema"]["type"] == "object", t["name"]
        if t["name"].startswith("ws."):     # the workspace's own tools carry real output schemas; others may use the generic one
            assert t["outputSchema"].get("properties"), t["name"]
        assert t["healthStatus"] == "unknown" and t["lastSuccessAt"] is None     # no health source wired: safe default
        assert t["requiredPermissions"] and t["credentialLocator"]
def test_new_tool_without_output_schema_or_credential_gets_safe_defaults():
    pol = p.ToolPolicy("x.new_tool", p.READ, frozenset({"Admin"}), provider="google", description="d")
    pl = ex.Pipeline({"x.new_tool": ex.Tool(pol, {"type": "object", "properties": {}, "additionalProperties": False}, lambda pr, a: {})},
                     ex.Deps(rate_ok=lambda *a: True, audit=lambda r: "id", claim_idempotency=lambda k: True))
    t = pl.catalog(ADMIN)[0]
    assert t["outputSchema"] == ex.GENERIC_OUTPUT and t["credentialLocator"] == "wif:aws-prod"
    assert pipe().catalog(ADMIN)[0]["credentialLocator"] == "lambda-role"
def test_credential_must_be_a_name_not_a_value():
    for bad in ("sk-live abc def", "a" * 200, "x'y"):
        with pytest.raises(ValueError):
            p.ToolPolicy("x.tool", p.READ, frozenset({"Admin"}), credential=bad)
    assert p.ToolPolicy("x.tool", p.READ, frozenset({"Admin"}), credential="wecare/razorpay").credential_locator == "wecare/razorpay"
def test_write_tool_is_classified_with_approval_and_permissions():
    pol = p.ToolPolicy("x.write_it", p.WRITE, frozenset({"Operator"}), permission="Edits a thing")
    d = p.explain(pol)
    assert d["classification"] == "write" and d["needsApproval"] is True
    assert {"mfa", "approval:second-person", "Edits a thing"} <= set(d["requiredPermissions"])
def test_health_ok_degraded_unknown_and_failing_store():
    rows = {"ws.integrations_catalog": {"lastSuccessAt": 50, "lastErrorAt": 10}, "ws.audit_recent": {"lastSuccessAt": 5, "lastErrorAt": 9},
            "ws.provider_probes": {"lastErrorAt": 3}}
    def read(n):
        if n == "ws.providers_status":
            raise RuntimeError("denied")
        return rows.get(n)
    by = {t["name"]: t for t in pipe(health_read=read).catalog(ADMIN)}
    assert (by["ws.integrations_catalog"]["healthStatus"], by["ws.integrations_catalog"]["lastSuccessAt"]) == ("ok", 50)
    assert by["ws.audit_recent"]["healthStatus"] == "degraded"
    assert by["ws.provider_probes"]["healthStatus"] == "degraded" and by["ws.provider_probes"]["lastSuccessAt"] is None
    assert by["ws.providers_status"]["healthStatus"] == "unknown"
def test_pipeline_records_success_and_error_and_ignores_recorder_failure():
    seen = []
    pl = pipe(health_record=lambda n, ok: seen.append((n, ok)))
    pl.execute(ADMIN, "direct", "ws.integrations_catalog", {})
    pl.tools["ws.integrations_catalog"].handler = lambda pr, a: (_ for _ in ()).throw(RuntimeError("boom"))
    with pytest.raises(ex.ExecError):
        pl.execute(ADMIN, "direct", "ws.integrations_catalog", {})
    assert seen == [("ws.integrations_catalog", True), ("ws.integrations_catalog", False)]
    def broken(n, ok):
        raise RuntimeError("table down")
    assert "result" in pipe(health_record=broken).execute(ADMIN, "direct", "ws.integrations_catalog", {})
def test_handler_health_counter_round_trip_on_ratelimit_table(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")
    spec = importlib.util.spec_from_file_location("aw_handler_health_under_test", PATH)
    h = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(h)
    rate = kit.FakeTable("id")
    class T:
        def Table(self, name):  # noqa: N802
            assert name.endswith("RateLimitTable"), name
            return rate
    monkeypatch.setattr(h, "_ddb", T())
    assert h._health_read("ws.audit_recent") is None
    h._health_record("ws.audit_recent", True)
    h._health_record("ws.audit_recent", True)
    h._health_record("ws.audit_recent", False)
    row = h._health_read("ws.audit_recent")
    assert row["okCount"] == 2 and row["errorCount"] == 1 and row["lastSuccessAt"] > 0 and row["lastErrorAt"] > 0
    assert list(rate.rows) == ["aiws:toolhealth:ws.audit_recent"]       # inside the aiws: LeadingKeys grant
