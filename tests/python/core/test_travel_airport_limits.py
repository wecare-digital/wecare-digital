"""Offline release checks for the two WDF-1 lookup paths."""
import importlib.util
from pathlib import Path

import pytest

path = Path(__file__).resolve().parents[3] / "scripts/check_wdf1_airport_limits.py"
spec = importlib.util.spec_from_file_location("airport_limit_check", path)
check = importlib.util.module_from_spec(spec)
spec.loader.exec_module(check)


def test_current_airport_settings():
    for cap in ("24", "0", "invalid"):
        check.verify({"Environment": {"Variables": {"TRAVEL_DAILY_CAP_ENFORCE": "true",
                                                   "TRAVEL_WA_PLACES_PER_MINUTE": cap}}})


@pytest.mark.parametrize("change", [{"TRAVEL_WA_PLACES_PER_MINUTE": "12"},
                                    {"TRAVEL_WA_PLACES_PER_MINUTE": "30"},
                                    {"TRAVEL_DAILY_CAP_TABLE": "different"},
                                    {"TRAVEL_DAILY_CAP_ENFORCE": "false"}])
def test_mismatched_airport_settings(change):
    with pytest.raises(ValueError):
        check.verify({"Environment": {"Variables": {"TRAVEL_DAILY_CAP_ENFORCE": "true", **change}}})
