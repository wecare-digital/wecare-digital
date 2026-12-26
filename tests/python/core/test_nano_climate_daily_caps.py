"""Offline tests for the Nano Climate daily spend caps. AWS is fully mocked."""
import importlib.util
import json
import pathlib
import time

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/vayulok-environment/handler.py"


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("VAYULOK_DAILY_IP_CAP", "3")
    monkeypatch.setenv("VAYULOK_DAILY_GLOBAL_CAP", "5")
    monkeypatch.setenv("VAYULOK_RATE_LIMIT_TABLE", "stack-wecare-digital-HourlyRateLimitTable")
    spec = importlib.util.spec_from_file_location("nano_climate_handler_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    m.counts, m.fail, m.dispatched = {}, False, []

    class FakeDDB:
        def update_item(self, **kw):
            if m.fail:
                raise RuntimeError("ddb down")
            if "pk" in kw["Key"]:
                # Hourly per-IP fail-closed limiter (separate table, key "pk"); always under its limit here.
                assert kw["TableName"] == "stack-wecare-digital-HourlyRateLimitTable"
                return {}
            key = kw["Key"]["id"]["S"]
            m.counts[key] = m.counts.get(key, 0) + 1
            assert kw["TableName"] == "stack-wecare-digital-RateLimitTable"
            assert set(kw["Key"]) == {"id"}
            assert int(kw["ExpressionAttributeValues"][":exp"]["N"]) > time.time()
            return {"Attributes": {"messageCount": {"N": str(m.counts[key])}}}

    m._ddb_client = FakeDDB()
    m._cached_dispatch = lambda op, payload: m.dispatched.append(op) or {"ok": True}
    return m


def ev(ip="1.2.3.4", origin="https://wecare.digital", body=None):
    return {
        "requestContext": {"http": {"method": "POST", "path": "/vayulok/environment", "sourceIp": ip}},
        "headers": {"origin": origin},
        "body": json.dumps(body if body is not None else {"operation": "air_current", "latitude": 28.6, "longitude": 77.2}),
    }


def test_defaults(monkeypatch):
    monkeypatch.delenv("VAYULOK_DAILY_IP_CAP", raising=False)
    monkeypatch.delenv("VAYULOK_DAILY_GLOBAL_CAP", raising=False)
    spec = importlib.util.spec_from_file_location("vl_defaults", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    assert (m.DAILY_IP_CAP, m.DAILY_GLOBAL_CAP) == (20, 500)


def test_nonpositive_cap_is_not_unlimited(monkeypatch):
    monkeypatch.setenv("VAYULOK_DAILY_IP_CAP", "0")
    spec = importlib.util.spec_from_file_location("vl_zero", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    assert m.DAILY_IP_CAP == 20


def test_under_cap_behaves_as_before(mod):
    r = mod.handler(ev(), None)
    assert r["statusCode"] == 200 and mod.dispatched == ["air_current"]


def test_per_ip_cap_returns_429_with_retry_after(mod):
    assert [mod.handler(ev(), None)["statusCode"] for _ in range(3)] == [200] * 3
    r = mod.handler(ev(), None)
    assert r["statusCode"] == 429 and int(r["headers"]["Retry-After"]) > 0
    assert len(mod.dispatched) == 3
    assert mod.handler(ev(ip="9.9.9.9"), None)["statusCode"] == 200


def test_global_cap_returns_429_across_ips(mod):
    codes = [mod.handler(ev(ip=f"10.0.0.{i}"), None)["statusCode"] for i in range(7)]
    assert codes == [200] * 5 + [429] * 2
    assert len(mod.dispatched) == 5


def test_fails_closed_when_counter_unavailable(mod):
    mod.fail = True
    r = mod.handler(ev(), None)
    assert r["statusCode"] == 503 and mod.dispatched == []


def test_bad_origin_and_invalid_requests_do_not_consume_budget(mod):
    assert mod.handler(ev(origin="https://evil.example"), None)["statusCode"] == 403
    assert mod.handler(ev(body={"operation": "nope"}), None)["statusCode"] == 400
    assert mod.counts == {}


def test_weather_current_sends_language_code_and_minutes_omits_it(monkeypatch):
    spec = importlib.util.spec_from_file_location("vl_weather_ops", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    seen = []
    monkeypatch.setattr(m, "_google_json", lambda url, **kw: (seen.append(url), {"ok": True})[1])
    place = {"latitude": 28.6139, "longitude": 77.2090, "regionCode": "IN"}
    m._dispatch("weather_current", place)
    m._dispatch("weather_minutes", place)
    assert "languageCode=en" in seen[0]
    assert "forecast/minutes:lookup" in seen[1]
    assert "languageCode" not in seen[1]
    assert "unitsSystem=METRIC" in seen[1]


def test_snapshot_returns_all_three_and_isolates_failure(monkeypatch):
    spec = importlib.util.spec_from_file_location("vl_snapshot", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setattr(m, "_google_key", lambda: "stub")

    def fake_dispatch(op, payload):
        if op == "weather_minutes":
            raise m.ProviderFailure(502)
        return {"op": op}

    monkeypatch.setattr(m, "_cached_dispatch", fake_dispatch)
    out = m._snapshot({"latitude": 28.6139, "longitude": 77.2090, "regionCode": "IN"})
    assert out["air_current"] == {"op": "air_current"}
    assert out["weather_current"] == {"op": "weather_current"}
    assert out["weather_minutes"] is None
    assert out["partial"] is True
    assert out["errors"] == {"weather_minutes": "failed"}


def test_shared_ddb_cache_hit_and_fail_open(monkeypatch):
    spec = importlib.util.spec_from_file_location("vl_cache", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    store = {}
    calls = []

    class CacheDDB:
        def get_item(self, **kw):
            item = store.get(kw["Key"]["id"]["S"])
            return {"Item": item} if item else {}

        def put_item(self, **kw):
            store[kw["Item"]["id"]["S"]] = kw["Item"]

    m._ddb_client = CacheDDB()
    monkeypatch.setattr(m, "_dispatch", lambda op, p: (calls.append(op), {"value": 42})[1])
    first = m._cached_dispatch("weather_minutes", {"latitude": 28.6, "longitude": 77.2, "regionCode": "IN"})
    m._response_cache.clear()  # simulate cold container
    second = m._cached_dispatch("weather_minutes", {"latitude": 28.6, "longitude": 77.2, "regionCode": "IN"})
    assert first == second == {"value": 42}
    assert calls == ["weather_minutes"]

    # Cache failure must fail open
    class BrokenDDB:
        def get_item(self, **kw):
            raise RuntimeError("denied")

        def put_item(self, **kw):
            raise RuntimeError("denied")

    m._ddb_client = BrokenDDB()
    m._response_cache.clear()
    third = m._cached_dispatch("weather_minutes", {"latitude": 28.6, "longitude": 77.2, "regionCode": "IN"})
    assert third == {"value": 42}
    assert len(calls) == 2


def test_ip_counter_hashes_client_ip(mod):
    assert mod.handler(ev(ip="203.0.113.77"), None)["statusCode"] == 200
    assert all("203.0.113.77" not in k for k in mod.counts)
    assert any(k.startswith("vayulok-env:ip:") for k in mod.counts)


def test_monthly_sku_cap_counts_only_cache_misses(monkeypatch):
    monkeypatch.setenv("VAYULOK_ENFORCE_MONTHLY_SKU_CAPS", "true")
    monkeypatch.setenv("VAYULOK_MONTHLY_AIR_CAP", "2")
    monkeypatch.setenv("VAYULOK_COARSE_CACHE_GRID", "true")
    spec = importlib.util.spec_from_file_location("vl_monthly", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    store, counts, upstream = {}, {}, []

    class MonthlyDDB:
        def get_item(self, **kw):
            it = store.get(kw["Key"]["id"]["S"])
            return {"Item": it} if it else {}

        def put_item(self, **kw):
            store[kw["Item"]["id"]["S"]] = kw["Item"]

        def update_item(self, **kw):
            k = kw["Key"]["id"]["S"]
            inc = int(kw["ExpressionAttributeValues"][":inc"]["N"])
            counts[k] = counts.get(k, 0) + inc
            return {"Attributes": {"messageCount": {"N": str(counts[k])}}}

    m._ddb_client = MonthlyDDB()
    monkeypatch.setattr(m, "_dispatch", lambda op, p: (upstream.append(op), {"aqi": 120})[1])
    # First city: cache miss -> upstream count 1
    assert m._cached_dispatch("air_current", {"latitude": 28.6139, "longitude": 77.2090, "regionCode": "IN"}) == {"aqi": 120}
    # Nearby point within ~500m hits the same 0.02-deg coarse grid -> cache hit, 0 new upstream count!
    m._response_cache.clear()
    assert m._cached_dispatch("air_current", {"latitude": 28.6148, "longitude": 77.2102, "regionCode": "IN"}) == {"aqi": 120}
    assert len(upstream) == 1
    # Second distinct city -> upstream count 2 (at cap)
    assert m._cached_dispatch("air_current", {"latitude": 19.0760, "longitude": 72.8777, "regionCode": "IN"}) == {"aqi": 120}
    # Third distinct city -> exceeds monthly Air free-tier cap (MonthlyCapExceeded)
    with pytest.raises(m.MonthlyCapExceeded):
        m._cached_dispatch("air_current", {"latitude": 12.9716, "longitude": 77.5946, "regionCode": "IN"})
    # Cached cities STILL resolve for free even after monthly cap is reached!
    m._response_cache.clear()
    assert m._cached_dispatch("air_current", {"latitude": 28.6139, "longitude": 77.2090, "regionCode": "IN"}) == {"aqi": 120}
    assert len(upstream) == 2


def test_regional_language_code_supported_and_omitted_on_minutes(monkeypatch):
    spec = importlib.util.spec_from_file_location("vl_lang", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    urls, bodies = [], []
    monkeypatch.setattr(m, "_google_json", lambda url, **kw: (urls.append(url), bodies.append(kw.get("body")), {"ok": True})[2])
    req = {"latitude": 22.5726, "longitude": 88.3639, "regionCode": "IN", "languageCode": "hi-IN"}
    m._dispatch("weather_current", req)
    m._dispatch("air_current", req)
    m._dispatch("weather_minutes", req)
    assert "languageCode=hi" in urls[0]
    assert bodies[1]["languageCode"] == "hi"
    assert "languageCode" not in urls[2]
    with pytest.raises(ValueError):
        m._language_code({"languageCode": "xx"})
