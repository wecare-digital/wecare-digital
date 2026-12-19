"""Projection, cheapest-N cap and response size for the travel-flights Lambda."""
import importlib.util
import json
import sys
import types
from pathlib import Path

import pytest

HANDLER = Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"


@pytest.fixture()
def tf(monkeypatch):
    fake = types.ModuleType("boto3")
    fake.client = lambda *a, **k: object()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    spec = importlib.util.spec_from_file_location("travel_flights_handler", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def offer(i, fare=None, extra=True):
    result = {
        "merchant": "AI",
        "deep_link": f"https://example.com/{i}",
        "bounds": [{
            "duration": "02:10",
            "included_checked_bags": [{"type": "piece", "quantity": 1, "applicable_legs": [1]}],
            "flights": [{
                "marketing_airline": "AI", "operating_airline": "AI", "operating_airline_type": "IATA",
                "flight_number": str(100 + i), "aircraft": "320",
                "origin": {"airport": "DEL", "terminal": "3", "city": "x"},
                "destination": {"airport": "BOM", "terminal": "2"},
                "departs_at": "2030-01-01T06:00:00+05:30", "arrives_at": "2030-01-01T08:10:00+05:30",
                "duration": "02:10", "stops": [{"iata_code": "XXX"}],
                "booking_infos": [{"travel_class": "ECONOMY", "fare_basis": "Q1", "booking_code": "Q",
                                   "seats_remaining": 4}],
            }],
        }],
        "fare": {"currency": "INR", "restrictions": {"conditions": []},
                 "price_per_adult": {"total_fare": 1},
                 "itinerary_price": {"total_fare": fare, "tax": 500, "full_tax_details": [{"amount": 1}]}},
        "fare_family_information": {"fare_family": "SAVER"},
        "discounted_fare": True,
    }
    if fare is None:
        del result["fare"]["itinerary_price"]["total_fare"]
    return result


def test_projection_drops_unknown_fields(tf):
    out = tf._project_result(offer(1, 1000))
    assert set(out) == {"bounds", "fare", "merchant", "deep_link"}
    assert set(out["bounds"][0]) == {"duration", "flights"}
    flight = out["bounds"][0]["flights"][0]
    assert set(flight) == {"marketing_airline", "operating_airline", "operating_airline_type", "flight_number",
                           "origin", "destination", "departs_at", "arrives_at", "duration", "booking_infos"}
    assert flight["origin"] == {"airport": "DEL", "terminal": "3"}
    assert flight["booking_infos"] == [{"travel_class": "ECONOMY"}]
    assert out["fare"] == {"currency": "INR", "itinerary_price": {"total_fare": 1000, "tax": 500}}


def test_projection_tolerates_missing_and_malformed(tf):
    assert tf._project_result({}) == {"bounds": [], "fare": {}}
    assert tf._project_result(None) == {"bounds": [], "fare": {}}
    out = tf._project_result({"bounds": [{"flights": [{"origin": {"airport": "DEL"}}]}]})
    assert out["bounds"][0]["flights"][0]["origin"] == {"airport": "DEL"}


def test_sorted_ascending_unpriced_last_and_capped(tf):
    items = [tf._project_result(offer(i, f)) for i, f in enumerate([300, None, 100, 200, 100])]
    kept = tf._cheapest(items, 4)
    fares = [tf._total_fare(r) for r in kept]
    assert fares == [100.0, 100.0, 200.0, 300.0]
    assert [tf._total_fare(r) for r in tf._cheapest(items, 10)][-1] is None


def test_thousand_offer_response_under_one_megabyte(tf, monkeypatch):
    raw = [offer(i, 5000 - i) for i in range(1000)]
    raw += [offer(2000 + i, None) for i in range(5)]
    monkeypatch.setattr(tf, "_get", lambda path, timeout=None: (200, {"results": raw, "errors": {"XX": "none"}}))
    monkeypatch.setattr(tf, "_airline_names", lambda results: {"AI": "Air India"})
    monkeypatch.setattr(tf, "_enforce_daily_caps", lambda event: None)
    event = {"queryStringParameters": {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"}}
    response = tf._flights(event)
    assert response["statusCode"] == 200
    assert len(response["body"].encode()) < 1_000_000
    body = json.loads(response["body"])
    assert body["shown"] == 150 and body["total"] == 1005
    assert set(body) == {"results", "airlines", "errors", "shown", "total"}
    fares = [r["fare"]["itinerary_price"]["total_fare"] for r in body["results"]]
    assert fares == sorted(fares) and fares[0] == 4001


def test_airline_names_computed_from_kept_offers(tf, monkeypatch):
    seen = []
    monkeypatch.setattr(tf, "_airline_names", lambda results: seen.append(len(results)) or {})
    monkeypatch.setattr(tf, "_get", lambda path, timeout=None: (200, {"results": [offer(i, i + 1) for i in range(400)]}))
    monkeypatch.setattr(tf, "_enforce_daily_caps", lambda event: None)
    tf._flights({"queryStringParameters": {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"}})
    assert seen == [150]


def test_empty_results_backward_compatible(tf, monkeypatch):
    monkeypatch.setattr(tf, "_get", lambda path, timeout=None: (200, {"results": []}))
    monkeypatch.setattr(tf, "_enforce_daily_caps", lambda event: None)
    body = json.loads(tf._flights({"queryStringParameters": {
        "origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"}})["body"])
    assert body == {"results": [], "airlines": {}, "errors": {}, "shown": 0, "total": 0}
