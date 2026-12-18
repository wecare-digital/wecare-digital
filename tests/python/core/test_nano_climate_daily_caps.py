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
