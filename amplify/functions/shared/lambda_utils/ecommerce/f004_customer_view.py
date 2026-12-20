"""Owner-authorized paid-service and free tracking replies for website Orders."""
from __future__ import annotations

import re
import logging

from lambda_utils import track_shipping_response
from lambda_utils.ecommerce import order_keys, website_submit_request, f004_paid_activities

logger = logging.getLogger(__name__)

MAX_ORDERS = 20
MAX_REQUESTS_PER_ORDER = 12
MAX_TRACK_PAGES = 5
MAX_TRACK_PAGE_SIZE = 100
MAX_DISPLAY_UPDATES = 8
MAX_UPDATE_LENGTH = 500
UPDATE_FIELD = "websiteCustomerUpdates"
_REQUEST_REFERENCE = re.compile(r"WD-(?:SR|AMD|PU)-[A-F0-9]{8}(?:-[A-F0-9]{24})?")
_TRACK_REFERENCE = re.compile(r"WD-TRK-[A-F0-9]{24}")
_TRACK_TOKEN = re.compile(r"website:F006-website-v1:([a-f0-9]{64})")
_UPDATE_ID = re.compile(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}")
_UNSAFE_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_PUBLIC_STATUSES = {"open", "in_progress", "resolved", "closed", "cancelled", "submitted", "awaiting_order_verification", "pending_confirmation"}


def order_numbers(raw):
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_ORDERS:
        raise ValueError("INVALID_ORDER_NUMBERS")
    numbers = []
    for value in raw:
        normalized = value.strip().upper() if isinstance(value, str) else ""
        if not order_keys.is_public_order_number(normalized):
            raise ValueError("INVALID_ORDER_NUMBERS")
        numbers.append(normalized)
    return list(dict.fromkeys(numbers))


def _read(table, key, value):
    return (table.get_item(Key={key: value}, ConsistentRead=True).get("Item") or {})


def _timestamp(value):
    if isinstance(value, bool):
        return None
    try:
        seconds = int(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return seconds if 0 < seconds <= 253402300799 else None


def _clean_text(value):
    if not isinstance(value, str):
        return ""
    cleaned = value.strip()
    if not cleaned or len(cleaned) > MAX_UPDATE_LENGTH or _UNSAFE_CONTROL.search(cleaned):
        return ""
    return cleaned


def attachment_ids(update):
    if not isinstance(update, dict):
        return []
    raw = update.get("fileIds")
    if not isinstance(raw, list):
        raw = [update.get("fileId")]
    return list(dict.fromkeys(x for x in raw[:10] if isinstance(x, str)
                              and re.fullmatch(r"[a-zA-Z0-9_-]{1,100}", x)))


def _public_updates(raw, *, full=False):
    if not isinstance(raw, list):
        return []
    result = []
    for update in reversed(raw if full else raw[-MAX_DISPLAY_UPDATES:]):
        if not isinstance(update, dict):
            continue
        text = _clean_text(update.get("text"))
        posted_at = _timestamp(update.get("postedAt"))
        if text and posted_at:
            public = {"text": text, "postedAt": posted_at}
            ids = attachment_ids(update)
            if update.get("forms") or ids:
                public.update(id=update.get("id"), forms=update.get("forms", []), fileId=ids[0] if ids else "")
                if len(ids) > 1:
                    public["fileIds"] = ids
            result.append(public)
    return result


def is_saved_website_track(row):
    """Only the native, nonpayment F006 contract, not legacy/WA rows."""
    reference = row.get("submissionId")
    token = row.get("flowToken")
    match = _TRACK_TOKEN.fullmatch(token) if isinstance(token, str) else None
    fingerprint = row.get("websiteNonpaymentFingerprint")
    return bool(isinstance(reference, str) and _TRACK_REFERENCE.fullmatch(reference)
                and match and reference == "WD-TRK-" + match.group(1)[:24].upper()
                and row.get("channel") == "website" and row.get("source") == "website"
                and row.get("flowCode") == track_shipping_response.FLOW_CODE
                and row.get("websiteNonpaymentService") == "shipments-track"
                and isinstance(fingerprint, str) and re.fullmatch(r"[a-f0-9]{64}", fingerprint)
                and row.get("paymentRequired") is False and row.get("paymentStatus") == "none"
                and not row.get("paymentAttemptId") and row.get("customerId")
                and row.get("orderId") and row.get("targetType") == "order"
                and order_keys.is_public_order_number(row.get("orderNumber", ""))
                and row.get("targetReference") == row.get("orderNumber"))


def _track_rows(submissions, owner, order_id, number):
    # GSI only discovers candidate IDs; an eventually consistent index is
    # never the source of either authorization or customer-visible text.
    kwargs = dict(IndexName="orderId", KeyConditionExpression="orderId = :order",
                  FilterExpression="#channel = :website AND websiteNonpaymentService = :track",
                  ExpressionAttributeNames={"#channel": "channel"},
                  ExpressionAttributeValues={":order": order_id, ":website": "website",
                                             ":track": "shipments-track"},
                  ProjectionExpression="submissionId", Select="SPECIFIC_ATTRIBUTES", Limit=MAX_TRACK_PAGE_SIZE)
    found = {}
    for _ in range(MAX_TRACK_PAGES):
        page = submissions.query(**kwargs)
        for candidate in page.get("Items", []):
            sid = candidate.get("submissionId")
            if not isinstance(sid, str) or not _TRACK_REFERENCE.fullmatch(sid) or sid in found:
                continue
            row = _read(submissions, "submissionId", sid)
            if (is_saved_website_track(row) and row.get("submissionId") == sid
                    and row.get("customerId") == owner and row.get("orderId") == order_id
                    and row.get("orderNumber") == number):
                found[sid] = row
        cursor = page.get("LastEvaluatedKey")
        if not cursor:
            return sorted(found.values(), key=lambda row: (_timestamp(row.get("createdAt")) or 0,
                                                            row["submissionId"]), reverse=True)[:MAX_REQUESTS_PER_ORDER]
        kwargs["ExclusiveStartKey"] = cursor
    # Never misrepresent a bounded partial index scan as complete history.
    raise RuntimeError("WEBSITE_TRACK_HISTORY_INCOMPLETE")


def _public_request(row, reference):
    status = row.get("status")
    status = status if isinstance(status, str) and status in _PUBLIC_STATUSES else ""
    return {"reference": reference, "status": status,
            "active": status not in website_submit_request.CLOSED_REQUEST_STATUSES,
            "createdAt": _timestamp(row.get("createdAt")), "updatedAt": _timestamp(row.get("updatedAt")),
            "updates": _public_updates(row.get(UPDATE_FIELD))}


def history(keys, orders, submissions, owner, numbers, *, track_unavailable=None):
    """Recent shared replies plus verified paid activities on the exact owned order."""
    result = {}
    paid = {}
    for number in numbers:
        order_id = _read(keys, "orderId", order_keys.ORDER_NUMBER_PREFIX + number).get("orderIdRef")
        if not isinstance(order_id, str) or not order_id:
            continue
        order = _read(orders, "orderId", order_id)
        # Order payment status can change after a linked request has been saved.
        if order.get("customerId") != owner or order.get("orderNumber") != number:
            continue
        paid[number] = f004_paid_activities.payments(order)
        activities = order.get("serviceActivities")
        if not isinstance(activities, list):
            activities = []
        references = {}
        for activity in reversed(activities):
            if not isinstance(activity, dict):
                continue
            service = activity.get("serviceCode")
            spec = website_submit_request.SPECS.get(service) if isinstance(service, str) else None
            if spec is not None:
                reference = activity.get("flowSubmissionId")
                if (isinstance(reference, str) and reference.startswith(spec.reference_prefix + "-")
                        and _REQUEST_REFERENCE.fullmatch(reference)):
                    references.setdefault(reference, (activity.get("paymentAttemptId"), spec))
        requests = []
        for reference in list(references)[:MAX_REQUESTS_PER_ORDER]:
            saved = _read(submissions, "submissionId", reference)
            if (not website_submit_request.is_saved_website_request(saved, references[reference][1])
                    or saved.get("customerId") != owner or saved.get("orderId") != order_id
                    or saved.get("orderNumber") != number
                    or saved.get("paymentAttemptId") != references[reference][0]):
                continue
            requests.append(_public_request(saved, reference))
        try:
            requests.extend(_public_request(row, row["submissionId"])
                            for row in _track_rows(submissions, owner, order_id, number))
        except Exception as exc:
            # Keep paid request and invoice projections usable on a separate
            # tracking read failure. The caller must explicitly report it.
            if track_unavailable is None:
                raise
            track_unavailable.add(number)
            logger.warning("website_track_history_unavailable: %s", type(exc).__name__)
        requests.sort(key=lambda row: (row["createdAt"] or 0, row["reference"]), reverse=True)
        result[number] = requests
    return result, paid


def summaries(keys, orders, submissions, owner, numbers):
    """Compatibility projection for callers that only need recent shared replies."""
    return history(keys, orders, submissions, owner, numbers)[0]


def publish_update(table, item, update, now, *, actor, attachments=None):
    """Append a staff update once, without reading or copying the internal notes field."""
    reference = item.get("submissionId")
    paid = (isinstance(reference, str) and _REQUEST_REFERENCE.fullmatch(reference)
            and website_submit_request.is_saved_website_request(item))
    if (not (paid or is_saved_website_track(item))
            or not item.get("customerId") or not item.get("orderId")):
        raise ValueError("CUSTOMER_UPDATE_UNAVAILABLE")
    if not isinstance(update, dict) or set(update) != {"id", "text"}:
        raise ValueError("INVALID_CUSTOMER_UPDATE")
    update_id = update["id"]
    text = _clean_text(update["text"])
    if not isinstance(update_id, str) or not _UPDATE_ID.fullmatch(update_id) or not text:
        raise ValueError("INVALID_CUSTOMER_UPDATE")
    previous = item.get(UPDATE_FIELD, [])
    if not isinstance(previous, list):
        raise ValueError("CUSTOMER_UPDATE_UNAVAILABLE")
    for row in previous:
        if isinstance(row, dict) and row.get("id") == update_id:
            if row.get("text") != text or any(row.get(k) != v for k, v in (attachments or {}).items()):
                raise ValueError("CUSTOMER_UPDATE_CONFLICT")
            return False
    next_updates = previous + [
        {"id": update_id, "text": text, "postedAt": now, "postedBy": actor, **(attachments or {})},
    ]
    values = {
        ":next": next_updates,
        ":flow": item["flowToken"],
        ":owner": item["customerId"],
        ":order": item["orderId"],
    }
    condition = "flowToken = :flow AND customerId = :owner AND orderId = :order"
    if not paid:
        condition += " AND #channel = :website AND websiteNonpaymentService = :track AND websiteNonpaymentFingerprint = :fingerprint AND orderNumber = :number AND paymentRequired = :no AND paymentStatus = :none"
        values.update({":website": "website", ":track": "shipments-track",
                       ":fingerprint": item["websiteNonpaymentFingerprint"], ":number": item["orderNumber"],
                       ":no": False, ":none": "none"})
    names = {"#updates": UPDATE_FIELD}
    if not paid:
        names["#channel"] = "channel"
    if UPDATE_FIELD in item:
        condition += " AND #updates = :previous"
        values[":previous"] = previous
    else:
        condition += " AND attribute_not_exists(#updates)"
    table.update_item(
        Key={"submissionId": reference},
        UpdateExpression="SET #updates = :next",
        ConditionExpression=condition,
        ExpressionAttributeNames=names,
        ExpressionAttributeValues=values,
    )
    return True


# Linked purchases use their own issued GST receipt and exact child-order grant.
# Never attach a child reference to serviceActivities, regenerate an invoice,
# or accept a browser-supplied customer/child ID as authority.
def _exact_positive(value):
    from decimal import Decimal
    if type(value) is int:
        return value if value > 0 else None
    if isinstance(value, Decimal) and value.is_finite() and value > 0 and value == value.to_integral_value():
        return int(value)
    return None


def linked_receipts(orders, attempts, owner, order_id, number):
    from . import express_policy, paid_subscribe
    if not owner or not order_id or not order_keys.is_public_order_number(number):
        raise ValueError("ORDER_UNAVAILABLE")
    args = dict(IndexName="customerId-createdAt-index",
                KeyConditionExpression="customerId = :owner",
                ExpressionAttributeValues={":owner": owner},
                ProjectionExpression="orderId", Select="SPECIFIC_ATTRIBUTES",
                ScanIndexForward=False, Limit=50)
    result = {}
    seen = set()
    complete = False
    try:
        for _ in range(4):
            page = orders.query(**args)
            for candidate in page.get("Items", []):
                child_id = candidate.get("orderId")
                if not isinstance(child_id, str) or not child_id or child_id == order_id or child_id in seen:
                    continue
                seen.add(child_id)
                child = _read(orders, "orderId", child_id)
                if (child.get("orderId") != child_id or child.get("customerId") != owner
                        or child.get("linkedOrderId") != order_id or child.get("linkedOrderNumber") != number):
                    continue
                aid = child.get("paymentAttemptId")
                if not isinstance(aid, str) or not aid:
                    continue
                attempt = _read(attempts, "paymentAttemptId", aid)
                reference = child.get("referenceId")
                child_number = child.get("orderNumber")
                created = _exact_positive(child.get("createdAt"))
                paid_at = _exact_positive(attempt.get("paidAt"))
                amount = _exact_positive(attempt.get("verifiedCapturedPaise"))
                snapshot = attempt.get("purchasedSnapshot")
                if (attempt.get("paymentAttemptId") != aid or attempt.get("customerId") != owner
                        or attempt.get("linkedOrderId") != order_id or attempt.get("linkedOrderNumber") != number
                        or attempt.get("status") != "PAYMENT_PAID" or attempt.get("referenceId") != reference
                        or not isinstance(reference, str) or not re.fullmatch(r"WD-PAY-[A-Z0-9]{6,28}", reference)
                        or not order_keys.is_public_order_number(child_number) or child_number == number
                        or not created or created > 253402300799 or not paid_at or paid_at > 253402300799
                        or not amount or amount != _exact_positive(attempt.get("amountPaise"))
                        or amount != _exact_positive(child.get("amountPaise"))
                        or attempt.get("currency") != "INR" or child.get("currency") != "INR"
                        or not attempt.get("verifiedProviderPaymentId")
                        or attempt.get("verifiedProviderPaymentId") != child.get("providerPaymentId")
                        or not attempt.get("snapshotHash") or attempt.get("snapshotHash") != child.get("snapshotHash")
                        or not isinstance(snapshot, dict) or snapshot != child.get("purchasedSnapshot")
                        or snapshot.get("customer") != owner):
                    continue
                meta, items = snapshot.get("pricingMetadata"), snapshot.get("items")
                if (not isinstance(meta, dict) or meta.get("linkedOrderId") != order_id
                        or meta.get("linkedOrderNumber") != number or not isinstance(items, list)
                        or len(items) != 1 or not isinstance(items[0], dict)
                        or _exact_positive(items[0].get("quantity")) != 1):
                    continue
                if paid_subscribe.valid_capture(attempt, snapshot, amount):
                    service = "Subscribe"
                elif (not attempt.get("subscriptionVersion") and not meta.get("subscriptionVersion")
                        and items[0].get("productId") == express_policy.CONTRIBUTE_PRODUCT_ID
                        and items[0].get("variantId") == express_policy.CONTRIBUTE_VARIANT_ID
                        and (amount == 30000 or (amount == 41307
                            and meta.get("policy") == "contribute-base-plus-charges-v2"
                            and items[0].get("unitPricePaise") == 30000))):
                    service = "Contribute"
                else:
                    continue
                row = dict(referenceId=reference, orderNumber=child_number, createdAt=created,
                           paidAt=paid_at, amountPaise=amount, currency="INR", service=service)
                if reference in result and result[reference] != row:
                    raise ValueError("AMBIGUOUS_LINKED_RECEIPT")
                result[reference] = row
            cursor = page.get("LastEvaluatedKey")
            if not cursor:
                complete = True
                break
            args["ExclusiveStartKey"] = cursor
    except Exception as exc:
        logger.warning("linked_receipts_incomplete: %s", type(exc).__name__)
        # Never present an ambiguous or failed scan as a complete answer.
        return [], False
    return sorted(result.values(), key=lambda row: (row["paidAt"], row["referenceId"]), reverse=True), complete


def linked_receipts_for_order(keys, orders, attempts, owner, raw_number):
    number = order_numbers([raw_number])[0]
    oid = _read(keys, "orderId", order_keys.ORDER_NUMBER_PREFIX + number).get("orderIdRef")
    if not isinstance(oid, str) or not oid:
        raise ValueError("ORDER_UNAVAILABLE")
    row = _read(orders, "orderId", oid)
    if row.get("orderId") != oid or row.get("customerId") != owner or row.get("orderNumber") != number:
        raise ValueError("ORDER_UNAVAILABLE")
    receipts, complete = linked_receipts(orders, attempts, owner, oid, number)
    return dict(orderNumber=number, linkedReceipts=receipts, complete=complete)
