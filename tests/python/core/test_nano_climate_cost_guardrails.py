"""Offline tests for Nano Climate cost guardrails (monthly SKU counter, air_grid, cache keys, metric log)."""
import importlib.util
import json
import logging
import pathlib
import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/vayulok-environment/handler.py"


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("VAYULOK_ENFORCE_MONTHLY_SKU_CAPS", "true")
    monkeypatch.setenv("VAYULOK_MONTHLY_AIR_CAP", "10")
    spec = importlib.util.spec_from_file_location("nano_climate_guardrails_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    m.counts = {}

    class FakeDDB:
        def update_item(self, **kw):
            key = kw["Key"]["id"]["S"]
            m.counts[key] = m.counts.get(key, 0) + int(kw["ExpressionAttributeValues"][":inc"]["N"])
            return {"Attributes": {"messageCount": {"N": str(m.counts[key])}}}

    m._ddb_client = FakeDDB()
    m._ddb_cache_get = lambda key: None
    m._ddb_cache_put = lambda key, encoded, ttl: None
    m._response_cache.clear()
    return m


def air_total(m):
    return sum(v for k, v in m.counts.items() if ":sku:air:" in k)


def test_air_grid_is_capped_to_three(mod):
    assert mod._grid_size({"gridSize": 5}) == 3
    assert mod._grid_size({"gridSize": 3}) == 3
    assert mod._grid_size({}) == 3
    with pytest.raises(ValueError):
        mod._grid_size({"gridSize": 9})
    assert mod._sku_family_and_cost("air_grid", {"gridSize": 5})[1] == 9


def test_air_grid_fans_out_nine_points_and_is_cached(mod):
    calls = []
    mod._google_key = lambda: "k"
    mod._air_current = lambda lat, lng, *a, **k: calls.append((lat, lng)) or {"ok": True}
    p = {"operation": "air_grid", "latitude": 28.611, "longitude": 77.209, "gridSize": 5}
    mod._cached_dispatch("air_grid", p)
    assert len(calls) == 9
    # Nearby point (same coarse key) is a cache hit: no more upstream calls.
    mod._cached_dispatch("air_grid", {**p, "latitude": 28.6149, "longitude": 77.2051})
    assert len(calls) == 9
    assert "air_grid" in mod.CACHE_TTLS


def test_monthly_counter_rolls_back_on_upstream_failure(mod):
    def boom(op, payload):
        raise mod.ProviderFailure(502)

    mod._dispatch = boom
    p = {"operation": "air_current", "latitude": 28.61, "longitude": 77.21}
    with pytest.raises(mod.ProviderFailure):
        mod._cached_dispatch("air_current", p)
    assert air_total(mod) == 0


def test_monthly_counter_kept_on_success(mod):
    mod._dispatch = lambda op, payload: {"ok": True}
    mod._cached_dispatch("air_current", {"operation": "air_current", "latitude": 28.61, "longitude": 77.21})
    assert air_total(mod) == 1


def test_monthly_cap_returns_distinct_error_and_retry_after(mod):
    mod._dispatch = lambda op, payload: {"ok": True}
    for k in list(mod.counts):
        mod.counts.pop(k)
    # Fill the 10-unit cap.
    for i in range(10):
        mod._cached_dispatch("air_current", {"operation": "air_current", "latitude": 10 + i, "longitude": 20})
    assert air_total(mod) == 10
    mod._origin_allowed = lambda event: True
    mod._consume_client_budget = lambda event: None
    mod._enforce_daily_caps = lambda event: None
    event = {
        "requestContext": {"http": {"method": "POST", "path": "/vayulok/environment", "sourceIp": "1.2.3.4"}},
        "headers": {"origin": "https://wecare.digital"},
        "body": json.dumps({"operation": "air_current", "latitude": 50, "longitude": 60}),
    }
    resp = mod.handler(event, None)
    assert resp["statusCode"] == 429
    assert json.loads(resp["body"])["error"] == "monthly_cap_exceeded"
    assert 1 <= int(resp["headers"]["Retry-After"]) <= 86400
    # The rejected request must not consume budget.
    assert air_total(mod) == 10


def test_seconds_until_next_month_is_capped(mod):
    assert mod._seconds_until_next_utc_month(1767225600 + 3600 * 30) == 86400  # mid-month
    assert mod._seconds_until_next_utc_month(1769903999) == 1  # 2026-01-31 23:59:59 UTC


def test_air_forecast_cache_key_includes_window(mod, monkeypatch):
    p = {"operation": "air_forecast", "latitude": 28.61, "longitude": 77.21}
    monkeypatch.setattr(mod.time, "time", lambda: 3600 * 100 + 5)
    k1 = mod._cache_key("air_forecast", p)
    monkeypatch.setattr(mod.time, "time", lambda: 3600 * 100 + 3000)
    assert mod._cache_key("air_forecast", p) == k1
    monkeypatch.setattr(mod.time, "time", lambda: 3600 * 101 + 5)
    assert mod._cache_key("air_forecast", p) != k1


def test_upstream_metric_log_hit_and_miss(mod, caplog):
    mod._dispatch = lambda op, payload: {"ok": True}
    p = {"operation": "weather_current", "latitude": 28.61, "longitude": 77.21}
    with caplog.at_level(logging.INFO):
        mod._cached_dispatch("weather_current", p)
        mod._cached_dispatch("weather_current", p)
    lines = [json.loads(r.getMessage()) for r in caplog.records if "vayulok_upstream" in r.getMessage()]
    assert lines == [
        {"metric": "vayulok_upstream", "op": "weather_current", "cache": "miss", "family": "weather"},
        {"metric": "vayulok_upstream", "op": "weather_current", "cache": "hit", "family": "weather"},
    ]
