"""Booking/activity request lifecycle: allowlisted transitions, conflicts, staff-only route, history cap."""
import importlib.util
import json
import pathlib
import sys
import types
import uuid
import pytest
from botocore.exceptions import ClientError
ROOT = pathlib.Path(__file__).resolve().parents[3]
HANDLER = ROOT / "amplify/functions/core/travel-flights/handler.py"
spec = importlib.util.spec_from_file_location("travel_records_lifecycle", ROOT / "amplify/functions/shared/lambda_utils/ecommerce/travel_records.py")
records = importlib.util.module_from_spec(spec)
spec.loader.exec_module(records)
OWNER = str(uuid.uuid4())
class Table:
    def __init__(self):
        self.items, self.before_update = {}, None
    def get_item(self, Key, ConsistentRead):
        return {"Item": dict(self.items[Key["referenceId"]]) if Key["referenceId"] in self.items else None}
    def put_item(self, Item, ConditionExpression):
        self.items[Item["referenceId"]] = Item
    def update_item(self, Key, UpdateExpression, ConditionExpression, ExpressionAttributeNames, ExpressionAttributeValues, ReturnValues):
        if self.before_update:
            self.before_update(self.items[Key["referenceId"]]); self.before_update = None
        row, v = self.items[Key["referenceId"]], ExpressionAttributeValues
        assert ConditionExpression.startswith("#s = :cur") and ExpressionAttributeNames == {"#s": "status"}
        if row["status"] != v[":cur"]:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        row.update(status=v[":new"], statusUpdatedAt=v[":at"], history=v[":history"])
        row.pop("staffNote", None)
        if ":note" in v: row["staffNote"] = v[":note"]
        if ":ref" in v: row["bookingReference"] = v[":ref"]
        return {"Attributes": dict(row)}
def make(kind="booking_request", status="requested"):
    table, ref = Table(), str(uuid.uuid4())
    table.items[ref] = {"referenceId": ref, "customerId": OWNER, "kind": kind, "status": status, "createdAt": "x"}
    return table, ref
def move(table, ref, status, **kw):
    return records.update_status(table, ref, status, actor_role="Operator", **kw)
@pytest.mark.parametrize("kind", ["booking_request", "activity_request"])
def test_happy_path_and_customer_visible_fields(kind):
    table, ref = make(kind)
    assert move(table, ref, "in_progress", note="Checking fares")["status"] == "in_progress"
    done = move(table, ref, "booked", note="Ticket issued", booking_reference="AB12CD")
    assert (done["status"], done["staffNote"], done["bookingReference"]) == ("booked", "Ticket issued", "AB12CD")
    assert [h["status"] for h in done["history"]] == ["in_progress", "booked"] and done["history"][1]["actor"] == "Operator"
def test_cancel_from_in_progress_clears_previous_note():
    table, ref = make()
    move(table, ref, "in_progress", note="working")
    done = move(table, ref, "cancelled")
    assert done["status"] == "cancelled" and "staffNote" not in done
@pytest.mark.parametrize("start,target", [("requested", "booked"), ("requested", "cancelled"), ("requested", "requested"),
                                          ("in_progress", "in_progress"), ("in_progress", "requested"),
                                          ("booked", "cancelled"), ("booked", "in_progress"), ("cancelled", "in_progress")])
def test_illegal_transitions_conflict_and_leave_row_alone(start, target):
    table, ref = make(status=start)
    with pytest.raises((records.StatusConflict, ValueError)):
        move(table, ref, target)
    assert table.items[ref]["status"] == start and "history" not in table.items[ref]
def test_concurrent_change_is_a_conflict_not_a_lost_update():
    table, ref = make()
    table.before_update = lambda row: row.update(status="in_progress")
    with pytest.raises(records.StatusConflict):
        move(table, ref, "in_progress", note="mine")
    assert "staffNote" not in table.items[ref]
def test_input_validation():
    table, ref = make(status="in_progress")
    for bad in ({"note": "x" * 501}, {"note": "bad\x00"}, {"note": 5}, {"booking_reference": "no"}, {"booking_reference": "a;drop"},
                {"booking_reference": "A" * 33}, {"booking_reference": 7}):
        with pytest.raises(ValueError):
            move(table, ref, "booked", **bad)
    with pytest.raises(ValueError):
        move(table, ref, "cancelled", booking_reference="AB12CD")
    with pytest.raises(ValueError):
        records.update_status(table, ref, "booked", actor_role="Customer")
    with pytest.raises(ValueError):
        move(table, "not-a-uuid", "booked")
    assert move(table, ref, "booked", note="x" * 500)["staffNote"] == "x" * 500
def test_only_request_kinds_can_change_and_unknown_is_not_found():
    table, ref = make(kind="search", status="results")
    with pytest.raises(records.RecordNotFound):
        move(table, ref, "in_progress")
    with pytest.raises(records.RecordNotFound):
        move(table, str(uuid.uuid4()), "in_progress")
def test_history_is_capped_and_keeps_latest():
    table, ref = make()
    table.items[ref]["history"] = [{"status": "in_progress", "at": str(i), "actor": "Admin"} for i in range(records.MAX_HISTORY)]
    done = move(table, ref, "in_progress")
    assert len(done["history"]) == records.MAX_HISTORY == 10 and done["history"][-1]["at"] != "9" and done["history"][0]["at"] == "1"
def test_public_row_exposes_lifecycle_fields():
    row = records.public_row({"referenceId": OWNER, "kind": "booking_request", "status": "booked", "staffNote": "n",
                              "bookingReference": "AB12CD", "history": [{"status": "booked"}], "internal": "no"})
    assert row["staffNote"] == "n" and row["bookingReference"] == "AB12CD" and row["history"] and "internal" not in row
@pytest.fixture
def tf(monkeypatch):
    fake = types.ModuleType("boto3")
    table = Table()
    fake.client = lambda *a, **k: object()
    fake.resource = lambda *a, **k: types.SimpleNamespace(Table=lambda name: table)
    monkeypatch.setitem(sys.modules, "boto3", fake)
    monkeypatch.syspath_prepend(str(ROOT / "amplify/functions/shared"))
    s = importlib.util.spec_from_file_location("travel_status_route", HANDLER)
    module = importlib.util.module_from_spec(s); s.loader.exec_module(module)
    module.table = table
    return module
def staff_post(body, headers=None):
    return {"rawPath": "/travel/staff-records/status", "headers": {"origin": "https://wecare.digital", **(headers or {})},
            "requestContext": {"http": {"method": "POST", "sourceIp": "198.51.100.4"}}, "body": json.dumps(body)}
def as_role(monkeypatch, role):
    from lambda_utils import middleware
    def fake(event, required_role=None):
        event["_auth"] = {"role": role}
        return None
    monkeypatch.setattr(middleware, "require_auth", fake)
def test_staff_route_moves_status_and_conflicts_409(tf, monkeypatch):
    as_role(monkeypatch, "Operator")
    ref = str(uuid.uuid4())
    tf.table.items[ref] = {"referenceId": ref, "customerId": OWNER, "kind": "booking_request", "status": "requested"}
    ok = tf.handler(staff_post({"referenceId": ref, "status": "in_progress", "note": "On it"}), None)
    assert ok["statusCode"] == 200 and json.loads(ok["body"])["staffNote"] == "On it"
    assert tf.handler(staff_post({"referenceId": ref, "status": "in_progress"}), None)["statusCode"] == 409
    assert tf.handler(staff_post({"referenceId": str(uuid.uuid4()), "status": "in_progress"}), None)["statusCode"] == 404
    assert tf.handler(staff_post({"referenceId": ref, "status": "booked", "bookingReference": "x!"}), None)["statusCode"] == 400
    assert tf.handler(staff_post({"referenceId": ref, "status": "booked", "customerId": OWNER}), None)["statusCode"] == 400
    assert tf.handler(staff_post({"status": "booked"}), None)["statusCode"] == 400
def test_staff_route_refuses_non_staff_roles(tf, monkeypatch):
    as_role(monkeypatch, "Viewer")
    ref = str(uuid.uuid4())
    tf.table.items[ref] = {"referenceId": ref, "kind": "booking_request", "status": "requested"}
    assert tf.handler(staff_post({"referenceId": ref, "status": "in_progress"}), None)["statusCode"] == 403
    assert tf.table.items[ref]["status"] == "requested"
def test_customer_or_anonymous_caller_cannot_reach_status_change(tf, monkeypatch):
    from lambda_utils import customer_auth
    monkeypatch.setattr(customer_auth, "authenticate", lambda event: types.SimpleNamespace(customer_id=OWNER))
    ref = str(uuid.uuid4())
    tf.table.items[ref] = {"referenceId": ref, "customerId": OWNER, "kind": "booking_request", "status": "requested"}
    reply = tf.handler(staff_post({"referenceId": ref, "status": "in_progress"}, {"authorization": "Bearer customer-token"}), None)
    assert reply["statusCode"] in (401, 403) and tf.table.items[ref]["status"] == "requested"
    assert tf.handler(staff_post({"referenceId": ref, "status": "in_progress"}), None)["statusCode"] in (401, 403)
def test_deploy_script_registers_route_and_update_permission():
    text = (ROOT / "scripts/deploy_travel_flights.py").read_text()
    assert '"POST /travel/staff-records/status"' in text and '"dynamodb:UpdateItem"' in text
