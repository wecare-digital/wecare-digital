"""Authenticated native F002 ideas and F006 tracking requests.

No provider call, payment, message, public review, or new order. Both services
use FlowSubmissionTable, with server-owned identity and exact replay evidence.
An independent versioned flag keeps each receiver disabled until acceptance.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import time
import unicodedata

from lambda_utils import customer_ideas, flow_completion, track_shipping_response
from lambda_utils.ecommerce import order_keys, website_drop_docs

SERVICES = {
    "leave-review": ("F002-website-v1", "WEBSITE_F002_ENABLED"),
    "shipments-track": ("F006-website-v1", "WEBSITE_F006_ENABLED"),
}
DAILY_LIMIT = 10
RATE_KIND = "WEBSITE_NONPAYMENT_RATE_V1"


class Refused(ValueError):
    def __init__(self, code, status=400):
        super().__init__(code)
        self.status = status


def _text(value, limit):
    if not isinstance(value, str):
        raise Refused("INVALID_FIELDS")
    value = unicodedata.normalize("NFC", value).strip()
    if not value or len(value) > limit or any(
        unicodedata.category(c).startswith("C") and c not in "\n\t" for c in value
    ):
        raise Refused("INVALID_FIELDS")
    return value


def _digest(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _read(table, field, value):
    return table.get_item(Key={field: value}, ConsistentRead=True).get("Item") or {}


def _budget(keys, owner, service, now):
    """One durable per-owner/service counter; failed writes never authorize a submit."""
    day = int(now) // 86400
    key = "WEBNONPAY#RATE#" + _digest(owner + "\x00" + service)
    for _ in range(5):
        old = _read(keys, "orderId", key)
        if old:
            if old.get("kind") != RATE_KIND or old.get("customerId") != owner:
                raise Refused("SERVICE_UNAVAILABLE", 503)
            old_day, old_count = int(old["day"]), int(old["count"])
            if old_day > day or not 1 <= old_count <= DAILY_LIMIT:
                raise Refused("SERVICE_UNAVAILABLE", 503)
            count = old_count + 1 if old_day == day else 1
        else:
            count = 1
        if count > DAILY_LIMIT:
            raise Refused("SUBMISSION_LIMIT", 429)
        row = {"orderId": key, "kind": RATE_KIND, "customerId": owner,
               "day": day, "count": count}
        try:
            if old:
                keys.put_item(
                    Item=row,
                    ConditionExpression="customerId=:owner AND #k=:kind AND #d=:day AND #c=:count",
                    ExpressionAttributeNames={"#k": "kind", "#d": "day", "#c": "count"},
                    ExpressionAttributeValues={":owner": owner, ":kind": RATE_KIND,
                                               ":day": old_day, ":count": old_count})
            else:
                keys.put_item(Item=row, ConditionExpression="attribute_not_exists(orderId)")
            return
        except Exception as exc:
            if not order_keys.is_conditional_failure(exc):
                raise
    raise Refused("SERVICE_UNAVAILABLE", 503)


def _verify(row, *, owner, service, fingerprint, submission_id, flow_code):
    if (row.get("submissionId") != submission_id
            or row.get("customerId") != owner.customer_id
            or row.get("contactId") != owner.contact_id
            or row.get("customerUuid") != owner.customer_uuid
            or row.get("channel") != flow_completion.CHANNEL_WEBSITE
            or row.get("flowCode") != flow_code
            or row.get("websiteNonpaymentService") != service
            or row.get("websiteNonpaymentFingerprint") != fingerprint
            or row.get("paymentRequired") is not False):
        raise Refused("SUBMISSION_CONFLICT", 409)


def dispatch(body, *, owner, keys, orders, submissions, now=None, claim=None):
    """Called after customer authentication and exact POST path checks."""
    try:
        return _dispatch(body, owner=owner, keys=keys, orders=orders,
                         submissions=submissions, now=now, claim=claim)
    except Refused as exc:
        return exc.status, {"error": str(exc)}
    except website_drop_docs.UploadRejected:
        return 404, {"error": "ORDER_UNAVAILABLE"}


def _dispatch(body, *, owner, keys, orders, submissions, now, claim):
    if not isinstance(body, dict) or not isinstance(body.get("service"), str):
        raise Refused("INVALID_FIELDS")
    service, action = body["service"], body.get("action")
    if service not in SERVICES:
        raise Refused("INVALID_FIELDS")
    version, gate = SERVICES[service]
    enabled = os.environ.get(gate) == version
    if not owner.customer_id or not owner.contact_id or not owner.customer_uuid or not owner.phone:
        raise Refused("SERVICE_UNAVAILABLE", 409)
    if action == "website-nonpayment-readiness":
        if set(body) != {"action", "service"}:
            raise Refused("INVALID_FIELDS")
        return 200, {"contract": version, "available": enabled}
    if action != "website-nonpayment-submit":
        raise Refused("INVALID_FIELDS")
    if not enabled:
        raise Refused("SERVICE_UNAVAILABLE", 503)
    base = {"action", "service", "clickKey"}
    click = body.get("clickKey")
    if not isinstance(click, str) or not re.fullmatch(r"[0-9a-f]{32}", click):
        raise Refused("INVALID_FIELDS")
    phone = owner.phone.lstrip("+")
    if service == "leave-review":
        if set(body) != base | {"topic", "idea"}:
            raise Refused("INVALID_FIELDS")
        topic = body.get("topic")
        if not isinstance(topic, str) or (topic and topic not in customer_ideas.TOPICS):
            raise Refused("INVALID_FIELDS")
        topic = topic or "other"
        idea = _text(body.get("idea"), 2000)
        form = {"topic": topic, "idea": idea, "schema_version": "4"}
        code, flow_id, flow_type = customer_ideas.FLOW_CODE, customer_ideas.FLOW_ID, "customer_idea"
        status, prefix, screen = "submitted", "WD-IDEA", "REVIEW"
        extra = {"subject": customer_ideas.TOPICS[topic], "description": idea,
                 "reviewText": idea, "category": topic, "reviewType": "customer_idea",
                 "visibility": "private", "schemaVersion": "4"}
    else:
        if set(body) != base | {"orderNumber", "note"}:
            raise Refused("INVALID_FIELDS")
        note = _text(body.get("note"), 300)
        order = website_drop_docs.owned_order(keys, orders, owner.customer_id,
                                              body.get("orderNumber"))
        if order.get("contactId") and order["contactId"] != owner.contact_id:
            raise Refused("ORDER_UNAVAILABLE", 404)
        number = order["orderNumber"]
        form = {"selected_target": "order:" + number, "note": note,
                "subject": "Track Shipping", "description": note,
                "order_id": order["orderId"]}
        code, flow_id, flow_type = (track_shipping_response.FLOW_CODE,
                                    track_shipping_response.FLOW_ID, "form_submit")
        status, prefix, screen = "open", "WD-TRK", "CONFIRMATION"
        extra = {"flowName": track_shipping_response.FLOW_NAME,
                 "flowVersion": track_shipping_response.FLOW_VERSION,
                 "backendFlowKey": track_shipping_response.FLOW_KEY,
                 "schemaVersion": "1", "subject": "Track Shipping", "description": note,
                 "targetType": "order", "targetReference": number,
                 "orderId": order["orderId"], "orderNumber": number}
    digest = _digest(owner.customer_id + "\x00" + service + "\x00" + click)
    sid = prefix + "-" + digest[:24].upper()
    fingerprint = _digest(json.dumps(form, sort_keys=True, ensure_ascii=False,
                                     separators=(",", ":")))
    existing = _read(submissions, "submissionId", sid)
    if existing:
        _verify(existing, owner=owner, service=service, fingerprint=fingerprint,
                submission_id=sid, flow_code=code)
        return 200, {"contract": version, "status": "SUBMITTED", "reference": sid}
    _budget(keys, owner.customer_id, service, time.time() if now is None else now)
    extra.update({"flowId": flow_id, "source": "website", "customerId": owner.customer_id,
                  "customerUuid": owner.customer_uuid, "customerPhone": phone,
                  "websiteNonpaymentService": service, "websiteNonpaymentFingerprint": fingerprint})
    if service == "leave-review":
        extra["reviewId"] = sid
    writer = claim or flow_completion.claim_completion
    result = writer(flow_token="website:" + version + ":" + digest, screen=screen,
                    submission_id=sid, reference_prefix=prefix, flow_code=code,
                    flow_type=flow_type, phone=phone, contact_id=owner.contact_id,
                    form_data=form, status=status, extra=extra, requires_payment=False,
                    ttl_seconds=0, channel=flow_completion.CHANNEL_WEBSITE)
    if result.status not in ("created", "duplicate"):
        raise Refused("SERVICE_UNAVAILABLE", 503)
    saved = _read(submissions, "submissionId", sid)
    if not saved:
        raise Refused("SERVICE_UNAVAILABLE", 503)
    _verify(saved, owner=owner, service=service, fingerprint=fingerprint,
            submission_id=sid, flow_code=code)
    return 200, {"contract": version, "status": "SUBMITTED", "reference": sid}
