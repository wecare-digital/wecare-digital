"""Offline tests for the travel-flights response projection. AWS and Amadeus are fully mocked."""
import importlib.util
import json
import pathlib

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"


@pytest.fixture
def mod(monkeypatch):
    monkeypatch.setenv("TRAVEL_MAX_OFFERS", "150")
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "false")
    spec = importlib.util.spec_from_file_location("travel_flights_handler_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    monkeypatch.setattr(m, "_customer_search_authenticated", lambda event: True)
    return m


def _flight(n: int, airline: str = "BA") -> dict:
    return {
        "marketing_airline": airline, "operating_airline": airline, "operating_airline_type": "IATA",
        "flight_number": str(300 + n),
        "origin": {"airport": "LHR", "terminal": "5", "city": "London", "geo": {"lat": 1.0, "lon": 2.0}},
        "destination": {"airport": "CDG", "terminal": "2C", "city": "Paris"},
        "departs_at": "2027-01-03T21:00:00Z", "arrives_at": "2027-01-03T23:15:00+01:00", "duration": "01:15",
        "booking_infos": [{
            "ptc": "ADT", "priced_ptc": "ADT", "travel_class": "ECONOMY", "cabin_code": "M",
            "booking_code": "N", "fare_basis": "NZ0R", "fare_breakpoint": True,
            "baggage": {"checked": {"pieces": 1, "weight": 23}, "padding": "x" * 200},
        }],
        "debug": "d" * 300,
    }


def _offer(price, n: int = 0, merchant: str = "BA", link: bool = True) -> dict:
    offer = {
        "bounds": [{"duration": "01:15", "flights": [_flight(n, merchant)], "fare_family": "f" * 200},
                   {"duration": "01:10", "flights": [_flight(n + 1, merchant)]}],
        "fare": {
            "currency": "GBP",
            "itinerary_price": {"total_fare": price, "tax": 93.5, "taxes": [{"code": "GB", "amount": 1}] * 12},
            "price_per_adult": {"total_fare": price, "tax": 93.5},
            "fare_families": ["x" * 400] * 5,
        },
        "merchant": merchant,
        "unrelated": "u" * 500,
    }
    if link:
        offer["deep_link"] = "https://example.com/book?id=" + "z" * 300
    return offer


def test_large_search_is_trimmed_and_stays_small(mod):
    results = [_offer(1000 - i * 0.5 if i % 2 else 200 + i, n=i, merchant="BA" if i % 3 else "AF") for i in range(1200)]
    raw = len(json.dumps(results))
    trimmed, found = mod._trim_results(results)
    assert found == 1200
    assert len(trimmed) == 150
    assert raw > 3 * 1024 * 1024, "fixture should be big enough to matter"
    assert len(json.dumps(trimmed, ensure_ascii=False)) < 1024 * 1024
    prices = [o["fare"]["itinerary_price"]["total_fare"] for o in trimmed]
    assert prices == sorted(prices)
    cheapest_of_all = sorted(o["fare"]["itinerary_price"]["total_fare"] for o in results)[:150]
    assert prices == cheapest_of_all


def test_only_fields_the_page_reads_survive(mod):
    (offer,), found = mod._trim_results([_offer(186.51)])
    assert found == 1
    assert set(offer) == {"bounds", "merchant", "fare", "deep_link"}
    assert offer["fare"] == {"currency": "GBP", "itinerary_price": {"total_fare": 186.51, "tax": 93.5}}
    bound = offer["bounds"][0]
    assert set(bound) == {"duration", "flights"}
    flight = bound["flights"][0]
    assert set(flight) == {
        "marketing_airline", "operating_airline", "operating_airline_type", "flight_number",
        "origin", "destination", "departs_at", "arrives_at", "duration", "booking_infos",
    }
    assert flight["origin"] == {"airport": "LHR", "terminal": "5"}
    assert flight["booking_infos"] == [{"travel_class": "ECONOMY"}]
    # Times are passed through exactly as returned (airport-local), never rewritten.
    assert flight["departs_at"] == "2027-01-03T21:00:00Z"
    assert flight["arrives_at"] == "2027-01-03T23:15:00+01:00"


def test_offer_without_deep_link_or_price_is_kept_and_sorted_last(mod):
    priced = _offer(500, link=False)
    unpriced = _offer(1)
    unpriced["fare"]["itinerary_price"].pop("total_fare")
    trimmed, found = mod._trim_results([unpriced, priced])
    assert found == 2
    assert "deep_link" not in trimmed[0]
    assert trimmed[0]["fare"]["itinerary_price"]["total_fare"] == 500
    assert "total_fare" not in trimmed[1]["fare"]["itinerary_price"]


def test_limit_and_non_dict_entries(mod):
    trimmed, found = mod._trim_results([_offer(3, n=3), "junk", _offer(1, n=1), None, _offer(2, n=2)], limit=2)
    assert found == 3
    assert [o["fare"]["itinerary_price"]["total_fare"] for o in trimmed] == [1, 2]


def test_airline_names_still_resolve_from_trimmed_offers(mod, monkeypatch):
    asked = {}

    def fake_get(path, timeout=None):
        asked["path"] = path
        return 200, {"data": [{"iataCode": "BA", "businessName": "BRITISH AIRWAYS"},
                              {"iataCode": "QF", "businessName": "QANTAS AIRWAYS"}]}

    monkeypatch.setattr(mod, "_get", fake_get)
    offer = _offer(100)
    offer["bounds"][0]["flights"][0]["operating_airline"] = "QF"
    trimmed, _ = mod._trim_results([offer])
    names = mod._airline_names(trimmed)
    assert names == {"BA": "British Airways", "QF": "Qantas Airways"}
    assert "QF" in asked["path"] and "BA" in asked["path"]


def test_flights_route_returns_counts_and_trimmed_results(mod, monkeypatch):
    results = [_offer(100 + i, n=i) for i in range(200)]
    monkeypatch.setattr(mod, "_get", lambda path, timeout=None: (
        (200, {"data": []}) if "/airlines" in path else (200, {"results": results, "errors": {"TU": "120 - none"}})
    ))
    event = {
        "rawPath": "/travel/flights", "headers": {"origin": "https://wecare.digital"},
        "requestContext": {"http": {"method": "GET", "sourceIp": "203.0.113.9"}},
        "queryStringParameters": {"origins": "LON", "destinations": "PAR", "dates": "2099-01-01"},
    }
    reply = mod.handler(event, None)
    assert reply["statusCode"] == 200
    body = json.loads(reply["body"])
    assert body["counts"] == {"shown": 150, "total": 200}
    assert len(body["results"]) == 150
    assert body["errors"] == {"TU": "120 - none"}
    assert len(reply["body"].encode()) < 1024 * 1024


def test_whatsapp_passenger_totals_only(mod):
    raw = _offer(43073)
    raw["fare"].update(price_per_adult={"total_fare": 18208, "tax": 4180},
                       price_per_child={"total_fare": 18208},
                       price_per_infant={"total_fare": 6657},
                       price_per_ptc={"INS": {"total_fare": 18208}, "other": "ignored"})
    assert "per_person" not in mod._project_offer(raw)["fare"]
    item = mod._trim_results([raw], whatsapp=True)[0][0]
    assert item["fare"]["per_person"] == {"adults": 18208, "children": 18208, "infants": 6657, "infant_seats": 18208}
    raw["fare"].update(price_per_child={"total_fare": -1}, price_per_infant={"total_fare": 0}, price_per_ptc=None)
    assert mod._project_offer(raw, whatsapp=True)["fare"]["per_person"] == {"adults": 18208, "infants": 0}


@pytest.mark.parametrize("whatsapp", [True, False])
def test_lowest_per_itinerary_and_visible_terms_before_limit(mod, whatsapp):
    def offer(price, bags, refund):
        item = _offer(price)
        item["bounds"][0]["included_checked_bags"] = [
            dict(type="weight", weight_amount=bags, weight_unit="KG", applicable_legs=[1])]
        item["fare"]["restrictions"] = {"conditions": [
            dict(type="refund", applicable_bounds=[1], penalties=[
                dict(allowed_before_departure=refund, amount_per_passenger=50, currency="GBP")])]}
        return item
    rows = [offer(150, 15, True), offer(120, 15, True), offer(125, 15, True),
            offer(165, 23, True), offer(110, 15, False)]
    results, count = mod._trim_results(rows, limit=3, whatsapp=whatsapp)
    assert count == len(results) == 3
    assert [mod._price_of(r) for r in results] == [110, 120, 165]
    assert [r["bounds"][0]["terms"] for r in results] == [
        "Checked baggage: 15 kg · No refund before departure",
        "Checked baggage: 15 kg · Refundable before departure · Fee up to GBP 50 per person",
        "Checked baggage: 23 kg · Refundable before departure · Fee up to GBP 50 per person"]


def test_partial_and_unknown_terms_are_not_promised(mod):
    item = _offer(100)
    bound = item["bounds"][0]
    bound["flights"].append(_flight(2))
    bag = dict(type="piece", quantity=1, applicable_legs=[1])
    bound["included_checked_bags"] = [bag]
    rule = dict(type="refund", applicable_bounds=[1], is_data_available=False,
                penalties=[dict(allowed_before_departure=True)])
    item["fare"]["restrictions"] = {"conditions": [rule]}
    assert "terms" not in mod._project_offer(item)["bounds"][0]
    bag["applicable_legs"] = [1, 2]
    assert mod._project_offer(item)["bounds"][0]["terms"] == "Checked baggage: 1 bag"
    bag["quantity"] = 0
    assert mod._project_offer(item)["bounds"][0]["terms"] == "No checked baggage included"
    rule.pop("is_data_available")
    assert "Fees may apply" in mod._project_offer(item)["bounds"][0]["terms"]


def test_do_not_merge_sellers_currencies_or_connections(mod):
    rows = [_offer(100), _offer(100, merchant="AF"), _offer(100), _offer(100)]
    rows[2]["fare"]["currency"] = "EUR"
    rows[3]["bounds"][0]["flights"].append(_flight(3))
    assert mod._trim_results(rows)[1] == 4


def test_intent_web_and_flow(mod, monkeypatch):
    import sys
    from unittest.mock import Mock
    monkeypatch.syspath_prepend(str(HANDLER.parents[2] / "shared/lambda_utils"))
    monkeypatch.setattr(mod, "_cap_enforced", lambda: True)
    monkeypatch.setattr(mod, "_origin_allowed", lambda _: True)
    monkeypatch.setattr(mod, "_bump", lambda *_: 1)
    model = Mock()
    model.converse.return_value = {"output": {"message": {"content": [{"text": "BA"}]}}}
    monkeypatch.setattr(mod.boto3, "client", lambda *a, **k: model)
    event = {"rawPath": "/travel/intent", "requestContext": {"http": {"method": "POST", "sourceIp": "192.0.2.1"}},
             "body": json.dumps({"text": "elhi kolkat tomoorw"})}
    result = json.loads(mod.handler(event, None)["body"])
    assert result["legs"][0][:2] == ["delhi", "kolkata"] and "plan" not in result
    model.converse.assert_not_called()
    direct = {"f009SenderDigest": "a"*64, "queryStringParameters": {"intent": "heading to Kolkata coming from Delhi tomorrow"}}
    assert json.loads(mod.handler(direct, None)["body"])["assisted"]
    assert model.converse.call_args.kwargs["messages"][0]["content"] == [{"text": "heading to A _ from B DATE"}]
    monkeypatch.setattr(mod, "_bump", lambda key, *_: 101 if ":visitor:" in key else 1)
    assert mod.handler(direct, None)["statusCode"] == 429
    model.converse.assert_called_once()
