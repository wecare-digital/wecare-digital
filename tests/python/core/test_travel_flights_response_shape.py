"""Response envelope of /travel/flights: {results, airlines, errors, shown, total} plus legacy counts."""
import importlib.util
import json
import pathlib

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"
KNOWN = {"marketing_airline", "operating_airline", "operating_airline_type", "flight_number",
         "origin", "destination", "departs_at", "arrives_at", "duration", "booking_infos"}


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("TRAVEL_MAX_OFFERS", "150")
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "false")
    spec = importlib.util.spec_from_file_location("travel_flights_shape_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setattr(m, "_customer_search_authenticated", lambda event: True)
    return m


def _offer(i, price):
    flight = {"marketing_airline": "BA", "flight_number": str(i), "aircraft": "320", "mystery": "x",
              "origin": {"airport": "LHR", "terminal": "5", "city": "London"},
              "destination": {"airport": "CDG"},
              "departs_at": "2099-01-01T10:00:00Z", "arrives_at": "2099-01-01T12:00:00Z", "duration": "01:20",
              "booking_infos": [{"travel_class": "ECONOMY", "fare_basis": "Q", "seats_remaining": 3}]}
    fare = {"currency": "GBP", "price_per_adult": {"total_fare": 1}, "restrictions": {},
            "itinerary_price": {"total_fare": price, "tax": 10, "full_tax_details": [{"amount": 1}] * 10}}
    if price is None:
        del fare["itinerary_price"]["total_fare"]
    return {"bounds": [{"duration": "01:20", "flights": [flight], "included_checked_bags": [{"type": "piece"}]}],
            "fare": fare, "merchant": "BA", "deep_link": "https://example.com/" + "z" * 200,
            "fare_family_information": {"fare_family": "x" * 300}, "discounted_fare": True}


def _call(mod, monkeypatch, results):
    mod.FLIGHTS_CACHE._items.clear()
    monkeypatch.setattr(mod, "_get", lambda path, timeout=None: (
        (200, {"data": [{"iataCode": "BA", "businessName": "BRITISH AIRWAYS"}]}) if "/airlines" in path
        else (200, {"results": results})))
    return mod.handler({
        "rawPath": "/travel/flights", "headers": {"origin": "https://wecare.digital"},
        "requestContext": {"http": {"method": "GET", "sourceIp": "203.0.113.9"}},
        "queryStringParameters": {"origins": "LON", "destinations": "PAR", "dates": "2099-01-01"}}, None)


def test_thousand_offers_stay_under_a_megabyte_with_envelope(mod, monkeypatch):
    results = [_offer(i, 5000 - i) for i in range(1000)] + [_offer(9000 + i, None) for i in range(3)]
    reply = _call(mod, monkeypatch, results)
    assert reply["statusCode"] == 200
    assert len(reply["body"].encode()) < 1_000_000
    body = json.loads(reply["body"])
    assert set(body) == {"results", "airlines", "errors", "shown", "total", "counts", "fetchedAt", "tflId"}
    assert body["shown"] == 150 and body["total"] == 1003
    assert body["counts"] == {"shown": 150, "total": 1003}
    assert body["airlines"] == {"BA": "British Airways"}
    fares = [r["fare"]["itinerary_price"]["total_fare"] for r in body["results"]]
    assert fares == sorted(fares) and fares[0] == 4001


def test_projection_drops_unknown_fields(mod, monkeypatch):
    body = json.loads(_call(mod, monkeypatch, [_offer(1, 100)])["body"])
    offer = body["results"][0]
    assert set(offer) == {"bounds", "merchant", "fare", "deep_link"}
    assert set(offer["bounds"][0]) == {"duration", "flights"}
    flight = offer["bounds"][0]["flights"][0]
    assert set(flight) <= KNOWN
    assert flight["booking_infos"] == [{"travel_class": "ECONOMY"}]
    assert set(offer["fare"]) == {"currency", "itinerary_price"}
    assert offer["fare"]["itinerary_price"] == {"total_fare": 100, "tax": 10}


def test_unpriced_offers_are_last_and_empty_search_is_compatible(mod, monkeypatch):
    body = json.loads(_call(mod, monkeypatch, [_offer(1, None), _offer(2, 50)])["body"])
    assert "total_fare" in body["results"][0]["fare"]["itinerary_price"]
    assert "total_fare" not in body["results"][1]["fare"]["itinerary_price"]
    empty = json.loads(_call(mod, monkeypatch, [])["body"])
    assert empty["results"] == [] and empty["shown"] == 0 and empty["total"] == 0
