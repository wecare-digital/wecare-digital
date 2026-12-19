"""Offline tests for the travel-flights response projection. No AWS or network calls."""
import importlib.util
import json
import pathlib

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"
BIG = {"blob": "x" * 400}
DROPPED_FLIGHT = ("aircraft", "stops", "extra")
DROPPED_OFFER = ("fare_family_information", "commercial_fare_families", "discounted_fare", "extra")
DROPPED_FARE = ("price_per_adult", "price_per_ptc", "restrictions")


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-east-1")  # client creation needs a region, not credentials
    monkeypatch.delenv("TRAVEL_MAX_OFFERS", raising=False)
    monkeypatch.delenv("TRAVEL_DAILY_CAP_ENFORCE", raising=False)
    spec = importlib.util.spec_from_file_location("travel_flights_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    m.lookups = []
    m._flight_query = lambda params: "q"
    return m


def _flight(i, leg):
    return {
        "marketing_airline": "AI", "operating_airline": "6E", "operating_airline_type": "IATA",
        "flight_number": str(100 + leg), "aircraft": "320", "stops": [BIG], "extra": BIG,
        "origin": {"airport": "DEL", "terminal": "3", "city": "Delhi"},
        "destination": {"airport": "BOM", "city": "Mumbai"},
        "departs_at": "2030-01-01T06:00:00+05:30", "arrives_at": "2030-01-01T08:00:00+05:30",
        "duration": "02:00",
        "booking_infos": [{"travel_class": "ECONOMY", "fare_basis": "Y" * 50, "booking_code": "Y", "ptc": "ADT"}],
    }


def _offer(merchant, n, price):
    price_block = {"total_fare": price, "tax": 10, "full_tax_details": [BIG] * 5, "yq_yr_tax": 3}
    return {
        "merchant": merchant, "deep_link": f"https://example.com/{merchant}/{n}",
        "fare_family_information": BIG, "commercial_fare_families": ["A"], "discounted_fare": True, "extra": BIG,
        "bounds": [
            {"duration": "05:00", "included_checked_bags": [BIG], "bound_price": BIG,
             "flights": [_flight(n, leg) for leg in range(3)]}
            for _ in range(2)
        ],
        "fare": {
            "currency": "INR", "itinerary_price": price_block, "price_per_adult": price_block,
            "price_per_ptc": {f"P{k}": price_block for k in range(9)},
            "restrictions": {"conditions": [BIG] * 20},
        },
    }


def _upstream(merchants=20, per=20):
    results = [_offer(f"M{m:02d}", n, 1000 + ((m * 37 + n * 11) % 400) * 3 + m * 0.01)
               for m in range(merchants) for n in range(per)]
    return {"results": results, "errors": {"ZZ": "no results"}, "meta": {"carriers": BIG}}


def _call(mod, upstream):
    mod._get = lambda path, timeout=None: (200, upstream) if path.startswith("/api/v3/search/") else mod.lookups.append(path) or (200, {"data": []})
    event = {"rawPath": "/travel/flights", "requestContext": {"http": {"method": "GET"}},
             "headers": {"origin": "https://wecare.digital"}, "queryStringParameters": {}}
    response = mod.handler(event, None)
    assert response["statusCode"] == 200
    return response, json.loads(response["body"])


def test_fixture_is_large_and_projection_is_under_1mb(mod):
    upstream = _upstream()
    assert len(json.dumps(upstream)) > 3_000_000
    response, body = _call(mod, upstream)
    assert len(response["body"].encode("utf-8")) < 1_000_000
    assert body["counts"] == {"total": 400, "shown": 150}
    assert len(body["results"]) == 150
    assert body["errors"] == {"ZZ": "no results"}


def test_cheapest_offers_sorted_by_total_fare(mod):
    upstream = _upstream()
    _, body = _call(mod, upstream)
    shown = [o["fare"]["itinerary_price"]["total_fare"] for o in body["results"]]
    assert shown == sorted(shown)
    everything = sorted(o["fare"]["itinerary_price"]["total_fare"] for o in upstream["results"])
    assert shown == everything[:150]


def test_projected_shape_keeps_ui_fields_and_drops_the_rest(mod):
    _, body = _call(mod, _upstream(2, 2))
    offer = body["results"][0]
    assert set(offer) == {"bounds", "fare", "merchant", "deep_link"}
    assert set(offer["fare"]) == {"currency", "itinerary_price"}
    assert offer["fare"]["currency"] == "INR"
    assert set(offer["fare"]["itinerary_price"]) == {"total_fare", "tax"}
    assert offer["fare"]["itinerary_price"]["tax"] == 10
    bound = offer["bounds"][0]
    assert set(bound) == {"duration", "flights"} and bound["duration"] == "05:00"
    assert len(bound["flights"]) == 3
    flight = bound["flights"][0]
    assert set(flight) == {"marketing_airline", "operating_airline", "operating_airline_type", "flight_number",
                           "origin", "destination", "departs_at", "arrives_at", "duration", "booking_infos"}
    assert flight["origin"] == {"airport": "DEL", "terminal": "3"}
    assert flight["destination"] == {"airport": "BOM"}
    assert flight["booking_infos"] == [{"travel_class": "ECONOMY"}]
    text = json.dumps(body["results"])
    for name in DROPPED_FLIGHT + DROPPED_OFFER + DROPPED_FARE + ("full_tax_details", "yq_yr_tax", "bound_price",
                                                                   "included_checked_bags", "fare_basis", "city"):
        assert f'"{name}"' not in text


def test_counts_when_under_cap_and_env_cap_is_clamped(mod, monkeypatch):
    _, body = _call(mod, _upstream(2, 3))
    assert body["counts"] == {"total": 6, "shown": 6}
    monkeypatch.setenv("TRAVEL_MAX_OFFERS", "25")
    assert mod._max_offers() == 25
    monkeypatch.setenv("TRAVEL_MAX_OFFERS", "1")
    assert mod._max_offers() == 10
    monkeypatch.setenv("TRAVEL_MAX_OFFERS", "99999")
    assert mod._max_offers() == 500
    monkeypatch.setenv("TRAVEL_MAX_OFFERS", "junk")
    assert mod._max_offers() == 150
    monkeypatch.setenv("TRAVEL_MAX_OFFERS", "25")
    _, body = _call(mod, _upstream())
    assert body["counts"] == {"total": 400, "shown": 25}


def test_airline_lookup_uses_only_projected_results(mod):
    upstream = _upstream(2, 2)
    upstream["results"][0]["merchant"] = "QQ"  # priced highest of the lot, so it is capped out
    upstream["results"][0]["fare"]["itinerary_price"]["total_fare"] = 10**9
    upstream["results"] += [_offer("M00", n, 5000 + n) for n in range(30)]
    upstream["results"][-1]["bounds"][0]["flights"][0]["marketing_airline"] = "ZQ"
    upstream["results"][-1]["fare"]["itinerary_price"]["total_fare"] = 10**9 + 1
    import os
    os.environ["TRAVEL_MAX_OFFERS"] = "10"
    try:
        _, body = _call(mod, upstream)
    finally:
        del os.environ["TRAVEL_MAX_OFFERS"]
    assert body["counts"]["shown"] == 10
    queried = ",".join(mod.lookups)
    assert "QQ" not in queried and "ZQ" not in queried
    assert "AI" in queried


def test_empty_and_malformed_results(mod):
    _, body = _call(mod, {"results": [], "errors": {}})
    assert body["results"] == [] and body["counts"] == {"total": 0, "shown": 0}
    _, body = _call(mod, {"results": [{"merchant": "AI"}, "junk"]})
    assert body["counts"]["total"] == 1
