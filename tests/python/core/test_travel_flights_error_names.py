"""Merchants that appear only in `errors` still get an airline name, in one batched lookup."""
import importlib.util
import pathlib

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "false")
    spec = importlib.util.spec_from_file_location("travel_flights_errnames_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setattr(m, "_customer_search_authenticated", lambda event: True)
    return m


def _search(mod, monkeypatch, results, errors, known):
    mod.FLIGHTS_CACHE._items.clear()
    calls = []

    def fake_get(path, timeout=None):
        if "/airlines" in path:
            calls.append(path)
            asked = path.split("airlineCodes=")[1].split(",")
            return 200, {"data": [{"iataCode": c, "businessName": known[c]} for c in asked if c in known]}
        return 200, {"results": results, "errors": errors}

    monkeypatch.setattr(mod, "_get", fake_get)
    resp = mod.handler({
        "rawPath": "/travel/flights", "headers": {"origin": "https://wecare.digital"},
        "requestContext": {"http": {"method": "GET", "sourceIp": "203.0.113.9"}},
        "queryStringParameters": {"origins": "DEL", "destinations": "BOM", "dates": "2099-01-01"}}, None)
    import json
    return json.loads(resp["body"]), calls


def test_errors_only_merchant_gets_name_in_one_call(mod, monkeypatch):
    body, calls = _search(mod, monkeypatch, [], {"MS": "931 - outside window", "*": "x"},
                          {"MS": "EGYPTAIR", "6E": "INDIGO"})
    assert body["airlines"] == {"MS": "Egyptair"}
    assert len(calls) == 1 and "MS" in calls[0]


def test_under_150_codes_is_one_call(mod, monkeypatch):
    codes = [chr(65 + i // 26) + chr(65 + i % 26) for i in range(120)]
    body, calls = _search(mod, monkeypatch, [], {c: "120 - none" for c in codes}, {c: "AIR " + c for c in codes})
    assert len(calls) == 1
    assert len(body["airlines"]) == 120


def test_undefined_name_is_skipped(mod, monkeypatch):
    body, _ = _search(mod, monkeypatch, [], {"ZZ": "120 - none"}, {"ZZ": "UNDEFINED"})
    assert body["airlines"] == {}
