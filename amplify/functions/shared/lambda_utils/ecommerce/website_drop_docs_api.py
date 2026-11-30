"""Bounded, owner-authorized native F003 upload operations.

Never invoke from an unauthenticated route. Public rollout requires explicit
release readiness; these operations never create a payment or publish files.
"""
from __future__ import annotations

import base64
import hashlib
import json
import time
from urllib.parse import parse_qs, urlsplit

from lambda_utils import media_paths
from lambda_utils.ecommerce import order_keys, website_drop_docs as upload
from lambda_utils.ecommerce import website_drop_docs_paid as paid

DAILY_BATCHES = 3
DAILY_BYTES = 500 * 1024 * 1024
DAILY_FILES = 100
QUOTA_KIND = "WEBSITE_F003_UPLOAD_QUOTA_V1"
RATE_KIND = "WEBSITE_F003_UPLOAD_RATE_V1"
# Per authenticated customer, separate from the general checkout throttle.
MAX_CALLS_PER_MINUTE = 90
MAX_VERIFICATIONS_PER_MINUTE = 20


def take_request_budget(keys, owner, action, *, now=None):
    """Fail closed. Two fixed-minute counters per owner, with no TTL on CommerceKeys.

    Rate keys never contain order numbers or raw customer identifiers. A
    conditional update/reset prevents concurrent requests bypassing the limit.
    """
    stamp = int(time.time()) if now is None else int(now)
    window = stamp // 60
    group = "verify" if action == "drop-docs-web-verify-file" else "other"
    limit = MAX_VERIFICATIONS_PER_MINUTE if group == "verify" else MAX_CALLS_PER_MINUTE
    key = "WEBSITEF003#RATE#" + hashlib.sha256((owner + "\x00" + group).encode()).hexdigest()
    for _ in range(5):
        prior = upload._read(keys, key)
        if prior:
            if prior.get("kind") != RATE_KIND or prior.get("customerId") != owner:
                raise upload.UploadRejected("UPLOAD_RATE_UNAVAILABLE")
            old_window = paid._integer(prior.get("window"))
            old_count = paid._integer(prior.get("count"))
            if old_window > window or old_count < 1:
                raise upload.UploadRejected("UPLOAD_RATE_UNAVAILABLE")
            count = old_count + 1 if old_window == window else 1
        else:
            count = 1
        if count > limit:
            raise upload.UploadRejected("UPLOAD_RATE_LIMIT")
        row = {"orderId": key, "kind": RATE_KIND, "customerId": owner,
               "window": window, "count": count}
        try:
            if prior:
                keys.put_item(Item=row,
                              ConditionExpression="customerId=:owner AND #kind=:kind AND #window=:window AND #count=:count",
                              ExpressionAttributeNames={"#kind": "kind", "#window": "window", "#count": "count"},
                              ExpressionAttributeValues={":owner": owner, ":kind": RATE_KIND,
                                                         ":window": old_window, ":count": old_count})
            else:
                keys.put_item(Item=row, ConditionExpression="attribute_not_exists(orderId)")
            return
        except Exception as exc:
            if not order_keys.is_conditional_failure(exc):
                raise
    raise upload.UploadRejected("UPLOAD_RATE_UNAVAILABLE")



def _quota_key(owner):
    return "WEBSITEF003#QUOTA#" + hashlib.sha256(owner.encode("utf-8")).hexdigest()


def _size(files):
    return sum(paid._integer(f["size"]) for f in files)


def reserve(keys, orders, *, owner, number, click_key, note, files, now=None):
    """Reserve metadata and account-wide quota atomically, with exact replay.

    One active unpaid manifest at a time. A daily quota uses a single durable
    counter per customer; no TTL on the shared order-uniqueness table.
    """
    order = upload.owned_order(keys, orders, owner, number)
    note = upload._text(note, 300, multiline=True)
    files = upload.validate_files(files)
    fingerprint = upload._fingerprint(note, files)
    key = upload._manifest_key(order["orderId"], click_key)
    stamp = int(time.time()) if now is None else int(now)
    prior = upload._read(keys, key)
    if prior:
        upload._check_owner(prior, order, owner)
        if prior.get("fingerprint") != fingerprint:
            raise upload.UploadRejected("UPLOAD_MANIFEST_CONFLICT")
        return prior
    quota_key = _quota_key(owner)
    previous = upload._read(keys, quota_key)
    day = stamp // 86400
    batches = bytes_used = count = 0
    if previous:
        if previous.get("kind") != QUOTA_KIND or previous.get("customerId") != owner:
            raise upload.UploadRejected("UPLOAD_QUOTA_UNAVAILABLE")
        last_key = previous.get("lastManifestKey")
        last = upload._read(keys, last_key) if isinstance(last_key, str) and last_key else {}
        if (last.get("kind") != upload.KIND or last.get("customerId") != owner
                or last.get("orderId") != last_key):
            raise upload.UploadRejected("UPLOAD_QUOTA_UNAVAILABLE")
        # Expiry is not proof that an attached payment is unpaid. Preserve a
        # bound manifest until exact publication or explicit reconciliation.
        if ((paid._integer(last.get("uploadExpiresAt")) > stamp or last.get("paymentAttemptId"))
                and not last.get("publishedDocumentIds")):
            raise upload.UploadRejected("ACTIVE_UPLOAD_EXISTS")
        old_day = paid._integer(previous.get("day"))
        if old_day > day:
            raise upload.UploadRejected("UPLOAD_QUOTA_UNAVAILABLE")
        if old_day == day:
            batches = paid._integer(previous.get("batches"))
            bytes_used = paid._integer(previous.get("bytes"))
            count = paid._integer(previous.get("fileCount"))
            if min(batches, bytes_used, count) < 0:
                raise upload.UploadRejected("UPLOAD_QUOTA_UNAVAILABLE")
    if (batches + 1 > DAILY_BATCHES or bytes_used + _size(files) > DAILY_BYTES
            or count + len(files) > DAILY_FILES):
        raise upload.UploadRejected("DAILY_UPLOAD_LIMIT")
    manifest = upload.build_manifest(order, key, owner, number, note, files, fingerprint, stamp)
    revision = paid._integer(previous.get("revision")) + 1 if previous else 1
    quota = {"orderId": quota_key, "kind": QUOTA_KIND, "customerId": owner,
             "day": day, "batches": batches + 1, "bytes": bytes_used + _size(files),
             "fileCount": count + len(files), "revision": revision, "lastManifestKey": key}
    quota_write = {"TableName": keys.name, "Item": paid._marshal(quota),
                   "ConditionExpression": "attribute_not_exists(orderId)"}
    if previous:
        quota_write.update(
            ConditionExpression="customerId=:owner AND #kind=:kind AND revision=:previous",
            ExpressionAttributeNames={"#kind": "kind"},
            ExpressionAttributeValues=paid._marshal({":owner": owner, ":kind": QUOTA_KIND,
                                                      ":previous": previous["revision"]}))
    writes = [
        paid._check(orders, {"orderId": order["orderId"]},
                    "customerId=:owner AND orderNumber=:number",
                    {":owner": owner, ":number": number}),
        {"Put": {"TableName": keys.name, "Item": paid._marshal(manifest),
                 "ConditionExpression": "attribute_not_exists(orderId)"}},
        {"Put": quota_write},
    ]
    try:
        paid._transact(keys, writes)
    except Exception:
        # Lost response or same-click race: only accept the exact committed row.
        saved = upload._read(keys, key)
        if not saved:
            raise
        upload._check_owner(saved, order, owner)
        if saved.get("fingerprint") != fingerprint:
            raise upload.UploadRejected("UPLOAD_MANIFEST_CONFLICT")
        return saved
    return upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)


def _validated(manifest):
    value = manifest.get("validatedVersions", {})
    if not isinstance(value, dict) or not set(value) <= {f["documentId"] for f in manifest["files"]}:
        raise upload.UploadRejected("UPLOAD_VERIFICATION_UNAVAILABLE")
    return value


def _window(manifest, now):
    if paid._integer(manifest["uploadExpiresAt"]) <= now:
        raise upload.UploadRejected("UPLOAD_EXPIRED")


def reviewable(manifest, *, now=None):
    stamp = int(time.time()) if now is None else int(now)
    _window(manifest, stamp)
    if manifest.get("paymentAttemptId") or manifest.get("publishedDocumentIds"):
        raise upload.UploadRejected("UPLOAD_ALREADY_BOUND")
    if not manifest.get("verifiedFiles") or not manifest.get("verifiedHash"):
        raise upload.UploadRejected("DOCUMENTS_NOT_VERIFIED")
    pairs = paid.verified_entries(manifest)
    validated = _validated(manifest)
    if set(validated) != {f["documentId"] for f, _ in pairs} or any(
            validated[f["documentId"]] != v for f, v in pairs):
        raise upload.UploadRejected("DOCUMENTS_NOT_VERIFIED")
    return pairs


def public_status(manifest, *, now=None):
    validated = _validated(manifest)
    try:
        reviewable(manifest, now=now)
        ready = True
    except upload.UploadRejected:
        ready = False
    return {"orderNumber": manifest["orderNumber"], "expiresAt": manifest["uploadExpiresAt"],
            "documents": [{"documentId": f["documentId"], "verified": f["documentId"] in validated}
                          for f in manifest["files"]],
            "readyForPayment": ready}


def sign_file(s3, manifest, document_id, *, now=None):
    """One immutable PUT; exact key, bytes, checksum, media and encryption.

    If-None-Match prevents replay from overwriting or creating another version.
    Require the signer to bind every header rather than assuming SDK behavior.
    S3 bucket policy must independently require conditional writes on staging.
    """
    stamp = int(time.time()) if now is None else int(now)
    _window(manifest, stamp)
    f = upload._entry(manifest, document_id)
    if manifest.get("paymentAttemptId") or manifest.get("verifiedFiles") or document_id in _validated(manifest):
        raise upload.UploadRejected("DOCUMENT_ALREADY_VERIFIED")
    checksum = base64.b64encode(bytes.fromhex(f["sha256"])).decode("ascii")
    headers = {"Content-Type": f["contentType"], "If-None-Match": "*",
               "x-amz-checksum-sha256": checksum, "x-amz-server-side-encryption": "AES256"}
    params = {"Bucket": media_paths.BUCKET, "Key": f["stagingKey"],
              "ContentLength": paid._integer(f["size"]), "ContentType": f["contentType"],
              "IfNoneMatch": "*", "ChecksumSHA256": checksum, "ServerSideEncryption": "AES256"}
    url = s3.generate_presigned_url("put_object", Params=params,
                                    ExpiresIn=min(upload.PRESIGN_SECONDS,
                                                  paid._integer(manifest["uploadExpiresAt"]) - stamp),
                                    HttpMethod="PUT")
    query = parse_qs(urlsplit(url).query)
    signed = set(query.get("X-Amz-SignedHeaders", [""])[0].split(";"))
    required = {"host", "content-length", *(name.lower() for name in headers)}
    if not required <= signed or urlsplit(url).scheme != "https":
        raise upload.UploadRejected("UPLOAD_SIGNING_UNAVAILABLE")
    # Browsers supply Content-Length automatically for a Blob; do not instruct
    # them to set a forbidden request header. The signature still binds it.
    return {"documentId": document_id, "url": url, "headers": headers}


def verify_file(keys, orders, s3, *, owner, number, click_key, document_id, validate_content, now=None):
    """Verify one bounded object; CAS the exact clean version and freeze at completion.

    Replays never inspect newer object versions. Concurrent verifications retry
    from a strongly consistent read and merge only verified entries.
    """
    stamp = int(time.time()) if now is None else int(now)
    evidence = None
    for _ in range(6):
        manifest = upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
        upload._entry(manifest, document_id)
        previous = _validated(manifest)
        if document_id in previous:
            return public_status(manifest, now=stamp)
        _window(manifest, stamp)
        if manifest.get("paymentAttemptId") or manifest.get("verifiedFiles"):
            raise upload.UploadRejected("UPLOAD_VERIFICATION_UNAVAILABLE")
        if evidence is None:
            evidence = upload.inspect_staged_file(s3, manifest, document_id, validate_content=validate_content)
        updated = {**previous, document_id: evidence}
        values = {":next": updated, ":owner": owner, ":oid": manifest["selectedOrderId"],
                  ":kind": upload.KIND, ":fingerprint": manifest["fingerprint"], ":now": stamp}
        condition = ("customerId=:owner AND selectedOrderId=:oid AND #kind=:kind "
                     "AND fingerprint=:fingerprint AND uploadExpiresAt>:now "
                     "AND attribute_not_exists(verifiedFiles) AND attribute_not_exists(paymentAttemptId)")
        expression = "SET validatedVersions=:next"
        if "validatedVersions" in manifest:
            condition += " AND validatedVersions=:previous"
            values[":previous"] = previous
        else:
            condition += " AND attribute_not_exists(validatedVersions)"
        if len(updated) == len(manifest["files"]):
            verified = []
            for f in manifest["files"]:
                v = updated[f["documentId"]]
                verified.append({**v, "size": paid._integer(v["size"])})
            digest = hashlib.sha256(json.dumps(
                {"manifest": manifest["fingerprint"], "versions": verified},
                sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
            expression += ", verifiedFiles=:files, verifiedHash=:hash, verifiedAt=:now"
            values.update({":files": verified, ":hash": digest})
        try:
            keys.update_item(Key={"orderId": manifest["orderId"]}, UpdateExpression=expression,
                             ConditionExpression=condition, ExpressionAttributeNames={"#kind": "kind"},
                             ExpressionAttributeValues=values)
        except Exception as exc:
            if not order_keys.is_conditional_failure(exc):
                raise
            continue
        saved = upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
        if document_id not in _validated(saved):
            raise upload.UploadRejected("UPLOAD_VERIFICATION_UNAVAILABLE")
        if saved.get("verifiedFiles"):
            paid.verified_entries(saved)
        return public_status(saved, now=stamp)
    raise upload.UploadRejected("UPLOAD_VERIFICATION_RETRY")
