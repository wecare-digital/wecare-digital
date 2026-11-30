"""Offline F003 storage contracts; no customer uploads or provider calls."""
from copy import deepcopy
from io import BytesIO
import hashlib

import pytest
from botocore.exceptions import ClientError

from lambda_utils import media_paths
from lambda_utils.ecommerce import website_drop_docs as f003

NUMBER = "WD-ORD-7ZTSG8X7"
ORDER = "existing-internal-order"
OWNER = "customer-a"
CLICK = "a" * 32
NOW = 1767225600
# Synthetic signature only. The injected validator is a test double, not a parser.
PDF = b"%PDF-1.7\nsynthetic fixture\n%%EOF\n"


def conflict():
    return ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "Write")


class Table:
    def __init__(self, rows):
        self.rows = deepcopy(rows)
        self.writes = 0

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead is True
        assert len(Key) == 1
        return {"Item": deepcopy(self.rows.get(next(iter(Key.values())), {}))}

    def put_item(self, *, Item, ConditionExpression):
        assert ConditionExpression == "attribute_not_exists(orderId)"
        key = Item["orderId"]
        if key in self.rows:
            raise conflict()
        self.rows[key] = deepcopy(Item)
        self.writes += 1

    def update_item(self, *, Key, UpdateExpression, ConditionExpression,
                    ExpressionAttributeNames, ExpressionAttributeValues):
        assert UpdateExpression == "SET verifiedFiles=:files, verifiedHash=:hash, verifiedAt=:stamp"
        assert "attribute_not_exists(verifiedFiles)" in ConditionExpression
        assert ExpressionAttributeNames == {"#kind": "kind"}
        v = ExpressionAttributeValues
        row = self.rows[Key["orderId"]]
        if ("verifiedFiles" in row or row["customerId"] != v[":owner"]
                or row["selectedOrderId"] != v[":order"] or row["kind"] != v[":kind"]
                or row["fingerprint"] != v[":fingerprint"]):
            raise conflict()
        row.update(verifiedFiles=deepcopy(v[":files"]), verifiedHash=v[":hash"],
                   verifiedAt=v[":stamp"])
        self.writes += 1


@pytest.fixture
def tables():
    return (Table({"ORDERNO#" + NUMBER: {"orderIdRef": ORDER}}),
            Table({ORDER: {"orderId": ORDER, "orderNumber": NUMBER, "customerId": OWNER}}))


def file(data=PDF, **overrides):
    return dict({"name": "Identity proof", "fileName": "identity.pdf",
                 "contentType": "application/pdf", "size": len(data),
                 "sha256": hashlib.sha256(data).hexdigest()}, **overrides)


def reserve(tables, **changes):
    return f003.reserve_manifest(*tables, **dict(
        {"owner": OWNER, "number": NUMBER, "click_key": CLICK, "note": "Please review",
         "files": [file()], "now": NOW}, **changes))


class S3:
    def __init__(self, manifest, data=PDF):
        self.rows = {f["stagingKey"]: (f, data) for f in manifest["files"]}
        self.calls = []
        self.version = "exact-s3-version"
        self.scan = "NO_THREATS_FOUND"
        self.encryption = "AES256"

    def generate_presigned_post(self, **kwargs):
        self.calls.append(("post", kwargs))
        return {"url": "https://example.invalid", "fields": {"key": kwargs["Key"]}}

    def head_object(self, **kwargs):
        self.calls.append(("head", kwargs))
        f, data = self.rows[kwargs["Key"]]
        return {"VersionId": self.version, "ContentLength": len(data),
                "ContentType": f["contentType"], "ServerSideEncryption": self.encryption}

    def get_object_tagging(self, **kwargs):
        self.calls.append(("tags", kwargs))
        assert kwargs["VersionId"] == self.version
        return {"TagSet": [] if self.scan is None else [
            {"Key": "GuardDutyMalwareScanStatus", "Value": self.scan}]}

    def get_object(self, **kwargs):
        self.calls.append(("get", kwargs))
        assert kwargs["VersionId"] == self.version
        f, data = self.rows[kwargs["Key"]]
        return {"VersionId": self.version, "ContentType": f["contentType"], "Body": BytesIO(data)}


def test_order_folder_and_replay_no_business_ids(tables):
    first = reserve(tables, files=[file()] * 11)
    assert len(first["files"]) == 11
    assert first["selectedOrderId"] == ORDER
    assert first["orderNumber"] == NUMBER
    assert not {"requestId", "submissionId", "serviceRequestId"} & first.keys()
    assert len({x["documentId"] for x in first["files"]}) == 11
    for f in first["files"]:
        assert f["finalKey"] == (
            media_paths.DROP_DOCS_UPLOAD_PREFIX + NUMBER + "/2026-01-01/00-00-00Z/"
            + f["documentId"] + ".pdf")
        assert f["stagingKey"].startswith(f003.STAGING_PREFIX + NUMBER + "/")
        assert media_paths.is_gated(f["finalKey"])
        assert media_paths.is_gated(f["stagingKey"])
        assert "identity" not in f["finalKey"]
    assert reserve(tables, files=[file()] * 11, now=NOW + 10) == first
    assert tables[0].writes == 1
    second = reserve(tables, click_key="b" * 32)
    assert second["files"][0]["finalKey"] not in {f["finalKey"] for f in first["files"]}
    with pytest.raises(f003.UploadRejected, match="UPLOAD_MANIFEST_CONFLICT"):
        reserve(tables, note="A different note")


def test_owner_and_order_checked_before_any_write(tables):
    with pytest.raises(f003.UploadRejected, match="ORDER_UNAVAILABLE"):
        reserve(tables, owner="customer-b")
    with pytest.raises(f003.UploadRejected, match="ORDER_UNAVAILABLE"):
        reserve(tables, number="../another-order")
    assert tables[0].writes == 0
    reserve(tables)
    with pytest.raises(f003.UploadRejected, match="ORDER_UNAVAILABLE"):
        f003.load_manifest(*tables, owner="customer-b", number=NUMBER, click_key=CLICK)


@pytest.mark.parametrize("changes", [
    {"fileName": "test.zip", "contentType": "application/zip"},
    {"fileName": "test.rar"},
    {"fileName": "test.7z"},
    {"fileName": "test.pdf", "contentType": "application/zip"},
    {"fileName": "../../test.pdf"},
    {"fileName": "dir\\test.pdf"},
    {"size": 0}, {"size": True}, {"size": f003.MAX_FILE_BYTES + 1},
    {"sha256": "not-a-hash"}, {"name": ""}, {"name": "unsafe\x00name"},
    {"storageKey": "secure/d/public/another-customer.pdf"},
])
def test_reject_bad_file_metadata(tables, changes):
    with pytest.raises(f003.UploadRejected):
        reserve(tables, files=[file(**changes)])
    assert tables[0].writes == 0


def test_batch_limits(tables):
    assert len(f003.validate_files([file()] * 50)) == 50
    for files in ([], [file()] * 51, [file(size=f003.MAX_FILE_BYTES)] * 26):
        with pytest.raises(f003.UploadRejected):
            reserve(tables, files=files)


def test_presign_exact_file_and_expiry(tables):
    m = reserve(tables)
    s3 = S3(m)
    result = f003.presign_uploads(s3, m, now=NOW)
    assert result[0]["documentId"] == m["files"][0]["documentId"]
    _, call = s3.calls[0]
    assert call["Bucket"] == media_paths.BUCKET
    assert call["Key"] == m["files"][0]["stagingKey"]
    assert call["Fields"] == {"Content-Type": "application/pdf",
                              "x-amz-server-side-encryption": "AES256"}
    assert ["content-length-range", len(PDF), len(PDF)] in call["Conditions"]
    assert call["ExpiresIn"] == f003.PRESIGN_SECONDS
    with pytest.raises(f003.UploadRejected, match="UPLOAD_EXPIRED"):
        f003.presign_uploads(s3, m, now=NOW + f003.UPLOAD_WINDOW)
    tampered = deepcopy(m)
    tampered["files"][0]["stagingKey"] = "secure/u/another-order/private.pdf"
    with pytest.raises(f003.UploadRejected, match="INVALID_STORED_PATH"):
        f003.presign_uploads(s3, tampered, now=NOW)


def test_freeze_exact_clean_version_replay_and_no_more_signing(tables):
    m = reserve(tables)
    s3 = S3(m)
    calls = []
    def parser(mime, data):
        calls.append((mime, data))
        return True
    args = dict(owner=OWNER, number=NUMBER, click_key=CLICK, validate_content=parser, now=NOW)
    frozen = f003.freeze_manifest(*tables, s3, **args)
    assert len(frozen["verifiedHash"]) == 64
    assert frozen["verifiedFiles"][0]["versionId"] == "exact-s3-version"
    assert calls == [("application/pdf", PDF)]
    assert [name for name, _ in s3.calls] == ["head", "tags", "get"]
    s3.version = "newer-upload-version"
    assert f003.freeze_manifest(*tables, s3, **args) == frozen
    assert len(s3.calls) == 3
    with pytest.raises(f003.UploadRejected, match="UPLOAD_ALREADY_VERIFIED"):
        f003.presign_uploads(s3, frozen, now=NOW)


@pytest.mark.parametrize("scan", [None, "THREATS_FOUND", "UNSUPPORTED", "ACCESS_DENIED", "FAILED"])
def test_missing_or_unclean_scan_never_freezes(tables, scan):
    m = reserve(tables)
    s3 = S3(m)
    s3.scan = scan
    with pytest.raises(f003.UploadRejected, match="MALWARE_SCAN_NOT_CLEAN"):
        f003.freeze_manifest(*tables, s3, owner=OWNER, number=NUMBER, click_key=CLICK,
                             validate_content=lambda *_: True, now=NOW)
    assert tables[0].writes == 1
    assert "verifiedFiles" not in tables[0].rows[m["orderId"]]
    assert [name for name, _ in s3.calls] == ["head", "tags"]


def test_zip_disguised_as_pdf_and_wrong_bytes_rejected(tables):
    archive = b"PK\x03\x04fake-archive"
    m = reserve(tables, files=[file(archive)])
    s3 = S3(m, data=archive)
    with pytest.raises(f003.UploadRejected, match="DOCUMENT_CONTENT_REJECTED"):
        f003.inspect_staged_file(s3, m, m["files"][0]["documentId"],
                                 validate_content=lambda *_: True)
    original = reserve(tables, click_key="b" * 32)
    s3 = S3(original, data=PDF.replace(b"synthetic", b"malicious"))
    with pytest.raises(f003.UploadRejected):
        f003.inspect_staged_file(s3, original, original["files"][0]["documentId"],
                                 validate_content=lambda *_: True)


def test_no_parser_or_version_or_encryption_is_not_verified(tables):
    m = reserve(tables)
    s3 = S3(m)
    doc = m["files"][0]["documentId"]
    with pytest.raises(f003.UploadRejected, match="CONTENT_VALIDATOR_UNAVAILABLE"):
        f003.inspect_staged_file(s3, m, doc, validate_content=None)
    with pytest.raises(f003.UploadRejected, match="DOCUMENT_CONTENT_REJECTED"):
        f003.inspect_staged_file(s3, m, doc, validate_content=lambda *_: False)
    s3.version = "null"
    with pytest.raises(f003.UploadRejected, match="UPLOAD_OBJECT_MISMATCH"):
        f003.inspect_staged_file(s3, m, doc, validate_content=lambda *_: True)
    s3.version = "exact-s3-version"
    s3.encryption = None
    with pytest.raises(f003.UploadRejected, match="UPLOAD_OBJECT_MISMATCH"):
        f003.inspect_staged_file(s3, m, doc, validate_content=lambda *_: True)


# Native paid promotion tests use an injected transaction recorder and fake S3.
# DynamoDB expression/IAM integration is a separate release gate.
from lambda_utils.ecommerce import website_drop_docs_paid as paid
from boto3.dynamodb.types import TypeDeserializer


def paid_fixture(tables, count=11):
    keys, orders = tables
    keys.name, orders.name = "keys", "orders"
    m = reserve(tables, files=[file()] * count)
    s3 = S3(m)
    m = f003.freeze_manifest(*tables, s3, owner=OWNER, number=NUMBER, click_key=CLICK,
                             validate_content=lambda *_: True, now=NOW)
    aid = "existing-payment-attempt"
    keys.rows[m["orderId"]]["paymentAttemptId"] = aid
    keys.rows["PAYMENTATTEMPT#" + aid] = {"orderIdRef": ORDER, "orderNumber": NUMBER}
    a = {"paymentAttemptId": aid, "customerId": OWNER, "selectedOrderId": ORDER,
         "selectedOrderNumber": NUMBER, "orderId": ORDER, "orderNumber": NUMBER,
         "singleOrderService": True, "serviceCode": "DROP_DOCS", "serviceSku": f003.SKU,
         "flowCapability": "drop_docs", "websiteForm": paid.VERSION,
         "checkoutMode": "WEBSITE_RAZORPAY_STANDARD", "status": "PAYMENT_PAID",
         "finalizationStage": "ORDER_FINALIZED", "currency": "INR", "amountPaise": 28687,
         "verifiedCapturedPaise": 28687, "razorpayChargedPaise": 28687,
         "verifiedProviderPaymentId": "pay_fixture", "providerOrderId": "order_fixture",
         "referenceId": "WD-PAY-FIXTURE", "paidAt": NOW,
         paid.MANIFEST_FIELD: m["orderId"], paid.HASH_FIELD: m["verifiedHash"]}
    orders.rows[ORDER]["serviceActivityPaymentIds"] = [aid]
    orders.rows[ORDER]["serviceActivities"] = [{
        "activityType": "REQUEST_SERVICE", "serviceCode": "DROP_DOCS", "sku": f003.SKU,
        "flowCapability": "drop_docs", "paymentAttemptId": aid, "currency": "INR",
        "referenceId": a["referenceId"], "providerPaymentId": a["verifiedProviderPaymentId"],
        "amountPaise": a["amountPaise"], "flowStatus": "PENDING", "paidAt": NOW,
    }]
    attempts = Table({})
    attempts.name = "attempts"
    attempts.rows[aid] = a
    docs = Table({})
    docs.name = "documents"
    return keys, orders, attempts, docs, m, aid


class FinalS3:
    def __init__(self, manifest):
        self.source = {f["stagingKey"]: f for f in manifest["files"]}
        self.final = {}
        self.calls = []
        self.corrupt = False

    def get_object_tagging(self, **kw):
        assert kw["Key"] in self.source and kw["VersionId"] == "exact-s3-version"
        return {"TagSet": [{"Key": "GuardDutyMalwareScanStatus", "Value": "NO_THREATS_FOUND"}]}

    def copy_object(self, **kw):
        self.calls.append(kw)
        src = kw["CopySource"]
        assert src["VersionId"] == "exact-s3-version"
        assert kw["Key"].startswith(media_paths.DROP_DOCS_UPLOAD_PREFIX + NUMBER + "/")
        assert kw["ServerSideEncryption"] == "AES256" and kw["TaggingDirective"] == "REPLACE"
        version = "final-" + str(len(self.calls))
        self.final[kw["Key"]] = (version, self.source[src["Key"]])
        return {"VersionId": version, "CopySourceVersionId": src["VersionId"]}

    def head_object(self, **kw):
        version, f = self.final[kw["Key"]]
        assert kw["VersionId"] == version
        return {"VersionId": version, "ContentLength": len(PDF),
                "ContentType": f["contentType"], "ServerSideEncryption": "AES256"}

    def get_object(self, **kw):
        version, f = self.final[kw["Key"]]
        assert kw["VersionId"] == version
        return {"VersionId": version, "Body": BytesIO(b"bad" if self.corrupt else PDF)}


def test_paid_promotion_is_atomic_order_only_and_retryable(tables, monkeypatch):
    keys, orders, attempts, docs, m, aid = paid_fixture(tables)
    s3 = FinalS3(m)
    transactions = []

    def transact(table, writes):
        assert table is keys
        assert len(writes) == 14  # 11 documents + three conditional ledger updates
        transactions.append(writes)
        assert all("ConditionExpression" in next(iter(w.values())) for w in writes)
        des = TypeDeserializer()
        rows = [{k: des.deserialize(v) for k, v in w["Put"]["Item"].items()}
                for w in writes if "Put" in w]
        ids = [r["documentId"] for r in rows]
        assert len(ids) == len(set(ids)) == 11
        for row in rows:
            assert row["sourceType"] == paid.SOURCE and row["orderId"] == ORDER
            assert not {"requestId", "submissionId", "dropDocsRequestId", "documentRef"} & row.keys()
            assert row["storageVersionId"].startswith("final-")
            docs.rows[row["documentId"]] = row
        orders.rows[ORDER]["serviceActivities"][0].update(flowStatus="COMPLETED", dropDocsDocumentIds=ids)
        attempts.rows[aid].update({paid.COMPLETED_FIELD: NOW, paid.DOC_IDS_FIELD: ids})
        keys.rows[m["orderId"]].update(publishedDocumentIds=ids, publishedAt=NOW)

    monkeypatch.setattr(paid, "_transact", transact)
    kwargs = dict(attempt_id=aid, invoice_confirmed=lambda *_: True, now=NOW)
    result = paid.promote_paid(keys, orders, attempts, docs, s3, **kwargs)
    assert len(result) == 11 and len(s3.calls) == 11 and len(transactions) == 1
    assert paid.promote_paid(keys, orders, attempts, docs, s3, **kwargs) == result
    assert len(s3.calls) == 11 and len(transactions) == 1


@pytest.mark.parametrize("field,value", [
    ("status", "PAYMENT_PENDING"), ("serviceSku", "RSR7M2P9"),
    ("verifiedCapturedPaise", 1), ("customerId", "other-owner"),
    (paid.HASH_FIELD, "tampered"), ("providerOrderId", ""),
])
def test_wrong_payment_never_copies_or_publishes(tables, field, value, monkeypatch):
    keys, orders, attempts, docs, m, aid = paid_fixture(tables, count=1)
    s3 = FinalS3(m)
    attempts.rows[aid][field] = value
    monkeypatch.setattr(paid, "_transact", lambda *_: pytest.fail("must not publish"))
    with pytest.raises(f003.UploadRejected):
        paid.promote_paid(keys, orders, attempts, docs, s3, attempt_id=aid,
                          invoice_confirmed=lambda *_: True)
    assert not s3.calls and not docs.rows


def test_unconfirmed_invoice_corrupt_copy_and_failed_transaction(tables, monkeypatch):
    keys, orders, attempts, docs, m, aid = paid_fixture(tables, count=2)
    s3 = FinalS3(m)
    monkeypatch.setattr(paid, "_transact", lambda *_: pytest.fail("must not publish"))
    with pytest.raises(f003.UploadRejected, match="DROP_DOCS_INVOICE_NOT_CONFIRMED"):
        paid.promote_paid(keys, orders, attempts, docs, s3, attempt_id=aid,
                          invoice_confirmed=lambda *_: False)
    assert not s3.calls
    s3.corrupt = True
    with pytest.raises(f003.UploadRejected, match="DROP_DOCS_COPY_NOT_VERIFIED"):
        paid.promote_paid(keys, orders, attempts, docs, s3, attempt_id=aid,
                          invoice_confirmed=lambda *_: True)
    assert not docs.rows
    s3.corrupt = False

    def fail(*_):
        raise RuntimeError("transaction unavailable")
    monkeypatch.setattr(paid, "_transact", fail)
    with pytest.raises(RuntimeError, match="transaction unavailable"):
        paid.promote_paid(keys, orders, attempts, docs, s3, attempt_id=aid,
                          invoice_confirmed=lambda *_: True)
    assert not docs.rows and paid.COMPLETED_FIELD not in attempts.rows[aid]


def test_bind_checks_existing_customer_slot_and_no_provider_creation(tables, monkeypatch):
    keys, orders, attempts, docs, m, aid = paid_fixture(tables, count=1)
    keys.rows[m["orderId"]].pop("paymentAttemptId")
    a = attempts.rows[aid]
    for attr in (paid.MANIFEST_FIELD, paid.HASH_FIELD, "providerOrderId"):
        a.pop(attr)
    a["status"] = "CREATED"
    writes_seen = []
    def transact(table, writes):
        writes_seen.extend(writes)
        assert len(writes) == 4
        fence = writes[0]["ConditionCheck"]
        assert fence["Key"]["orderId"]["S"] == "WEBCUSTOMERPAYMENT#" + OWNER
        assert fence["ExpressionAttributeValues"][":phase"]["S"] == "RESERVED"
        assert fence["ExpressionAttributeValues"][":aid"]["S"] == aid
        assert fence["ExpressionAttributeValues"][":key"]["S"] == CLICK
        keys.rows[m["orderId"]]["paymentAttemptId"] = aid
        a.update({paid.MANIFEST_FIELD: m["orderId"], paid.HASH_FIELD: m["verifiedHash"]})
    monkeypatch.setattr(paid, "_transact", transact)
    args = dict(owner=OWNER, number=NUMBER, click_key=CLICK, attempt_id=aid, now=NOW)
    assert paid.bind_verified_manifest(keys, orders, attempts, **args)["paymentAttemptId"] == aid
    assert paid.bind_verified_manifest(keys, orders, attempts, **args)["paymentAttemptId"] == aid
    assert len(writes_seen) == 4


from lambda_utils.ecommerce import website_drop_docs_view as view


def test_resource_transaction_marshals_exactly_once(monkeypatch):
    from types import SimpleNamespace
    from decimal import Decimal
    captured = []
    client = SimpleNamespace(transact_write_items=lambda **kw: captured.append(kw))
    table = SimpleNamespace(name="keys", meta=SimpleNamespace(client=client))
    tx = paid._update(table, {"orderId": "order"}, "SET test=:v",
                      "attribute_exists(orderId)", {":v": 7})
    paid._transact(table, [tx])
    spec = captured[0]["TransactItems"][0]["Update"]
    assert spec["Key"] == {"orderId": "order"}
    assert spec["ExpressionAttributeValues"] == {":v": Decimal(7)}


def published_fixture(tables):
    keys, orders, attempts, docs, m, aid = paid_fixture(tables, count=2)
    ids = [f["documentId"] for f in m["files"]]
    for f, v in paid.verified_entries(m):
        row = paid._document(attempts.rows[aid], orders.rows[ORDER], m, f, v,
                             "final-version-" + f["documentId"], NOW)
        docs.rows[row["documentId"]] = row
    orders.rows[ORDER]["serviceActivities"][0].update(flowStatus="COMPLETED", dropDocsDocumentIds=ids)
    attempts.rows[aid].update({paid.COMPLETED_FIELD: NOW, paid.DOC_IDS_FIELD: ids})
    keys.rows[m["orderId"]].update(publishedDocumentIds=ids, publishedAt=NOW)
    return keys, orders, attempts, docs, ids


def test_order_history_and_exact_private_download(tables):
    keys, orders, attempts, docs, ids = published_fixture(tables)
    args = (keys, orders, attempts, docs)
    staff = view.staff_documents(*args, order_id=ORDER)
    assert len(staff) == 2 and all(r["orderId"] == ORDER for r in staff)
    history = view.customer_history(*args, owner=OWNER, number=NUMBER)
    assert history["orderNumber"] == NUMBER and len(history["documents"]) == 2
    assert all("storageKey" not in r and "storageVersionId" not in r for r in history["documents"])
    params = view.download_params(*args, document_id=ids[0], owner=OWNER)
    assert params["VersionId"] == "final-version-" + ids[0]
    assert params["ResponseContentDisposition"] == "attachment"
    with pytest.raises(f003.UploadRejected):
        view.download_params(*args, document_id=ids[0], owner="another-owner")
    with pytest.raises(f003.UploadRejected):
        view.customer_history(*args, owner="another-owner", number=NUMBER)
    docs.rows[ids[0]]["storageKey"] = "secure/d/public/drop-docs/another-order/file.pdf"
    with pytest.raises(f003.UploadRejected):
        view.download_params(*args, document_id=ids[0], owner=OWNER)


def test_staff_response_order_only_and_customer_projection(tables, monkeypatch):
    keys, orders, attempts, docs, ids = published_fixture(tables)
    args = (keys, orders, attempts, docs)
    updates = []

    def update(**kw):
        assert kw["Key"] == {"orderId": ORDER}
        assert kw["UpdateExpression"] == "SET #responses=:next"
        assert kw["ExpressionAttributeNames"] == {"#responses": view.RESPONSES}
        assert "customerId=:owner" in kw["ConditionExpression"]
        v = kw["ExpressionAttributeValues"]
        assert v[":owner"] == OWNER and v[":number"] == NUMBER
        orders.rows[ORDER][view.RESPONSES] = deepcopy(v[":next"])
        updates.append(kw)
    monkeypatch.setattr(orders, "update_item", update)
    info = dict(order_id=ORDER, actor="staff-sub", update_id="11111111-1111-4111-8111-111111111111",
                text="We have received the documents.", now=NOW)
    assert view.publish_response(*args, **info) is True
    assert view.publish_response(*args, **info) is False
    assert len(updates) == 1
    with pytest.raises(f003.UploadRejected, match="RESPONSE_CONFLICT"):
        view.publish_response(*args, **dict(info, text="Changed"))
    history = view.customer_history(*args, owner=OWNER, number=NUMBER)
    assert history["responses"] == [{"text": info["text"], "postedAt": NOW}]
    assert orders.rows[ORDER][view.RESPONSES][0]["postedBy"] == "staff-sub"


def test_unpublished_order_cannot_receive_response(tables):
    keys, orders, attempts, docs, _, _ = paid_fixture(tables, count=1)
    with pytest.raises(f003.UploadRejected, match="DROP_DOCS_NOT_PUBLISHED"):
        view.publish_response(keys, orders, attempts, docs, order_id=ORDER, actor="staff",
                              update_id="11111111-1111-4111-8111-111111111111",
                              text="Not yet available")


def test_order_page_projection_and_review(tables, monkeypatch):
    keys, orders, attempts, docs, ids = published_fixture(tables)
    args = (keys, orders, attempts, docs)
    page = view.order_page(*args, number=NUMBER)
    assert page["orderNumber"] == NUMBER and len(page["documents"]) == 2
    assert page["nextCursor"] is None and page["documents"][0]["note"] == "Please review"
    assert "storageKey" not in page["documents"][0]
    customer = view.order_page(*args, number=NUMBER, owner=OWNER)
    assert "note" not in customer["documents"][0] and "paymentReference" not in customer["documents"][0]
    with pytest.raises(f003.UploadRejected, match="INVALID_CURSOR"):
        view.order_page(*args, number=NUMBER, owner=OWNER, cursor="another-attempt")
    with pytest.raises(f003.UploadRejected):
        view.order_page(*args, number=NUMBER, owner="wrong-customer")
    calls = []
    def update(**kw):
        assert kw["Key"] == {"documentId": ids[0]}
        assert "storageVersionId=:version" in kw["ConditionExpression"]
        assert kw["ExpressionAttributeValues"][":actor"] == "staff-user"
        docs.rows[ids[0]]["verificationStatus"] = kw["ExpressionAttributeValues"][":status"]
        calls.append(kw)
    monkeypatch.setattr(docs, "update_item", update)
    assert view.review_document(*args, document_id=ids[0], actor="staff-user", status="approved")
    assert not view.review_document(*args, document_id=ids[0], actor="staff-user", status="approved")
    with pytest.raises(f003.UploadRejected):
        view.review_document(*args, document_id=ids[0], actor="staff-user", status="reupload_requested")
    assert len(calls) == 1


from lambda_utils.ecommerce import website_drop_docs_api as upload_api


def test_bounded_reservation_and_exact_replay(tables, monkeypatch):
    keys, orders = tables
    keys.name, orders.name = "keys", "orders"
    des = TypeDeserializer()
    calls = []

    def transact(table, writes):
        assert table is keys and len(writes) == 3
        assert "ConditionCheck" in writes[0]
        calls.append(writes)
        for write in writes[1:]:
            item = {k: des.deserialize(v) for k, v in write["Put"]["Item"].items()}
            keys.rows[item["orderId"]] = item

    monkeypatch.setattr(paid, "_transact", transact)
    args = dict(owner=OWNER, number=NUMBER, click_key=CLICK,
                note="Please review", files=[file()] * 11, now=NOW)
    m = upload_api.reserve(keys, orders, **args)
    assert len(m["files"]) == 11 and len(calls) == 1
    assert upload_api.reserve(keys, orders, **args) == m and len(calls) == 1
    with pytest.raises(f003.UploadRejected, match="ACTIVE_UPLOAD_EXISTS"):
        upload_api.reserve(keys, orders, **dict(args, click_key="b" * 32))
    with pytest.raises(f003.UploadRejected):
        upload_api.reserve(keys, orders, **dict(args, owner="wrong-owner"))
    with pytest.raises(f003.UploadRejected, match="UPLOAD_MANIFEST_CONFLICT"):
        upload_api.reserve(keys, orders, **dict(args, note="Changed"))
    # An expired staging window does not overwrite earlier files.
    later = NOW + f003.UPLOAD_WINDOW
    second = upload_api.reserve(keys, orders, **dict(args, click_key="b" * 32, now=later))
    assert second["files"][0]["stagingKey"] != m["files"][0]["stagingKey"]
    upload_api.reserve(keys, orders, **dict(args, click_key="c" * 32, now=later + f003.UPLOAD_WINDOW))
    with pytest.raises(f003.UploadRejected, match="DAILY_UPLOAD_LIMIT"):
        upload_api.reserve(keys, orders, **dict(args, click_key="d" * 32, now=later + 2 * f003.UPLOAD_WINDOW))
    assert len(calls) == 3


def test_signed_put_binds_exact_bytes_and_prevents_overwrite(tables):
    import boto3
    from botocore.config import Config
    from urllib.parse import parse_qs, urlsplit
    m = reserve(tables)
    doc = m["files"][0]
    # Local SigV4 signing with fake credentials; no AWS request or real upload.
    s3 = boto3.client("s3", region_name="us-east-1", aws_access_key_id="testing",
                      aws_secret_access_key="testing", config=Config(signature_version="s3v4"))
    result = upload_api.sign_file(s3, m, doc["documentId"], now=NOW)
    assert result["headers"]["If-None-Match"] == "*"
    assert result["headers"]["x-amz-server-side-encryption"] == "AES256"
    assert "Content-Length" not in result["headers"]
    signed = parse_qs(urlsplit(result["url"]).query)["X-Amz-SignedHeaders"][0].split(";")
    assert "content-length" in signed and "if-none-match" in signed
    assert "x-amz-checksum-sha256" in signed
    with pytest.raises(f003.UploadRejected, match="UPLOAD_EXPIRED"):
        upload_api.sign_file(s3, m, doc["documentId"], now=NOW + f003.UPLOAD_WINDOW)


def test_request_budget_fails_closed_and_resets(tables, monkeypatch):
    keys, _ = tables
    def put(**kw):
        row = kw["Item"]
        old = keys.rows.get(row["orderId"])
        if old:
            v = kw["ExpressionAttributeValues"]
            if old["window"] != v[":window"] or old["count"] != v[":count"]:
                raise conflict()
        else:
            assert kw["ConditionExpression"] == "attribute_not_exists(orderId)"
        keys.rows[row["orderId"]] = deepcopy(row)
    monkeypatch.setattr(keys, "put_item", put)
    for _ in range(upload_api.MAX_VERIFICATIONS_PER_MINUTE):
        upload_api.take_request_budget(keys, OWNER, "drop-docs-web-verify-file", now=NOW)
    with pytest.raises(f003.UploadRejected, match="UPLOAD_RATE_LIMIT"):
        upload_api.take_request_budget(keys, OWNER, "drop-docs-web-verify-file", now=NOW)
    upload_api.take_request_budget(keys, OWNER, "drop-docs-web-sign-file", now=NOW)
    upload_api.take_request_budget(keys, OWNER, "drop-docs-web-verify-file", now=NOW + 60)
    monkeypatch.setattr(keys, "put_item", lambda **_: (_ for _ in ()).throw(RuntimeError("unavailable")))
    with pytest.raises(RuntimeError):
        upload_api.take_request_budget(keys, OWNER, "drop-docs-web-sign-file", now=NOW)


def test_incremental_verify_freezes_ordered_versions_only_after_last_file(tables, monkeypatch):
    keys, orders = tables
    m = reserve(tables, files=[file()] * 11)
    s3 = S3(m)
    def update(**kw):
        row = keys.rows[kw["Key"]["orderId"]]
        v = kw["ExpressionAttributeValues"]
        assert "attribute_not_exists(verifiedFiles)" in kw["ConditionExpression"]
        if row.get("validatedVersions", {}) != v.get(":previous", {}):
            raise conflict()
        row["validatedVersions"] = deepcopy(v[":next"])
        if ":files" in v:
            row.update(verifiedFiles=deepcopy(v[":files"]), verifiedHash=v[":hash"], verifiedAt=v[":now"])
    monkeypatch.setattr(keys, "update_item", update)
    args = dict(owner=OWNER, number=NUMBER, click_key=CLICK, validate_content=lambda *_: True, now=NOW)
    # Verify out of order, one object each invocation.
    for i, f in enumerate(reversed(m["files"])):
        status = upload_api.verify_file(keys, orders, s3, document_id=f["documentId"], **args)
        assert sum(d["verified"] for d in status["documents"]) == i + 1
        assert status["readyForPayment"] is (i == 10)
    frozen = f003.load_manifest(keys, orders, owner=OWNER, number=NUMBER, click_key=CLICK)
    assert [f["documentId"] for f, _ in paid.verified_entries(frozen)] == [f["documentId"] for f in m["files"]]
    assert len(s3.calls) == 33
    upload_api.verify_file(keys, orders, s3, document_id=m["files"][0]["documentId"], **args)
    assert len(s3.calls) == 33


def test_unreleased_upload_route_never_writes_or_signs(tables, monkeypatch):
    import sys
    from pathlib import Path
    checkout = Path(__file__).resolve().parents[3] / "amplify/functions/ecommerce/checkout"
    monkeypatch.syspath_prepend(str(checkout))
    import drop_docs_routes
    monkeypatch.setenv("WEBSITE_F003_UPLOAD_ENABLED", paid.VERSION)
    monkeypatch.setenv("WEBSITE_F003_SCAN_PLAN_ID", "fake-plan")
    keys, orders = tables
    result = drop_docs_routes.dispatch({"action": "drop-docs-web-readiness"}, owner=OWNER,
                                        keys=keys, orders=orders)
    assert result[0] == 200 and result[1]["available"] is False
    args = {"action": "drop-docs-web-reserve", "orderNumber": NUMBER, "clickKey": CLICK,
            "note": "Synthetic", "files": [file()]}
    assert drop_docs_routes.dispatch(args, owner=OWNER, keys=keys, orders=orders)[0] == 503
    assert drop_docs_routes.dispatch(dict(args, customerId="wrong"), owner=OWNER, keys=keys, orders=orders)[0] == 400
    assert drop_docs_routes.dispatch(args, owner="", keys=keys, orders=orders)[0] == 403
    assert keys.writes == 0
    assert "drop_docs_routes" in sys.modules


def test_quote_requires_unexpired_exact_verified_manifest(tables, monkeypatch):
    import sys
    from pathlib import Path
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[3] /
                                   "amplify/functions/ecommerce/checkout"))
    import drop_docs_routes
    keys, orders = tables
    m = reserve(tables)
    args = {"action": "drop-docs-web-quote", "orderNumber": NUMBER, "clickKey": CLICK}
    called = []
    def quote(manifest):
        called.append(manifest["verifiedHash"])
        return {"orderNumber": NUMBER, "currency": "INR", "totalPayablePaise": 19900}
    # The real release gate stays false even when environment is set.
    assert drop_docs_routes.dispatch(args, owner=OWNER, keys=keys, orders=orders,
                                     quote_review=quote, now=NOW)[0] == 503
    monkeypatch.setattr(drop_docs_routes, "ready", lambda: True)
    monkeypatch.setattr(upload_api, "take_request_budget", lambda *a, **kw: None)
    assert drop_docs_routes.dispatch(args, owner=OWNER, keys=keys, orders=orders,
                                     quote_review=quote, now=NOW)[0] == 409
    assert called == []
    def update(**kw):
        row = keys.rows[kw["Key"]["orderId"]]
        v = kw["ExpressionAttributeValues"]
        row["validatedVersions"] = deepcopy(v[":next"])
        row.update(verifiedFiles=deepcopy(v[":files"]), verifiedHash=v[":hash"], verifiedAt=v[":now"])
    monkeypatch.setattr(keys, "update_item", update)
    upload_api.verify_file(keys, orders, S3(m), owner=OWNER, number=NUMBER, click_key=CLICK,
                           document_id=m["files"][0]["documentId"], validate_content=lambda *_: True, now=NOW)
    code, body = drop_docs_routes.dispatch(args, owner=OWNER, keys=keys, orders=orders,
                                          quote_review=quote, now=NOW)
    assert code == 200 and body["paymentAvailable"] is False
    assert body["quote"]["totalPayablePaise"] == 19900 and len(called) == 1
    assert "options" not in body and "paymentAttemptId" not in body
    assert drop_docs_routes.dispatch(args, owner="other", keys=keys, orders=orders,
                                     quote_review=quote, now=NOW)[0] == 404
    assert drop_docs_routes.dispatch(args, owner=OWNER, keys=keys, orders=orders,
                                     quote_review=quote, now=NOW + f003.UPLOAD_WINDOW)[0] == 409
    stored = keys.rows[m["orderId"]]
    assert not upload_api.public_status(stored, now=NOW + f003.UPLOAD_WINDOW)["readyForPayment"]
    stored["paymentAttemptId"] = "existing-attempt"
    assert not upload_api.public_status(stored, now=NOW)["readyForPayment"]
    assert drop_docs_routes.dispatch(args, owner=OWNER, keys=keys, orders=orders,
                                     quote_review=quote, now=NOW)[0] == 409
    assert len(called) == 1


def test_unclean_head_denial_is_not_upload_success(tables, monkeypatch):
    import sys
    from pathlib import Path
    from botocore.exceptions import ClientError
    monkeypatch.syspath_prepend(str(Path(__file__).resolve().parents[3] /
                                   "amplify/functions/ecommerce/checkout"))
    import drop_docs_routes
    keys, orders = tables
    m = reserve(tables)
    monkeypatch.setattr(drop_docs_routes, "ready", lambda: True)
    monkeypatch.setattr(upload_api, "take_request_budget", lambda *a, **kw: None)
    def denied(*a, **kw):
        raise ClientError({"Error": {"Code": "403", "Message": "Forbidden"}}, "HeadObject")
    monkeypatch.setattr(upload_api, "verify_file", denied)
    code, body = drop_docs_routes.dispatch(
        {"action": "drop-docs-web-verify-file", "orderNumber": NUMBER, "clickKey": CLICK,
         "documentId": m["files"][0]["documentId"]}, owner=OWNER, keys=keys, orders=orders,
        s3_factory=lambda: object(), now=NOW)
    assert code == 409 and body == {"error": "DOCUMENT_SCAN_PENDING_OR_UNAVAILABLE"}
    assert not keys.rows[m["orderId"]].get("verifiedFiles")


from lambda_utils.ecommerce import website_drop_docs_checkout as checkout_adapter
from lambda_utils.ecommerce import website_drop_docs_invoice as invoice_proof


def test_created_attempt_and_manifest_bind_in_one_transaction(tables, monkeypatch):
    keys, orders, attempts, _, m, aid = paid_fixture(tables, count=1)
    current = keys.rows[m["orderId"]]
    current.pop("paymentAttemptId")
    current["validatedVersions"] = {v["documentId"]: v for v in current["verifiedFiles"]}
    orders.rows[ORDER]["paymentStatus"] = "captured"
    a = attempts.rows.pop(aid)
    for key in (paid.MANIFEST_FIELD, paid.HASH_FIELD, "providerOrderId", "verifiedProviderPaymentId",
                "verifiedCapturedPaise", "paidAt", "finalizationStage", "orderId", "orderNumber"):
        a.pop(key)
    a.update(status="CREATED", websiteRequestKey=CLICK)
    keys.rows["PAYREF#" + a["referenceId"]] = {
        "referenceId": a["referenceId"], "paymentAttemptId": aid, "customerId": OWNER,
        "websiteForm": paid.VERSION, "amountPaise": a["amountPaise"],
        paid.MANIFEST_FIELD: m["orderId"], paid.HASH_FIELD: m["verifiedHash"]}
    txs = []
    def transact(table, writes):
        txs.append(writes)
        assert len(writes) == 5
        assert writes[0]["ConditionCheck"]["ExpressionAttributeValues"][":phase"]["S"] == "RESERVED"
        assert "attribute_not_exists(historicalProviderOrderIds)" in writes[0]["ConditionCheck"]["ConditionExpression"]
        assert writes[2]["ConditionCheck"]["Key"]["orderId"]["S"] == "PAYREF#" + a["referenceId"]
        assert "attribute_not_exists(paymentAttemptId)" in writes[4]["Put"]["ConditionExpression"]
        row = {k: TypeDeserializer().deserialize(v) for k, v in writes[4]["Put"]["Item"].items()}
        assert row["status"] == "CREATED" and "providerOrderId" not in row
        attempts.rows[aid] = row
        current["paymentAttemptId"] = aid
    monkeypatch.setattr(paid, "_transact", transact)
    saved = checkout_adapter.reserve_bound_attempt(keys, orders, attempts, manifest=current, attempt=a,
                                                    click_key=CLICK, now=NOW)
    assert saved[paid.HASH_FIELD] == current["verifiedHash"] and len(txs) == 1
    with pytest.raises(f003.UploadRejected):
        checkout_adapter.reserve_bound_attempt(keys, orders, attempts, manifest=current, attempt=a,
                                                click_key=CLICK, now=NOW)
    assert len(txs) == 1


def test_bounded_promotion_is_not_visible_until_every_version_is_ready(tables, monkeypatch):
    keys, orders, attempts, docs, m, aid = paid_fixture(tables, count=3)
    copies = []
    def copy(s3, f, v):
        copies.append(f["documentId"])
        return {"sourceVersionId": v["versionId"], "versionId": "final-" + f["documentId"], "sha256": v["sha256"]}
    monkeypatch.setattr(paid, "_immutable_promote", copy)
    def update(**kw):
        assert kw["UpdateExpression"] == "SET promotedVersions=:next"
        keys.rows[m["orderId"]]["promotedVersions"] = deepcopy(kw["ExpressionAttributeValues"][":next"])
    monkeypatch.setattr(keys, "update_item", update)
    def publish(table, writes):
        assert len(writes) == 6 and "promotedVersions=:versions" in writes[2]["Update"]["ConditionExpression"]
        rows = [{k: TypeDeserializer().deserialize(v) for k, v in w["Put"]["Item"].items()}
                for w in writes if "Put" in w]
        ids = [r["documentId"] for r in rows]
        for row in rows:
            docs.rows[row["documentId"]] = row
        orders.rows[ORDER]["serviceActivities"][0].update(flowStatus="COMPLETED", dropDocsDocumentIds=ids)
        attempts.rows[aid].update({paid.COMPLETED_FIELD: NOW, paid.DOC_IDS_FIELD: ids})
        keys.rows[m["orderId"]].update(publishedDocumentIds=ids, publishedAt=NOW)
    monkeypatch.setattr(paid, "_transact", publish)
    args = dict(attempt_id=aid, invoice_confirmed=lambda *_: True, now=NOW)
    assert paid.advance_paid(keys, orders, attempts, docs, object(), **args) == {"complete": False, "count": 2}
    assert not docs.rows and len(copies) == 2
    assert paid.advance_paid(keys, orders, attempts, docs, object(), **args) == {"complete": True, "count": 3}
    assert len(docs.rows) == 3 and len(copies) == 3
    assert paid.advance_paid(keys, orders, attempts, docs, object(), **args) == {"complete": True, "count": 3}
    assert len(copies) == 3


def test_invoice_proof_requires_same_provider_original_order_and_accepted_receipt(tables, monkeypatch):
    keys, orders, attempts, _, _, aid = paid_fixture(tables, count=1)
    a = attempts.rows[aid]
    a.update(contactId="synthetic-contact", customerPhone="+910000000000")
    invoice_id = "synthetic-invoice"
    invoice = {"invoiceId": invoice_id, "invoiceNumber": "TEST-NUMBER", "referenceId": a["referenceId"],
               "paymentId": a["verifiedProviderPaymentId"], "orderId": a["providerOrderId"],
               "internalOrderId": ORDER, "orderNumber": NUMBER, "contactId": a["contactId"],
               "customerPhone": a["customerPhone"], "paymentStatus": "captured", "currency": "INR", "total": "286.87"}
    invoices = Table({invoice_id: invoice})
    keys.rows["PAYREF#" + a["referenceId"]] = {
        "paymentAttemptId": aid, "customerId": OWNER, "websiteForm": paid.VERSION, paid.HASH_FIELD: a[paid.HASH_FIELD]}
    delivery = Table({})
    receipt = {"invoiceId": invoice_id, "channel": "whatsapp", "waMessageId": "wamid.synthetic",
               "status": "accepted", "contactId": a["contactId"], "toNumber": a["customerPhone"],
               "imageS3Key": "synthetic"}
    monkeypatch.setattr(invoice_proof.order_keys, "resolve_invoice_delivery", lambda *args, **kw: {
        "invoiceId": invoice_id, "channel": "whatsapp", "waMessageId": receipt["waMessageId"],
        "deliveryStatus": invoice_proof.order_keys.DELIVERY_CONFIRMED})
    monkeypatch.setattr(delivery, "query", lambda **kw: {"Items": [receipt]}, raising=False)
    args = (keys, invoices, delivery, invoice_id, a, orders.rows[ORDER])
    assert invoice_proof.confirmed(*args)
    receipt["status"] = "failed"
    assert not invoice_proof.confirmed(*args)
    receipt["status"] = "accepted"
    invoices.rows[invoice_id]["paymentId"] = "pay_other"
    assert not invoice_proof.confirmed(*args)


def test_original_order_has_separate_native_drop_docs_invoice_without_request_id(tables):
    from lambda_utils.ecommerce import f004_paid_activities
    keys, orders, attempts, _, _, aid = paid_fixture(tables, count=1)
    order = orders.rows[ORDER]
    order["referenceId"] = "WD-PAY-ORIGINAL"
    activity = order["serviceActivities"][0]
    assert not f004_paid_activities.payments(order)
    activity["websiteForm"] = paid.VERSION
    activity["flowSubmissionId"] = "WD-SR-12345678"
    result = f004_paid_activities.payments(order)
    assert len(result) == 1 and result[0]["sku"] == f003.SKU
    assert result[0]["referenceId"] == attempts.rows[aid]["referenceId"]
    assert result[0]["requestReference"] == "" and result[0]["saved"] is False
