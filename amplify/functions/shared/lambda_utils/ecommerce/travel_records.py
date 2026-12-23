"""Customer-owned travel search and assistance request repository.

A search is not an order, a quote is not a booking, and a request is not a payment.
The caller supplies a verified Cognito subject, never a customer id from a public body.
Only the server's normalized itinerary and selected offer summary are persisted.
"""
from __future__ import annotations

import datetime as dt
import json
import re
import uuid
from urllib.parse import parse_qs

from botocore.exceptions import ClientError
try:
    from lambda_utils.ecommerce.reference_ids import derived_reference, valid_uuid
except ImportError:  # loaded by path in offline contract tests
    import importlib.util as _u, pathlib as _p
    _s = _u.spec_from_file_location("reference_ids", _p.Path(__file__).with_name("reference_ids.py"))
    _m = _u.module_from_spec(_s); _s.loader.exec_module(_m)
    derived_reference, valid_uuid = _m.derived_reference, _m.valid_uuid

TABLE_NAME = "stack-wecare-digital-TravelCommerce"
PREFERENCES = {"This itinerary", "Similar flights on the same dates"}
KINDS = {"search", "booking_request", "activity_search", "activity_request"}
PRODUCTS = {"flight", "activities"}
PAGE_LIMIT = 50
MAX_FILTER_PAGES = 10  # bound on query round trips while a filter drops rows
# Rows written before `product` existed are flights.
PRODUCT_OF_KIND = {"search": "flight", "booking_request": "flight",
                   "activity_search": "activities", "activity_request": "activities"}
ACTIVITY_PREFERENCES = {"Arrange this activity for me", "Suggest similar activities"}
ACTIVITY_CRITERIA = {"mode": {"top", "recommend", "similar", "assistant"}, "place": None, "currency": None,
                     "interest": None, "travelerType": {"solo", "family", "couple", "group"},
                     "seedProductId": None, "topic": {"activities", "hotels", "rail", "car", "bus"}}
MAX_ACTIVITY_SUMMARIES = 20
MAX_ASSISTANT_RESULTS = 3
ITINERARY_FIELDS = {"origins", "destinations", "dates", "adults", "children", "infants",
                    "infants_with_seat", "travel_class", "currency"}
SEARCH_RETENTION_DAYS = 90




def _time(reference):
    now = dt.datetime.now(dt.timezone.utc)
    created = now.isoformat(timespec="microseconds")
    return created, created + "#" + reference


def _offer(offer):
    fare = offer.get("fare") or {}
    money = (fare.get("itinerary_price") or {}).get("total_fare")
    return {"merchant": str(offer.get("merchant") or "")[:16],
            "currency": str(fare.get("currency") or "")[:3],
            "displayFare": str(money)[:32] if money is not None else "",
            "segments": [{"airline": str(f.get("marketing_airline") or "")[:8],
                          "flightNumber": str(f.get("flight_number") or "")[:16],
                          "from": str((f.get("origin") or {}).get("airport") or "")[:4],
                          "to": str((f.get("destination") or {}).get("airport") or "")[:4],
                          "departs": str(f.get("departs_at") or "")[:32],
                          "arrives": str(f.get("arrives_at") or "")[:32]}
                         for b in (offer.get("bounds") or []) for f in (b.get("flights") or [])][:24]}


def save_search(table, customer_id, query, response, *, channel="website"):
    if channel not in {"website", "whatsapp"}:
        raise ValueError("invalid channel")
    reference = response["tflId"]
    if not valid_uuid(reference) or not valid_uuid(customer_id):
        raise ValueError("invalid identity")
    normalized = {key: values[0] for key, values in parse_qs(query).items() if key in ITINERARY_FIELDS}
    offers = response.get("results") or []
    # Keep index correspondence, no provider/deep link URLs, raw prompts, tokens or contact data.
    # Bound total size far below DynamoDB's item limit. Store only selection evidence.
    # Segment list for long multi-city combinations is capped, never advertised as complete.
    summaries = [_offer(offer) for offer in offers]
    created, sort = _time(reference)
    row = {"referenceId": reference, "customerId": customer_id, "kind": "search", "product": "flight", "channel": channel,
           "createdAt": created, "createdKey": sort, "status": "results" if offers else "no_results",
           "itinerary": normalized, "offerCount": len(offers), "offerSummaries": summaries,
           "expiresAt": int(dt.datetime.now(dt.timezone.utc).timestamp()) + SEARCH_RETENTION_DAYS * 86400}
    # Protect item-size budget; keep the per-offer identity and fare but drop segment details if large.
    if len(json.dumps(row)) > 250000:
        row["offerSummaries"] = [{k: v for k, v in x.items() if k != "segments"} for x in summaries]
    try:
        table.put_item(Item=row, ConditionExpression="attribute_not_exists(referenceId)")
    except ClientError as error:
        if channel != "whatsapp" or error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        prior = table.get_item(Key={"referenceId": reference}, ConsistentRead=True).get("Item") or {}
        if (prior.get("customerId") != customer_id or prior.get("channel") != channel
                or prior.get("kind") != "search" or prior.get("itinerary") != normalized):
            raise PermissionError("search unavailable")
    return reference


def request_booking(table, customer_id, search_id, offer_index, preference):
    if not valid_uuid(search_id) or not valid_uuid(customer_id) or type(offer_index) is not int or preference not in PREFERENCES:
        raise ValueError("invalid booking request")
    parent = table.get_item(Key={"referenceId": search_id}, ConsistentRead=True).get("Item") or {}
    if parent.get("customerId") != customer_id or parent.get("kind") != "search" or int(parent.get("expiresAt") or 0) <= int(dt.datetime.now(dt.timezone.utc).timestamp()):
        raise PermissionError("search unavailable")
    offers = parent.get("offerSummaries") or []
    if not 0 <= offer_index < len(offers):
        raise ValueError("offer unavailable")
    # Same search, same selection and same preference is one customer request, even on retry.
    reference = derived_reference(search_id, "booking", offer_index, preference)
    created, sort = _time(reference)
    row = {"referenceId": reference, "flightSearchId": search_id, "customerId": customer_id,
           "kind": "booking_request", "product": "flight", "channel": "website", "createdAt": created, "createdKey": sort,
           "status": "requested", "itinerary": parent["itinerary"], "selection": offers[offer_index],
           "preference": preference}
    try:
        table.put_item(Item=row, ConditionExpression="attribute_not_exists(referenceId)")
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        prior = table.get_item(Key={"referenceId": reference}, ConsistentRead=True).get("Item") or {}
        if prior.get("customerId") != customer_id or prior.get("flightSearchId") != search_id or prior.get("kind") != "booking_request":
            raise PermissionError("request unavailable")
        row = prior
    return public_row(row)


def _activity_criteria(criteria):
    """Only the validated search shape: never a prompt, title text, token or contact detail."""
    if not isinstance(criteria, dict) or set(criteria) - set(ACTIVITY_CRITERIA) or criteria.get("mode") not in ACTIVITY_CRITERIA["mode"]:
        raise ValueError("invalid criteria")
    clean = {}
    for key, value in criteria.items():
        allowed = ACTIVITY_CRITERIA[key]
        if key == "seedProductId":
            if type(value) is not int or not 0 < value < 10 ** 12:
                raise ValueError("invalid criteria")
        elif not isinstance(value, str) or len(value) > 80 or (allowed and value not in allowed) \
                or any(ord(ch) < 32 for ch in value):
            raise ValueError("invalid criteria")
        clean[key] = value
    return clean
def _activity_summary(activity):
    """Identity and a display price string only; no description, links or images."""
    product_id = activity.get("productId")
    if type(product_id) is not int or product_id <= 0:
        return None
    price = activity.get("minPrice")
    shown = ""
    if isinstance(price, (int, float)) and not isinstance(price, bool):
        shown = (str(activity.get("priceCurrency") or "")[:3] + " " + format(price, "g")).strip()
    return {"productId": product_id, "title": str(activity.get("title") or "")[:120], "displayPrice": shown[:32]}
def save_activity_search(table, customer_id, search_id, criteria, activities):
    if not valid_uuid(search_id) or not valid_uuid(customer_id):
        raise ValueError("invalid identity")
    clean = _activity_criteria(criteria)
    summaries = [x for x in (_activity_summary(a) for a in activities or [] if isinstance(a, dict)) if x][:MAX_ACTIVITY_SUMMARIES]
    created, sort = _time(search_id)
    row = {"referenceId": search_id, "customerId": customer_id, "kind": "activity_search", "product": "activities",
           "channel": "website", "createdAt": created, "createdKey": sort,
           "status": "results" if summaries else "no_results", "criteria": clean,
           "offerCount": len(summaries), "offerSummaries": summaries,
           "expiresAt": int(dt.datetime.now(dt.timezone.utc).timestamp()) + SEARCH_RETENTION_DAYS * 86400}
    table.put_item(Item=row, ConditionExpression="attribute_not_exists(referenceId)")
    return search_id
def save_assistant_answer(table, customer_id, answer_id, topic, titles):
    """Ledger row for one free-text assistant answer: the travel topic, a result count and up to
    three bounded titles. Never the typed prompt, provider links, tokens or contact data."""
    if not valid_uuid(answer_id) or not valid_uuid(customer_id):
        raise ValueError("invalid identity")
    clean = _activity_criteria({"mode": "assistant", "topic": topic})
    if (not isinstance(titles, list) or len(titles) > MAX_ASSISTANT_RESULTS
            or any(not isinstance(t, str) or any(ord(ch) < 32 for ch in t) for t in titles)):
        raise ValueError("invalid answer")
    summaries = [{"title": t.strip()[:120]} for t in titles if t.strip()]
    created, sort = _time(answer_id)
    row = {"referenceId": answer_id, "customerId": customer_id, "kind": "activity_search", "product": "activities",
           "channel": "website", "createdAt": created, "createdKey": sort,
           "status": "results" if summaries else "no_results", "criteria": clean,
           "offerCount": len(summaries), "offerSummaries": summaries,
           "expiresAt": int(dt.datetime.now(dt.timezone.utc).timestamp()) + SEARCH_RETENTION_DAYS * 86400}
    table.put_item(Item=row, ConditionExpression="attribute_not_exists(referenceId)")
    return answer_id
def request_activity(table, customer_id, search_id, product_id, preference):
    if (not valid_uuid(search_id) or not valid_uuid(customer_id) or type(product_id) is not int
            or preference not in ACTIVITY_PREFERENCES):
        raise ValueError("invalid activity request")
    parent = table.get_item(Key={"referenceId": search_id}, ConsistentRead=True).get("Item") or {}
    if (parent.get("customerId") != customer_id or parent.get("kind") != "activity_search"
            or int(parent.get("expiresAt") or 0) <= int(dt.datetime.now(dt.timezone.utc).timestamp())):
        raise PermissionError("search unavailable")
    chosen = next((x for x in parent.get("offerSummaries") or [] if x.get("productId") == product_id), None)
    if chosen is None:
        raise ValueError("activity unavailable")
    reference = derived_reference(search_id, "activity", product_id, preference)
    created, sort = _time(reference)
    row = {"referenceId": reference, "activitySearchId": search_id, "customerId": customer_id,
           "kind": "activity_request", "product": "activities", "channel": "website", "createdAt": created,
           "createdKey": sort, "status": "requested", "criteria": parent["criteria"],
           "selection": chosen, "preference": preference}
    try:
        table.put_item(Item=row, ConditionExpression="attribute_not_exists(referenceId)")
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
        prior = table.get_item(Key={"referenceId": reference}, ConsistentRead=True).get("Item") or {}
        if prior.get("customerId") != customer_id or prior.get("activitySearchId") != search_id or prior.get("kind") != "activity_request":
            raise PermissionError("request unavailable")
        row = prior
    return public_row(row)
STATUS_TRANSITIONS = {"requested": {"in_progress"}, "in_progress": {"booked", "cancelled"}}
STATUS_KINDS = {"booking_request", "activity_request"}
STAFF_ROLES = {"Admin", "Operator"}
MAX_NOTE = 500
MAX_HISTORY = 10
BOOKING_REFERENCE = re.compile(r"[A-Za-z0-9][A-Za-z0-9 /-]{2,31}")
class RecordNotFound(Exception):
    """No booking or activity request has this reference."""
class StatusConflict(Exception):
    """The request is no longer in the state the caller saw, or the move is not allowed."""
def _clean_note(note):
    if note is None or note == "":
        return None
    if not isinstance(note, str) or any(ord(ch) < 32 and ch not in "\n\t" for ch in note):
        raise ValueError("invalid note")
    note = note.strip()
    if len(note) > MAX_NOTE:
        raise ValueError("note too long")
    return note or None
def update_status(table, reference_id, new_status, *, actor_role, note=None, booking_reference=None):
    """Staff move of one request along STATUS_TRANSITIONS. The write is conditional on the status
    just read, so two staff members never overwrite each other, and the history keeps only the
    latest MAX_HISTORY entries. The note belongs to this move; the provider reference persists."""
    if not valid_uuid(reference_id) or new_status not in {"in_progress", "booked", "cancelled"} or actor_role not in STAFF_ROLES:
        raise ValueError("invalid status change")
    note = _clean_note(note)
    if booking_reference is not None:
        if not isinstance(booking_reference, str) or not BOOKING_REFERENCE.fullmatch(booking_reference.strip()) or new_status == "cancelled":
            raise ValueError("invalid booking reference")
        booking_reference = booking_reference.strip()
    row = table.get_item(Key={"referenceId": reference_id}, ConsistentRead=True).get("Item") or {}
    if row.get("kind") not in STATUS_KINDS:
        raise RecordNotFound(reference_id)
    current = row.get("status")
    if new_status not in STATUS_TRANSITIONS.get(current, set()):
        raise StatusConflict("transition not allowed")
    at = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    entry = {"status": new_status, "at": at, "actor": actor_role}
    if note:
        entry["note"] = note
    history = (list(row.get("history") or []) + [entry])[-MAX_HISTORY:]
    sets = ["#s = :new", "statusUpdatedAt = :at", "history = :history"]
    values = {":new": new_status, ":cur": current, ":at": at, ":history": history}
    removes = []
    if note:
        sets.append("staffNote = :note"); values[":note"] = note
    else:
        removes.append("staffNote")
    if booking_reference:
        sets.append("bookingReference = :ref"); values[":ref"] = booking_reference
    expression = "SET " + ", ".join(sets) + (" REMOVE " + ", ".join(removes) if removes else "")
    try:
        reply = table.update_item(Key={"referenceId": reference_id}, UpdateExpression=expression,
                                  ConditionExpression="#s = :cur AND attribute_exists(referenceId)",
                                  ExpressionAttributeNames={"#s": "status"}, ExpressionAttributeValues=values,
                                  ReturnValues="ALL_NEW")
    except ClientError as error:
        if error.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            raise StatusConflict("status changed") from None
        raise
    return public_row(reply.get("Attributes") or {**row, "status": new_status})
def _plain(value):
    """DynamoDB hands back Decimal; the JSON replies need plain ints."""
    if isinstance(value, dict):
        return {k: _plain(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_plain(v) for v in value]
    if hasattr(value, "as_tuple"):
        return int(value) if value == int(value) else float(value)
    return value
def public_row(row):
    result = {key: row[key] for key in ("referenceId", "flightSearchId", "activitySearchId", "customerId", "kind", "channel",
            "createdAt", "status", "itinerary", "criteria", "selection", "preference", "offerCount",
            "staffNote", "bookingReference", "statusUpdatedAt", "history") if key in row}
    for key in ("criteria", "selection", "history"):
        if key in result:
            result[key] = _plain(result[key])
    result["product"] = row.get("product") or PRODUCT_OF_KIND.get(row.get("kind"), "flight")
    if "offerCount" in result:
        result["offerCount"] = int(result["offerCount"])
    return result


def _product_of(row):
    return row.get("product") or PRODUCT_OF_KIND.get(row.get("kind"), "flight")
def list_records(table, *, customer_id=None, kind=None, before=None, product=None):
    """One page of at most PAGE_LIMIT rows, newest first.
    `kind` and `product` are applied after the query, so a page can lose rows. The loop keeps
    reading (up to MAX_FILTER_PAGES queries) until the page is full or the index is exhausted.
    nextCursor is the createdKey of the last row returned (or, when the page bound is hit, of the
    last row examined), so the next request resumes exactly after it and no row is skipped."""
    if customer_id is not None and not valid_uuid(customer_id):
        raise ValueError("invalid owner")
    if kind is not None and (not isinstance(kind, str) or kind not in KINDS):
        raise ValueError("invalid type")
    if product is not None and (not isinstance(product, str) or product not in PRODUCTS):
        raise ValueError("invalid product")
    if customer_id is None and kind is None:
        raise ValueError("owner or type required")
    attribute, value, index = ("customerId", customer_id, "customer-created-index") if customer_id else ("kind", kind, "kind-created-index")
    if before and (not isinstance(before, str) or "#" not in before
                   or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}\+00:00", before.split("#", 1)[0])
                   or not valid_uuid(before.split("#", 1)[1])):
        raise ValueError("invalid cursor")
    filtered = bool(kind or product)
    rows, cursor = [], before
    for _ in range(MAX_FILTER_PAGES if filtered else 1):
        condition = "#partition = :partition"
        values = {":partition": value}
        if cursor:
            condition += " AND createdKey < :before"
            values[":before"] = cursor
        reply = table.query(IndexName=index, KeyConditionExpression=condition, ExpressionAttributeNames={"#partition": attribute},
                            ExpressionAttributeValues=values, Limit=PAGE_LIMIT, ScanIndexForward=False)
        items = reply.get("Items") or []
        more = bool(reply.get("LastEvaluatedKey"))
        for position, row in enumerate(items):
            if (kind and row.get("kind") != kind) or (product and _product_of(row) != product):
                continue
            rows.append(row)
            if len(rows) == PAGE_LIMIT:
                # Rows after this one in the same page are not yet returned.
                more = more or position < len(items) - 1
                return {"records": [public_row(r) for r in rows], "nextCursor": row["createdKey"] if more else None}
        if not more:
            return {"records": [public_row(r) for r in rows], "nextCursor": None}
        cursor = (reply.get("LastEvaluatedKey") or {}).get("createdKey") or items[-1]["createdKey"]
    return {"records": [public_row(r) for r in rows], "nextCursor": cursor}
