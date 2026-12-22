"""tfl_id, preferred_landing_page and the POST /travel/click beacon."""
import importlib.util
import json
import logging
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
    fake.resource = lambda *a, **k: object()
    monkeypatch.setitem(sys.modules, "boto3", fake)
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "true")
    monkeypatch.delenv("TRAVEL_LANDING_PAGE", raising=False)
    monkeypatch.syspath_prepend(str(HANDLER.parents[2] / "shared"))
    spec = importlib.util.spec_from_file_location("travel_click_under_test", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "_customer_search_authenticated", lambda event: True)
    return module


def flights_event(**extra):
    return {"rawPath": "/travel/flights", "headers": {"sec-fetch-site": "same-origin"},
            "requestContext": {"http": {"method": "GET", "sourceIp": "198.51.100.4"}},
            "queryStringParameters": {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01", **extra}}


def click_event(body, headers=None):
    return {"rawPath": "/travel/click", "headers": {"origin": "https://wecare.digital"} if headers is None else headers,
            "requestContext": {"http": {"method": "POST", "sourceIp": "198.51.100.4"}},
            "body": body if isinstance(body, str) else json.dumps(body)}


SEARCH_A = "11111111-1111-4111-8111-111111111111"
SEARCH_B = "22222222-2222-4222-8222-222222222222"
GOOD = {"tflId": "abc12345-xyz", "merchant": "AI", "price": 6523.5, "currency": "INR"}


def wire(tf, monkeypatch):
    seen = []
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)

    def get(path, timeout=None):
        if "/airlines" in path:
            return 200, {"data": []}
        seen.append(path)
        return 200, {"results": []}
    monkeypatch.setattr(tf, "_get", get)
    return seen


def upstream_params(path):
    return dict(urllib.parse.parse_qsl(path.split("?", 1)[1]))


def test_tfl_id_passed_upstream_and_returned(tf, monkeypatch):
    seen = wire(tf, monkeypatch)
    body = json.loads(tf.handler(flights_event(tfl_id=SEARCH_A), None)["body"])
    assert body["tflId"] == SEARCH_A
    assert upstream_params(seen[0])["tfl_id"] == SEARCH_A


def test_missing_tfl_id_generates_uuid4(tf, monkeypatch):
    seen = wire(tf, monkeypatch)
    body = json.loads(tf.handler(flights_event(), None)["body"])
    import uuid
    assert uuid.UUID(body["tflId"]).version == 4
    assert upstream_params(seen[0])["tfl_id"] == body["tflId"]


@pytest.mark.parametrize("bad", ["short", "x" * 65, "has space1", "semi;colon1", "a&b=c-def"])
def test_invalid_tfl_id_is_400(tf, monkeypatch, bad):
    wire(tf, monkeypatch)
    assert tf.handler(flights_event(tfl_id=bad), None)["statusCode"] == 400


def test_cache_hit_returns_this_requests_tfl_id(tf, monkeypatch):
    seen = wire(tf, monkeypatch)
    tf.handler(flights_event(tfl_id=SEARCH_A), None)
    body = json.loads(tf.handler(flights_event(tfl_id=SEARCH_B), None)["body"])
    assert len(seen) == 1 and body["tflId"] == SEARCH_B


def test_landing_page_default_and_env(tf, monkeypatch):
    seen = wire(tf, monkeypatch)
    tf.handler(flights_event(), None)
    assert upstream_params(seen[0])["preferred_landing_page"] == "search_results"
    monkeypatch.setenv("TRAVEL_LANDING_PAGE", "passenger_details")
    assert "preferred_landing_page=passenger_details" in tf._flight_query({"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"})
    monkeypatch.setenv("TRAVEL_LANDING_PAGE", "evil&x=1")
    assert "preferred_landing_page=search_results" in tf._flight_query({"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"})


def test_click_logs_one_line_without_pii_emits_metric_and_204(tf, monkeypatch, caplog, capsys):
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)
    event = click_event(GOOD, {"origin": "https://wecare.digital", "user-agent": "UA-SECRET",
                               "x-forwarded-for": "203.0.113.77"})
    with caplog.at_level(logging.INFO):
        reply = tf.handler(event, None)
    assert reply["statusCode"] == 204 and reply["body"] == ""
    lines = [json.loads(r.getMessage()) for r in caplog.records if "travel_deeplink_click" in r.getMessage()]
    assert lines == [{"event": "travel_deeplink_click", **GOOD}]
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "198.51.100.4" not in text and "UA-SECRET" not in text and "203.0.113.77" not in text
    emf = json.loads(capsys.readouterr().out.strip())
    assert emf["DeepLinkClicks"] == 1
    assert emf["_aws"]["CloudWatchMetrics"][0]["Namespace"] == "WECARE/Travel"


@pytest.mark.parametrize("field,value", [
    ("tflId", "bad id"), ("merchant", "ai"), ("merchant", "ABCD"), ("price", "12"), ("price", True),
    ("price", -1), ("currency", "inr"), ("currency", "RUPEE"),
])
def test_click_validation(tf, monkeypatch, field, value):
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)
    assert tf.handler(click_event({**GOOD, field: value}), None)["statusCode"] == 400


def test_click_rejects_non_finite_and_non_json(tf, monkeypatch):
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)
    body = json.dumps(GOOD).replace("6523.5", "NaN")
    assert tf.handler(click_event(body), None)["statusCode"] == 400
    assert tf.handler(click_event("not json"), None)["statusCode"] == 400
    assert tf.handler(click_event("[1]"), None)["statusCode"] == 400


def test_click_body_over_1kb_is_413(tf, monkeypatch):
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)
    assert tf.handler(click_event({**GOOD, "pad": "x" * 1100}), None)["statusCode"] == 413


def test_click_requires_allowed_origin(tf, monkeypatch):
    monkeypatch.setattr(tf, "_bump", lambda *a, **k: 1)
    assert tf.handler(click_event(GOOD, {"origin": "https://evil.example"}), None)["statusCode"] == 403
    assert tf.handler(click_event(GOOD, {}), None)["statusCode"] == 403
    assert tf.handler(click_event(GOOD, {"sec-fetch-site": "same-origin"}), None)["statusCode"] == 204


def test_click_window_is_60_per_minute_in_own_bucket(tf, monkeypatch):
    ids, counts = [], {}

    def bump(counter_id, now, ttl=0):
        ids.append(counter_id)
        counts[counter_id] = counts.get(counter_id, 0) + 1
        return counts[counter_id]
    monkeypatch.setattr(tf, "_bump", bump)
    for _ in range(60):
        assert tf.handler(click_event(GOOD), None)["statusCode"] == 204
    reply = tf.handler(click_event(GOOD), None)
    assert reply["statusCode"] == 429 and "Retry-After" in reply["headers"]
    assert all(i.startswith("travel-click:ipmin:") for i in ids)


def test_get_on_click_and_post_elsewhere_are_404(tf):
    event = click_event(GOOD)
    event["requestContext"]["http"]["method"] = "GET"
    assert tf.handler(event, None)["statusCode"] == 404
    other = flights_event()
    other["requestContext"]["http"]["method"] = "POST"
    assert tf.handler(other, None)["statusCode"] == 404


def test_allow_methods_includes_post(tf):
    assert tf.handler({"requestContext": {"http": {"method": "OPTIONS"}}}, None)["headers"][
        "Access-Control-Allow-Methods"] == "GET,POST,OPTIONS"

def test_non_uuid_tfl_id_is_400(tf, monkeypatch):
    wire(tf, monkeypatch)
    assert tf.handler(flights_event(tfl_id="Search-0001"), None)["statusCode"] == 400
    assert tf.handler(flights_event(tfl_id="AAAAAAAA-1111-4111-8111-111111111111"), None)["statusCode"] == 400
