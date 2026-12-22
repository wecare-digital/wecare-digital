"""Fare alerts are retired: only the consent-withdrawal path may remain in the repository."""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parents[3]
CORE = ROOT / "amplify/functions/core"
def test_only_unsubscribe_handler_remains():
    names = sorted(p.name for p in CORE.glob("travel-alerts-*"))
    assert names == ["travel-alerts-unsubscribe"]
def test_retirement_script_cannot_reactivate():
    source = (ROOT / "scripts/deploy_travel_alerts.py").read_text()
    assert "reactivation is not supported" in source
    assert "wecare-travel-alerts-subscribe" not in source
