"""Read-only projection of paid Submit Request activities on an owned order.

The original order is the authorization boundary; never accept an activity from
the browser. Finalization writes the activity and attempt-membership list in
one conditional update. Keep the two checks together.
"""
from __future__ import annotations

import re
from decimal import Decimal

SKU = "RSR7M2P9"
REFERENCE = re.compile(r"WD-PAY-[A-Z0-9]{6,28}")
REQUEST = re.compile(r"WD-(?:SR|AMD|PU)-[A-F0-9]{8}(?:-[A-F0-9]{24})?")
_CONTRACTS = {"SUBMIT_REQUEST": ("submit_request", SKU, "WD-SR-"),
              "REQUEST_AMENDMENT": ("amend_request", "RAM5Q8K4", "WD-AMD-"),
              "DROP_DOCS": ("drop_docs", "RDD9P3M7", ""),
              "REQUEST_PICKUP": ("request_pickup", "SHP7Q4N9", "WD-PU-")}


def _integer(value):
    if type(value) is int:
        return value
    if isinstance(value, Decimal) and value.is_finite() and value == value.to_integral_value():
        return int(value)
    return None


def payments(order):
    activities = order.get("serviceActivities")
    members = order.get("serviceActivityPaymentIds")
    if not isinstance(activities, list) or not isinstance(members, list):
        return []
    members = {a for a in members if isinstance(a, str) and a}
    result = {}
    attempt_refs = {}
    for row in reversed(activities):
        if not isinstance(row, dict):
            continue
        ref = row.get("referenceId")
        aid = row.get("paymentAttemptId")
        service = row.get("serviceCode")
        contract = _CONTRACTS.get(service) if isinstance(service, str) else None
        if (row.get("activityType") != "REQUEST_SERVICE"
                or contract is None or row.get("flowCapability") != contract[0]
                or (service == "DROP_DOCS" and row.get("websiteForm") != "F003-website-v1")
                or (service == "REQUEST_PICKUP" and row.get("websiteForm") != "PICKUP-website-v1")
                or row.get("sku") != contract[1] or not isinstance(ref, str)
                or not REFERENCE.fullmatch(ref) or ref == order.get("referenceId")
                or not isinstance(aid, str) or aid not in members
                or not isinstance(row.get("providerPaymentId"), str)
                or not row.get("providerPaymentId") or row.get("currency") != "INR"):
            continue
        amount = _integer(row.get("amountPaise"))
        stamp = _integer(row.get("paidAt"))
        if amount is None or not 0 < amount <= 9007199254740991 or stamp is None or not 0 < stamp <= 253402300799:
            continue
        reference = row.get("flowSubmissionId")
        entry = {"referenceId": ref, "sku": contract[1], "amountPaise": amount,
                 "currency": "INR", "paidAt": stamp,
                 "requestReference": reference if contract[2] and isinstance(reference, str) and reference.startswith(contract[2]) and REQUEST.fullmatch(reference) else "",
                 "saved": row.get("flowStatus") == "COMPLETED"}
        if service == "SUBMIT_REQUEST" and entry["saved"] and row.get("applicationVersion") == "application-v1":
            entry["application"] = True
        # Duplicate references OR attempts with contradictory references are
        # integrity problems, not multiple invoices. Suppress every affected row.
        attempt_refs.setdefault(aid, set()).add(ref)
        if ref in result:
            result[ref] = None
        else:
            result[ref] = entry
    conflicts = {ref for refs in attempt_refs.values() if len(refs) > 1 for ref in refs}
    return [entry for ref, entry in result.items() if entry is not None and ref not in conflicts]
