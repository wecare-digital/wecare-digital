"""Offline ownership/idempotency contract of the travel ledger."""
import importlib.util
import pathlib
import uuid
from botocore.exceptions import ClientError
import pytest

path = pathlib.Path(__file__).resolve().parents[3] / "amplify/functions/shared/lambda_utils/ecommerce/travel_records.py"
spec = importlib.util.spec_from_file_location("travel_records_contract", path)
records = importlib.util.module_from_spec(spec)
spec.loader.exec_module(records)


class Table:
    def __init__(self):
        self.items = {}

    def put_item(self, Item, ConditionExpression):
        assert ConditionExpression == "attribute_not_exists(referenceId)"
        if Item["referenceId"] in self.items:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.items[Item["referenceId"]] = Item

    def get_item(self, Key, ConsistentRead):
        assert ConsistentRead
        return {"Item": self.items.get(Key["referenceId"])}


def test_search_booking_retry_and_cross_customer_denial():
    table = Table()
    owner, stranger, search = [str(uuid.uuid4()) for _ in range(3)]
    response = {"tflId": search, "results": [{"merchant": "AI", "deep_link": "private",
                "fare": {"currency": "INR", "itinerary_price": {"total_fare": 99}}}]}
    records.save_search(table, owner, "origins=CCU&destinations=DEL&dates=2027-01-01&raw_prompt=private", response)
    assert "private" not in str(table.items)
    with pytest.raises(PermissionError):
        records.request_booking(table, stranger, search, 0, "This itinerary")
    with pytest.raises(ValueError):
        records.request_booking(table, owner, search, 1, "This itinerary")
    first = records.request_booking(table, owner, search, 0, "This itinerary")
    retry = records.request_booking(table, owner, search, 0, "This itinerary")
    assert first == retry
    assert first["referenceId"] != search and first["flightSearchId"] == search
    assert first["status"] == "requested" and len(table.items) == 2
    assert "orderId" not in first and "paymentStatus" not in first


def test_whatsapp_projection_is_idempotent_and_owner_bound():
    table = Table()
    owner, stranger, search = [str(uuid.uuid4()) for _ in range(3)]
    query = "origins=CCU&destinations=DEL&dates=2027-01-01"
    reply = {"tflId": search, "results": []}
    records.save_search(table, owner, query, reply, channel="whatsapp")
    records.save_search(table, owner, query, reply, channel="whatsapp")
    assert len(table.items) == 1 and table.items[search]["channel"] == "whatsapp"
    with pytest.raises(PermissionError):
        records.save_search(table, stranger, query, reply, channel="whatsapp")
    table.items[search]["expiresAt"] = 1
    with pytest.raises(PermissionError):
        records.request_booking(table, owner, search, 0, "This itinerary")
def test_activity_ledger_rows_carry_product_and_legacy_rows_default_to_flight():
    from decimal import Decimal
    table = Table()
    owner, search = str(uuid.uuid4()), str(uuid.uuid4())
    records.save_activity_search(table, owner, search, {"mode": "top", "place": "city:jaipur"},
                                 [{"productId": 7, "title": "Walk", "minPrice": 10, "priceCurrency": "INR", "bookingUrl": "https://x"}])
    row = records.public_row(table.items[search])
    assert row["product"] == "activities" and row["kind"] == "activity_search" and "bookingUrl" not in str(table.items)
    stored = dict(table.items[search], offerSummaries=[{"productId": Decimal(7), "title": "Walk", "displayPrice": "INR 10"}])
    request = records.request_activity(_Held(stored), owner, search, 7, "Suggest similar activities")
    assert request["selection"]["productId"] == 7 and type(request["selection"]["productId"]) is int
    assert records.public_row({"referenceId": search, "kind": "search"})["product"] == "flight"
    assert records.public_row({"referenceId": search, "kind": "booking_request"})["product"] == "flight"
    for kind in ("activity_search", "activity_request"):
        assert kind in records.KINDS
    with pytest.raises(ValueError):
        records.save_activity_search(table, owner, str(uuid.uuid4()), {"mode": "top", "prompt": "private"}, [])
    with pytest.raises(ValueError):
        records.request_activity(table, owner, search, 7, "anything")
class _Held(Table):
    def __init__(self, parent):
        super().__init__()
        self.items[parent["referenceId"]] = parent
class IndexTable:
    """Newest-first index honouring Limit and `createdKey < :before`, like DynamoDB."""
    def __init__(self, rows):
        self.rows = sorted(rows, key=lambda r: r["createdKey"], reverse=True)
        self.queries = 0
    def query(self, **kw):
        self.queries += 1
        before = kw["ExpressionAttributeValues"].get(":before")
        part = kw["ExpressionAttributeNames"]["#partition"]
        pool = [r for r in self.rows if r[part] == kw["ExpressionAttributeValues"][":partition"]
                and (before is None or r["createdKey"] < before)]
        page = pool[:kw["Limit"]]
        reply = {"Items": page}
        if len(pool) > len(page):
            reply["LastEvaluatedKey"] = {"createdKey": page[-1]["createdKey"]}
        return reply
def _rows(owner, pattern):
    rows = []
    for number, kind in enumerate(pattern):
        stamp = "2026-01-01T00:%02d:%02d.000000+00:00" % divmod(number, 60)
        ref = str(uuid.uuid4())
        row = {"referenceId": ref, "customerId": owner, "kind": kind, "channel": "website",
               "createdAt": stamp, "createdKey": stamp + "#" + ref, "status": "results"}
        if kind != "search" and kind != "booking_request":
            row["product"] = "activities"  # legacy flight rows carry no product
        rows.append(row)
    return rows
def _walk(table, **kw):
    seen, cursor = [], None
    for _ in range(50):
        page = records.list_records(table, before=cursor, **kw)
        seen += [r["referenceId"] for r in page["records"]]
        cursor = page["nextCursor"]
        if not cursor:
            return seen
    raise AssertionError("cursor never ends")
def test_product_filter_is_validated_and_filters_each_product():
    owner = str(uuid.uuid4())
    table = IndexTable(_rows(owner, ["search", "activity_search", "booking_request", "activity_request"] * 3))
    flights = records.list_records(table, customer_id=owner, product="flight")["records"]
    acts = records.list_records(table, customer_id=owner, product="activities")["records"]
    assert len(flights) == 6 and {r["product"] for r in flights} == {"flight"}
    assert len(acts) == 6 and {r["product"] for r in acts} == {"activities"}
    for bad in ("hotel", "", "Flight", ["flight"]):
        with pytest.raises(ValueError):
            records.list_records(table, customer_id=owner, product=bad)
def test_filter_pagination_never_skips_or_repeats_rows():
    owner = str(uuid.uuid4())
    # 400 rows, flights are rare and clustered so most queried pages are dropped entirely.
    pattern = (["activity_search"] * 130 + ["search"] * 3 + ["activity_request"] * 120 + ["search"] * 60 + ["activity_search"] * 87)
    rows = _rows(owner, pattern)
    table = IndexTable(rows)
    expected = [r["referenceId"] for r in sorted(rows, key=lambda r: r["createdKey"], reverse=True) if r["kind"] == "search"]
    assert _walk(table, customer_id=owner, product="flight") == expected
    assert len(_walk(table, customer_id=owner)) == 400  # unfiltered path is unchanged
def test_filter_returns_full_page_and_cursor_is_last_returned_row():
    owner = str(uuid.uuid4())
    rows = _rows(owner, ["search", "activity_search"] * 100)
    table = IndexTable(rows)
    page = records.list_records(table, customer_id=owner, product="flight")
    assert len(page["records"]) == 50 and page["nextCursor"]
    last = next(r for r in rows if r["referenceId"] == page["records"][-1]["referenceId"])
    assert page["nextCursor"] == last["createdKey"]
def test_filter_is_bounded_and_resumes_after_a_run_of_dropped_pages():
    owner = str(uuid.uuid4())
    rows = _rows(owner, ["search"] + ["activity_search"] * (records.PAGE_LIMIT * (records.MAX_FILTER_PAGES + 2)))
    table = IndexTable(rows)
    page = records.list_records(table, customer_id=owner, product="flight")
    assert table.queries == records.MAX_FILTER_PAGES and page["records"] == [] and page["nextCursor"]
    assert _walk(IndexTable(rows), customer_id=owner, product="flight") == [rows[0]["referenceId"]]
def test_staff_kind_and_product_combine():
    owner = str(uuid.uuid4())
    table = IndexTable(_rows(owner, ["search", "activity_search"] * 5))
    assert records.list_records(table, kind="search", product="activities")["records"] == []
    assert len(records.list_records(table, kind="activity_search", product="activities")["records"]) == 5
def test_assistant_answer_row_is_bounded_and_never_holds_a_prompt():
    owner, answer = str(uuid.uuid4()), str(uuid.uuid4())
    table = Table()
    records.save_assistant_answer(table, owner, answer, "activities", ["Old city walk", "  ", "x" * 500])
    row = table.items[answer]
    assert row["kind"] == "activity_search" and row["product"] == "activities" and row["customerId"] == owner
    assert row["criteria"] == {"mode": "assistant", "topic": "activities"} and row["offerCount"] == 2
    assert len(row["offerSummaries"][1]["title"]) == 120
    for bad in (("flights", []), ("activities", ["a"] * 4), ("activities", ["bad\nline"]), ("activities", "text"), ("activities", [5])):
        with pytest.raises(ValueError):
            records.save_assistant_answer(Table(), owner, str(uuid.uuid4()), *bad)
    with pytest.raises(ValueError):
        records.save_assistant_answer(Table(), owner, "not-a-uuid", "activities", [])
