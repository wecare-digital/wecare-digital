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
KINDS = {"search", "booking_request"}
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
    row = {"referenceId": reference, "customerId": customer_id, "kind": "search", "channel": channel,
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
           "kind": "booking_request", "channel": "website", "createdAt": created, "createdKey": sort,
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


def public_row(row):
    result = {key: row[key] for key in ("referenceId", "flightSearchId", "customerId", "kind", "channel",
            "createdAt", "status", "itinerary", "selection", "preference", "offerCount") if key in row}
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
