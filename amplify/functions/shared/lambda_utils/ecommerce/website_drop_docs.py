"""Native website F003 private upload foundation (not a public endpoint).

The existing owned order is the only business reference. CommerceKeys reservations
are technical upload manifests, never ServiceRequests/FlowSubmissions. No payment,
promotion, document publication or customer-facing route is implemented here.
Callers must authenticate, rate-limit, and use server-owned manifest records only.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
import unicodedata
import uuid
from datetime import datetime, timezone

from lambda_utils import media_paths
from lambda_utils.ecommerce import order_keys

SKU = "RDD9P3M7"
KIND = "WEBSITE_F003_UPLOAD_V1"
MAX_FILES = 50
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_TOTAL_BYTES = 250 * 1024 * 1024
UPLOAD_WINDOW = 3600
PRESIGN_SECONDS = 900
STAGING_PREFIX = media_paths.SERVICE_REQUEST_UPLOAD_PREFIX + "drop-docs/"
_TYPES = {".pdf": "application/pdf", ".jpg": "image/jpeg",
          ".jpeg": "image/jpeg", ".png": "image/png"}
_HEX32 = re.compile(r"[0-9a-f]{32}")
_HEX64 = re.compile(r"[0-9a-f]{64}")


class UploadRejected(ValueError):
    """Stable reason codes only; no names, notes or keys in errors."""


def _text(value, limit, *, multiline=False):
    if not isinstance(value, str):
        raise UploadRejected("INVALID_TEXT")
    value = unicodedata.normalize("NFC", value).strip()
    if not value or len(value) > limit or any(
        unicodedata.category(c).startswith("C") and not (multiline and c in "\n\t")
        for c in value
    ):
        raise UploadRejected("INVALID_TEXT")
    return value


def validate_files(raw):
    """Validate all metadata before reserving or signing any file."""
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_FILES:
        raise UploadRejected("INVALID_FILE_COUNT")
    result = []
    total = 0
    for f in raw:
        if not isinstance(f, dict) or set(f) != {
            "name", "fileName", "contentType", "size", "sha256"
        }:
            raise UploadRejected("INVALID_FILE_METADATA")
        original = _text(f["fileName"], 180)
        name = _text(f["name"], 180)
        if "/" in original or "\\" in original or original in (".", ".."):
            raise UploadRejected("INVALID_FILENAME")
        extension = "." + original.rsplit(".", 1)[-1].lower() if "." in original else ""
        mime = f["contentType"]
        if extension not in _TYPES or not isinstance(mime, str) or mime != _TYPES[extension]:
            raise UploadRejected("UNSUPPORTED_FILE_TYPE")
        size = f["size"]
        if type(size) is not int or not 1 <= size <= MAX_FILE_BYTES:
            raise UploadRejected("INVALID_FILE_SIZE")
        digest = f["sha256"]
        if not isinstance(digest, str) or not _HEX64.fullmatch(digest):
            raise UploadRejected("INVALID_FILE_HASH")
        total += size
        if total > MAX_TOTAL_BYTES:
            raise UploadRejected("TOTAL_SIZE_EXCEEDED")
        result.append({"name": name, "fileName": original, "contentType": mime,
                       "extension": extension, "size": size, "sha256": digest})
    return result


def _read(table, key):
    return table.get_item(Key={"orderId": key}, ConsistentRead=True).get("Item") or {}


def owned_order(keys, orders, owner, number):
    """Never trust order IDs, owners or folder paths from the browser."""
    if not isinstance(owner, str) or not owner or not order_keys.is_public_order_number(number):
        raise UploadRejected("ORDER_UNAVAILABLE")
    order_id = _read(keys, order_keys.ORDER_NUMBER_PREFIX + number).get("orderIdRef")
    order = _read(orders, order_id) if isinstance(order_id, str) and order_id else {}
    if (not order or order.get("orderId") != order_id or order.get("customerId") != owner
            or order.get("orderNumber") != number):
        raise UploadRejected("ORDER_UNAVAILABLE")
    return order


def _manifest_key(order_id, click_key):
    if not isinstance(click_key, str) or not _HEX32.fullmatch(click_key):
        raise UploadRejected("INVALID_UPLOAD_KEY")
    # Internal idempotency anchor; not a customer-visible reference or S3 folder.
    return "WEBSITEF003#UPLOAD#" + hashlib.sha256(
        (order_id + "\x00" + click_key).encode("utf-8")).hexdigest()


def _fingerprint(note, files):
    return hashlib.sha256(json.dumps(
        {"note": note, "files": files}, sort_keys=True,
        separators=(",", ":"), ensure_ascii=False).encode("utf-8")).hexdigest()


def _paths(number, stamp, document_id, extension):
    if (not order_keys.is_public_order_number(number)
            or not isinstance(document_id, str) or not _HEX32.fullmatch(document_id)
            or extension not in _TYPES):
        raise UploadRejected("INVALID_STORED_PATH")
    date = datetime.fromtimestamp(int(stamp), timezone.utc)
    filename = document_id + extension
    folder = number + "/" + date.strftime("%Y-%m-%d/%H-%M-%SZ/")
    staged = STAGING_PREFIX + folder + filename
    final = media_paths.DROP_DOCS_UPLOAD_PREFIX + folder + filename
    if not media_paths.is_gated(staged) or not media_paths.is_gated(final):
        raise UploadRejected("STORAGE_NOT_PRIVATE")
    return staged, final


def _check_owner(row, order, owner):
    if (row.get("kind") != KIND or row.get("customerId") != owner
            or row.get("selectedOrderId") != order["orderId"]
            or row.get("orderNumber") != order["orderNumber"]):
        raise UploadRejected("UPLOAD_UNAVAILABLE")
    return row


def load_manifest(keys, orders, *, owner, number, click_key):
    order = owned_order(keys, orders, owner, number)
    row = _read(keys, _manifest_key(order["orderId"], click_key))
    return _check_owner(row, order, owner)


def build_manifest(order, key, owner, number, note, files, fingerprint, stamp):
    """Pure builder for validated metadata. Persist conditionally before signing."""
    entries = []
    for f in files:
        document_id = uuid.uuid4().hex
        staged, final = _paths(number, stamp, document_id, f["extension"])
        entries.append(dict(f, documentId=document_id, stagingKey=staged, finalKey=final))
    return {"orderId": key, "kind": KIND, "customerId": owner,
            "selectedOrderId": order["orderId"], "orderNumber": number,
            "createdAt": stamp, "uploadExpiresAt": stamp + UPLOAD_WINDOW,
            "note": note, "fingerprint": fingerprint, "files": entries}


def reserve_manifest(keys, orders, *, owner, number, click_key, note, files, now=None):
    """Create one immutable manifest; replay must match identical metadata.

    Persist before issuing URLs. Never put TTL on CommerceKeys, which is also the
    permanent payment/order uniqueness table. Cleanup requires a separate safe job.
    """
    order = owned_order(keys, orders, owner, number)
    note = _text(note, 300, multiline=True)
    files = validate_files(files)
    fingerprint = _fingerprint(note, files)
    key = _manifest_key(order["orderId"], click_key)
    stamp = int(time.time()) if now is None else int(now)

    def replay(old):
        _check_owner(old, order, owner)
        if old.get("fingerprint") != fingerprint:
            raise UploadRejected("UPLOAD_MANIFEST_CONFLICT")
        return old

    old = _read(keys, key)
    if old:
        return replay(old)
    row = build_manifest(order, key, owner, number, note, files, fingerprint, stamp)
    try:
        keys.put_item(Item=row, ConditionExpression="attribute_not_exists(orderId)")
    except Exception as exc:
        if not order_keys.is_conditional_failure(exc):
            raise
        return replay(_read(keys, key))
    return row


def _entry(manifest, document_id):
    rows = [f for f in manifest["files"] if f["documentId"] == document_id]
    if len(rows) != 1:
        raise UploadRejected("DOCUMENT_UNAVAILABLE")
    f = rows[0]
    staged, final = _paths(manifest["orderNumber"], manifest["createdAt"],
                           document_id, f["extension"])
    if f["stagingKey"] != staged or f["finalKey"] != final:
        raise UploadRejected("INVALID_STORED_PATH")
    return f


def presign_uploads(s3, manifest, *, now=None):
    """Exact, short-lived POSTs, never generic prefix or user-selected key rights.

    Only invoke on a freshly loaded, owner-checked manifest. No scan or payment
    authority follows from a signed POST. S3 versions prevent replacement races.
    """
    stamp = int(time.time()) if now is None else int(now)
    if "verifiedFiles" in manifest:
        raise UploadRejected("UPLOAD_ALREADY_VERIFIED")
    remaining = min(PRESIGN_SECONDS, int(manifest["uploadExpiresAt"]) - stamp)
    if remaining <= 0:
        raise UploadRejected("UPLOAD_EXPIRED")
    result = []
    for record in manifest["files"]:
        f = _entry(manifest, record["documentId"])
        mime = f["contentType"]
        size = int(f["size"])
        post = s3.generate_presigned_post(
            Bucket=media_paths.BUCKET, Key=f["stagingKey"],
            Fields={"Content-Type": mime, "x-amz-server-side-encryption": "AES256"},
            Conditions=[{"Content-Type": mime}, {"x-amz-server-side-encryption": "AES256"},
                        ["content-length-range", size, size]],
            ExpiresIn=remaining)
        result.append({"documentId": f["documentId"], "upload": post})
    return result


def _signature_matches(mime, data):
    # Cheap rejection only. Not a complete format parser or a malware scanner.
    if mime == "application/pdf":
        return data.startswith(b"%PDF-") and data.rstrip().endswith(b"%%EOF")
    if mime == "image/png":
        return data.startswith(b"\x89PNG\r\n\x1a\n") and data.endswith(b"IEND\xaeB\x60\x82")
    if mime == "image/jpeg":
        return data.startswith(b"\xff\xd8\xff") and data.endswith(b"\xff\xd9")
    return False


def inspect_staged_file(s3, manifest, document_id, *, validate_content):
    """Read and inspect the exact immutable version, not the latest key twice.

    validate_content is a trusted server-side complete-format validator (not
    supplied by the browser). No validator, version, clean scan or exact bytes
    means no verified record. IAM must forbid client writes to scan tags.
    """
    if not callable(validate_content):
        raise UploadRejected("CONTENT_VALIDATOR_UNAVAILABLE")
    f = _entry(manifest, document_id)
    params = {"Bucket": media_paths.BUCKET, "Key": f["stagingKey"]}
    head = s3.head_object(**params)
    version = head.get("VersionId")
    size = int(f["size"])
    if (not isinstance(version, str) or not version or version == "null"
            or head.get("ContentLength") != size or head.get("ContentType") != f["contentType"]
            or head.get("ServerSideEncryption") != "AES256"
            or not 1 <= size <= MAX_FILE_BYTES):
        raise UploadRejected("UPLOAD_OBJECT_MISMATCH")
    exact = dict(params, VersionId=version)
    tags = s3.get_object_tagging(**exact).get("TagSet", [])
    if [t.get("Value") for t in tags if t.get("Key") == "GuardDutyMalwareScanStatus"] != ["NO_THREATS_FOUND"]:
        raise UploadRejected("MALWARE_SCAN_NOT_CLEAN")
    response = s3.get_object(**exact)
    body = response["Body"]
    try:
        data = body.read(size + 1)
    finally:
        body.close()
    if (response.get("VersionId") != version or len(data) != size
            or response.get("ContentType") != f["contentType"]
            or hashlib.sha256(data).hexdigest() != f["sha256"]
            or not _signature_matches(f["contentType"], data)
            or validate_content(f["contentType"], data) is not True):
        raise UploadRejected("DOCUMENT_CONTENT_REJECTED")
    # A later integration must persist this exact version and bind the entire
    # immutable verified manifest to one payment attempt BEFORE checkout.
    return {"documentId": document_id, "versionId": version, "sha256": f["sha256"],
            "size": size, "contentType": f["contentType"]}


def freeze_manifest(keys, orders, s3, *, owner, number, click_key, validate_content, now=None):
    """Persist the scanned versions once, for a future exact payment binding.

    This is not a payment initiation endpoint. On a race, reuse only the committed
    immutable versions, even if another POST created newer object versions.
    """
    manifest = load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
    if "verifiedFiles" in manifest:
        return manifest
    stamp = int(time.time()) if now is None else int(now)
    if stamp >= int(manifest["uploadExpiresAt"]):
        raise UploadRejected("UPLOAD_EXPIRED")
    verified = [
        inspect_staged_file(s3, manifest, f["documentId"], validate_content=validate_content)
        for f in manifest["files"]
    ]
    # The file IDs and ordered list tie the versions to the immutable named manifest.
    frozen_hash = hashlib.sha256(json.dumps(
        {"manifest": manifest["fingerprint"], "versions": verified},
        sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    try:
        keys.update_item(
            Key={"orderId": manifest["orderId"]},
            UpdateExpression="SET verifiedFiles=:files, verifiedHash=:hash, verifiedAt=:stamp",
            ConditionExpression=(
                "customerId=:owner AND selectedOrderId=:order AND #kind=:kind "
                "AND fingerprint=:fingerprint AND attribute_not_exists(verifiedFiles)"
            ),
            ExpressionAttributeNames={"#kind": "kind"},
            ExpressionAttributeValues={
                ":files": verified, ":hash": frozen_hash, ":stamp": stamp,
                ":owner": owner, ":order": manifest["selectedOrderId"],
                ":kind": KIND, ":fingerprint": manifest["fingerprint"],
            })
    except Exception as exc:
        if not order_keys.is_conditional_failure(exc):
            raise
    saved = load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
    if ("verifiedFiles" not in saved or not saved.get("verifiedHash")
            or saved.get("fingerprint") != manifest["fingerprint"]):
        raise UploadRejected("UPLOAD_VERIFICATION_NOT_SAVED")
    return saved
