"""Offline request/reply round-trip contracts. No provider or live stores."""
from copy import deepcopy

import sys
import unittest
from pathlib import Path

# Import the shared Lambda layer directly, as in other offline release checks.
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'amplify/functions/shared'))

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

    def get_item(self, *, Key, ConsistentRead, **projection):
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


class RequestReplyAcceptance(unittest.TestCase):
    def test_track_reply_round_trip_is_owner_only_and_private_data_not_projected(self):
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

    def test_wrong_track_contract_refused(self):
        for changes in [
            {"channel": "whatsapp"}, {"flowCode": "other"}, {"websiteNonpaymentService": "referral"},
            {"paymentRequired": True}, {"paymentAttemptId": "another-payment"},
            {"paymentStatus": "paid"}, {"flowToken": "website:F006-website-v1:" + "c"*64},
            {"websiteNonpaymentFingerprint": "invalid"}, {"targetReference": "WD-ORD-DEF23456"},
            {"orderId": ""}, {"customerId": ""}]:
            with self.subTest(changes=changes):
                row = track(**changes)
                assert not view.is_saved_website_track(row)
                table = Table({row["submissionId"]: row})
                with self.assertRaisesRegex(ValueError, "CUSTOMER_UPDATE_UNAVAILABLE"):
                    view.publish_update(table, row, {"id": REPLY_ID, "text": "Fixture"}, 1100, actor=STAFF)
                assert table.writes == []

    def test_paid_request_reply_preserved_when_track_unavailable(self):
        for spec in [website_submit_request.SUBMIT, website_submit_request.AMENDMENT, website_submit_request.PICKUP]:
            with self.subTest(spec=spec):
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

    def test_bounded_incomplete_index_not_reported_empty(self):
        row = track()
        pages = [{"Items": [], "LastEvaluatedKey": {"submissionId": str(i)}} for i in range(view.MAX_TRACK_PAGES)]
        keys, orders, submissions = stores([row], pages=pages)
        unavailable = set()
        history, _ = view.history(keys, orders, submissions, OWNER, [NUMBER], track_unavailable=unavailable)
        assert unavailable == {NUMBER}
        assert history == {NUMBER: []}
        assert len(submissions.queries) == view.MAX_TRACK_PAGES

    def test_application_snapshot_owner_consent_version_and_revision(self):
        from lambda_utils.ecommerce import request_applications as app
        row = track()
        keys, orders, submissions = stores([row])
        vault = Table({"file": {"status": "active", "ownerCustomerId": OWNER}})
        keys.put_item = lambda Item, **kwargs: keys.rows.update({Item["orderId"]: deepcopy(Item)})
        base = dict(order=NUMBER, reference=row["submissionId"], response=REPLY_ID)

        payments = []
        def call(op, staff=False, customer=OWNER, **params):
            submissions.pages = [{"Items": [{"submissionId": row["submissionId"]}]}]
            return app.execute(dict(base, op=op, **params), keys, orders, submissions, vault,
                               actor=STAFF if staff else None, customer=None if staff else customer,
                               checkout=lambda *args: payments.append(args))

        raw = dict(title="Apply", fields=[dict(type="consent", label="Confirm")])
        publish = dict(forms=[raw], text="Please complete", fileId="file")
        with self.assertRaises(ValueError):
            call("publish", **publish)
        with self.assertRaises(ValueError):
            call("publish", staff=True, **dict(publish, fileId="unknown"))
        for _ in range(2):
            assert call("publish", staff=True, **publish)["published"]
        assert len(submissions.writes) == 1
        version = call("read", staff=True)["requests"][0]["updates"][0]["forms"][0]["version"]
        raw["title"] = "Changed"
        with self.assertRaises(ValueError):
            call("publish", staff=True, **publish)
        with self.assertRaises(ValueError):
            call("load", version=version, customer="someone-else")
        with self.assertRaises(ValueError):
            call("load", version="other")
        assert call("save", version=version, revision=0, answers=[False])["revision"] == 1
        assert call("load", version=version)["answers"] == [False]
        with self.assertRaises(ValueError):
            call("save", version=version, revision=0, answers=[True])
        with self.assertRaises(ValueError):
            call("quote", version=version, revision=1, answers=[False])
        result = call("quote", version=version, revision=1, answers=[True], totalPaise=1)
        assert result["quote"]["totalPaise"] == 29099
        assert [l["paise"] for l in result["quote"]["lines"]] == [19900, 3582, -117, 4900, 707, 127]
        assert result["quote"]["quoteId"] and result["quote"]["pricingVersion"]
        assert call("quote", version=version, revision=1, answers=[True]) == result
        assert call("load", version=version)["quote"] == result["quote"]
        with self.assertRaises(ValueError):
            call("pay", version=version, revision=2, answers=[True], expectedTotalPaise=29099, quoteId="changed")
        with self.assertRaises(ValueError):
            call("pay", version=version, revision=2, answers=[True], expectedTotalPaise=1)
        with self.assertRaises(ValueError):
            call("pay", version=version, revision=2, answers=[False], expectedTotalPaise=29099)
        assert not payments
        call("pay", version=version, revision=2, answers=[True], expectedTotalPaise=29099, quoteId=result["quote"]["quoteId"])
        assert payments[0][2]["response"] == REPLY_ID and payments[0][3] == 29099
        assert payments[0][2]["quoteId"] == result["quote"]["quoteId"]

    def test_upload_projection_excludes_private_paths(self):
        from lambda_utils.ecommerce import request_applications as app
        keys = Table({})
        keys.scan = lambda **kwargs: {"Items": [dict(orderNumber=NUMBER, createdAt=1, uploadExpiresAt=2,
            files=[dict(documentId="a", fileName="a.pdf", stagingKey="private")])]}
        result = app.uploads(keys, "")
        assert result["rows"][0]["status"] == "Expired / unverified"
        assert "private" not in str(result)

    def test_document_page_keeps_rejected_rows_without_download_capability(self):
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

    def test_linked_receipts_prove_customer_parent_capture_and_child_grant(self):
        from lambda_utils.ecommerce import paid_subscribe as sub, express_policy as policy
        class Orders(Table):
            def query(self, **kwargs):
                assert kwargs["KeyConditionExpression"] == "customerId = :owner"
                assert kwargs["ExpressionAttributeValues"] == {":owner": OWNER}
                return self.pages.pop(0) if self.pages else {"Items": []}
        def purchase(index, subscription):
            aid, oid = "attempt-"+str(index), "purchase-"+str(index)
            number = "WD-ORD-ABCD234" + str(index+2)
            ref = "WD-PAY-LINKED" + str(index)
            amount = 8067 if subscription else 30000
            meta = dict(linkedOrderId=OID, linkedOrderNumber=NUMBER)
            if subscription: meta["subscriptionVersion"] = sub.VERSION
            snapshot = dict(customer=OWNER, pricingMetadata=meta, items=[dict(
                productId=sub.PRODUCT_ID if subscription else policy.CONTRIBUTE_PRODUCT_ID,
                variantId=sub.SKU if subscription else policy.CONTRIBUTE_VARIANT_ID,
                quantity=1, unitPricePaise=2500 if subscription else 30000)])
            common = dict(customerId=OWNER, linkedOrderId=OID, linkedOrderNumber=NUMBER,
                          referenceId=ref, amountPaise=amount, currency="INR",
                          paymentAttemptId=aid, purchasedSnapshot=snapshot, snapshotHash="fixture-"+str(index))
            attempt = dict(common,status="PAYMENT_PAID",contactId="synthetic-contact",
                           verifiedCapturedPaise=amount,verifiedProviderPaymentId="pay-"+str(index),paidAt=1010+index)
            if subscription: attempt["subscriptionVersion"]=sub.VERSION
            return dict(common,orderId=oid,orderNumber=number,createdAt=1020+index,
                        providerPaymentId=attempt["verifiedProviderPaymentId"]),attempt
        child1,attempt1=purchase(1,True)
        child2,attempt2=purchase(2,False)
        foreign,foreign_attempt=purchase(3,True)
        foreign["customerId"]="other"
        changed,changed_attempt=purchase(4,False)
        changed_attempt["linkedOrderId"]="wrong-order"
        rows=[child1,child2,foreign,changed]
        parent=dict(orderId=OID,customerId=OWNER,orderNumber=NUMBER)
        keys=Table({order_keys.ORDER_NUMBER_PREFIX+NUMBER:{"orderIdRef":OID}})
        orders=Orders({OID:parent,**{x["orderId"]:x for x in rows}},
                      pages=[{"Items":[{"orderId":x["orderId"]} for x in rows]}])
        attempts=Table({x["paymentAttemptId"]:x for x in [attempt1,attempt2,foreign_attempt,changed_attempt]})
        got=view.linked_receipts_for_order(keys,orders,attempts,OWNER,NUMBER)
        assert got["complete"] and got["orderNumber"]==NUMBER
        assert [(x["service"],x["amountPaise"],x["createdAt"]) for x in got["linkedReceipts"]]==[
            ("Contribute",30000,1022),("Subscribe",8067,1021)]
        assert all("customerId" not in x and "paymentAttemptId" not in x for x in got["linkedReceipts"])
        assert foreign["paymentAttemptId"] not in attempts.reads
        with self.assertRaises(ValueError):
            view.linked_receipts_for_order(keys,orders,attempts,"foreign",NUMBER)
        orders.pages=[{"Items":[],"LastEvaluatedKey":{"orderId":"another","customerId":OWNER,"createdAt":1000}} for _ in range(4)]
        assert view.linked_receipts_for_order(keys,orders,attempts,OWNER,NUMBER)["complete"] is False

    def test_multiple_vault_attachments_and_historical_audit(self):
        from lambda_utils.ecommerce import request_applications as app
        row=track()
        keys,orders,submissions=stores([row])
        vault=Table({"file1":{"fileId":"file1","ownerCustomerId":OWNER,"status":"active","orderId":OID,"orderNumber":NUMBER},
                     "file2":{"fileId":"file2","ownerCustomerId":OWNER,"status":"active"},
                     "foreign":{"fileId":"foreign","ownerCustomerId":"other","status":"active"}})
        body=dict(op="publish",order=NUMBER,reference=row["submissionId"],response=REPLY_ID,
                  text="Two files",fileIds=["file1","file2"],forms=[])
        assert app.execute(body,keys,orders,submissions,vault,actor=STAFF)["published"]
        assert app.execute(body,keys,orders,submissions,vault,actor=STAFF)["published"]
        assert len(submissions.writes)==1
        with self.assertRaises(ValueError):
            app.execute(dict(body,fileIds=["file1","foreign"]),keys,orders,submissions,vault,actor=STAFF)
        with self.assertRaises(ValueError):
            app.execute(dict(body,fileIds=["file1","file1"]),keys,orders,submissions,vault,actor=STAFF)
        saved=submissions.rows[row["submissionId"]]
        public=view._public_updates(saved[view.UPDATE_FIELD])
        assert public[0]["fileIds"]==["file1","file2"] and public[0]["fileId"]=="file1"
        assert "postedBy" not in public[0]
        assert app._audit(saved)[0]["actor"]==STAFF and app._audit(saved)[0]["files"]==["file1","file2"]

    def test_reusable_form_version_register(self):
        from lambda_utils.ecommerce import request_applications as app
        keys=Table({})
        keys.put_item=lambda Item,**kwargs: keys.rows.update({Item["orderId"]:deepcopy(Item)})
        def update(Key,ExpressionAttributeValues,**kwargs):
            row=keys.rows[Key["orderId"]]
            assert row["revision"]==ExpressionAttributeValues[":old"]
            row.update(forms=deepcopy(ExpressionAttributeValues[":forms"]),revision=ExpressionAttributeValues[":next"])
        keys.update_item=update
        raw=dict(title="Form one",fields=[dict(type="text",label="Question")])
        assert app.template_library(keys)=={"forms":[],"revision":0}
        first=app.save_template(keys,raw,STAFF)
        assert first["revision"]==1
        assert app.save_template(keys,raw,STAFF)==first
        second=app.save_template(keys,dict(raw,title="Form two"),STAFF)
        assert second["revision"]==2 and len(second["forms"])==2
        assert second["forms"][0]==first["forms"][0]
        assert app.template_library(keys)==second

    def test_directory_exact_order_membership_and_cursor(self):
        from lambda_utils.ecommerce import request_applications as app
        row=track()
        foreign=track(submissionId="WD-TRK-"+"C"*24,customerId="foreign")
        keys,orders,submissions=stores([row,foreign])
        submissions.query=lambda **kwargs: {"Items":[{"submissionId":row["submissionId"]},{"submissionId":foreign["submissionId"]}]}
        # Track is after the three paid request flow codes.
        result=app.request_directory(keys,orders,submissions,{"index":3,"submissionId":""})
        assert len(result["rows"])==1 and result["rows"][0]["reference"]==row["submissionId"]
        assert result["cursor"]=={"index":4,"submissionId":""}
        assert "phone" not in result["rows"][0]


if __name__ == '__main__':
    unittest.main(verbosity=2)
