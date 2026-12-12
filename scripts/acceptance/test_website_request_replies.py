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


def test_application_snapshot_owner_consent_version_and_revision(monkeypatch):
    import json
    from lambda_utils.ecommerce import request_applications as app
    row = track()
    keys, orders, submissions = stores([row])
    vault = Table({"file": {"status": "active", "ownerCustomerId": OWNER}})
    keys.put_item = lambda Item, **kwargs: keys.rows.update({Item["orderId"]: deepcopy(Item)})
    base = dict(order=NUMBER, reference=row["submissionId"], response=REPLY_ID)

    def call(op, staff=False, customer=OWNER, **params):
        submissions.pages = [{"Items": [{"submissionId": row["submissionId"]}]}]
        return app.execute(dict(base, op=op, **params), keys, orders, submissions, vault,
                           actor=STAFF if staff else None, customer=None if staff else customer)

    raw = dict(title="Apply", fields=[dict(type="consent", label="Confirm")])
    publish = dict(forms=[raw], text="Please complete", fileId="file")
    with pytest.raises(ValueError):
        call("publish", **publish)
    with pytest.raises(ValueError):
        call("publish", staff=True, **dict(publish, fileId="unknown"))
    for _ in range(2):
        assert call("publish", staff=True, **publish)["published"]
    assert len(submissions.writes) == 1
    version = call("read", staff=True)["requests"][0]["updates"][0]["forms"][0]["version"]
    raw["title"] = "Changed"
    with pytest.raises(ValueError):
        call("publish", staff=True, **publish)
    with pytest.raises(ValueError):
        call("load", version=version, customer="someone-else")
    with pytest.raises(ValueError):
        call("load", version="other")
    assert call("save", version=version, revision=0, answers=[False])["revision"] == 1
    assert call("load", version=version)["answers"] == [False]
    with pytest.raises(ValueError):
        call("save", version=version, revision=0, answers=[True])
    with pytest.raises(ValueError):
        call("quote", version=version, revision=1, answers=[False])
    monkeypatch.delenv("REQUEST_APPLICATION_PRICING", raising=False)
    assert app.quote(version) is None
    policy = {"tax": "exclusive", "gstBasisPoints": 1800, "charges": [{"label": "Test", "paise": 100}]}
    monkeypatch.setenv("REQUEST_APPLICATION_PRICING", json.dumps({version: policy}))
    result = call("quote", version=version, revision=1, answers=[True], totalPaise=1)
    assert result["quote"]["totalPaise"] == 23600
    assert result["quote"]["lines"][0]["paise"] == 19900
    assert result["paymentEnabled"] is False
    assert result["quote"]["expiresAt"] - result["quote"]["createdAt"] == 900
    assert result["quote"]["formVersion"] == version
    assert result["quote"]["assignmentId"] == result["assignmentId"]
    replay = call("quote", version=version, revision=1, answers=[True])
    assert replay == result
    repeat = call("quote", version=version, revision=2, answers=[True])
    assert repeat == result
    state = call("application-state", staff=True, version=version)
    assert state["state"] == "quote_ready"
    assert "answers" not in state
    assert call("load", version=version)["quote"] == result["quote"]
    monkeypatch.setenv("REQUEST_APPLICATION_PRICING", json.dumps({version: {**policy, "charges": []}}))
    assert call("load", version=version)["quote"] is None
    assert call("quote", version=version, revision=2, answers=[True])["quote"]["pricingVersion"] != result["quote"]["pricingVersion"]


def test_upload_projection_excludes_private_paths():
    from lambda_utils.ecommerce import request_applications as app
    keys = Table({})
    keys.scan = lambda **kwargs: {"Items": [dict(orderNumber=NUMBER, createdAt=1, uploadExpiresAt=2,
        files=[dict(documentId="a", fileName="a.pdf", stagingKey="private")])]}
    result = app.uploads(keys, "")
    assert result["rows"][0]["status"] == "Expired / unverified"
    assert "private" not in str(result)


def test_document_page_keeps_rejected_rows_without_download_capability():
    from lambda_utils.ecommerce import request_applications as app
    docs = Table({})

    def scan(**args):
        assert args["ExclusiveStartKey"] == {"documentId": "previous"}
        return {"Items": [dict(documentId="rejected", sourceType="flow", verificationStatus="rejected",
                               dropDocsRequestId="request", storageKey="private", url="private")],
                "LastEvaluatedKey": {"documentId": "next"}}
    docs.scan = scan
    result = app.document_page(docs, "previous")
    assert result["cursor"] == "next"
    assert result["rows"][0]["status"] == "rejected"
    assert "private" not in str(result)
