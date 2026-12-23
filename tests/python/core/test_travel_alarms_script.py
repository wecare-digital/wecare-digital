"""Every travel Lambda has Errors and Throttles alarms that notify the confirmed alarm topic."""
import importlib.util
from pathlib import Path

_PATH = Path(__file__).resolve().parents[3] / "scripts" / "deploy_travel_alarms.py"
_spec = importlib.util.spec_from_file_location("deploy_travel_alarms", _PATH)
mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(mod)


def test_alarm_specs_cover_each_function_with_actions():
    specs = mod.alarm_specs()
    assert len(specs) == 6 and len({s["AlarmName"] for s in specs}) == 6
    for s in specs:
        assert s["AlarmActions"] == [mod.ALARM_TOPIC_ARN] and s["ActionsEnabled"]
    assert {(s["Dimensions"][0]["Value"], s["MetricName"]) for s in specs} == {
        (fn, m) for fn in mod.FUNCTIONS.values() for m in ("Errors", "Throttles")}
    assert "wecare-travel-share-lambda-errors" in {s["AlarmName"] for s in specs}
