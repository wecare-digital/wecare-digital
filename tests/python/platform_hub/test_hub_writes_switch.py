import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("sw", Path(__file__).resolve().parents[3] / "scripts" / "hub_writes_switch.py")
sw = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(sw)


class FakeLambda:
    def __init__(self, env): self.env, self.updates = env, []
    def get_function_configuration(self, FunctionName): return {"Environment": {"Variables": dict(self.env)}}
    def update_function_configuration(self, **kw): self.updates.append(kw)


BASE = {"OWNER_EMAILS": "o@example.com", "TABLE_NAME": "t"}


def test_dry_run_changes_nothing_and_apply_merges_only_one_variable():
    c = FakeLambda(BASE)
    assert sw.main(["enable"], c) == 0 and c.updates == []
    sw.main(["enable", "--apply"], c)
    assert c.updates[0]["Environment"]["Variables"] == {**BASE, "PLATFORM_HUB_WRITES": "enabled"}
    c2 = FakeLambda({**BASE, "PLATFORM_HUB_WRITES": "enabled"})
    sw.main(["disable", "--apply"], c2)
    assert c2.updates[0]["Environment"]["Variables"]["PLATFORM_HUB_WRITES"] == "disabled" and c2.updates[0]["FunctionName"] == "wecare-google-mcp"


def test_status_is_read_only():
    c = FakeLambda(BASE)
    assert sw.main(["status", "--apply"], c) == 0 and c.updates == []
