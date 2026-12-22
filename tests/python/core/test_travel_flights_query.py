"""Flight query building: legs, positional lists, "+" encoding, validation and 400 error mapping."""
import importlib.util
import json
import pathlib
import sys
import types
import urllib.parse

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-flights/handler.py"


@pytest.fixture
def tf(monkeypatch):
    fake = types.ModuleType("boto3")
    fake.client = lambda *a, **k: object()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "false")
    spec = importlib.util.spec_from_file_location("travel_query_under_test", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "_customer_search_authenticated", lambda event: True)
    return module


BASE = {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"}


def parsed(query):
    return dict(urllib.parse.parse_qsl(query, keep_blank_values=True))


def test_one_way_defaults(tf):
    q = parsed(tf._flight_query(dict(BASE)))
    assert q["origins"] == "DEL" and q["destinations"] == "BOM" and q["dates"] == "2999-01-01"
    assert q["adults"] == "1" and q["children"] == "0" and q["travel_class"] == "ECONOMY"
    assert q["currency"] == "AUTO" and q["flow"] == "NETWORK" and q["locale"] == "en-IN"


def test_return_and_multi_city_legs_are_positional(tf):
    q = parsed(tf._flight_query({"origins": "del,BOM,goi", "destinations": "BOM,GOI,DEL",
                                 "dates": "2999-01-01,2999-01-03,2999-01-09"}))
    assert q["origins"].split(",") == ["DEL", "BOM", "GOI"]
    assert q["destinations"].split(",") == ["BOM", "GOI", "DEL"]
    assert q["dates"].split(",") == ["2999-01-01", "2999-01-03", "2999-01-09"]


def test_plus_suffix_reaches_gateway_as_percent_2b(tf):
    raw = tf._flight_query({"origins": "LON+", "destinations": "PAR+", "dates": "2999-01-01"})
    assert "origins=LON%2B" in raw and "destinations=PAR%2B" in raw
    assert "+" not in raw.split("&preferred_landing_page")[0].replace("%2B", "")


@pytest.mark.parametrize("override,message", [
    ({"origins": ""}, "origins needs 1 to 6 items"),
    ({"origins": "A,B,C,D,E,F,G".replace(",", "AA,") + "AA"}, "origins needs 1 to 6 items"),
    ({"origins": "DELHI"}, "origins has an invalid item"),
    ({"dates": "2999-1-1"}, "dates has an invalid item"),
    ({"origins": "DEL,BOM"}, "origins, destinations and dates must have the same length"),
    ({"dates": "2000-01-01"}, "dates must be today or later and in order"),
    ({"dates": "2999-02-30"}, "dates must be YYYY-MM-DD"),
    ({"destinations": "del"}, "origin and destination must differ"),
    ({"adults": "0"}, "at least one adult or child is required"),
    ({"adults": "10"}, "adults must be between 0 and 9"),
    ({"adults": "5", "children": "5"}, "at most 9 travellers with seats"),
    ({"infants": "2"}, "each infant needs an adult"),
    ({"travel_class": "LUXURY"}, "invalid travel_class"),
    ({"currency": "RUPEE"}, "invalid currency"),
    ({"locale": "en IN"}, "invalid locale"),
    ({"pax_ages": "1"}, "invalid pax_ages"),
    ({"include_merchants": "ai"}, "invalid include_merchants"),
    ({"tfl_id": "bad id"}, "invalid tfl_id"),
])
def test_validation_errors_are_400(tf, override, message):
    event = {"rawPath": "/travel/flights", "headers": {"sec-fetch-site": "same-origin"},
             "requestContext": {"http": {"method": "GET", "sourceIp": "198.51.100.4"}},
             "queryStringParameters": {**BASE, **override}}
    reply = tf.handler(event, None)
    assert reply["statusCode"] == 400
    assert json.loads(reply["body"])["error"] == message


def test_out_of_order_multi_city_dates_rejected(tf):
    with pytest.raises(tf.BadRequest):
        tf._flight_query({"origins": "DEL,BOM", "destinations": "BOM,DEL", "dates": "2999-01-05,2999-01-01"})


def _flights_with_upstream(tf, monkeypatch, status, body):
    monkeypatch.setattr(tf, "_get", lambda path, timeout=None: (status, body))
    return tf.handler({"rawPath": "/travel/flights", "headers": {"sec-fetch-site": "same-origin"},
                       "requestContext": {"http": {"method": "GET", "sourceIp": "198.51.100.4"}},
                       "queryStringParameters": dict(BASE)}, None)


def test_upstream_400_double_json_message_is_mapped(tf, monkeypatch):
    message = json.dumps({"dates": "Date is too far in the future", "origins": "Unknown"})
    reply = _flights_with_upstream(tf, monkeypatch, 400, {"message": message})
    assert reply["statusCode"] == 400
    assert json.loads(reply["body"])["error"] == "dates: Date is too far in the future; origins: Unknown"


@pytest.mark.parametrize("status,body,expected", [
    (400, {"message": "not json"}, 502),
    (400, {"message": "[1, 2]"}, 502),
    (400, {}, 502),
    (500, {"message": json.dumps({"x": "y"})}, 502),
    (401, {}, 502),
])
def test_other_upstream_errors_are_502(tf, monkeypatch, status, body, expected):
    reply = _flights_with_upstream(tf, monkeypatch, status, body)
    assert reply["statusCode"] == expected
    assert json.loads(reply["body"]) == {"error": "search_unavailable"}


def test_upstream_429_is_busy_with_retry_after(tf, monkeypatch):
    reply = _flights_with_upstream(tf, monkeypatch, 429, {})
    assert reply["statusCode"] == 429 and reply["headers"]["Retry-After"] == "5"
