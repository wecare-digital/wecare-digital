"""Offline request/reply round-trip contracts. No provider or live stores."""
from copy import deepcopy

import pytest

from lambda_utils.ecommerce import f004_customer_view as view, order_keys, website_submit_request

NUMBER = "WD-ORD-ABC23456"
OID = "fixture-order"
OWNER = "fixture-owner"
REPLY_ID = "12345678-1234-4234-8234-123456789abc"
STAFF = "fixture-operator"


def track(**changes):
    row = {"submissionId": "WD-TRK-" + "A" * 24,
           "flowToken": "website:F006-website-v1:" + "a" * 64,
           "channel": "website", "source": "website", "flowCode": "shipments",
           "websiteNonpaymentService": "shipments-track", "websiteNonpaymentFingerprint": "b" * 64,
           "paymentRequired": False, "paymentStatus": "none", "customerId": OWNER,
           "orderId": OID, "orderNumber": NUMBER, "targetReference": NUMBER, "targetType": "order",
           "createdAt": 1000, "updatedAt": 1000, "status": "open", "notes": "private staff note",
           "formData": '{"note":"private submitted form"}'}
    return dict(row, **changes)


def paid(spec):
    aid = "fixture-attempt-" + spec.service
    row = dict(submissionId=spec.reference_prefix + "-ABC12345",
               flowToken=spec.token_prefix + aid, flowCode=spec.flow_code,
               paymentAttemptId=aid, paymentStatus="paid",
               customerId=OWNER, orderId=OID, orderNumber=NUMBER, channel="website",
               createdAt=999, updatedAt=999, status="open")
    return row


class Table:
    def __init__(self, rows, pages=None, denied=False):
        self.rows = deepcopy(rows)
        self.pages = deepcopy(pages)
        self.denied = denied
        self.reads = []
        self.queries = []
        self.writes = []

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead is True
        key = next(iter(Key.values()))
        self.reads.append(key)
        return {"Item": deepcopy(self.rows[key])} if key in self.rows else {}

    def query(self, **kwargs):
        assert kwargs["IndexName"] == "orderId"
        assert kwargs["KeyConditionExpression"] == "orderId = :order"
        assert kwargs["ExpressionAttributeValues"] == {":order": OID, ":website": "website", ":track": "shipments-track"}
        assert kwargs["ProjectionExpression"] == "submissionId"
        assert kwargs["Select"] == "SPECIFIC_ATTRIBUTES"
        assert kwargs["Limit"] == view.MAX_TRACK_PAGE_SIZE
        self.queries.append(kwargs)
        if self.denied:
            raise RuntimeError("fixture index unavailable")
        return self.pages.pop(0) if self.pages else {"Items": []}

    def update_item(self, **kwargs):
        self.writes.append(kwargs)
        assert kwargs["UpdateExpression"] == "SET #updates = :next"
        assert "flowToken = :flow AND customerId = :owner AND orderId = :order" in kwargs["ConditionExpression"]
        key = kwargs["Key"]["submissionId"]
        self.rows[key][view.UPDATE_FIELD] = deepcopy(kwargs["ExpressionAttributeValues"][":next"])


def stores(rows, activities=None, pages=None, denied=False):
    keys = Table({order_keys.ORDER_NUMBER_PREFIX + NUMBER: {"orderIdRef": OID}})
    orders = Table({OID: {"customerId": OWNER, "orderNumber": NUMBER,
                         "serviceActivities": activities or []}})
    submissions = Table({row["submissionId"]: row for row in rows}, pages, denied)
    return keys, orders, submissions


def test_track_reply_round_trip_is_owner_only_and_private_data_not_projected():
    row = track()
    other = track(submissionId="WD-TRK-" + "C" * 24,
                  flowToken="website:F006-website-v1:" + "c" * 64, customerId="other-owner")
    keys, orders, submissions = stores([row, other], pages=[
        {"Items": [{"submissionId": other["submissionId"]}], "LastEvaluatedKey": {"submissionId": other["submissionId"]}},
        {"Items": [{"submissionId": row["submissionId"]}]}])
    assert view.is_saved_website_track(row)
    update = {"id": REPLY_ID, "text": "Your tracking update"}
    assert view.publish_update(submissions, row, update, 1100, actor=STAFF)
    written = submissions.rows[row["submissionId"]]
    assert written[view.UPDATE_FIELD][0]["postedBy"] == STAFF
    assert not view.publish_update(submissions, written, update, 1101, actor=STAFF)
    result, payments = view.history(keys, orders, submissions, OWNER, [NUMBER])
    assert result[NUMBER] == [{"reference": row["submissionId"], "status": "open", "active": True,
                               "createdAt": 1000, "updatedAt": 1000,
                               "updates": [{"text": update["text"], "postedAt": 1100}]}]
    assert payments[NUMBER] == []
    assert len(submissions.writes) == 1
    assert "websiteNonpaymentFingerprint = :fingerprint" in submissions.writes[0]["ConditionExpression"]
    assert "private" not in str(result) and STAFF not in str(result)
    assert view.history(keys, orders, submissions, "other-owner", [NUMBER]) == ({}, {})
    assert len(submissions.queries) == 2


@pytest.mark.parametrize("changes", [
    {"channel": "whatsapp"}, {"flowCode": "other"}, {"websiteNonpaymentService": "referral"},
    {"paymentRequired": True}, {"paymentAttemptId": "another-payment"},
    {"paymentStatus": "paid"}, {"flowToken": "website:F006-website-v1:" + "c"*64},
    {"websiteNonpaymentFingerprint": "invalid"}, {"targetReference": "WD-ORD-DEF23456"},
    {"orderId": ""}, {"customerId": ""}])
def test_wrong_track_contract_refused(changes):
    row = track(**changes)
    assert not view.is_saved_website_track(row)
    table = Table({row["submissionId"]: row})
    with pytest.raises(ValueError, match="CUSTOMER_UPDATE_UNAVAILABLE"):
        view.publish_update(table, row, {"id": REPLY_ID, "text": "Fixture"}, 1100, actor=STAFF)
    assert table.writes == []


@pytest.mark.parametrize("spec", [website_submit_request.SUBMIT, website_submit_request.AMENDMENT, website_submit_request.PICKUP])
def test_paid_request_reply_preserved_when_track_unavailable(spec):
    row = paid(spec)
    activity = {"serviceCode": spec.service, "flowSubmissionId": row["submissionId"],
                "paymentAttemptId": row["paymentAttemptId"]}
    keys, orders, submissions = stores([row], [activity], denied=True)
    assert view.publish_update(submissions, row, {"id": REPLY_ID, "text": "Fixture reply"}, 1100, actor=STAFF)
    unavailable = set()
    history, _ = view.history(keys, orders, submissions, OWNER, [NUMBER], track_unavailable=unavailable)
    assert unavailable == {NUMBER}
    assert history[NUMBER][0]["updates"] == [{"text": "Fixture reply", "postedAt": 1100}]
    assert len(submissions.writes) == 1


def test_bounded_incomplete_index_not_reported_empty():
    row = track()
    pages = [{"Items": [], "LastEvaluatedKey": {"submissionId": str(i)}} for i in range(view.MAX_TRACK_PAGES)]
    keys, orders, submissions = stores([row], pages=pages)
    unavailable = set()
    history, _ = view.history(keys, orders, submissions, OWNER, [NUMBER], track_unavailable=unavailable)
    assert unavailable == {NUMBER}
    assert history == {NUMBER: []}
    assert len(submissions.queries) == view.MAX_TRACK_PAGES
