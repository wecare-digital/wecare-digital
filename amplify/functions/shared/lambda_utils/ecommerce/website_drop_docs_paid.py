"""Native F003 paid promotion, separate from legacy WhatsApp Drop Docs.

Internal helpers only. No public route, provider create, invoice send, new order,
service request or FlowSubmission. All reads/writes join the existing owned order.
The caller must be the authenticated checkout / confirmed post-invoice dispatcher.
"""
from __future__ import annotations

import base64
import hashlib
import json
import time
from decimal import Decimal

from boto3.dynamodb.types import TypeDeserializer, TypeSerializer
from botocore.exceptions import ClientError

from lambda_utils import media_paths
from lambda_utils.ecommerce import customer_checkout_slot as slot, order_keys, website_drop_docs as upload

VERSION = "F003-website-v1"
SOURCE = "website-drop-docs"
SERVICE = "DROP_DOCS"
CAPABILITY = "drop_docs"
MANIFEST_FIELD = "websiteDropDocsManifestKey"
HASH_FIELD = "websiteDropDocsVerifiedHash"
COMPLETED_FIELD = "websiteDropDocsCompletedAt"
DOC_IDS_FIELD = "websiteDropDocsDocumentIds"


def _integer(value):
    if type(value) is int:
        return value
    if isinstance(value, Decimal) and value.is_finite() and value == value.to_integral_value():
        return int(value)
    raise upload.UploadRejected("INVALID_STORED_NUMBER")


def _read(table, attr, value):
    return table.get_item(Key={attr: value}, ConsistentRead=True).get("Item") or {}


def _require(ok, reason):
    if not ok:
        raise upload.UploadRejected(reason)


def _marshal(values):
    return {k: TypeSerializer().serialize(v) for k, v in values.items()}


def _update(table, key, expression, condition, values, names=None):
    row = {"TableName": table.name, "Key": _marshal(key),
           "UpdateExpression": expression, "ConditionExpression": condition,
           "ExpressionAttributeValues": _marshal(values)}
    if names:
        row["ExpressionAttributeNames"] = names
    return {"Update": row}


def _check(table, key, condition, values, names=None):
    row = {"TableName": table.name, "Key": _marshal(key),
           "ConditionExpression": condition, "ExpressionAttributeValues": _marshal(values)}
    if names:
        row["ExpressionAttributeNames"] = names
    return {"ConditionCheck": row}


def _transact(table, writes):
    # The resource-bound client marshals Python values itself. Mirror the
    # established service_request_store transaction adapter to avoid double
    # serialization (e.g. an S key becoming an M).
    decode = TypeDeserializer().deserialize
    native = []
    for entry in writes:
        operations = {}
        for operation, raw in entry.items():
            spec = dict(raw)
            for field in ("Key", "Item", "ExpressionAttributeValues"):
                if field in spec:
                    spec[field] = {k: decode(v) for k, v in spec[field].items()}
            operations[operation] = spec
        native.append(operations)
    table.meta.client.transact_write_items(TransactItems=native)


def verified_entries(manifest):
    """Reconstruct and check the frozen metadata and ordered version hash."""
    raw = manifest.get("files")
    versions = manifest.get("verifiedFiles")
    _require(isinstance(raw, list) and isinstance(versions, list)
             and 1 <= len(raw) == len(versions) <= upload.MAX_FILES,
             "UPLOAD_NOT_VERIFIED")
    files = upload.validate_files([
        {"name": f["name"], "fileName": f["fileName"], "contentType": f["contentType"],
         "size": _integer(f["size"]), "sha256": f["sha256"]} for f in raw
    ])
    _require(upload._fingerprint(upload._text(manifest["note"], 300, multiline=True), files)
             == manifest.get("fingerprint"), "UPLOAD_MANIFEST_MISMATCH")
    verified = []
    seen = set()
    pairs = []
    for stored, original, v in zip(raw, files, versions):
        doc_id = stored.get("documentId")
        _require(isinstance(doc_id, str) and doc_id not in seen and isinstance(v, dict),
                 "UPLOAD_VERSION_MISMATCH")
        seen.add(doc_id)
        f = upload._entry(manifest, doc_id)
        _require(f.get("extension") == original["extension"]
                 and v.get("documentId") == doc_id
                 and isinstance(v.get("versionId"), str)
                 and v["versionId"] not in ("", "null")
                 and v.get("sha256") == original["sha256"]
                 and v.get("contentType") == original["contentType"]
                 and _integer(v.get("size")) == original["size"],
                 "UPLOAD_VERSION_MISMATCH")
        normalized = {"documentId": doc_id, "versionId": v["versionId"],
                      "sha256": v["sha256"], "size": original["size"],
                      "contentType": v["contentType"]}
        verified.append(normalized)
        pairs.append((f, normalized))
    digest = hashlib.sha256(json.dumps(
        {"manifest": manifest["fingerprint"], "versions": verified},
        sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()
    _require(digest == manifest.get("verifiedHash"), "UPLOAD_VERSION_MISMATCH")
    return pairs


def _manifest_for_attempt(keys, orders, attempt):
    owner = attempt.get("customerId")
    number = attempt.get("selectedOrderNumber")
    order = upload.owned_order(keys, orders, owner, number)
    key = attempt.get(MANIFEST_FIELD)
    _require(isinstance(key, str) and key.startswith("WEBSITEF003#UPLOAD#"),
             "UPLOAD_BINDING_MISSING")
    manifest = _read(keys, "orderId", key)
    upload._check_owner(manifest, order, owner)
    _require(manifest.get("orderId") == key
             and order["orderId"] == attempt.get("selectedOrderId")
             and manifest.get("verifiedHash") == attempt.get(HASH_FIELD),
             "UPLOAD_BINDING_MISMATCH")
    return order, manifest


def bind_verified_manifest(keys, orders, attempts, *, owner, number, click_key, attempt_id, now=None):
    """Bind a frozen set to ONE pre-provider attempt, transactionally.

    The checkout adapter must call this inside the common customer-wide create
    fence, before ANY provider POST. It must not create an attempt or a quote
    here. An expired or already-bound manifest cannot authorize a new payment.
    """
    manifest = upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
    verified_entries(manifest)
    stamp = int(time.time()) if now is None else int(now)
    aid = attempt_id
    a = _read(attempts, "paymentAttemptId", aid)
    _require(bool(aid) and a.get("paymentAttemptId") == aid
             and a.get("customerId") == owner and a.get("selectedOrderId") == manifest["selectedOrderId"]
             and a.get("selectedOrderNumber") == number
             and a.get("checkoutMode") == "WEBSITE_RAZORPAY_STANDARD"
             and a.get("singleOrderService") is True and a.get("websiteForm") == VERSION
             and a.get("serviceCode") == SERVICE and a.get("serviceSku") == upload.SKU
             and a.get("flowCapability") == CAPABILITY,
             "UPLOAD_ATTEMPT_MISMATCH")
    if (manifest.get("paymentAttemptId") == aid and a.get(MANIFEST_FIELD) == manifest["orderId"]
            and a.get(HASH_FIELD) == manifest["verifiedHash"]):
        return manifest
    _require(not manifest.get("paymentAttemptId") and not a.get(MANIFEST_FIELD)
             and a.get("status") == "CREATED" and not a.get("providerOrderId")
             and stamp < _integer(manifest["uploadExpiresAt"]),
             "UPLOAD_BINDING_UNAVAILABLE")
    common = {":owner": owner, ":oid": manifest["selectedOrderId"], ":number": number}
    writes = [
        _check(keys, {"orderId": slot.PREFIX + owner},
               "customerId=:owner AND paymentAttemptId=:aid AND requestKey=:key "
               "AND #kind=:kind AND #phase=:phase",
               {":owner": owner, ":aid": aid, ":key": click_key,
                ":kind": slot.KIND, ":phase": slot.RESERVED},
               {"#kind": "kind", "#phase": "phase"}),
        _check(orders, {"orderId": manifest["selectedOrderId"]},
               "customerId=:owner AND orderNumber=:number",
               {":owner": owner, ":number": number}),
        _update(keys, {"orderId": manifest["orderId"]},
                "SET paymentAttemptId=:aid, paymentBoundAt=:now",
                "customerId=:owner AND selectedOrderId=:oid AND orderNumber=:number "
                "AND #kind=:kind AND verifiedHash=:hash AND uploadExpiresAt>:now "
                "AND attribute_not_exists(paymentAttemptId)",
                {**common, ":aid": aid, ":now": stamp, ":hash": manifest["verifiedHash"],
                 ":kind": upload.KIND}, {"#kind": "kind"}),
        _update(attempts, {"paymentAttemptId": aid},
                f"SET {MANIFEST_FIELD}=:manifest, {HASH_FIELD}=:hash",
                "customerId=:owner AND selectedOrderId=:oid AND selectedOrderNumber=:number "
                "AND websiteForm=:version AND serviceCode=:service AND serviceSku=:sku "
                "AND singleOrderService=:true AND flowCapability=:capability AND checkoutMode=:mode "
                "AND #status=:created AND attribute_not_exists(providerOrderId) "
                f"AND attribute_not_exists({MANIFEST_FIELD})",
                {**common, ":version": VERSION, ":service": SERVICE, ":sku": upload.SKU,
                 ":capability": CAPABILITY, ":mode": "WEBSITE_RAZORPAY_STANDARD",
                 ":true": True, ":created": "CREATED", ":manifest": manifest["orderId"],
                 ":hash": manifest["verifiedHash"]}, {"#status": "status"}),
    ]
    try:
        _transact(keys, writes)
    except Exception:
        # A same-attempt retry may have committed despite a lost response.
        saved = _read(keys, "orderId", manifest["orderId"])
        bound = _read(attempts, "paymentAttemptId", aid)
        if (saved.get("paymentAttemptId") != aid or bound.get(MANIFEST_FIELD) != saved.get("orderId")
                or bound.get(HASH_FIELD) != manifest["verifiedHash"]):
            raise
    saved = _read(keys, "orderId", manifest["orderId"])
    bound = _read(attempts, "paymentAttemptId", aid)
    _require(saved.get("paymentAttemptId") == aid
             and bound.get(MANIFEST_FIELD) == saved["orderId"]
             and bound.get(HASH_FIELD) == saved["verifiedHash"], "UPLOAD_BINDING_NOT_SAVED")
    return saved


def paid_context(keys, orders, attempts, attempt_id, *, invoice_confirmed):
    """Re-read the exact attempt, claim, order ledger and manifest before S3.

    invoice_confirmed is an injected TRUSTED server-side invoice evidence check.
    It must be wired to the existing confirmed post-invoice gate, never a request
    parameter. Missing evidence always refuses. This module is not a route.
    """
    a = _read(attempts, "paymentAttemptId", attempt_id)
    amount = _integer(a.get("amountPaise"))
    _require(a.get("paymentAttemptId") == attempt_id and a.get("websiteForm") == VERSION
             and a.get("singleOrderService") is True and a.get("serviceCode") == SERVICE
             and a.get("serviceSku") == upload.SKU and a.get("flowCapability") == CAPABILITY
             and a.get("checkoutMode") == "WEBSITE_RAZORPAY_STANDARD"
             and a.get("status") == "PAYMENT_PAID" and a.get("finalizationStage") == "ORDER_FINALIZED"
             and a.get("currency") == "INR" and amount > 0
             and _integer(a.get("verifiedCapturedPaise")) == amount
             and _integer(a.get("razorpayChargedPaise")) == amount
             and isinstance(a.get("verifiedProviderPaymentId"), str)
             and a["verifiedProviderPaymentId"].startswith("pay_")
             and isinstance(a.get("providerOrderId"), str) and a["providerOrderId"].startswith("order_")
             and order_keys.is_valid_meta_reference_id(a.get("referenceId")),
             "DROP_DOCS_PAYMENT_NOT_VERIFIED")
    order, manifest = _manifest_for_attempt(keys, orders, a)
    aid = a["paymentAttemptId"]
    oid = order["orderId"]
    number = order["orderNumber"]
    claim = order_keys.resolve_order_for_payment(keys, aid) or {}
    _require(a.get("orderId") == oid and a.get("orderNumber") == number
             and claim.get("orderIdRef") == oid and claim.get("orderNumber") == number
             and manifest.get("paymentAttemptId") == aid
             and aid in (order.get("serviceActivityPaymentIds") or []),
             "DROP_DOCS_ORDER_MISMATCH")
    activities = [(i, row) for i, row in enumerate(order.get("serviceActivities") or [])
                  if isinstance(row, dict) and row.get("paymentAttemptId") == aid]
    _require(len(activities) == 1, "DROP_DOCS_ACTIVITY_MISMATCH")
    index, activity = activities[0]
    _require(activity.get("activityType") == "REQUEST_SERVICE" and activity.get("serviceCode") == SERVICE
             and activity.get("sku") == upload.SKU and activity.get("flowCapability") == CAPABILITY
             and activity.get("referenceId") == a["referenceId"] and activity.get("currency") == "INR"
             and activity.get("providerPaymentId") == a["verifiedProviderPaymentId"]
             and _integer(activity.get("amountPaise")) == amount,
             "DROP_DOCS_ACTIVITY_MISMATCH")
    pairs = verified_entries(manifest)
    _require(callable(invoice_confirmed) and invoice_confirmed(a, order) is True,
             "DROP_DOCS_INVOICE_NOT_CONFIRMED")
    return a, order, manifest, index, activity, pairs


def _copy_verified(s3, f, v):
    """Copy a scanned SOURCE VERSION, then prove the exact destination version.

    Retrying an interrupted batch can leave extra identical private versions.
    Publication is atomic below; never delete a version referenced by a row.
    """
    src = {"Bucket": media_paths.BUCKET, "Key": f["stagingKey"], "VersionId": v["versionId"]}
    tags = s3.get_object_tagging(**src).get("TagSet", [])
    _require([t.get("Value") for t in tags if t.get("Key") == "GuardDutyMalwareScanStatus"]
             == ["NO_THREATS_FOUND"], "MALWARE_SCAN_NOT_CLEAN")
    result = s3.copy_object(Bucket=media_paths.BUCKET, Key=f["finalKey"],
                            CopySource=src, MetadataDirective="REPLACE",
                            ContentType=v["contentType"], ServerSideEncryption="AES256",
                            TaggingDirective="REPLACE", Tagging="source=website-drop-docs")
    version = result.get("VersionId")
    _require(result.get("CopySourceVersionId") == v["versionId"]
             and isinstance(version, str) and version not in ("", "null"),
             "DROP_DOCS_COPY_NOT_VERIFIED")
    exact = {"Bucket": media_paths.BUCKET, "Key": f["finalKey"], "VersionId": version}
    head = s3.head_object(**exact)
    _require(head.get("VersionId") == version and head.get("ContentLength") == v["size"]
             and head.get("ContentType") == v["contentType"]
             and head.get("ServerSideEncryption") == "AES256", "DROP_DOCS_COPY_NOT_VERIFIED")
    response = s3.get_object(**exact)
    body = response["Body"]
    try:
        data = body.read(v["size"] + 1)
    finally:
        body.close()
    _require(response.get("VersionId") == version and len(data) == v["size"]
             and hashlib.sha256(data).hexdigest() == v["sha256"], "DROP_DOCS_COPY_NOT_VERIFIED")
    return version


def _document(a, order, manifest, f, v, version, stamp):
    return {"documentId": f["documentId"], "sourceType": SOURCE,
            "documentType": "other", "documentTypeLabel": f["name"],
            "fileName": f["name"], "originalFileName": f["fileName"],
            "customerId": order["customerId"], "orderId": order["orderId"],
            "orderNumber": order["orderNumber"], "dropDocsOrderId": order["orderId"],
            "dropDocsPaymentAttemptId": a["paymentAttemptId"],
            "dropDocsVerifiedHash": manifest["verifiedHash"],
            "storageKey": f["finalKey"], "storageVersionId": version,
            "s3Bucket": media_paths.BUCKET, "mimeType": v["contentType"],
            "fileSize": v["size"], "sha256": v["sha256"],
            "remarks": manifest["note"], "verificationStatus": "pending",
            "createdAt": _integer(manifest["createdAt"]), "updatedAt": stamp,
            "dropDocsPaidAt": _integer(a.get("paidAt") or stamp),
            "dropDocsPaymentReference": a["referenceId"]}


def _saved_rows(documents, a, order, manifest, pairs):
    ids = [f["documentId"] for f, _ in pairs]
    _require(manifest.get("publishedDocumentIds") == ids
             and a.get(DOC_IDS_FIELD) == ids and a.get(COMPLETED_FIELD),
             "DROP_DOCS_PUBLICATION_INCONSISTENT")
    rows = []
    for f, v in pairs:
        row = _read(documents, "documentId", f["documentId"])
        _require(row.get("sourceType") == SOURCE and row.get("customerId") == order["customerId"]
                 and row.get("orderId") == order["orderId"] and row.get("orderNumber") == order["orderNumber"]
                 and row.get("dropDocsPaymentAttemptId") == a["paymentAttemptId"]
                 and row.get("dropDocsVerifiedHash") == manifest["verifiedHash"]
                 and row.get("documentId") == f["documentId"]
                 and row.get("sha256") == v["sha256"] and row.get("storageKey") == f["finalKey"]
                 and row.get("s3Bucket") == media_paths.BUCKET
                 and row.get("fileName") == f["name"] and row.get("originalFileName") == f["fileName"]
                 and row.get("mimeType") == v["contentType"] and _integer(row.get("fileSize")) == v["size"]
                 and isinstance(row.get("storageVersionId"), str)
                 and row["storageVersionId"] not in ("", "null"),
                 "DROP_DOCS_PUBLICATION_INCONSISTENT")
        rows.append(row)
    return rows


def _published_readback(keys, orders, attempts, documents, aid, manifest_key, pairs):
    a = _read(attempts, "paymentAttemptId", aid)
    manifest = _read(keys, "orderId", manifest_key)
    order = _read(orders, "orderId", a.get("selectedOrderId"))
    ids = [f["documentId"] for f, _ in pairs]
    matches = [r for r in (order.get("serviceActivities") or []) if isinstance(r, dict)
               and r.get("paymentAttemptId") == aid]
    _require(order.get("customerId") == a.get("customerId") == manifest.get("customerId")
             and order.get("orderNumber") == a.get("selectedOrderNumber") == manifest.get("orderNumber")
             and aid in (order.get("serviceActivityPaymentIds") or []) and len(matches) == 1
             and matches[0].get("flowStatus") == "COMPLETED"
             and matches[0].get("dropDocsDocumentIds") == ids,
             "DROP_DOCS_PUBLICATION_INCONSISTENT")
    return _saved_rows(documents, a, order, manifest, pairs)


def promote_paid(keys, orders, attempts, documents, s3, *, attempt_id, invoice_confirmed, now=None,
                 require_prepared=False):
    """Publish ALL paid documents in one DynamoDB transaction, or none.

    Existing order/service activity, frozen manifest and payment attempt are
    conditionally committed together with <=50 DocumentTable rows. No public
    document references or new order/request/submission are created.
    """
    a, order, manifest, index, activity, pairs = paid_context(
        keys, orders, attempts, attempt_id, invoice_confirmed=invoice_confirmed)
    if manifest.get("publishedDocumentIds") or a.get(COMPLETED_FIELD):
        return _published_readback(keys, orders, attempts, documents, attempt_id, manifest["orderId"], pairs)
    stamp = int(time.time()) if now is None else int(now)
    rows = []
    if require_prepared:
        versions = manifest.get("promotedVersions")
        _require(isinstance(versions, dict)
                 and set(versions) == {f["documentId"] for f, _ in pairs},
                 "DROP_DOCS_PROMOTION_INCOMPLETE")
    for f, v in pairs:
        if require_prepared:
            evidence = versions[f["documentId"]]
            _require(isinstance(evidence, dict)
                     and evidence.get("sourceVersionId") == v["versionId"]
                     and evidence.get("sha256") == v["sha256"]
                     and isinstance(evidence.get("versionId"), str)
                     and evidence["versionId"] not in ("", "null"),
                     "DROP_DOCS_COPY_NOT_VERIFIED")
            version = evidence["versionId"]
        else:
            version = _copy_verified(s3, f, v)
        rows.append(_document(a, order, manifest, f, v, version, stamp))
    ids = [row["documentId"] for row in rows]
    prefix = f"serviceActivities[{index}]"
    owner = order["customerId"]
    aid = a["paymentAttemptId"]
    oid = order["orderId"]
    writes = [
        _update(orders, {"orderId": oid},
                f"SET {prefix}.flowStatus=:done, {prefix}.dropDocsDocumentIds=:ids",
                "customerId=:owner AND orderNumber=:number AND contains(serviceActivityPaymentIds,:aid) "
                f"AND {prefix}=:activity",
                {":owner": owner, ":number": order["orderNumber"], ":aid": aid,
                 ":activity": activity, ":done": "COMPLETED", ":ids": ids}),
        _update(attempts, {"paymentAttemptId": aid},
                f"SET {COMPLETED_FIELD}=:stamp, {DOC_IDS_FIELD}=:ids",
                "customerId=:owner AND orderId=:oid AND #status=:paid AND finalizationStage=:stage "
                "AND websiteForm=:form AND serviceSku=:sku AND verifiedProviderPaymentId=:provider "
                "AND serviceCode=:service AND flowCapability=:capability AND singleOrderService=:true "
                "AND amountPaise=:amount AND verifiedCapturedPaise=:amount AND razorpayChargedPaise=:amount "
                "AND providerOrderId=:gateway AND referenceId=:ref AND currency=:currency "
                f"AND {MANIFEST_FIELD}=:manifest AND {HASH_FIELD}=:hash "
                f"AND attribute_not_exists({COMPLETED_FIELD})",
                {":owner": owner, ":oid": oid, ":paid": "PAYMENT_PAID", ":stage": "ORDER_FINALIZED",
                 ":form": VERSION, ":sku": upload.SKU, ":provider": a["verifiedProviderPaymentId"],
                 ":service": SERVICE, ":capability": CAPABILITY, ":true": True,
                 ":amount": a["amountPaise"], ":gateway": a["providerOrderId"],
                 ":ref": a["referenceId"], ":currency": "INR",
                 ":manifest": manifest["orderId"], ":hash": manifest["verifiedHash"],
                 ":stamp": stamp, ":ids": ids}, {"#status": "status"}),
        _update(keys, {"orderId": manifest["orderId"]},
                "SET publishedDocumentIds=:ids, publishedAt=:stamp",
                "customerId=:owner AND selectedOrderId=:oid AND paymentAttemptId=:aid "
                "AND verifiedHash=:hash AND attribute_not_exists(publishedDocumentIds)",
                {":owner": owner, ":oid": oid, ":aid": aid, ":hash": manifest["verifiedHash"],
                 ":ids": ids, ":stamp": stamp}),
    ]
    if require_prepared:
        # The atomic publish must consume exactly the immutable version map
        # read above, not a competing worker's replacement or incomplete map.
        writes[2]["Update"]["ConditionExpression"] += " AND promotedVersions=:versions"
        writes[2]["Update"]["ExpressionAttributeValues"][":versions"] = TypeSerializer().serialize(versions)
    writes.extend({"Put": {"TableName": documents.name, "Item": _marshal(row),
                           "ConditionExpression": "attribute_not_exists(documentId)"}} for row in rows)
    try:
        _transact(keys, writes)
    except Exception:
        # A lost response/concurrent retry may have committed. Only accept exact
        # durable readback, otherwise propagate the original failure.
        saved = _read(keys, "orderId", manifest["orderId"])
        paid = _read(attempts, "paymentAttemptId", aid)
        if not saved.get("publishedDocumentIds") or not paid.get(COMPLETED_FIELD):
            raise
        return _published_readback(keys, orders, attempts, documents, aid, manifest["orderId"], pairs)
    return _published_readback(keys, orders, attempts, documents, aid, manifest["orderId"], pairs)


def _exact_bytes(s3, params, v):
    response = s3.get_object(**params)
    body = response["Body"]
    try:
        data = body.read(v["size"] + 1)
    finally:
        body.close()
    _require(response.get("VersionId") == params["VersionId"]
             and response.get("ContentType") == v["contentType"]
             and response.get("ServerSideEncryption") == "AES256"
             and len(data) == v["size"] and hashlib.sha256(data).hexdigest() == v["sha256"],
             "DROP_DOCS_COPY_NOT_VERIFIED")
    return data


def _immutable_promote(s3, f, v):
    """One conditional destination PUT, even across lost replies or workers.

    S3 CopyObject cannot enforce destination If-None-Match on all runtimes.
    Read at most one validated 10 MiB pinned source, then use exact conditional
    PutObject. Existing destination must have the same bytes and metadata.
    """
    source = {"Bucket": media_paths.BUCKET, "Key": f["stagingKey"], "VersionId": v["versionId"]}
    tags = s3.get_object_tagging(**source).get("TagSet", [])
    _require([t.get("Value") for t in tags if t.get("Key") == "GuardDutyMalwareScanStatus"]
             == ["NO_THREATS_FOUND"], "MALWARE_SCAN_NOT_CLEAN")
    data = _exact_bytes(s3, source, v)
    target = {"Bucket": media_paths.BUCKET, "Key": f["finalKey"]}
    try:
        result = s3.put_object(**target, Body=data, ContentType=v["contentType"],
                               ContentLength=v["size"], ServerSideEncryption="AES256",
                               IfNoneMatch="*", ChecksumSHA256=base64.b64encode(
                                   bytes.fromhex(v["sha256"])).decode("ascii"))
        version = result.get("VersionId")
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") not in ("PreconditionFailed", "412"):
            raise
        version = s3.head_object(**target).get("VersionId")
    _require(isinstance(version, str) and version not in ("", "null"), "DROP_DOCS_COPY_NOT_VERIFIED")
    exact = dict(target, VersionId=version)
    head = s3.head_object(**exact)
    _require(head.get("VersionId") == version and head.get("ContentLength") == v["size"]
             and head.get("ContentType") == v["contentType"] and head.get("ServerSideEncryption") == "AES256",
             "DROP_DOCS_COPY_NOT_VERIFIED")
    _exact_bytes(s3, exact, v)
    return {"sourceVersionId": v["versionId"], "versionId": version, "sha256": v["sha256"]}


def advance_paid(keys, orders, attempts, documents, s3, *, attempt_id, invoice_confirmed,
                 max_files=2, now=None):
    """Bounded retryable promotion; no partial Workspace visibility.

    Only the exact post-invoice worker calls this. Each invocation advances at
    most two files, recording pinned versions via CAS. The existing webhook
    retry/sweep invokes until all files are ready, then publishes atomically.
    """
    _require(type(max_files) is int and 1 <= max_files <= 2, "INVALID_PROMOTION_LIMIT")
    a, order, manifest, _, _, pairs = paid_context(
        keys, orders, attempts, attempt_id, invoice_confirmed=invoice_confirmed)
    if manifest.get("publishedDocumentIds") or a.get(COMPLETED_FIELD):
        rows = _published_readback(keys, orders, attempts, documents, attempt_id, manifest["orderId"], pairs)
        return {"complete": True, "count": len(rows)}
    evidence = manifest.get("promotedVersions", {})
    ids = {f["documentId"] for f, _ in pairs}
    _require(isinstance(evidence, dict) and set(evidence) <= ids, "DROP_DOCS_COPY_NOT_VERIFIED")
    remaining = [(f, v) for f, v in pairs if f["documentId"] not in evidence]
    for f, v in remaining[:max_files]:
        proof = _immutable_promote(s3, f, v)
        for _ in range(5):
            latest = _read(keys, "orderId", manifest["orderId"])
            _require(latest.get("paymentAttemptId") == attempt_id
                     and latest.get("verifiedHash") == manifest["verifiedHash"],
                     "DROP_DOCS_PUBLICATION_INCONSISTENT")
            previous = latest.get("promotedVersions", {})
            _require(isinstance(previous, dict) and set(previous) <= ids, "DROP_DOCS_COPY_NOT_VERIFIED")
            if f["documentId"] in previous:
                _require(previous[f["documentId"]] == proof, "DROP_DOCS_COPY_NOT_VERIFIED")
                break
            updated = dict(previous, **{f["documentId"]: proof})
            condition = ("paymentAttemptId=:aid AND verifiedHash=:hash "
                         "AND attribute_not_exists(publishedDocumentIds)")
            values = {":aid": attempt_id, ":hash": manifest["verifiedHash"], ":next": updated}
            if "promotedVersions" in latest:
                condition += " AND promotedVersions=:prior"
                values[":prior"] = previous
            else:
                condition += " AND attribute_not_exists(promotedVersions)"
            try:
                keys.update_item(Key={"orderId": manifest["orderId"]},
                                 UpdateExpression="SET promotedVersions=:next",
                                 ConditionExpression=condition, ExpressionAttributeValues=values)
                break
            except Exception as exc:
                if not order_keys.is_conditional_failure(exc):
                    raise
        else:
            raise upload.UploadRejected("DROP_DOCS_PROMOTION_RETRY")
    latest = _read(keys, "orderId", manifest["orderId"])
    if set(latest.get("promotedVersions", {})) != ids:
        return {"complete": False, "count": len(latest.get("promotedVersions", {}))}
    rows = promote_paid(keys, orders, attempts, documents, s3, attempt_id=attempt_id,
                        invoice_confirmed=invoice_confirmed, now=now, require_prepared=True)
    return {"complete": True, "count": len(rows)}
