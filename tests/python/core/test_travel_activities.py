"""Offline tests for the travel-activities Lambda. boto3 and the network are stubbed."""
import importlib.util
import json
import pathlib
import sys
import time
import types
from unittest import mock

import pytest

HANDLER = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/core/travel-activities/handler.py"


OWNER = "11111111-2222-4333-8444-555555555555"
STRANGER = "99999999-2222-4333-8444-555555555555"
class FakeLedger:
    def __init__(self):
        self.items = {}
    def put_item(self, Item, ConditionExpression):
        from botocore.exceptions import ClientError
        if Item["referenceId"] in self.items:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.items[Item["referenceId"]] = Item
    def get_item(self, Key, ConsistentRead):
        return {"Item": self.items.get(Key["referenceId"])}
@pytest.fixture
def mod(monkeypatch):
    fake_boto3 = types.SimpleNamespace(client=lambda *a, **k: mock.MagicMock(), resource=lambda *a, **k: mock.MagicMock())
    monkeypatch.setitem(sys.modules, "boto3", fake_boto3)
    monkeypatch.setenv("TRAVEL_DAILY_CAP_ENFORCE", "true")
    monkeypatch.setenv("TRAVEL_DAILY_IP_CAP", "3")
    monkeypatch.setenv("TRAVEL_DAILY_GLOBAL_CAP", "5")
    spec = importlib.util.spec_from_file_location("travel_activities_under_test", HANDLER)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    m.counts, m.calls, m.reply, m.ddb_fail = {}, [], (200, []), False

    class FakeDDB:
        def update_item(self, **kw):
            if m.ddb_fail:
                raise RuntimeError("ddb down")
            key = kw["Key"]["id"]["S"]
            m.counts[key] = m.counts.get(key, 0) + 1
            assert kw["TableName"] == "stack-wecare-digital-RateLimitTable"
            assert int(kw["ExpressionAttributeValues"][":exp"]["N"]) > time.time()
            return {"Attributes": {"messageCount": {"N": str(m.counts[key])}}}

    def fake_upstream(method, path, body=None, language=""):
        m.calls.append((method, path, body, language))
        return m.reply

    m._ddb_client = FakeDDB()
    monkeypatch.syspath_prepend(str(HANDLER.parents[3] / "shared"))
    m._real_customer = m._customer
    m._customer = lambda event: types.SimpleNamespace(customer_id=OWNER)  # signed-in by default
    from lambda_utils.ecommerce import travel_records
    m.ledger = FakeLedger()
    m._records_table = lambda: (travel_records, m.ledger)
    m._upstream = fake_upstream
    m._cache.clear()
    return m


def ev(path, method="GET", query=None, body=None, headers=None, ip="1.2.3.4"):
    return {
        "rawPath": path,
        "requestContext": {"http": {"method": method, "sourceIp": ip}},
        "headers": {"sec-fetch-site": "same-origin", **(headers or {})},
        "queryStringParameters": query,
        "body": json.dumps(body) if body is not None else None,
    }


def city(name, cc="AE", iata=None, lat=None, lon=None, rels=()):
    out = {"type": "location", "subType": "city", "name": name, "address": {"countryCode": cc}, "geoCode": {}}
    if iata:
        out["iataCode"] = iata
    if lat is not None:
        out["geoCode"] = {"latitude": lat, "longitude": lon}
    if rels:
        out["relationships"] = [{"id": r, "type": "Airport", "href": f"#/included/airports/{r}"} for r in rels]
    return out


# ---- keyword sanitizing ---------------------------------------------------------------
def test_keyword_sanitizing(mod):
    assert mod.sanitize_keyword("  Dubai, UAE ") == "Dubai"
    assert mod.sanitize_keyword("MÁLAGA") == "MALAGA"
    assert mod.sanitize_keyword("New   York") == "New York"
    assert mod.sanitize_keyword("Sa1nt<script>") == "Sa nt script"
    assert len(mod.sanitize_keyword("x" * 60)) == 50
    for bad in ("", "ab", "12", "é", " a  "):
        with pytest.raises(mod.BadRequest):
            mod.sanitize_keyword(bad)


def test_cities_route_rejects_short_keyword_and_bad_country(mod):
    assert mod.handler(ev("/travel/cities", query={"keyword": "ab"}), None)["statusCode"] == 400
    assert mod.handler(ev("/travel/cities", query={"keyword": "Dubai", "countryCode": "UAE"}), None)["statusCode"] == 400
    assert mod.calls == []


# ---- ranking and merge ---------------------------------------------------------------
def test_rank_exact_then_word_start_then_substring(mod):
    pool = {}
    raw = [city("Villeparisis", "FR", lat=1, lon=1), city("South Paris", "US", lat=2, lon=2),
           city("Paris", "FR", "PAR", 48.85, 2.35), city("Parisot", "FR", lat=3, lon=3)]
    ranked = mod.rank_cities(mod.merge_cities(raw, pool), "paris")
    # Parisot and South Paris both start a word with "paris"; Villeparisis only contains it.
    assert [c["name"] for c in ranked] == ["Paris", "Parisot", "South Paris", "Villeparisis"]


def test_merge_coded_half_into_uncoded_half(mod):
    pool = {"NCE": {"iataCode": "NCE", "name": "Nice Cote d'Azur", "geoCode": {"latitude": 43.6, "longitude": 7.2}}}
    raw = [city("Antibes", "FR", iata="XAT"), city("Antibes", "FR", lat=43.58, lon=7.12, rels=["NCE"])]
    merged = mod.merge_cities(raw, pool)
    assert len(merged) == 1
    assert merged[0]["iataCode"] == "XAT" and merged[0]["lat"] == 43.58
    assert [a["iataCode"] for a in merged[0]["airports"]] == ["NCE"]  # resolved via included.airports


def test_merge_drops_coordinate_less_twin_when_located_has_code(mod):
    raw = [city("Grenoble", "FR", iata="GNO", lat=45.1, lon=5.7), city("Grenoble", "FR", iata="GN)")]
    merged = mod.merge_cities(raw, {})
    assert len(merged) == 1 and merged[0]["iataCode"] == "GNO"


def test_merge_keeps_same_name_different_places_and_drops_malformed_code(mod):
    raw = [city("Springfield", "US", lat=39.8, lon=-89.6), city("Springfield", "US", lat=37.2, lon=-93.3),
           city("Odd", "FR", iata="GN)", lat=1, lon=1)]
    merged = mod.merge_cities(raw, {})
    assert len([c for c in merged if c["name"] == "Springfield"]) == 2
    assert "iataCode" not in mod.project_city([c for c in merged if c["name"] == "Odd"][0])


def test_airports_come_from_each_citys_own_relationships(mod):
    pool = {c: {"iataCode": c, "name": c + " Intl", "geoCode": {"latitude": 1, "longitude": 2}} for c in ("DXB", "DWC", "CDG")}
    raw = [city("Dubai", iata="DXB", lat=25.2, lon=55.3, rels=["DXB", "DWC"]), city("Paris", "FR", lat=1, lon=1, rels=["CDG"])]
    by_name = {c["name"]: c for c in mod.merge_cities(raw, pool)}
    assert [a["iataCode"] for a in by_name["Dubai"]["airports"]] == ["DXB", "DWC"]
    assert [a["iataCode"] for a in by_name["Paris"]["airports"]] == ["CDG"]


def test_cities_route_projects_and_caches(mod):
    mod.reply = (200, {"data": [city("Dubai", iata="DXB", lat=25.2, lon=55.3, rels=["DXB"])],
                       "included": {"airports": {"DXB": {"iataCode": "DXB", "name": "Dubai Intl", "geoCode": {"latitude": 25.25, "longitude": 55.36}}}}})
    first = mod.handler(ev("/travel/cities", query={"keyword": "Dubai", "countryCode": "ae"}), None)
    body = json.loads(first["body"])
    assert first["statusCode"] == 200
    assert body["cities"][0] == {"key": "dubai|AE|25.200,55.300", "name": "Dubai", "countryCode": "AE", "iataCode": "DXB",
                                 "lat": 25.2, "lon": 55.3,
                                 "airports": [{"iataCode": "DXB", "name": "Dubai Intl", "lat": 25.25, "lon": 55.36}]}
    method, path, _b, lang = mod.calls[0]
    assert "include=AIRPORTS" in path and "countryCode=AE" in path and "keyword=Dubai" in path and lang == ""
    mod.handler(ev("/travel/cities", query={"keyword": "dubai", "countryCode": "AE"}), None)
    assert len(mod.calls) == 1  # second call served from the in-memory cache


def test_cities_no_match_has_no_data_key(mod):
    mod.reply = (200, {"meta": {"count": 0}, "warnings": [{"code": 1797}]})
    assert json.loads(mod.handler(ev("/travel/cities", query={"keyword": "Zzzzz"}), None)["body"]) == {"cities": []}


# ---- error mapping ------------------------------------------------------------------
@pytest.mark.parametrize("status,body,expected_status,expected", [
    (400, {"status": 400, "code": 6025}, 404, "destination_not_found"),
    (400, {"status": 400, "code": 6056}, 404, "destination_not_covered"),
    (404, {"errors": [{"code": 6025}]}, 404, "destination_not_found"),
    (400, {"code": 6043}, 400, "invalid_search"),
    (429, {}, 429, "busy"),
    (500, {"code": 6503}, 502, "activities_unavailable"),
    (502, {}, 502, "activities_unavailable"),
])
def test_activities_error_mapping(mod, status, body, expected_status, expected):
    mod.reply = (status, body)
    out = mod.handler(ev("/travel/activities", query={"cityName": "Dubai"}), None)
    assert out["statusCode"] == expected_status and json.loads(out["body"])["error"] == expected


def test_unsupported_currency_500_6503_is_mapped_and_not_retried(mod):
    mod.reply = (500, {"status": 500, "code": 6503})
    out = mod.handler(ev("/travel/activities", query={"cityName": "Dubai", "currency": "xxx"}), None)
    assert out["statusCode"] == 400 and json.loads(out["body"])["error"] == "unsupported_currency"
    assert len(mod.calls) == 1


def test_empty_200_is_an_empty_state(mod):
    mod.reply = (200, [])
    out = mod.handler(ev("/travel/activities", query={"iataCode": "GOH"}), None)
    assert out["statusCode"] == 200 and json.loads(out["body"]) == {"activities": []}


def test_product_404_6041(mod):
    mod.reply = (404, {"status": 404, "code": 6041})
    out = mod.handler(ev("/travel/activities/57179463"), None)
    assert out["statusCode"] == 404 and json.loads(out["body"]) == {"error": "no_longer_available"}


def test_product_id_must_be_integer(mod):
    assert mod.handler(ev("/travel/activities/abc"), None)["statusCode"] == 400
    assert mod.calls == []


# ---- projection ---------------------------------------------------------------------
PRODUCT = {
    "id": 17985854214047736, "productId": 57214968, "title": "Teatro Flamenco", "description": "<p>Hi</p>",
    "galleryImages": [{"url": "https://images.holibob.tech/b.jpg", "order": 2}, {"url": "https://images.holibob.tech/a.jpg", "order": 0},
                      {"url": "http://insecure/x.jpg", "order": 1}],
    "minPrice": 44.0, "maxPrice": 44.0, "priceCurrency": "INR", "bookingUrl": "https://to.discover-exp.com/x?a=1&b=2",
    "supplier": {"name": "secret"}, "taxonomies": [[1]], "thumbnailImage": "uuid", "rating": 4.7, "numberOfRatings": 475,
    "additionalInformation": {"unstructured_data": "a/nb", "Meeting Point": "x"}, "experienceHighlights": "one/ntwo",
}


def test_projection_drops_id_and_unrendered_fields(mod):
    item = mod.project_product(PRODUCT, detail=True)
    assert item["productId"] == 57214968 and "id" not in item
    assert "supplier" not in item and "taxonomies" not in item and "thumbnailImage" not in item
    assert [i["order"] for i in item["galleryImages"]] == [0, 2]  # sorted by order, https only
    assert item["bookingUrl"] == "https://to.discover-exp.com/x?a=1&b=2"  # unmodified
    assert item["additionalInformation"] == {"unstructured_data": "a/nb"}  # kept raw: UI splits on "/n"
    assert item["experienceHighlights"] == "one/ntwo"


def test_projection_omits_products_without_product_id_and_bad_booking_url(mod):
    assert mod.project_product({"id": 1, "title": "x"}) is None
    no_cta = dict(PRODUCT, bookingUrl="javascript:alert(1)")
    assert "bookingUrl" not in mod.project_product(no_cta)
    assert "experienceHighlights" not in mod.project_product(PRODUCT)  # list view is lean
    assert len(mod.project_products([PRODUCT, PRODUCT, {"id": 5}])) == 1


# ---- recommend ----------------------------------------------------------------------
def test_recommend_interests_win_over_categories_and_title(mod):
    body, _c, drop = mod.build_recommend_body({"iataCode": "dxb", "interests": ["food", "art"], "categories": ["activities-culture"],
                                               "title": "x", "excludeProductId": 5, "travelerType": "Couple", "currency": "inr"})
    f = body["recommendationFilters"]
    assert f["interests"] == ["food", "art"] and "categories" not in f and "title" not in f
    assert f["iataCode"] == "DXB" and f["travelerType"] == "couple" and f["currency"] == "INR" and drop is None
    assert body["maxRecommendations"] == 10


def test_recommend_similar_mode_sends_title_without_interests_and_drops_seed(mod):
    body, _c, drop = mod.build_recommend_body({"cityName": "Dubai", "title": "Desert Safari", "excludeProductId": "57214968"})
    f = body["recommendationFilters"]
    assert f["title"] == "Desert Safari" and "interests" not in f and f["city"] == "Dubai" and drop == 57214968
    mod.reply = (200, [dict(PRODUCT, productId=57214968), dict(PRODUCT, productId=7)])
    out = mod.handler(ev("/travel/activities/recommend", "POST", body={"cityName": "Dubai", "title": "Desert Safari", "excludeProductId": 57214968},
                         headers={"origin": "https://wecare.digital", "accept-language": "hi-IN,hi;q=0.9"}), None)
    assert [a["productId"] for a in json.loads(out["body"])["activities"]] == [7]
    method, path, sent, lang = mod.calls[0]
    assert (method, path, lang) == ("POST", "/recommendation/v1/products", "hi-IN")
    assert sent["recommendationFilters"] == {"city": "Dubai", "title": "Desert Safari"}


@pytest.mark.parametrize("bad", [{}, {"cityName": "Dubai", "travelerType": "robot"}, {"cityName": "Du<b>"},
                                 {"cityName": "Dubai", "minPrice": 9, "maxPrice": 1}, {"lat": 1}, {"cityName": "Dubai", "categories": ["x"]},
                                 {"cityName": "Dubai", "interests": "food"}])
def test_recommend_rejects_invalid_input(mod, bad):
    with pytest.raises(mod.BadRequest):
        mod.build_recommend_body(bad)


def test_accept_language_is_sanitized(mod):
    for header, expected in (("en-IN,en;q=0.8", "en-IN"), ("fr", "fr"), ("<script>", ""), ("x" * 40, ""), ("", "")):
        assert mod._accept_language(ev("/x", headers={"accept-language": header})) == expected


# ---- origin check and caps ----------------------------------------------------------
def test_origin_check(mod):
    def call(headers):
        e = ev("/travel/cities", query={"keyword": "Dubai"})
        e["headers"] = headers
        return mod.handler(e, None)["statusCode"]
    mod.reply = (200, {})
    assert call({"origin": "https://wecare.digital"}) == 200
    assert call({"Origin": "https://wecare.digital"}) == 200
    assert call({"origin": "https://evil.example"}) == 403
    assert call({"origin": "https://evil.example", "sec-fetch-site": "same-origin"}) == 403
    assert call({"sec-fetch-site": "same-origin"}) == 200
    assert call({"sec-fetch-site": "cross-site"}) == 403
    assert call({}) == 403
    assert mod.handler(ev("/travel/nope"), None)["statusCode"] == 404


def test_cap_counters_use_prefix_and_fail_closed(mod):
    mod.reply = (200, [])
    for i in range(3):
        assert mod.handler(ev("/travel/activities", query={"cityName": f"Dubai{'a' * i}"}), None)["statusCode"] == 200
    assert all(k.startswith("travel-activities:") for k in mod.counts)
    over = mod.handler(ev("/travel/activities", query={"cityName": "Paris"}), None)
    assert over["statusCode"] == 429 and "Retry-After" in over["headers"]
    mod.ddb_fail = True
    assert mod.handler(ev("/travel/activities", query={"cityName": "Rome"}, ip="9.9.9.9"), None)["statusCode"] == 503


def test_cache_hits_do_not_spend_cap(mod):
    mod.reply = (200, [])
    for _ in range(6):
        assert mod.handler(ev("/travel/activities", query={"cityName": "Dubai"}), None)["statusCode"] == 200
    assert len(mod.calls) == 1


def test_cache_is_lru_capped(mod):
    for i in range(mod.CACHE_MAX_ENTRIES + 20):
        mod._cache_put(f"k{i}", i, 60)
    assert len(mod._cache) == mod.CACHE_MAX_ENTRIES and mod._cache_get("k0") is None


def test_logs_have_no_query_values_or_ips(mod, caplog):
    mod.reply = (200, [])
    with caplog.at_level("INFO"):
        mod.handler(ev("/travel/activities", query={"cityName": "SecretTown"}, ip="203.0.113.9"), types.SimpleNamespace(aws_request_id="rid"))
    text = " ".join(r.getMessage() for r in caplog.records)
    assert '"route": "activities"' in text and "SecretTown" not in text and "203.0.113.9" not in text

# ---- customer-owned search and request -------------------------------------------------------
PRODUCTS = [{"productId": 11, "title": "Old city walk", "minPrice": 1200.5, "priceCurrency": "INR",
             "description": "<p>private</p>", "bookingUrl": "https://example.com/book"},
            {"productId": 12, "title": "Spice tour", "minPrice": 900, "priceCurrency": "INR"}]
def post(path, body, **kw):
    return ev(path, "POST", body=body, **kw)
def test_search_and_request_routes_need_a_verified_customer(mod):
    mod._customer = mod._real_customer  # no bearer token on the event
    for route in ("search", "request", "recommend"):
        reply = mod.handler(post("/travel/activities/" + route, {"mode": "top", "cityName": "Jaipur"}), None)
        assert reply["statusCode"] == 401 and json.loads(reply["body"]) == {"error": "VERIFICATION_REQUIRED"}
    assert mod.handler(ev("/travel/activities", query={"cityName": "Jaipur"}), None)["statusCode"] == 401
    assert mod.calls == [] and mod.ledger.items == {}
    # Public routes stay public: city typeahead and product detail.
    mod.reply = (200, {"data": []})
    assert mod.handler(ev("/travel/cities", query={"keyword": "Jaipur"}), None)["statusCode"] == 200
def test_search_issues_uuid_and_stores_owned_summary_only(mod):
    mod.reply = (200, PRODUCTS)
    reply = mod.handler(post("/travel/activities/search", {"mode": "recommend", "cityName": "Jaipur",
                        "interests": ["food and drink"], "travelerType": "couple", "currency": "inr"}), None)
    body = json.loads(reply["body"])
    search_id = body["activitySearchId"]
    assert reply["statusCode"] == 200 and mod_valid(search_id) and len(body["activities"]) == 2
    row = mod.ledger.items[search_id]
    assert row["customerId"] == OWNER and row["kind"] == "activity_search" and row["product"] == "activities"
    assert row["criteria"] == {"mode": "recommend", "place": "city:jaipur", "currency": "INR",
                               "interest": "food and drink", "travelerType": "couple"}
    assert row["offerSummaries"][0] == {"productId": 11, "title": "Old city walk", "displayPrice": "INR 1200.5"}
    stored = json.dumps(row)
    for secret in ("private", "example.com", "Bearer", "description"):
        assert secret not in stored
def test_search_modes_validate_and_never_store_seed_title(mod):
    mod.reply = (200, PRODUCTS)
    top = mod.handler(post("/travel/activities/search", {"mode": "top", "iataCode": "jai", "currency": "INR"}), None)
    assert top["statusCode"] == 200 and mod.calls[-1][0] == "GET"
    similar = mod.handler(post("/travel/activities/search", {"mode": "similar", "cityName": "Jaipur",
                          "title": "Seed secret title", "excludeProductId": 11}), None)
    stored = mod.ledger.items[json.loads(similar["body"])["activitySearchId"]]
    assert stored["criteria"]["seedProductId"] == 11 and "secret" not in json.dumps(stored)
    for bad in ({"mode": "x", "cityName": "Jaipur"}, {"cityName": "Jaipur"}, {"mode": "top", "cityName": "Jaipur", "interests": ["a"]},
                {"mode": "recommend", "cityName": "Jaipur", "owner": OWNER}, {"mode": "similar", "cityName": "Jaipur"},
                {"mode": "recommend", "cityName": "Jaipur", "title": "t"}, {"mode": "top"}):
        assert mod.handler(post("/travel/activities/search", bad), None)["statusCode"] == 400, bad
    assert len(mod.ledger.items) == 2
def test_failed_or_empty_search_is_not_recorded_as_results(mod):
    mod.reply = (200, [])
    empty = json.loads(mod.handler(post("/travel/activities/search", {"mode": "top", "cityName": "Jaipur"}), None)["body"])
    assert mod.ledger.items[empty["activitySearchId"]]["status"] == "no_results"
    mod.reply = (404, {"errors": [{"code": "6025"}]})
    before = len(mod.ledger.items)
    assert mod.handler(post("/travel/activities/search", {"mode": "top", "cityName": "Nowhere"}), None)["statusCode"] == 404
    assert len(mod.ledger.items) == before
def test_request_is_owner_bound_idempotent_and_allowlisted(mod):
    mod.reply = (200, PRODUCTS)
    sid = json.loads(mod.handler(post("/travel/activities/search", {"mode": "top", "cityName": "Jaipur"}), None)["body"])["activitySearchId"]
    ask = {"activitySearchId": sid, "productId": 11, "preference": "Arrange this activity for me"}
    first = json.loads(mod.handler(post("/travel/activities/request", ask), None)["body"])
    again = json.loads(mod.handler(post("/travel/activities/request", ask), None)["body"])
    assert first == again and first["status"] == "requested" and first["requestId"] != sid
    row = mod.ledger.items[first["requestId"]]
    assert row["kind"] == "activity_request" and row["product"] == "activities" and row["customerId"] == OWNER
    assert row["activitySearchId"] == sid and row["selection"]["productId"] == 11
    assert not ({"orderId", "paymentStatus", "bookingUrl"} & set(row))
    for bad in ({**ask, "productId": 99}, {**ask, "preference": "free text"}, {**ask, "productId": "11"},
                {**ask, "note": "x"}, {"activitySearchId": "nope", "productId": 11, "preference": ask["preference"]}):
        assert mod.handler(post("/travel/activities/request", bad), None)["statusCode"] == 400, bad
    mod._customer = lambda event: types.SimpleNamespace(customer_id=STRANGER)
    assert mod.handler(post("/travel/activities/request", ask), None)["statusCode"] == 404
    flight = {"referenceId": "aaaaaaaa-2222-4333-8444-555555555555", "customerId": OWNER, "kind": "search", "expiresAt": 2 ** 40}
    mod.ledger.items[flight["referenceId"]] = flight
    mod._customer = lambda event: types.SimpleNamespace(customer_id=OWNER)
    assert mod.handler(post("/travel/activities/request", {**ask, "activitySearchId": flight["referenceId"]}), None)["statusCode"] == 404
def mod_valid(value):
    from lambda_utils.ecommerce.reference_ids import valid_uuid
    return valid_uuid(value)

def test_assistant_answer_gets_server_uuid_and_bounded_ledger_row(mod):
    reply = mod.handler(post("/travel/activities/search", {"mode": "assistant", "topic": "activities",
                        "titles": ["Old city walk", "Spice tour"]}), None)
    body = json.loads(reply["body"])
    answer_id = body["activitySearchId"]
    assert reply["statusCode"] == 200 and mod_valid(answer_id) and set(body) == {"activitySearchId"}
    row = mod.ledger.items[answer_id]
    assert row["customerId"] == OWNER and row["kind"] == "activity_search" and row["product"] == "activities"
    assert row["criteria"] == {"mode": "assistant", "topic": "activities"} and row["offerCount"] == 2
    assert mod.calls == []  # no provider spend
    second = json.loads(mod.handler(post("/travel/activities/search", {"mode": "assistant", "topic": "activities",
                        "titles": []}), None)["body"])["activitySearchId"]
    assert second != answer_id and mod.ledger.items[second]["status"] == "no_results"
def test_assistant_answer_rejects_prompts_extra_keys_and_anonymous_callers(mod):
    for bad in ({"mode": "assistant", "topic": "activities", "titles": [], "query": "my passport"},
                {"mode": "assistant", "topic": "flights", "titles": []},
                {"mode": "assistant", "topic": "activities", "titles": ["a"] * 4},
                {"mode": "assistant", "topic": "activities"}):
        assert mod.handler(post("/travel/activities/search", bad), None)["statusCode"] == 400, bad
    assert mod.ledger.items == {}
    mod._customer = mod._real_customer
    reply = mod.handler(post("/travel/activities/search", {"mode": "assistant", "topic": "activities", "titles": []}), None)
    assert reply["statusCode"] == 401 and mod.ledger.items == {}
