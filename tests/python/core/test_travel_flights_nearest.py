"""GET /travel/nearest-airports: validation, upstream query, projection, caps, no coordinate logs."""
import importlib.util
import json
import logging
import pathlib
import sys
import types
import urllib.parse

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"
UPSTREAM = {"meta": {"count": 2}, "data": [
    {"type": "location", "subType": "AIRPORT", "id": "ALCY", "name": "LONDON CITY", "detailedName": "LONDON/GB:LONDON CITY",
     "iataCode": "LCY", "geoCode": {"latitude": 51.5, "longitude": 0.05},
     "address": {"cityName": "LONDON", "cityCode": "LON", "countryName": "UNITED KINGDOM", "countryCode": "GB"},
     "distance": {"value": 12, "unit": "KM"}, "relevance": 12.3, "analytics": {"flights": {"score": 9}}},
    {"id": "ALHR", "name": "HEATHROW", "iataCode": "LHR", "address": {"cityName": "LONDON", "countryName": "UNITED KINGDOM"},
     "distance": {"value": 23, "unit": "KM"}},
]}


@pytest.fixture
def tf(monkeypatch):
    fake = types.ModuleType("boto3")
    fake.client = lambda *a, **k: object()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "true")
    spec = importlib.util.spec_from_file_location("travel_nearest_under_test", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def event(lat="51.5074", lon="-0.1278", headers=None):
    return {"rawPath": "/travel/nearest-airports",
            "headers": {"sec-fetch-site": "same-origin"} if headers is None else headers,
            "requestContext": {"http": {"method": "GET", "sourceIp": "198.51.100.4"}},
            "queryStringParameters": {"lat": lat, "lon": lon}}


def wire(tf, monkeypatch, status=200, body=UPSTREAM):
    state = {"paths": [], "ids": [], "counts": {}}

    def get(path, timeout=None):
        state["paths"].append(path)
        return status, body

    def bump(counter_id, now, ttl=0):
        state["ids"].append(counter_id)
        state["counts"][counter_id] = state["counts"].get(counter_id, 0) + 1
        return state["counts"][counter_id]
    monkeypatch.setattr(tf, "_get", get)
    monkeypatch.setattr(tf, "_bump", bump)
    return state


def test_upstream_query_matches_skill(tf, monkeypatch):
    state = wire(tf, monkeypatch)
    tf.handler(event(), None)
    path, qs = state["paths"][0].split("?", 1)
    assert path == "/v1/reference-data/locations/airports"
    params = dict(urllib.parse.parse_qsl(qs))
    assert params == {"latitude": "51.507400", "longitude": "-0.127800", "radius": "100",
                      "sort": "distance", "page[limit]": "5"}


def test_projection_uses_documented_fields_only(tf, monkeypatch):
    wire(tf, monkeypatch)
    body = json.loads(tf.handler(event(), None)["body"])
    assert body == {"airports": [
        {"id": "ALCY", "iataCode": "LCY", "name": "LONDON CITY", "cityName": "LONDON",
         "countryName": "UNITED KINGDOM", "distanceKm": 12},
        {"id": "ALHR", "iataCode": "LHR", "name": "HEATHROW", "cityName": "LONDON",
         "countryName": "UNITED KINGDOM", "distanceKm": 23}]}


@pytest.mark.parametrize("lat,lon", [
    ("", "0"), ("0", ""), ("91", "0"), ("-90.1", "0"), ("0", "180.5"), ("nan", "0"), ("inf", "0"),
    ("1e2", "0"), ("51,5", "0"), ("0x10", "0"), ("12.34.5", "0"),
])
def test_invalid_coordinates_are_400_without_upstream(tf, monkeypatch, lat, lon):
    state = wire(tf, monkeypatch)
    assert tf.handler(event(lat, lon), None)["statusCode"] == 400
    assert state["paths"] == [] and state["ids"] == []


def test_edges_are_accepted(tf, monkeypatch):
    wire(tf, monkeypatch)
    assert tf.handler(event("-90", "180"), None)["statusCode"] == 200
    assert tf.handler(event("90", "-180"), None)["statusCode"] == 200


def test_radius_is_never_zero(tf):
    assert tf.NEAREST_RADIUS_KM > 0


def test_origin_required(tf, monkeypatch):
    wire(tf, monkeypatch)
    assert tf.handler(event(headers={}), None)["statusCode"] == 403
    assert tf.handler(event(headers={"origin": "https://evil.example"}), None)["statusCode"] == 403


def test_daily_cap_50_with_own_prefix(tf, monkeypatch):
    state = wire(tf, monkeypatch)
    monkeypatch.setattr(tf, "_enforce_ip_rate_limit", lambda *a, **k: None)
    for _ in range(50):
        assert tf.handler(event(), None)["statusCode"] == 200
    reply = tf.handler(event(), None)
    assert reply["statusCode"] == 429 and json.loads(reply["body"])["error"] == "daily_cap_exceeded"
    assert all(i.startswith("travel-nearest:ip:198.51.100.4:") for i in state["ids"])


def test_burst_window_applies(tf, monkeypatch):
    state = wire(tf, monkeypatch)
    for _ in range(10):
        assert tf.handler(event(), None)["statusCode"] == 200
    reply = tf.handler(event(), None)
    assert reply["statusCode"] == 429 and json.loads(reply["body"])["error"] == "rate_limited"
    assert any(i.startswith("travel-nearest:ipmin:") for i in state["ids"])


def test_counter_failure_fails_closed(tf, monkeypatch):
    wire(tf, monkeypatch)
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("ddb")))
    assert tf.handler(event(), None)["statusCode"] == 503


def test_upstream_errors_and_no_coordinates_in_logs(tf, monkeypatch, caplog):
    wire(tf, monkeypatch, status=500, body={})
    with caplog.at_level(logging.DEBUG):
        assert tf.handler(event("12.345678", "76.543210"), None)["statusCode"] == 502
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "12.345" not in text and "76.543" not in text
    wire(tf, monkeypatch, status=429, body={})
    assert tf.handler(event(), None)["statusCode"] == 429


def test_empty_data(tf, monkeypatch):
    wire(tf, monkeypatch, body={"meta": {"count": 0}, "data": []})
    assert json.loads(tf.handler(event(), None)["body"]) == {"airports": []}
