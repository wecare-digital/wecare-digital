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
        return {"Item": deepcopy(self.rows.get(Key["orderId"], {}))}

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
