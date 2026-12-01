"""Customer dues: project and revalidate only invoices bound to a verified owner.

No phone-only joins, scans, new invoice creation, or payment initiation. The
existing invoice and contact records are the authority.
"""
from __future__ import annotations

from dataclasses import dataclass
import re
from typing import Any

from lambda_utils import contact_key, payment_status
from lambda_utils.ecommerce import order_keys, order_record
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
            or contact.get("deletedAt") is not None or contact.get("isDeleted")):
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


def invoice_summary(invoice, owner):
    """Return the minimal outstanding-invoice projection, never payment authority."""
    if (not isinstance(invoice, dict)
            or invoice.get("contactId") != owner.contact_id
            or customer_uuid.from_contact(invoice) != owner.customer_uuid
            or not _same_full_phone(invoice.get("customerPhone"), owner.phone)
            or invoice.get("status") not in ("created", "pending_payment", "sent")
            or payment_status.canonical(invoice.get("paymentStatus")) not in
                (payment_status.CREATED, payment_status.PENDING, payment_status.AUTHORIZED, payment_status.FAILED)
            or invoice.get("paymentId") or invoice.get("providerPaymentId") or invoice.get("paidAt")
            or invoice.get("currency") != "INR"
            or not invoice.get("referenceId")):
        return None
    invoice_id, number = invoice.get("invoiceId"), invoice.get("invoiceNumber")
    if (not isinstance(invoice_id, str) or not 1 <= len(invoice_id) <= 128
            or not isinstance(number, str) or not 1 <= len(number) <= 128):
        return None
    amount = order_record.paise_from_rupees(invoice.get("total"))
    if amount is None or not 0 < amount <= MAX_AMOUNT_PAISE:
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



def review_due(table, owner, invoice_id, *, keys_table=None):
    """Read an issued invoice by its exact key; never create a collection or reprice it."""
    if not isinstance(invoice_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", invoice_id):
        raise DuesUnavailable("invalid invoice")
    invoice = table.get_item(Key={"invoiceId": invoice_id}, ConsistentRead=True).get("Item")
    summary = invoice_summary(invoice, owner)
    if summary is None or summary["invoiceId"] != invoice_id:
        raise DuesUnavailable("invoice unavailable")
    # Historical invoices can carry separate legacy charges not represented by
    # the subtotal. Show a breakdown only when every stored component exists
    # and reconciles to the original total, exactly in paise. Never invent fees.
    fields = ("subtotal", "discount", "shipping", "handling", "tax", "convenienceFee")
    amounts = {field: order_record.paise_from_rupees(invoice.get(field)) for field in fields}
    breakdown = None
    if all(value is not None and 0 <= value <= MAX_AMOUNT_PAISE for value in amounts.values()):
        if amounts["discount"] <= amounts["subtotal"] and (
            amounts["subtotal"] - amounts["discount"] + amounts["shipping"]
            + amounts["handling"] + amounts["tax"] + amounts["convenienceFee"]
        ) == summary["amountPaise"]:
            breakdown = amounts
    result = {**summary, "breakdownPaise": breakdown, "paymentAvailable": False}
    if keys_table is not None:
        # Owned invoice only. Never disclose a collection reference, attempt,
        # provider ID or other person's data to the browser. Read failure is
        # not proof there is no prior collection; propagate it to the handler.
        claim = order_keys.resolve_invoice_collection(keys_table, invoice_id)
        reference = order_keys.resolve_payment_reference(keys_table, invoice["referenceId"])
        review_required = (claim is not None or reference is not None
                           or "websiteDueCollectionAttemptId" in invoice
                           or invoice.get("collectionSeq", 0) != 0
                           or invoice.get("status") != "created"
                           or payment_status.canonical(invoice.get("paymentStatus"))
                           not in (payment_status.CREATED, payment_status.PENDING))
        result["collectionState"] = "REVIEW_REQUIRED" if review_required else "DISABLED"
        # The original invoice review stays read-only. Do not expose an
        # initiation option unless the release gate and exact eligibility
        # both allow it. Existing/ambiguous collections use dedicated recovery.
        from lambda_utils.ecommerce import website_due_collection as due_plan
        if due_plan.INITIATION_ENABLED is True and not review_required:
            try:
                due_plan.eligible(invoice, owner, reviewed_paise=summary["amountPaise"],
                                  reviewed_sequence=0)
                result.update(paymentAvailable=True, collectionState="READY",
                              collectionSequence=0)
            except due_plan.CollectionRefused:
                result["collectionState"] = "REVIEW_REQUIRED"
    return result
