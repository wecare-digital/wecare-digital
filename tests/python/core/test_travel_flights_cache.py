"""In-memory flight (60 s) and place (24 h) caches: hits, expiry, LRU, and what a hit skips."""
import importlib.util
import json
import pathlib
import sys
import types

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"


@pytest.fixture
def tf(monkeypatch):
    fake = types.ModuleType("boto3")
    fake.client = lambda *a, **k: object()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "true")
    spec = importlib.util.spec_from_file_location("travel_cache_under_test", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "_customer_search_authenticated", lambda event: True)
    return module


class Clock:
    def __init__(self, t=1_000_000.0):
        self.t = t

    def __call__(self):
        return self.t


def _flight_event(**extra):
    params = {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01", **extra}
    return {"rawPath": "/travel/flights", "headers": {"sec-fetch-site": "same-origin"},
            "requestContext": {"http": {"method": "GET", "sourceIp": "198.51.100.4"}},
            "queryStringParameters": params}


def _wire(tf, monkeypatch):
    calls = {"upstream": 0, "bumps": []}

    def get(path, timeout=None):
        if "/airlines" in path:
            return 200, {"data": []}
        calls["upstream"] += 1
        return 200, {"results": [{"bounds": [], "fare": {"currency": "INR", "itinerary_price": {"total_fare": 100}},
                                  "merchant": "AI"}]}

    def bump(counter_id, now, ttl=0):
        calls["bumps"].append(counter_id)
        return 1

    monkeypatch.setattr(tf, "_get", get)
    monkeypatch.setattr(tf, "_bump", bump)
    return calls


def test_cache_key_sorted_and_ignores_tfl_id(tf):
    assert tf._cache_key("b=2&a=1&tfl_id=abcdefgh") == tf._cache_key("a=1&b=2")


def test_flights_hit_skips_upstream_and_daily_cap_but_counts_burst(tf, monkeypatch):
    calls = _wire(tf, monkeypatch)
    first = json.loads(tf.handler(_flight_event(), None)["body"])
    assert calls["upstream"] == 1
    daily_after_first = [b for b in calls["bumps"] if ":ipmin:" not in b]
    second = json.loads(tf.handler(_flight_event(), None)["body"])
    assert calls["upstream"] == 1
    assert [b for b in calls["bumps"] if ":ipmin:" not in b] == daily_after_first
    assert sum(":ipmin:" in b for b in calls["bumps"]) == 2
    first.pop("tflId"), second.pop("tflId")
    assert first == second and first["fetchedAt"].endswith("Z")


def test_hit_is_still_rate_limited(tf, monkeypatch):
    calls = _wire(tf, monkeypatch)
    tf.handler(_flight_event(), None)
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 999)
    assert tf.handler(_flight_event(), None)["statusCode"] == 429
    assert calls["upstream"] == 1


def test_flights_entry_expires_after_60s(tf, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(tf.time, "time", clock)
    calls = _wire(tf, monkeypatch)
    tf.handler(_flight_event(), None)
    clock.t += 59
    tf.handler(_flight_event(), None)
    assert calls["upstream"] == 1
    clock.t += 1
    tf.handler(_flight_event(), None)
    assert calls["upstream"] == 2


def test_different_query_is_a_miss(tf, monkeypatch):
    calls = _wire(tf, monkeypatch)
    tf.handler(_flight_event(), None)
    tf.handler(_flight_event(adults="2"), None)
    assert calls["upstream"] == 2


def test_errors_are_not_cached(tf, monkeypatch):
    calls = {"n": 0}
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)

    def get(path, timeout=None):
        calls["n"] += 1
        return 503, {}
    monkeypatch.setattr(tf, "_get", get)
    tf.handler(_flight_event(), None)
    tf.handler(_flight_event(), None)
    assert calls["n"] == 2 and len(tf.FLIGHTS_CACHE) == 0


def test_lru_evicts_least_recently_used(tf, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(tf.time, "time", clock)
    cache = tf._TTLCache(60, 3)
    for k in "abc":
        cache.put(k, k)
    assert cache.get("a") == "a"  # a is now most recent
    cache.put("d", "d")
    assert cache.get("b") is None and cache.get("a") == "a" and cache.get("d") == "d"
    assert len(cache) == 3


def test_cache_sizes(tf):
    assert (tf.FLIGHTS_CACHE.ttl, tf.FLIGHTS_CACHE.max_entries) == (60, 200)
    assert (tf.PLACES_CACHE.ttl, tf.PLACES_CACHE.max_entries) == (86400, 2000)


def test_places_cached_for_a_day(tf, monkeypatch):
    clock = Clock()
    monkeypatch.setattr(tf.time, "time", clock)
    calls = {"n": 0}

    def get(path, timeout=None):
        calls["n"] += 1
        return 200, {"data": [{"id": "CPAR", "subType": "CITY", "iataCode": "PAR", "name": "PARIS"}]}
    monkeypatch.setattr(tf, "_get", get)
    event = {"rawPath": "/travel/places", "headers": {"sec-fetch-site": "same-origin"},
             "requestContext": {"http": {"method": "GET"}}, "queryStringParameters": {"keyword": "Paris"}}
    first = tf.handler(event, None)["body"]
    clock.t += 86399
    assert tf.handler(event, None)["body"] == first and calls["n"] == 1
    clock.t += 1
    tf.handler(event, None)
    assert calls["n"] == 2


def test_f009_direct_search_shares_limits_without_http_override(tf, monkeypatch):
    calls = _wire(tf, monkeypatch)
    params = _flight_event()["queryStringParameters"]
    digest = "a" * 64
    event = {"f009SenderDigest": digest, "queryStringParameters": params}
    assert tf.handler(event, None)["statusCode"] == 200
    assert any(":ipmin:" in key for key in calls["bumps"])
    assert any(":ip:wa-" + digest in key for key in calls["bumps"])
    assert any(":global:" in key for key in calls["bumps"])
    public = dict(_flight_event(), f009SenderDigest=digest)
    assert not tf._whatsapp_search(public)
    assert tf._search_visitor(public) == tf._source_ip(public)
    public["headers"] = {}
    assert tf.handler(public, None)["statusCode"] == 403
    assert tf.handler(dict(event, f009SenderDigest="invalid"), None)["statusCode"] == 404
    monkeypatch.setattr(tf, "_cap_enforced", lambda: False)
    assert tf.handler(event, None)["statusCode"] == 503
    assert calls["upstream"] == 1


def test_f009_airport_lookup_is_private_and_limited(tf, monkeypatch):
    calls = _wire(tf, monkeypatch)
    monkeypatch.setattr(tf, "_get", lambda path: (200, {"data": [{"iataCode": "LHR", "name": "Heathrow"}]}))
    event = {"f009SenderDigest": "a"*64, "queryStringParameters": {"keyword": "London", "subType": "AIRPORT"}}
    response = tf.handler(event, None)
    assert response["statusCode"] == 200 and "LHR" in response["body"]
    assert any("wa-places" in key for key in calls["bumps"])
    assert tf.handler(dict(event, requestContext={}), None)["statusCode"] == 404
    monkeypatch.setattr(tf, "_cap_enforced", lambda: False)
    assert tf.handler(event, None)["statusCode"] == 503

def test_http_search_without_customer_stops_before_upstream(tf, monkeypatch):
    monkeypatch.setattr(tf, "_customer_search_authenticated", lambda event: False)
    calls = _wire(tf, monkeypatch)
    response = tf.handler(_flight_event(), None)
    assert response["statusCode"] == 401
    assert json.loads(response["body"]) == {"error": "VERIFICATION_REQUIRED"}


def test_customer_verifier_uses_shared_auth_and_fails_closed(tf, monkeypatch):
    import types
    package = types.ModuleType("lambda_utils")
    auth = types.ModuleType("lambda_utils.customer_auth")
    class Denied(PermissionError):
        pass
    auth.CustomerNotAuthenticated = Denied
    def reject(event):
        raise Denied()
    auth.authenticate = reject
    monkeypatch.setitem(sys.modules, "lambda_utils", package)
    monkeypatch.setitem(sys.modules, "lambda_utils.customer_auth", auth)
    # The fixture's transport stand-in is replaced by the actual function for this test.
    spec = importlib.util.spec_from_file_location("travel_auth_contract", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert not module._customer_search_authenticated({})
    auth.authenticate = lambda event: types.SimpleNamespace(customer_id="verified-customer")
    assert module._customer_search_authenticated({})
