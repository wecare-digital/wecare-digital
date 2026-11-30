"""Offline gateway regression: no Google or AWS calls."""
import importlib.util
import pathlib
import sys
import types
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

sys.modules.setdefault("boto3", types.ModuleType("boto3"))
path = pathlib.Path(__file__).resolve().parents[1] / "amplify/functions/core/vayulok-environment/handler.py"
spec = importlib.util.spec_from_file_location("nano_gateway", path)
gateway = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gateway)
place = {"latitude": 28.6, "longitude": 77.2, "regionCode": "IN"}
assert gateway._weather_forecast_hours(place) == 48
for hours in (24, 48, 72, 96, 240):
    payload = {**place, "hours": hours, "operation": "weather_hourly"}
    gateway._validate_payload_fields("weather_hourly", payload)
    with patch.object(gateway, "_google_json", return_value={}) as upstream:
        response = gateway._dispatch("weather_hourly", payload)
        assert response["gatewayCapabilities"]["hourlyForecastHours"] == [24, 48, 96, 240]
        query = parse_qs(urlparse(upstream.call_args.args[0]).query)
        assert query["hours"] == [str(hours)] and query["pageSize"] == ["24"]
for invalid in (True, "240", 241, 48.5, -1, 720):
    try:
        gateway._weather_forecast_hours({**place, "hours": invalid})
    except ValueError:
        pass
    else:
        raise AssertionError("invalid forecast range accepted")
try:
    gateway._weather_forecast_hours({**place, "regionCode": "JP", "hours": 240})
except ValueError:
    pass
else:
    raise AssertionError("regional coverage must be enforced")
with patch.object(gateway, "_google_json", return_value={}) as upstream:
    gateway._dispatch("air_forecast", place)
    assert "HEALTH_RECOMMENDATIONS" in upstream.call_args.kwargs["body"]["extraComputations"]
    gateway._dispatch("air_history", {**place, "hours": 720})
    assert upstream.call_args.kwargs["body"]["pageSize"] == 168
with patch.object(gateway, "_dispatch", return_value={"indexes": []}):
    for i in range(60):
        gateway._cached_dispatch("air_current", {**place, "latitude": i})
    assert len(gateway._response_cache) <= gateway.MAX_RESPONSE_CACHE_ENTRIES
print("Nano Climate gateway: offline bounds, provider parameters and cache tests passed.")
