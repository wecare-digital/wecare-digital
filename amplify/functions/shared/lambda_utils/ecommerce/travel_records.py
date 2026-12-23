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
# Rows written before `product` existed are flights.
PRODUCT_OF_KIND = {"search": "flight", "booking_request": "flight",
                   "activity_search": "activities", "activity_request": "activities"}
ACTIVITY_PREFERENCES = {"Arrange this activity for me", "Suggest similar activities"}
ACTIVITY_CRITERIA = {"mode": {"top", "recommend", "similar"}, "place": None, "currency": None,
                     "interest": None, "travelerType": {"solo", "family", "couple", "group"},
                     "seedProductId": None}
MAX_ACTIVITY_SUMMARIES = 20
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
            "createdAt", "status", "itinerary", "criteria", "selection", "preference", "offerCount") if key in row}
    for key in ("criteria", "selection"):
        if key in result:
            result[key] = _plain(result[key])
    result["product"] = row.get("product") or PRODUCT_OF_KIND.get(row.get("kind"), "flight")
    if "offerCount" in result:
        result["offerCount"] = int(result["offerCount"])
    return result


def list_records(table, *, customer_id=None, kind=None, before=None):
    if customer_id is not None and not valid_uuid(customer_id):
        raise ValueError("invalid owner")
    if kind is not None and kind not in KINDS:
        raise ValueError("invalid type")
    if customer_id is None and kind is None:
        raise ValueError("owner or type required")
    attribute, value, index = ("customerId", customer_id, "customer-created-index") if customer_id else ("kind", kind, "kind-created-index")
    expr = {"#partition": attribute}
    values = {":partition": value}
    condition = "#partition = :partition"
    if before:
        if (not isinstance(before, str) or "#" not in before
                or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{6}\+00:00", before.split("#", 1)[0])
                or not valid_uuid(before.split("#", 1)[1])):
            raise ValueError("invalid cursor")
        condition += " AND createdKey < :before"
        values[":before"] = before
    reply = table.query(IndexName=index, KeyConditionExpression=condition, ExpressionAttributeNames=expr,
                        ExpressionAttributeValues=values, Limit=50, ScanIndexForward=False)
    items = reply.get("Items") or []
    last = reply.get("LastEvaluatedKey") or {}
    return {"records": [public_row(row) for row in items if not kind or row.get("kind") == kind],
            "nextCursor": last.get("createdKey")}
