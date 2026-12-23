"""Offline contract of the authenticated travel record routes: ownership, reference ids, cursor, errors."""
import importlib.util
import json
import pathlib
import sys
import types
import uuid

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[3]
HANDLER = ROOT / "amplify/functions/core/travel-flights/handler.py"
OWNER = str(uuid.uuid4())
SEARCH = str(uuid.uuid4())


class Table:
    def __init__(self):
        self.items = {}

    def put_item(self, Item, ConditionExpression):
        self.items[Item["referenceId"]] = Item

    def get_item(self, Key, ConsistentRead):
        return {"Item": self.items.get(Key["referenceId"])}

    def query(self, **kwargs):
        self.last_query = kwargs
        return {"Items": []}


@pytest.fixture
def tf(monkeypatch):
    fake = types.ModuleType("boto3")
    table = Table()
    fake.client = lambda *a, **k: object()
    fake.resource = lambda *a, **k: types.SimpleNamespace(Table=lambda name: table)
    monkeypatch.setitem(sys.modules, "boto3", fake)
    monkeypatch.syspath_prepend(str(ROOT / "amplify/functions/shared"))
    monkeypatch.delenv("TRAVEL_DAILY_CAP_ENFORCE", raising=False)
    spec = importlib.util.spec_from_file_location("travel_routes_under_test", HANDLER)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.table = table
    from lambda_utils import customer_auth
    monkeypatch.setattr(module, "_flights", lambda event: {
        "statusCode": 200, "headers": {}, "body": json.dumps(
            {"tflId": event["queryStringParameters"]["tfl_id"], "results": [{"merchant": "AI"}]})})
    monkeypatch.setattr(customer_auth, "authenticate",
                        lambda event: types.SimpleNamespace(customer_id=OWNER))
    return module


def post(path, body, **headers):
    return {"rawPath": path, "headers": {"origin": "https://wecare.digital", **headers},
            "requestContext": {"http": {"method": "POST", "sourceIp": "198.51.100.4"}}, "body": body}


def get(path, **params):
    return {"rawPath": path, "headers": {"origin": "https://wecare.digital"},
            "requestContext": {"http": {"method": "GET", "sourceIp": "198.51.100.4"}},
            "queryStringParameters": params}


SEARCH_BODY = {"origins": "DEL", "destinations": "BOM", "dates": "2999-01-01"}


def test_search_reply_carries_uuid_search_id_and_is_owner_bound(tf):
    reply = tf.handler(post("/travel/search", json.dumps(SEARCH_BODY)), None)
    body = json.loads(reply["body"])
    assert reply["statusCode"] == 200
    assert uuid.UUID(body["tflId"]).version == 4 and body["flightSearchId"] == body["tflId"]
    assert tf.table.items[body["tflId"]]["customerId"] == OWNER


def test_booking_request_reply_carries_request_and_search_id(tf):
    search = json.loads(tf.handler(post("/travel/search", json.dumps(SEARCH_BODY)), None)["body"])["flightSearchId"]
    payload = json.dumps({"flightSearchId": search, "offerIndex": 0, "preference": "This itinerary"})
    first = json.loads(tf.handler(post("/travel/booking-request", payload), None)["body"])
    again = json.loads(tf.handler(post("/travel/booking-request", payload), None)["body"])
    assert first == again and uuid.UUID(first["requestId"]) and first["flightSearchId"] == search


def test_booking_of_someone_elses_search_is_404(tf):
    tf.table.items[SEARCH] = {"referenceId": SEARCH, "customerId": str(uuid.uuid4()), "kind": "search",
                              "expiresAt": 9999999999, "offerSummaries": [{}], "itinerary": {}}
    payload = json.dumps({"flightSearchId": SEARCH, "offerIndex": 0, "preference": "This itinerary"})
    assert tf.handler(post("/travel/booking-request", payload), None)["statusCode"] == 404


def test_deeply_nested_body_is_400_not_5xx(tf):
    reply = tf.handler(post("/travel/search", "[" * 3900), None)
    assert reply["statusCode"] == 400


@pytest.mark.parametrize("cursor", ["x", "2026-01-01#" + SEARCH, "2026-01-01T00:00:00.000000+00:00#nope",
                                    "2026-01-01T00:00:00.000000+00:00#" + SEARCH.upper()])
def test_bad_cursor_is_400(tf, cursor):
    assert tf.handler(get("/travel/my-records", before=cursor), None)["statusCode"] == 400


def test_good_cursor_queries_customer_index(tf):
    cursor = "2026-01-01T00:00:00.123456+00:00#" + SEARCH
    assert tf.handler(get("/travel/my-records", before=cursor), None)["statusCode"] == 200
    assert tf.table.last_query["IndexName"] == "customer-created-index"
    assert tf.table.last_query["ExpressionAttributeValues"][":partition"] == OWNER


def test_product_param_is_allowlisted_and_passed_on(tf):
    assert tf.handler(get("/travel/my-records", product="hotel"), None)["statusCode"] == 400
    assert tf.handler(get("/travel/my-records", product="activities"), None)["statusCode"] == 200
    assert tf.handler(get("/travel/my-records", product="flight"), None)["statusCode"] == 200
def test_staff_records_without_staff_role_is_refused(tf, monkeypatch):
    from lambda_utils import middleware
    monkeypatch.setattr(middleware, "require_auth", lambda event, required_role=None: None)  # skipped auth, no _auth
    assert tf.handler(get("/travel/staff-records", kind="search"), None)["statusCode"] == 403


def test_flights_route_never_echoes_a_non_uuid_search_id(tf):
    with pytest.raises(tf.BadRequest):
        tf._tfl_id({"tfl_id": "Search-0001"})
    assert uuid.UUID(tf._tfl_id({}))
