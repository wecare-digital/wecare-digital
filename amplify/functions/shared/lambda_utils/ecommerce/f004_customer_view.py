"""Owner-authorized summaries and explicitly published updates for website F004."""
from __future__ import annotations

import re

from lambda_utils.ecommerce import order_keys, website_submit_request, f004_paid_activities

MAX_ORDERS = 20
MAX_REQUESTS_PER_ORDER = 12
MAX_DISPLAY_UPDATES = 8
MAX_UPDATE_LENGTH = 500
UPDATE_FIELD = "websiteCustomerUpdates"
_REQUEST_REFERENCE = re.compile(r"WD-(?:SR|AMD|PU)-[A-F0-9]{8}(?:-[A-F0-9]{24})?")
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


def _public_updates(raw):
    if not isinstance(raw, list):
        return []
    result = []
    for update in reversed(raw[-MAX_DISPLAY_UPDATES:]):
        if not isinstance(update, dict):
            continue
        text = _clean_text(update.get("text"))
        posted_at = _timestamp(update.get("postedAt"))
        if text and posted_at:
            result.append({"text": text, "postedAt": posted_at})
    return result


def history(keys, orders, submissions, owner, numbers):
    """Recent shared responses plus every verified paid F004 activity on owned orders."""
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
            result[number] = []
            continue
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
            status = saved.get("status")
            status = status if isinstance(status, str) and status in _PUBLIC_STATUSES else ""
            requests.append({
                "reference": reference,
                "status": status,
                "active": status not in website_submit_request.CLOSED_REQUEST_STATUSES,
                "createdAt": _timestamp(saved.get("createdAt")),
                "updatedAt": _timestamp(saved.get("updatedAt")),
                "updates": _public_updates(saved.get(UPDATE_FIELD)),
            })
        result[number] = requests
    return result, paid


def summaries(keys, orders, submissions, owner, numbers):
    """Compatibility projection for callers that only need recent shared replies."""
    return history(keys, orders, submissions, owner, numbers)[0]


def publish_update(table, item, update, now, *, actor):
    """Append a staff update once, without reading or copying the internal notes field."""
    reference = item.get("submissionId")
    if (not isinstance(reference, str) or not _REQUEST_REFERENCE.fullmatch(reference)
            or not website_submit_request.is_saved_website_request(item)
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
            if row.get("text") != text:
                raise ValueError("CUSTOMER_UPDATE_CONFLICT")
            return False
    next_updates = previous + [
        {"id": update_id, "text": text, "postedAt": now, "postedBy": actor},
    ]
    values = {
        ":next": next_updates,
        ":flow": item["flowToken"],
        ":owner": item["customerId"],
        ":order": item["orderId"],
    }
    condition = "flowToken = :flow AND customerId = :owner AND orderId = :order"
    if UPDATE_FIELD in item:
        condition += " AND #updates = :previous"
        values[":previous"] = previous
    else:
        condition += " AND attribute_not_exists(#updates)"
    table.update_item(
        Key={"submissionId": reference},
        UpdateExpression="SET #updates = :next",
        ConditionExpression=condition,
        ExpressionAttributeNames={"#updates": UPDATE_FIELD},
        ExpressionAttributeValues=values,
    )
    return True
