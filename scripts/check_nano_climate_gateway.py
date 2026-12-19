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
# The handler consumes a DynamoDB-backed per-IP budget and daily caps before dispatch
# (#3458, #3466). Offline, those stores are stubbed; the fail-closed path is asserted
# explicitly against the real functions first.
_real_budget, _real_caps = gateway._consume_client_budget, gateway._enforce_daily_caps
_probe = {
    "httpMethod": "POST", "path": "/vayulok/environment",
    "headers": {"origin": "https://wecare.digital"},
    "body": gateway.json.dumps({"latitude": 28.6, "longitude": 77.2, "regionCode": "IN", "operation": "weather_current"}),
}
with patch.object(gateway, "RATE_LIMIT_TABLE", ""), patch.object(gateway, "_cached_dispatch") as _never:
    _closed = gateway.handler(_probe, None)
    assert _closed["statusCode"] == 503 and gateway.json.loads(_closed["body"])["error"] == "provider_unavailable"
    assert _never.call_count == 0, "rate-limit store failure must not reach the provider"
gateway._consume_client_budget = lambda event: None
gateway._enforce_daily_caps = lambda event: None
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
assert "pollen_forecast" in gateway.OPERATIONS and gateway.CACHE_TTLS["pollen_forecast"] == 3 * 60 * 60
gateway._validate_payload_fields("pollen_forecast", {**place, "operation": "pollen_forecast"})
try:
    gateway._validate_payload_fields("pollen_forecast", {**place, "operation": "pollen_forecast", "days": 9})
except ValueError:
    pass
else:
    raise AssertionError("pollen_forecast must reject unknown fields")
with patch.object(gateway, "_google_json", return_value={}) as upstream:
    gateway._dispatch("pollen_forecast", place)
    pollen_url = upstream.call_args.args[0]
    assert pollen_url.startswith(gateway.POLLEN_BASE + "/forecast:lookup?")
    assert parse_qs(urlparse(pollen_url).query)["days"] == ["5"] and "key=" not in pollen_url
print("Nano Climate gateway: offline bounds, provider parameters and cache tests passed.")

# Simulated provider rate limit: no network, credentials or paid retry.
from urllib.error import HTTPError
weather_url = gateway.WEATHER_BASE + "/currentConditions:lookup?key=not-for-logs"
air_url = gateway.AIR_BASE + "/currentConditions:lookup"
gateway._provider_cooldowns.clear()
with patch.object(gateway, "_google_key", return_value="test-key"), \
     patch.object(gateway.urllib.request, "urlopen", side_effect=HTTPError(
         weather_url, 429, "Too Many Requests", {"Retry-After": "900"}, None
     )) as upstream, patch.object(gateway.logger, "warning") as warning:
    for attempt in range(2):
        try:
            gateway._google_json(weather_url)
        except gateway.ProviderRateLimited as exc:
            assert exc.status == 429
            assert 0 < exc.retry_after <= 900
        else:
            raise AssertionError("quota response not preserved")
    assert upstream.call_count == 1
    assert gateway._provider_wait(gateway._provider_method(air_url)) == 0
    assert "not-for-logs" not in str(warning.call_args_list)
    assert "/currentConditions:lookup" in str(warning.call_args_list)
    event = {
        "httpMethod": "POST", "path": "/vayulok/environment",
        "headers": {"origin": "https://wecare.digital"},
        "body": gateway.json.dumps({**place, "operation": "weather_current"}),
    }
    with patch.object(gateway, "_cached_dispatch", side_effect=gateway.ProviderRateLimited(120)):
        response = gateway.handler(event, None)
        assert response["statusCode"] == 429
        assert response["headers"]["Retry-After"] == "120"
        assert gateway.json.loads(response["body"])["error"] == "rate_limited"
gateway._provider_cooldowns.clear()
with patch.object(gateway, "_google_key", return_value="test-key"), \
     patch.object(gateway.urllib.request, "urlopen", side_effect=HTTPError(
         weather_url, 403, "Forbidden", {}, None
     )):
    try:
        gateway._google_json(weather_url)
    except gateway.ProviderFailure as exc:
        assert exc.status == 502
    else:
        raise AssertionError("non-quota error not mapped")
    assert not gateway._provider_cooldowns
print("Nano Climate gateway: quota error isolation, cooldown and redaction passed.")

# Validate malformed inputs before cache lookup or upstream requests, including
# values that round to a previously cached valid coordinate.
def request(payload, origin="https://wecare.digital"):
    return gateway.handler({
        "httpMethod": "POST", "path": "/vayulok/environment",
        "headers": {"origin": origin}, "body": gateway.json.dumps(payload),
    }, None)

gateway._response_cache.clear()
with patch.object(gateway, "_dispatch", return_value={"cached": True}) as upstream:
    base = {"operation": "weather_current", "latitude": 90, "longitude": 0}
    assert request(base)["statusCode"] == 200
    assert request(base)["statusCode"] == 200
    for changes in (
        {"latitude": 90.00001}, {"latitude": None}, {"latitude": True},
        {"latitude": 10 ** 400}, {"longitude": -180.00001},
        {"regionCode": "ÅÅ"}, {"regionCode": "ß"},
    ):
        assert request({**base, **changes})["statusCode"] == 400, changes
    for bad_origin in (
        "https://wecare.digital:bad", "https://wecare.digital:99999",
        "https://wecare.digital/path", "https://wecare.digital?query=true",
        "https://wecare.digital#fragment",
    ):
        assert request(base, bad_origin)["statusCode"] == 403, bad_origin
    assert upstream.call_count == 1
    for operation, invalid in (
        ("weather_hourly", {"regionCode": "JP", "hours": 240}),
        ("weather_hourly", {"hours": 10 ** 400}),
        ("air_history", {"hours": 10 ** 400}),
        ("weather_hourly", {"pageToken": "x" * 2049}),
        ("air_grid", {"gridSize": 99}),
    ):
        assert request({**place, "operation": operation, **invalid})["statusCode"] == 400
    assert upstream.call_count == 1
    hourly = {**place, "operation": "weather_hourly"}
    assert request(hourly)["statusCode"] == 200
    assert request({**hourly, "hours": 48})["statusCode"] == 200
    assert upstream.call_count == 2  # default and explicit range share a valid cache key
print("Nano Climate gateway: strict origin and pre-cache request validation passed.")
