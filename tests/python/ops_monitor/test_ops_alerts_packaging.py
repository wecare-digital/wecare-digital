"""The ops-alerts zip is self-contained, the entry guard holds, and the role stays read-only."""
import importlib.util
import io
import json
import pathlib
import subprocess
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[3]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


deploy = load("provision_ops_monitor_under_test", ROOT / "scripts/provision_ops_monitor.py")


def test_zip_imports_cleanly_with_only_its_own_files(tmp_path):
    import os
    data = deploy.package()
    names = zipfile.ZipFile(io.BytesIO(data)).namelist()
    assert sorted(names) == ["handler.py", "ops_metrics.py", "ops_monitor.py", "ops_monitor_core.py"]
    zipfile.ZipFile(io.BytesIO(data)).extractall(tmp_path)
    code = "import handler, ops_monitor; print(ops_monitor.core.__name__, ops_monitor.metrics.__name__)"
    out = subprocess.run([sys.executable, "-c", code], cwd=tmp_path, capture_output=True, text=True,
                         env={"PATH": os.environ.get("PATH", ""), "AWS_DEFAULT_REGION": "us-east-1"})
    assert out.returncode == 0, out.stderr
    assert out.stdout.split() == ["ops_monitor_core", "ops_metrics"], "must use the flat modules, not lambda_utils"


def test_role_policy_is_read_only_apart_from_state_history_and_one_topic():
    stmts = deploy.monitor_policy()["Statement"]
    writes = {"dynamodb:PutItem", "sns:Publish"}
    for s in stmts:
        actions = [s["Action"]] if isinstance(s["Action"], str) else s["Action"]
        assert not any(a.endswith(":*") or a == "*" for a in actions)
        for a in actions:
            if a not in writes:
                assert a.split(":")[1].startswith(("Get", "List", "View", "Query", "Scan", "BatchGet")), a
    puts = [s for s in stmts if "dynamodb:PutItem" in ([s["Action"]] if isinstance(s["Action"], str) else s["Action"])]
    assert {r.split("/")[-1] for s in puts for r in ([s["Resource"]] if isinstance(s["Resource"], str) else s["Resource"])} == {
        "stack-wecare-digital-SystemConfigTable", "stack-wecare-digital-SystemEventTable"}
    publish = [s for s in stmts if s["Action"] == "sns:Publish"]
    assert len(publish) == 1 and publish[0]["Resource"].endswith(":wecare-alarm-notifications")
    secrets = next(s for s in stmts if s["Action"] == "secretsmanager:GetSecretValue")
    assert len(secrets["Resource"]) == 2


def test_scheduled_entry_ignores_sns_and_http_shaped_events(monkeypatch):
    handler = load("ops_alerts_handler_guard", ROOT / "amplify/functions/core/ops-alerts/handler.py")
    called = []
    fake = type(sys)("ops_monitor")
    fake.run_monitor = lambda: called.append("m") or {"ok": 1}
    fake.run_weekly = lambda: called.append("w") or {"ok": 2}
    monkeypatch.setitem(sys.modules, "ops_monitor", fake)
    assert handler.run_scheduled({"monitor": True}) == {"ok": 1}
    assert handler.run_scheduled({"weeklySummary": True}) == {"ok": 2}
    for evt in ({"monitor": True, "requestContext": {"apiId": "x"}}, {"monitor": True, "Records": [{"Sns": {}}]},
                {"monitor": "true"}, {"monitor": 1}, {}, None, "monitor", {"heartbeat": True}):
        assert handler.run_scheduled(evt) is None
    assert called == ["m", "w"]


def test_schedules_are_every_six_hours_and_weekly_monday():
    crons = {r["target"]: r["cron"] for r in deploy.RULES}
    assert crons == {"monitor": "cron(40 */6 * * ? *)", "weekly": "cron(30 3 ? * MON *)"}


def test_additive_policy_does_not_collide_with_the_alerts_script():
    old = load("deploy_ops_alerts_policy_name", ROOT / "scripts/deploy_ops_alerts.py")
    assert deploy.POLICY_NAME != old.POLICY_NAME and deploy.FUNCTION == old.FUNCTION and deploy.ROLE_NAME == old.ROLE_NAME
