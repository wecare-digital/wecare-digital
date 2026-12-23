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
