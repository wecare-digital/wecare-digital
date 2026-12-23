"""Contact-level RCS reachability marker, written by rcs-dlr and read by the alert sender.

Why this exists
---------------
Sinch reports ``RCS_DISABLED`` ("Number is RCS disabled or Bot is not launched with the
number's provider") for most Indian numbers, because the agent is not launched with their
operators. Every automatic RCS alert to such a number fails and is paid for. This module
stores one fact on the ContactsTable row so the alert sender can skip the RCS leg for a
while:

    rcsUnreachableAt      epoch seconds of the latest unreachable verdict
    rcsUnreachableReason  Sinch's reason text (<= 200 chars)

The marker expires by age, not by a TTL job: a reader treats it as absent once it is
``MARKER_TTL_SECONDS`` (14 days) old, so one RCS attempt is made again after that and the
marker is refreshed only if that attempt fails too. A DELIVERED or READ report removes it.

What this is not
----------------
It is not consent, opt-out or a cooldown. It only avoids sending a message that has just
been shown unable to arrive. SMS is never affected.

Safety rules
------------
* The QA recipient is never marked and never reported unreachable.
* Every function here fails open: any DynamoDB error is logged and reads as "send RCS".
"""
from __future__ import annotations

import json
import os
import time
from typing import Any, Dict, List, Optional

from lambda_utils.logging import get_logger

logger = get_logger(__name__)

MARKER_TTL_SECONDS = 14 * 24 * 3600
ATTR_AT = "rcsUnreachableAt"
ATTR_REASON = "rcsUnreachableReason"
#: Last ten digits of the QA recipient (+918100640044). Compared on digits so every
#: spelling (+91, 91, 10-digit) matches.
QA_NUMBER_TAILS = frozenset({"8100640044"})

CONTACTS_TABLE = os.environ.get("CONTACTS_TABLE", "stack-wecare-digital-ContactsTable")


def _digits(phone: Any) -> str:
    return "".join(c for c in str(phone or "") if c.isdigit())


def mask(phone: Any) -> str:
    d = _digits(phone)
    return f"+{d[:2]}******{d[-4:]}" if len(d) >= 8 else "***"


def is_qa_number(phone: Any) -> bool:
    d = _digits(phone)
    return len(d) >= 10 and d[-10:] in QA_NUMBER_TAILS


def phone_variants(phone: Any) -> List[str]:
    """Spellings the phone-index may hold (same set rcs-dlr uses for its lookup)."""
    clean = _digits(phone)
    if not clean:
        return []
    variants = [clean]
    if clean.startswith("91") and len(clean) == 12:
        variants += [clean[2:], f"+{clean}"]
    elif len(clean) == 10:
        variants += [f"91{clean}", f"+91{clean}"]
    return variants


def _table(table: Any = None) -> Any:
    if table is not None:
        return table
    import boto3
    return boto3.resource(
        "dynamodb", region_name=os.environ.get("AWS_REGION", "us-east-1")).Table(CONTACTS_TABLE)


def find_contacts(phone: Any, table: Any = None) -> List[Dict[str, Any]]:
    """Contact rows for this phone via phone-index (first row per spelling, de-duplicated).

    Raises on a DynamoDB error; callers decide what failing means.
    """
    from boto3.dynamodb.conditions import Key
    from lambda_utils import contact_key
    tbl = _table(table)
    found: Dict[str, Dict[str, Any]] = {}
    for variant in phone_variants(phone):
        resp = tbl.query(IndexName="phone-index",
                         KeyConditionExpression=Key("phone").eq(variant), Limit=1)
        for item in resp.get("Items", []):
            key = contact_key.resolve(item)
            if key:
                found[key] = item
    return list(found.values())


def _age_seconds(item: Dict[str, Any], now: int) -> Optional[int]:
    raw = item.get(ATTR_AT)
    if raw is None:
        return None
    try:
        return int(now) - int(raw)
    except (TypeError, ValueError):
        return None


def active_marker(item: Dict[str, Any], now: int) -> Optional[Dict[str, Any]]:
    """The marker if it exists and is younger than the TTL, else None."""
    age = _age_seconds(item, now)
    if age is None or age < 0 or age >= MARKER_TTL_SECONDS:
        return None
    return {"at": int(item[ATTR_AT]), "ageSeconds": age,
            "reason": str(item.get(ATTR_REASON) or "")[:200]}


def check_skip(phone: Any, *, table: Any = None, now: Optional[int] = None) -> Optional[Dict[str, Any]]:
    """Marker details when the RCS leg should be skipped, else None. Never raises.

    None covers: QA number, no contact, no marker, expired marker, and any lookup error.
    """
    stamp = int(time.time() if now is None else now)
    try:
        if not phone or is_qa_number(phone):
            return None
        for item in find_contacts(phone, table):
            marker = active_marker(item, stamp)
            if marker:
                return marker
    except Exception as exc:  # noqa: BLE001 - fail open: send RCS as before
        logger.warning(json.dumps({"event": "rcs_reachability_lookup_failed",
                                   "phone": mask(phone), "error": type(exc).__name__}))
    return None


def mark_unreachable(phone: Any, reason: str, *, table: Any = None, now: Optional[int] = None,
                     request_id: str = "") -> int:
    """Set the marker on every contact row for this phone. Returns rows updated. Never raises."""
    stamp = int(time.time() if now is None else now)
    updated = 0
    try:
        if not phone or is_qa_number(phone):
            return 0
        tbl = _table(table)
        from lambda_utils import contact_key
        for item in find_contacts(phone, tbl):
            key = contact_key.resolve(item)
            try:
                tbl.update_item(
                    Key={"id": key},
                    UpdateExpression=f"SET {ATTR_AT} = :at, {ATTR_REASON} = :r",
                    ConditionExpression="attribute_exists(id)",
                    ExpressionAttributeValues={":at": stamp, ":r": str(reason or "")[:200]})
                updated += 1
            except Exception as exc:  # noqa: BLE001
                if "ConditionalCheckFailed" not in str(exc):
                    raise
        logger.info(json.dumps({"event": "rcs_contact_marked_unreachable", "phone": mask(phone),
                                "rows": updated, "reason": str(reason or "")[:200],
                                "requestId": request_id}))
    except Exception as exc:  # noqa: BLE001
        logger.warning(json.dumps({"event": "rcs_contact_mark_failed", "phone": mask(phone),
                                   "error": type(exc).__name__, "requestId": request_id}))
    return updated


def clear_marker(phone: Any, *, table: Any = None, request_id: str = "") -> int:
    """Remove the marker from contact rows that carry one. Returns rows cleared. Never raises."""
    cleared = 0
    try:
        if not phone:
            return 0
        tbl = _table(table)
        from lambda_utils import contact_key
        for item in find_contacts(phone, tbl):
            if ATTR_AT not in item and ATTR_REASON not in item:
                continue
            try:
                tbl.update_item(
                    Key={"id": contact_key.resolve(item)},
                    UpdateExpression=f"REMOVE {ATTR_AT}, {ATTR_REASON}",
                    ConditionExpression="attribute_exists(id)")
                cleared += 1
            except Exception as exc:  # noqa: BLE001
                if "ConditionalCheckFailed" not in str(exc):
                    raise
        if cleared:
            logger.info(json.dumps({"event": "rcs_contact_unreachable_cleared",
                                    "phone": mask(phone), "rows": cleared,
                                    "requestId": request_id}))
    except Exception as exc:  # noqa: BLE001
        logger.warning(json.dumps({"event": "rcs_contact_clear_failed", "phone": mask(phone),
                                   "error": type(exc).__name__, "requestId": request_id}))
    return cleared
