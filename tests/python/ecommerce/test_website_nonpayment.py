"""Synthetic owner-bound native form acceptance. No AWS/provider calls."""
from types import SimpleNamespace

import pytest

from lambda_utils.ecommerce import order_keys, website_nonpayment as web


class Table:
    def __init__(self, pk):
        self.pk = pk
        self.rows = {}
        self.puts = 0

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead is True
        return {"Item": self.rows.get(Key[self.pk], {})}

    def put_item(self, *, Item, **kwargs):
        assert kwargs.get("ConditionExpression")
        self.rows[Item[self.pk]] = dict(Item)
        self.puts += 1


@pytest.fixture
def setup(monkeypatch):
    for version, flag in web.SERVICES.values():
        monkeypatch.setenv(flag, version)
    owner = SimpleNamespace(customer_id="synthetic-owner", contact_id="synthetic-contact",
                            customer_uuid="synthetic-uuid", phone="+919999999999")
    keys, orders, submissions = Table("orderId"), Table("orderId"), Table("submissionId")
    number = "WD-ORD-TEST2345"
    assert order_keys.is_public_order_number(number)
    keys.rows[order_keys.ORDER_NUMBER_PREFIX + number] = {"orderIdRef": "synthetic-order"}
    orders.rows["synthetic-order"] = {"orderId": "synthetic-order", "customerId": owner.customer_id,
                                     "contactId": owner.contact_id, "orderNumber": number}
    calls = []

    def claim(**data):
        calls.append(data)
        assert data["channel"] == "website"
        assert data["requires_payment"] is False and data["ttl_seconds"] == 0
        submissions.rows[data["submission_id"]] = {
            "submissionId": data["submission_id"], "contactId": data["contact_id"],
            "flowCode": data["flow_code"], "channel": data["channel"],
            "paymentRequired": data["requires_payment"], **data["extra"]}
        return SimpleNamespace(status="created")

    def run(body, **overrides):
        return web.dispatch(body, **{
            "owner": owner, "keys": keys, "orders": orders, "submissions": submissions,
            "now": 86400, "claim": claim, **overrides})
    return SimpleNamespace(run=run, owner=owner, keys=keys, orders=orders, submissions=submissions,
                           number=number, calls=calls)


def idea(**changes):
    return {"action": "website-nonpayment-submit", "service": "leave-review",
            "clickKey": "1" * 32, "topic": "improvement", "idea": "A synthetic idea", **changes}


def track(number, **changes):
    return {"action": "website-nonpayment-submit", "service": "shipments-track",
            "clickKey": "2" * 32, "orderNumber": number, "note": "A synthetic tracking note", **changes}


def test_disabled_gate_never_writes(setup, monkeypatch):
    monkeypatch.delenv("WEBSITE_F002_ENABLED")
    assert setup.run({"action": "website-nonpayment-readiness", "service": "leave-review"}) == (
        200, {"contract": "F002-website-v1", "available": False})
    assert setup.run(idea())[0] == 503
    assert not setup.calls and not setup.keys.puts


def test_private_idea_exact_replay(setup):
    first = setup.run(idea())
    assert first[0] == 200 and first[1]["status"] == "SUBMITTED"
    assert setup.run(idea()) == first
    assert len(setup.calls) == setup.keys.puts == 1
    saved = setup.submissions.rows[first[1]["reference"]]
    assert saved["visibility"] == "private" and saved["reviewType"] == "customer_idea"
    assert saved["source"] == "website"
    assert setup.run(idea(idea="different text"))[0] == 409
    assert len(setup.calls) == 1


def test_tracking_is_linked_to_owned_order(setup):
    first = setup.run(track(setup.number))
    assert first[0] == 200
    saved = setup.submissions.rows[first[1]["reference"]]
    assert saved["orderId"] == "synthetic-order" and saved["targetReference"] == setup.number
    assert setup.run(track(setup.number)) == first
    assert len(setup.calls) == 1
    setup.orders.rows["synthetic-order"]["customerId"] = "other-owner"
    assert setup.run(track(setup.number, clickKey="3" * 32))[0] == 404
    assert len(setup.calls) == 1


@pytest.mark.parametrize("payload", [
    idea(idea=""), idea(idea="x" * 2001), idea(topic="unapproved"),
    idea(customerId="forged"), idea(clickKey="bad"), idea(idea="\u0000bad"),
    track("WD-ORD-TEST2345", note="x" * 301),
    track("WD-ORD-TEST2345", contactId="forged"),
])
def test_strict_validation_before_writes(setup, payload):
    assert setup.run(payload)[0] == 400
    assert not setup.calls and not setup.keys.puts


def test_daily_cap_does_not_block_replay(setup):
    first = setup.run(idea())
    for n in range(2, web.DAILY_LIMIT + 1):
        assert setup.run(idea(clickKey=f"{n:032x}"))[0] == 200
    assert setup.run(idea(clickKey="f" * 32))[0] == 429
    assert setup.run(idea()) == first
    assert len(setup.calls) == web.DAILY_LIMIT


def test_failed_write_never_returns_success(setup):
    failed = lambda **data: SimpleNamespace(status="error")
    assert setup.run(idea(), claim=failed)[0] == 503
    assert not setup.submissions.rows
