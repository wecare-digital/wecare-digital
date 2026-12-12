"""Order-only workspace and customer history helpers for published native F003.

No HTTP route is enabled here. Staff callers must use the existing Viewer floor
for reads and Operator floor for writes, with a verified actor from middleware.
Customer callers must use the authenticated customer identity, never body owner.
"""
from __future__ import annotations

import re
import time

from lambda_utils import media_paths
from lambda_utils.ecommerce import order_keys, website_drop_docs as upload
from lambda_utils.ecommerce import website_drop_docs_paid as paid

RESPONSES = "dropDocsCustomerResponses"
MAX_RESPONSES = 100
MAX_RESPONSE_LENGTH = 500
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}")


def _completed(order):
    members = order.get("serviceActivityPaymentIds")
    activities = order.get("serviceActivities")
    if not isinstance(members, list) or not isinstance(activities, list):
        return []
    result = []
    seen = set()
    for idx, activity in enumerate(activities):
        if not isinstance(activity, dict):
            continue
        aid = activity.get("paymentAttemptId")
        ids = activity.get("dropDocsDocumentIds")
        if (activity.get("activityType") == "REQUEST_SERVICE"
                and activity.get("serviceCode") == paid.SERVICE
                and activity.get("sku") == upload.SKU
                and activity.get("flowCapability") == paid.CAPABILITY
                and activity.get("flowStatus") == "COMPLETED"
                and isinstance(aid, str) and aid in members and aid not in seen
                and isinstance(ids, list) and 1 <= len(ids) <= upload.MAX_FILES
                and all(isinstance(d, str) and upload._HEX32.fullmatch(d) for d in ids)
                and len(set(ids)) == len(ids)):
            seen.add(aid)
            result.append((idx, activity))
    return result


def _published_attempt(keys, orders, attempts, documents, order, activity):
    """Read existing publication proof; this is NOT an invoice or payment writer."""
    a, resolved, manifest, _, saved_activity, pairs = paid.paid_context(
        keys, orders, attempts, activity["paymentAttemptId"],
        invoice_confirmed=lambda attempt, _: bool(attempt.get(paid.COMPLETED_FIELD)))
    if (resolved["orderId"] != order["orderId"] or resolved["customerId"] != order["customerId"]
            or saved_activity.get("flowStatus") != "COMPLETED"
            or saved_activity.get("dropDocsDocumentIds") != a.get(paid.DOC_IDS_FIELD)):
        raise upload.UploadRejected("DROP_DOCS_PUBLICATION_INCONSISTENT")
    return paid._saved_rows(documents, a, resolved, manifest, pairs)


def _staff_order(orders, order_id):
    if not isinstance(order_id, str) or not order_id:
        raise upload.UploadRejected("ORDER_UNAVAILABLE")
    order = paid._read(orders, "orderId", order_id)
    if (not order_id or order.get("orderId") != order_id or not order.get("customerId")
            or not order_keys.is_public_order_number(order.get("orderNumber"))):
        raise upload.UploadRejected("ORDER_UNAVAILABLE")
    return order


def staff_documents(keys, orders, attempts, documents, *, order_id):
    """Use the existing order ledger as the index, never enumerate S3."""
    order = _staff_order(orders, order_id)
    rows = []
    for _, activity in reversed(_completed(order)):
        rows.extend(_published_attempt(keys, orders, attempts, documents, order, activity))
    return rows


def download_params(keys, orders, attempts, documents, *, document_id, owner=None):
    """Exact recorded version, never a caller-supplied key or latest object.

    With owner=None this is a staff-only operation; the route must authenticate.
    With owner present, recheck the owned order before returning any parameters.
    """
    doc = paid._read(documents, "documentId", document_id)
    if doc.get("sourceType") != paid.SOURCE or doc.get("archivedAt"):
        raise upload.UploadRejected("DOCUMENT_UNAVAILABLE")
    order = _staff_order(orders, doc.get("orderId"))
    if owner is not None and (not owner or order["customerId"] != owner):
        raise upload.UploadRejected("DOCUMENT_UNAVAILABLE")
    if doc.get("customerId") != order["customerId"]:
        raise upload.UploadRejected("DOCUMENT_UNAVAILABLE")
    matches = [a for _, a in _completed(order)
               if a["paymentAttemptId"] == doc.get("dropDocsPaymentAttemptId")
               and document_id in a["dropDocsDocumentIds"]]
    if len(matches) != 1:
        raise upload.UploadRejected("DOCUMENT_UNAVAILABLE")
    verified = [r for r in _published_attempt(keys, orders, attempts, documents, order, matches[0])
                if r.get("documentId") == document_id]
    if len(verified) != 1 or verified[0].get("archivedAt"):
        raise upload.UploadRejected("DOCUMENT_UNAVAILABLE")
    row = verified[0]
    return {"Bucket": media_paths.BUCKET, "Key": row["storageKey"],
            "VersionId": row["storageVersionId"], "ResponseContentDisposition": "attachment"}


# Staff cross-order index. This is metadata only; an index row is NOT authority
# to read bytes, sign a URL, change review status, or issue an entitlement.
REQUEST_INDEX_CONTRACT = "request-drop-docs-index-v1"
_INDEX_CURSOR = re.compile(r"[A-Za-z0-9_-]{1,128}")
_INDEX_PAGE_SIZE = 25


def request_document_index(orders, documents, *, channel, cursor=None):
    from boto3.dynamodb.conditions import Key

    if channel not in ("website", "whatsapp"):
        raise upload.UploadRejected("INVALID_DROP_DOCS_CHANNEL")
    source = paid.SOURCE if channel == "website" else "flow"
    if cursor is not None and (not isinstance(cursor, str) or not _INDEX_CURSOR.fullmatch(cursor)):
        raise upload.UploadRejected("INVALID_CURSOR")
    query = {"IndexName": "sourceType",
             "KeyConditionExpression": Key("sourceType").eq(source),
             "ProjectionExpression": "documentId",
             "Limit": _INDEX_PAGE_SIZE}
    if cursor is not None:
        query["ExclusiveStartKey"] = {"sourceType": source, "documentId": cursor}
    page = documents.query(**query)
    last = page.get("LastEvaluatedKey")
    next_cursor = None
    if last:
        next_cursor = last.get("documentId")
        if (last.get("sourceType") != source or not isinstance(next_cursor, str)
                or not _INDEX_CURSOR.fullmatch(next_cursor) or next_cursor == cursor):
            raise upload.UploadRejected("INVALID_CURSOR")

    def text(value, limit=240):
        return value[:limit] if isinstance(value, str) else ""

    rows = []
    unavailable = 0
    order_cache = {}
    for item in page.get("Items", []):
        document_id = item.get("documentId")
        if not isinstance(document_id, str) or not _INDEX_CURSOR.fullmatch(document_id):
            unavailable += 1
            continue
        row = paid._read(documents, "documentId", document_id)
        if row.get("sourceType") != source:
            unavailable += 1
            continue
        if channel == "whatsapp" and not (row.get("dropDocsRequestId") and row.get("dropDocsPaymentAttemptId")):
            # Exclude unrelated Flow attachments, exactly as the existing F003 queue.
            continue
        if row.get("archivedAt"):
            continue
        order_id = row.get("orderId") or row.get("dropDocsOrderId")
        if (not isinstance(order_id, str) or not order_id
                or (row.get("dropDocsOrderId") and row["dropDocsOrderId"] != order_id)):
            unavailable += 1
            continue
        if order_id not in order_cache:
            try:
                order_cache[order_id] = _staff_order(orders, order_id)
            except upload.UploadRejected:
                order_cache[order_id] = None
        order = order_cache[order_id]
        if not order or (row.get("customerId") and row["customerId"] != order["customerId"]):
            unavailable += 1
            continue
        if channel == "website":
            # Native rows must also be members of the completed owner-bound
            # order activity. The existing exact-version download route still
            # re-proves the whole batch and payment before signing anything.
            if row.get("customerId") != order["customerId"] or not any(
                    activity["paymentAttemptId"] == row.get("dropDocsPaymentAttemptId")
                    and document_id in activity["dropDocsDocumentIds"]
                    for _, activity in _completed(order)):
                unavailable += 1
                continue
        try:
            created_at = paid._integer(row.get("createdAt"))
        except upload.UploadRejected:
            created_at = 0
        rows.append({"documentId": document_id,
                     "orderNumber": order["orderNumber"],
                     "requestReference": text(row.get("dropDocsRequestId"), 128),
                     "paymentReference": text(row.get("dropDocsPaymentReference"), 128),
                     "name": text(row.get("originalFileName") or row.get("fileName")) or "Customer document",
                     "contentType": text(row.get("mimeType"), 80),
                     "status": text(row.get("verificationStatus") or row.get("status"), 80) or "unknown",
                     "createdAt": created_at if 0 < created_at <= 253402300799 else 0})
    return {"contract": REQUEST_INDEX_CONTRACT, "channel": channel,
            "documents": rows, "nextCursor": next_cursor, "unavailableCount": unavailable}


def _responses(order):
    raw = order.get(RESPONSES, [])
    if not isinstance(raw, list) or len(raw) > MAX_RESPONSES:
        raise upload.UploadRejected("DROP_DOCS_RESPONSES_UNAVAILABLE")
    return raw


def public_responses(order):
    """Only explicitly published customer text and timestamp; never staff audit metadata."""
    result = []
    for item in _responses(order):
        if not isinstance(item, dict):
            continue
        try:
            text = upload._text(item.get("text"), MAX_RESPONSE_LENGTH, multiline=True)
            stamp = paid._integer(item.get("postedAt"))
        except upload.UploadRejected:
            continue
        if 0 < stamp <= 253402300799:
            result.append({"text": text, "postedAt": stamp})
    return result


def customer_history(keys, orders, attempts, documents, *, owner, number):
    order = upload.owned_order(keys, orders, owner, number)
    rows = []
    for _, activity in reversed(_completed(order)):
        for row in _published_attempt(keys, orders, attempts, documents, order, activity):
            if not row.get("archivedAt"):
                rows.append({"documentId": row["documentId"], "name": row["fileName"],
                             "fileName": row["originalFileName"], "size": row["fileSize"],
                             "contentType": row["mimeType"], "status": row["verificationStatus"],
                             "createdAt": row["createdAt"]})
    return {"orderNumber": number, "documents": rows,
            "responses": public_responses(order) if rows else []}


def publish_response(keys, orders, attempts, documents, *, order_id, actor, update_id, text, now=None):
    """Publish a staff reply directly on the existing order; CAS and idempotency.

    actor MUST be supplied by trusted staff auth, not the request body. The UUID
    is an internal retry key only, not a business/request/submission ID.
    """
    actor = upload._text(actor, 180)
    if not isinstance(update_id, str) or not _UUID.fullmatch(update_id):
        raise upload.UploadRejected("INVALID_RESPONSE_KEY")
    text = upload._text(text, MAX_RESPONSE_LENGTH, multiline=True)
    order = _staff_order(orders, order_id)
    previous = _responses(order)
    for item in previous:
        if isinstance(item, dict) and item.get("id") == update_id:
            if item.get("text") != text or item.get("postedBy") != actor:
                raise upload.UploadRejected("RESPONSE_CONFLICT")
            return False
    if len(previous) >= MAX_RESPONSES:
        raise upload.UploadRejected("RESPONSE_LIMIT_REACHED")
    completed = _completed(order)
    if not completed:
        raise upload.UploadRejected("DROP_DOCS_NOT_PUBLISHED")
    index, activity = completed[-1]
    _published_attempt(keys, orders, attempts, documents, order, activity)
    stamp = int(time.time()) if now is None else int(now)
    entry = {"id": update_id, "text": text, "postedBy": actor, "postedAt": stamp}
    values = {":owner": order["customerId"], ":number": order["orderNumber"],
              ":activity": activity, ":next": previous + [entry]}
    condition = ("customerId=:owner AND orderNumber=:number "
                 f"AND serviceActivities[{index}]=:activity")
    if RESPONSES in order:
        condition += " AND #responses=:previous"
        values[":previous"] = previous
    else:
        condition += " AND attribute_not_exists(#responses)"
    try:
        orders.update_item(Key={"orderId": order_id},
                           UpdateExpression="SET #responses=:next",
                           ConditionExpression=condition,
                           ExpressionAttributeNames={"#responses": RESPONSES},
                           ExpressionAttributeValues=values)
    except Exception as exc:
        if not order_keys.is_conditional_failure(exc):
            raise
        latest = _staff_order(orders, order_id)
        if latest["customerId"] == order["customerId"] and latest["orderNumber"] == order["orderNumber"]:
            for item in _responses(latest):
                if isinstance(item, dict) and item.get("id") == update_id:
                    if item.get("text") == text and item.get("postedBy") == actor:
                        return False
                    raise upload.UploadRejected("RESPONSE_CONFLICT") from exc
        raise upload.UploadRejected("RESPONSE_RETRY_REQUIRED") from exc
    return True


def order_page(keys, orders, attempts, documents, *, number, owner=None, cursor=None):
    """One paid batch (<=50 files) per page, newest first. No bucket listing.

    For staff, owner=None requires a verified staff route. Customer routes
    must pass the authenticated owner. Cursor is the existing payment attempt
    ID, an opaque paging token, not a new business reference.
    """
    if not order_keys.is_public_order_number(number):
        raise upload.UploadRejected("ORDER_UNAVAILABLE")
    if owner is None:
        oid = paid._read(keys, "orderId", order_keys.ORDER_NUMBER_PREFIX + number).get("orderIdRef")
        order = _staff_order(orders, oid)
        if order["orderNumber"] != number:
            raise upload.UploadRejected("ORDER_UNAVAILABLE")
    else:
        order = upload.owned_order(keys, orders, owner, number)
    activities = list(reversed(_completed(order)))
    start = 0
    if cursor is not None:
        matches = [i for i, (_, a) in enumerate(activities) if a["paymentAttemptId"] == cursor]
        if len(matches) != 1:
            raise upload.UploadRejected("INVALID_CURSOR")
        start = matches[0] + 1
    rows = []
    next_cursor = None
    if start < len(activities):
        _, activity = activities[start]
        saved = _published_attempt(keys, orders, attempts, documents, order, activity)
        for row in saved:
            if row.get("archivedAt"):
                continue
            item = {"documentId": row["documentId"], "name": row["fileName"],
                    "fileName": row["originalFileName"], "size": row["fileSize"],
                    "contentType": row["mimeType"], "status": row["verificationStatus"],
                    "createdAt": row["createdAt"]}
            if owner is None:
                item.update(note=row["remarks"], paidAt=row["dropDocsPaidAt"],
                            paymentReference=row["dropDocsPaymentReference"])
            rows.append(item)
        if start + 1 < len(activities):
            next_cursor = activity["paymentAttemptId"]
    return {"orderNumber": number, "documents": rows,
            "responses": public_responses(order) if activities else [],
            "nextCursor": next_cursor}


def review_document(keys, orders, attempts, documents, *, document_id, actor, status, now=None):
    """Only review status; no replacement, archive, Vault publication or renaming."""
    actor = upload._text(actor, 180)
    if status not in ("approved", "rejected"):
        raise upload.UploadRejected("INVALID_REVIEW_STATUS")
    params = download_params(keys, orders, attempts, documents, document_id=document_id)
    row = paid._read(documents, "documentId", document_id)
    if row.get("sourceType") != paid.SOURCE or row.get("storageVersionId") != params["VersionId"]:
        raise upload.UploadRejected("DOCUMENT_UNAVAILABLE")
    stamp = int(time.time()) if now is None else int(now)
    if row.get("verificationStatus") == status:
        return False
    documents.update_item(
        Key={"documentId": document_id},
        UpdateExpression="SET verificationStatus=:status, reviewedBy=:actor, reviewedAt=:now, updatedAt=:now",
        ConditionExpression=("sourceType=:source AND customerId=:owner AND orderId=:order "
                             "AND storageVersionId=:version AND verificationStatus=:previous "
                             "AND attribute_not_exists(archivedAt)"),
        ExpressionAttributeValues={":source": paid.SOURCE, ":owner": row["customerId"],
                                   ":order": row["orderId"], ":version": params["VersionId"],
                                   ":previous": row["verificationStatus"], ":status": status,
                                   ":actor": actor, ":now": stamp})
    return True
