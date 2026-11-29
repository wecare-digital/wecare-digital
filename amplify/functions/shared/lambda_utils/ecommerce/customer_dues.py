"""Customer dues: project and revalidate only invoices bound to a verified owner.

No phone-only joins, scans, new invoice creation, or new payment rail. The existing
invoice engine owns collection reservation and provider readiness.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from lambda_utils import contact_key, payment_status
from lambda_utils.ecommerce import wa_payment_request
from lambda_utils.identity import customer as customer_identity, customer_uuid


INDEX = "contactId-index"
MAX_PAGES = 10
MAX_AMOUNT_PAISE = 9_007_199_254_740_991


class DuesUnavailable(ValueError):
    pass


@dataclass(frozen=True)
class Owner:
    customer_id: str
    contact_id: str
    customer_uuid: str
    phone: str


def _same_full_phone(value: Any, expected: str) -> bool:
    """Accept only the same complete country-qualified digits, never a suffix."""
    if not isinstance(value, str):
        return False
    compact = value.strip().replace(" ", "").replace("-", "")
    if compact.startswith("00"):
        compact = "+" + compact[2:]
    if compact.startswith("+"):
        compact = compact[1:]
    return bool(compact and compact.isascii() and compact.isdecimal()
                and "+" + compact == expected)


def owner_from_contact(contact, identity):
    if (not contact or not identity.customer_id
            or contact.get("checkoutCustomerId") != identity.customer_id
            or contact.get("deletedAt") is not None):
        raise DuesUnavailable("owner unavailable")
    contact_key.assert_consistent(contact)
    cid = contact_key.resolve(contact)
    public_id = customer_uuid.from_contact(contact)
    try:
        phone = customer_identity.normalize_phone_preserving_country(identity.phone)
    except customer_identity.InvalidPhoneNumber as exc:
        raise DuesUnavailable("owner unavailable") from exc
    if not cid or not public_id or not _same_full_phone(contact.get("phone"), phone):
        raise DuesUnavailable("owner unavailable")
    return Owner(identity.customer_id, cid, public_id, phone)


def contact_matches(contact, owner):
    return bool(contact and contact.get("deletedAt") is None
                and contact.get("id") == owner.contact_id
                and contact.get("contactId", owner.contact_id) == owner.contact_id
                and contact.get("checkoutCustomerId") == owner.customer_id
                and customer_uuid.from_contact(contact) == owner.customer_uuid
                and _same_full_phone(contact.get("phone"), owner.phone))


def invoice_summary(invoice, owner):
    """Return the minimal payable projection or None; ambiguity is not a debt."""
    if (not isinstance(invoice, dict)
            or invoice.get("contactId") != owner.contact_id
            or customer_uuid.from_contact(invoice) != owner.customer_uuid
            or not _same_full_phone(invoice.get("customerPhone"), owner.phone)
            or invoice.get("status") not in ("created", "pending_payment", "sent")
            or payment_status.canonical(invoice.get("paymentStatus")) not in
                (payment_status.CREATED, payment_status.PENDING)
            or invoice.get("paymentId") or invoice.get("paidAt")
            or invoice.get("currency") != "INR"
            or not invoice.get("referenceId")):
        return None
    invoice_id, number = invoice.get("invoiceId"), invoice.get("invoiceNumber")
    if (not isinstance(invoice_id, str) or not 1 <= len(invoice_id) <= 128
            or not isinstance(number, str) or not 1 <= len(number) <= 128):
        return None
    try:
        amount = wa_payment_request.exact_paise(invoice.get("total"))
    except (wa_payment_request.PaymentRequestRefused, ArithmeticError, ValueError):
        return None
    if not 0 < amount <= MAX_AMOUNT_PAISE:
        return None
    return {"invoiceId": invoice_id, "invoiceNumber": number,
            "amountPaise": amount, "currency": "INR"}


def list_dues(table, owner):
    """Bounded owner-index query, followed by consistent current invoice reads."""
    kwargs = {"IndexName": INDEX,
              "KeyConditionExpression": "contactId = :owner",
              "ExpressionAttributeValues": {":owner": owner.contact_id},
              "Limit": 50}
    result = {}
    for _ in range(MAX_PAGES):
        page = table.query(**kwargs)
        for item in page.get("Items") or []:
            invoice_id = item.get("invoiceId")
            if not isinstance(invoice_id, str) or invoice_id in result:
                continue
            # The GSI can be stale. Never show an amount from the index alone.
            invoice = table.get_item(Key={"invoiceId": invoice_id},
                                     ConsistentRead=True).get("Item") or {}
            summary = invoice_summary(invoice, owner)
            if summary:
                result[invoice_id] = summary
        cursor = page.get("LastEvaluatedKey")
        if not cursor:
            return sorted(result.values(), key=lambda row: row["invoiceNumber"])
        kwargs["ExclusiveStartKey"] = cursor
    raise DuesUnavailable("too many invoices to verify")


def valid_payment_selection(body):
    return (set(body) == {"action", "invoiceId", "expectedAmountPaise"}
            and isinstance(body["invoiceId"], str)
            and 1 <= len(body["invoiceId"]) <= 128
            and type(body["expectedAmountPaise"]) is int
            and 0 < body["expectedAmountPaise"] <= MAX_AMOUNT_PAISE)
