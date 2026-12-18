"""Fresh start: delete customer, conversation and order data, keeping every PAID customer.

One planner shared by the operator script (`scripts/fresh_start_keep_paid.py`) and the
`fresh-start` mode of `operations/system-cleanup`, so the workspace button and the script
can never disagree about what is protected.

What is protected (never deleted)
---------------------------------
1. Paid records: OrderTable rows whose payment is paid/captured, paid InvoicesTable rows,
   captured PaymentsTable rows, paid/verified PaymentAttemptsTable rows, and any CAPTUREQUARANTINE row (captured money that has no
   order yet).
2. Everything linked to them: the identifiers on those rows (payment reference, invoice id
   and number, order ids, gateway order and payment ids, payment attempt ids, Vault file
   ids, customer ids, phone) are collected, and every row in the commerce tables that
   carries one of them is protected too, repeated until nothing new is found.
3. The paid customers themselves: a contact carrying one of those identifiers, plus that
   contact's own ids, so their conversation, identity claims and media stay.
4. Rows that are never customer data: Razorpay settlement rows, and the invoice/order NUMBER
   reservations in CommerceKeys (the invoice allocator relies on them; see
   invoice-engine `_get_next_invoice_number`).
5. S3 objects whose key carries a protected identifier, or that a protected row references.

Payment, order and invoice rows are never deleted: a plan that holds one is refused.
All financial evidence tables remain protected regardless of current joins. Configuration
(products, templates, flows, system config, the invoice counter, SEO data, rate limits,
webhook de-duplication, audit logs) is not in `TARGET_TABLES` and is never touched. The
invoice counter is never changed here: renumbering is a separate, manual decision.

Fails closed: if any table or prefix cannot be read in full, `build_plan` raises
`PlanIncomplete` and nothing may be deleted, because a partial read could miss a paid row
and then delete its customer.

The module is I/O-free: callers pass a `Store` that wraps boto3 (or a fake in tests).
Rows are DynamoDB low-level items (`{"attr": {"S": "..."}}`).
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any, Callable, Dict, Iterable, List, Optional, Protocol, Set, Tuple

TABLE_PREFIX = "stack-wecare-digital-"

# Money containment: an online scan is not a transactional snapshot of payment/order
# state, so this cleanup may only delete customer/conversation rows and WhatsApp media.
# It never deletes a row from COMMERCE_TABLES. If a plan would, apply is refused whole.
FRESH_START_BLOCK_REASON = (
    "Fresh start can only delete customer, conversation and WhatsApp media data. "
    "This plan would delete payment, order, invoice, receipt or Vault records, so nothing was deleted."
)
#: Money and invoice tables. Paid rows are found here and the protected set is grown here.
COMMERCE_TABLES = (
    "OrderTable", "InvoicesTable", "InvoiceItemsTable", "InvoiceAssetsTable",
    "InvoiceDeliveryLogTable", "PaymentsTable", "PaymentAttemptsTable",
    "RazorpayWebhookLogTable", "DownloadGrantsTable", "SecureFilesTable",
    "ServiceRequestsTable", "CommerceKeys", "CartTable",
)

#: Commerce tables that are not financial evidence but are still never deleted by fresh start
#: (grants, vault files, service requests, carts). Unpaid rows here stay whole; the contacts
#: they reference are protected so a kept row never points at a deleted customer.
KEPT_COMMERCE_TABLES = ("DownloadGrantsTable", "SecureFilesTable", "ServiceRequestsTable", "CartTable")

#: Customer and conversation tables. A row stays only if it carries a protected identifier.
CUSTOMER_TABLES = (
    "ContactsTable", "IdentityClaimsTable", "CustomerSessionsTable", "MessagesTable",
    "WhatsAppInboundTable", "WhatsAppOutboundTable", "ConversationMetaTable",
    "ConversationHistoryTable", "MediaFilesTable", "FlowSubmissionTable", "FlowLogTable",
    "ScheduledMessagesTable",
)

TARGET_TABLES = COMMERCE_TABLES + CUSTOMER_TABLES

# The absence of a required source of payment or ownership evidence is not
# evidence that a customer never paid. Legacy optional tables can be absent.
REQUIRED_PROTECTION_TABLES = frozenset({
    "OrderTable", "InvoicesTable", "PaymentsTable", "PaymentAttemptsTable",
    "CommerceKeys", "RazorpayWebhookLogTable", "ContactsTable",
})
# Preserve the ledger and identity claims even if their current join is broken.
# This includes unbound/uncertain records that may be needed for reconciliation.
FINANCIAL_EVIDENCE_TABLES = frozenset({
    "OrderTable", "InvoicesTable", "InvoiceItemsTable", "InvoiceAssetsTable",
    "InvoiceDeliveryLogTable", "PaymentsTable", "PaymentAttemptsTable",
    "RazorpayWebhookLogTable", "CommerceKeys",
})

MEDIA_BUCKET = "wecare-digital-get"
MEDIA_PREFIXES = (
    "secure/d/public/whatsapp/incoming/",
    "secure/d/public/whatsapp/outgoing/",
    "secure/d/public/Invoice/customer_invoice/",
    "secure/d/public/receipts/",
    "secure/d/public/valut/",
)
#: The only prefixes whose objects apply may delete. Invoice, receipt and Vault files are
#: counted in the preview but a plan that would delete any of them is refused whole.
DELETABLE_MEDIA_PREFIXES = (
    "secure/d/public/whatsapp/incoming/",
    "secure/d/public/whatsapp/outgoing/",
)

PAID_STATES = {"payment_paid", "paid", "captured", "settled", "refunded", "partially_refunded"}

#: Attributes whose values identify a customer, payment, invoice, order or file.
ID_FIELDS = (
    "referenceId", "reference", "invoiceId", "invoiceNumber", "orderNumber", "orderId",
    "internalOrderId", "paymentAttemptId", "providerPaymentId", "razorpayPaymentId",
    "razorpayOrderId", "gatewayOrderId", "providerOrderId", "verifiedProviderPaymentId",
    "paymentId", "fileId", "contactId", "customerId",
    "checkoutCustomerId", "customerUuid", "requestId", "sourceGrantId",
)
PHONE_FIELDS = ("customerPhone", "phone", "waId", "phoneNumber")
#: Attributes of a kept commerce row that can point at a contact.
COMMERCE_CONTACT_REF_FIELDS = ("contactId", "customerId", "checkoutCustomerId", "customerUuid", "bsuid")
CONTACT_ID_FIELDS = ("id", "contactId", "checkoutCustomerId", "customerUuid", "bsuid")

#: Never deleted whatever they reference: settlements are account payouts, and number
#: reservations keep invoice/order numbers unique.
_ALWAYS_KEEP_KINDS = {"INVOICE_NUMBER_RESERVATION", "ORDER_NUMBER_RESERVATION"}
_ALWAYS_KEEP_KEY_PREFIXES = ("INVOICENO#", "ORDERNO#", "SETTLEMENT#")
_QUARANTINE = "CAPTUREQUARANTINE"

_MIN_TOKEN = 8
_S3_KEY_RE = re.compile(r"secure/d/public/[A-Za-z0-9_./\-]+")
_GENERIC = {"whatsapp", "website", "completed", "processing", "captured", "undefined", "none", "null"}


class PlanIncomplete(RuntimeError):
    """A table or prefix could not be read in full. Nothing may be deleted."""


class Store(Protocol):
    def key_attrs(self, table: str) -> List[str]: ...
    def scan(self, table: str) -> List[Dict[str, Any]]: ...
    def delete_item(self, table: str, key: Dict[str, Any]) -> None: ...
    def list_keys(self, prefix: str) -> List[str]: ...
    def delete_object(self, key: str) -> None: ...


@dataclass
class Plan:
    tokens: Set[str]
    protected_contacts: List[Dict[str, str]]
    paid_references: List[str]
    keep_counts: Dict[str, int]
    delete_rows: Dict[str, List[Dict[str, Any]]]
    delete_items: Dict[str, List[Dict[str, Any]]]
    keep_objects: Dict[str, int]
    delete_objects: Dict[str, List[str]]
    absent_tables: List[str] = field(default_factory=list)

    def summary(self) -> Dict[str, Any]:
        tables = {t: {"keep": self.keep_counts.get(t, 0), "delete": len(self.delete_rows.get(t, []))}
                  for t in TARGET_TABLES if t not in self.absent_tables}
        prefixes = {p: {"keep": self.keep_objects.get(p, 0), "delete": len(self.delete_objects.get(p, []))}
                    for p in MEDIA_PREFIXES}
        return {
            "protectedCustomers": self.protected_contacts,
            "protectedCustomerCount": len(self.protected_contacts),
            "paidReferences": sorted(self.paid_references),
            "tables": tables,
            "prefixes": prefixes,
            "deleteRowTotal": sum(v["delete"] for v in tables.values()),
            "deleteObjectTotal": sum(v["delete"] for v in prefixes.values()),
            "absentTables": list(self.absent_tables),
        }


# ─── value helpers ───────────────────────────────────────────────────────────

def _plain(av: Any) -> Any:
    if not isinstance(av, dict) or len(av) != 1:
        return None
    kind, value = next(iter(av.items()))
    return value if kind in ("S", "N") else None


def _digits_tail(value: str) -> str:
    digits = re.sub(r"\D", "", value or "")
    return digits[-10:] if len(digits) >= 10 else ""


def _usable(token: str) -> bool:
    return len(token) >= _MIN_TOKEN and token.lower() not in _GENERIC


def _row_tokens(row: Dict[str, Any], fields: Iterable[str]) -> Set[str]:
    out: Set[str] = set()
    for name in fields:
        value = _plain(row.get(name))
        if value is None:
            continue
        value = str(value).strip()
        if _usable(value):
            out.add(value)
    for name in PHONE_FIELDS:
        value = _plain(row.get(name))
        tail = _digits_tail(str(value or ""))
        if tail:
            out.add(tail)
    return out


def _raw(row: Dict[str, Any]) -> str:
    return json.dumps(row, sort_keys=True, default=str)


def _mentions(raw: str, tokens: Set[str]) -> bool:
    return any(t in raw for t in tokens)


def _is_paid(table: str, row: Dict[str, Any], raw: str) -> bool:
    if _QUARANTINE in raw:
        return True
    states = {str(_plain(row.get(f)) or "").strip().lower() for f in ("paymentStatus", "status")}
    if table == "OrderTable":
        return bool(states & PAID_STATES)
    if table == "InvoicesTable":
        return bool(states & PAID_STATES)
    if table == "PaymentsTable":
        return bool(states & PAID_STATES)
    if table == "PaymentAttemptsTable":
        if states & PAID_STATES:
            return True
        if str(_plain(row.get("verifiedProviderPaymentId")) or "").strip():
            return True
        # A capture amount is independently authoritative enough to keep a row,
        # even if a webhook failed before updating its state. Unparseable
        # evidence is retained rather than treated as proof of no payment.
        captured = _plain(row.get("verifiedCapturedPaise"))
        if captured is not None:
            try:
                amount = Decimal(str(captured))
                return not amount.is_finite() or amount > 0
            except (InvalidOperation, ValueError):
                return True
    return False


def _always_keep(table: str, row: Dict[str, Any], raw: str) -> bool:
    if table in FINANCIAL_EVIDENCE_TABLES:
        return True
    if _QUARANTINE in raw:
        return True
    if str(_plain(row.get("kind")) or "") in _ALWAYS_KEEP_KINDS:
        return True
    for attr in ("orderId", "id", "pk", "PK"):
        value = str(_plain(row.get(attr)) or "")
        if value.startswith(_ALWAYS_KEEP_KEY_PREFIXES):
            return True
    if table == "RazorpayWebhookLogTable" and "settlement." in str(_plain(row.get("eventType")) or ""):
        return True
    return False


def _mask_phone(value: str) -> str:
    digits = re.sub(r"\D", "", value or "")
    return ("•••• " + digits[-4:]) if len(digits) >= 4 else ""


# ─── planning ────────────────────────────────────────────────────────────────

def build_plan(store: Store, *, extra_keep_phones: Iterable[str] = (),
               table_prefix: str = TABLE_PREFIX) -> Plan:
    """Read everything, decide what stays. Raises PlanIncomplete on any read failure."""
    rows: Dict[str, List[Dict[str, Any]]] = {}
    absent: List[str] = []
    for short in TARGET_TABLES:
        try:
            rows[short] = store.scan(table_prefix + short)
        except Exception as exc:  # noqa: BLE001 - any read failure must stop the run
            if type(exc).__name__ == "ResourceNotFoundException" or "ResourceNotFoundException" in str(exc):
                if short in REQUIRED_PROTECTION_TABLES:
                    raise PlanIncomplete(f"required protection table missing: {short}") from exc
                absent.append(short)
                rows[short] = []
                continue
            raise PlanIncomplete(f"could not read {short}: {type(exc).__name__}") from exc
    raws = {t: [_raw(r) for r in items] for t, items in rows.items()}

    tokens: Set[str] = {t for t in (_digits_tail(p) for p in extra_keep_phones) if t}
    paid_refs: Set[str] = set()
    protected: Dict[str, Set[int]] = {t: set() for t in TARGET_TABLES}

    # 1. Seed: paid rows.
    for table in COMMERCE_TABLES:
        for i, row in enumerate(rows[table]):
            if _is_paid(table, row, raws[table][i]):
                protected[table].add(i)
                tokens |= _row_tokens(row, ID_FIELDS)
                ref = _plain(row.get("referenceId")) or _plain(row.get("reference"))
                if ref:
                    paid_refs.add(str(ref))

    # 1b. Kept (unpaid) grant/file/request/cart rows: protect the contacts they reference.
    # Only contact-reference tokens are added, and only from these four tables, so an unpaid
    # row cannot widen protection of unrelated commerce rows. Ids are still grown below from
    # the protected contacts, which keeps their conversation rows.
    contact_refs: Set[str] = set()
    for table in KEPT_COMMERCE_TABLES:
        for row in rows.get(table, []):
            contact_refs |= _row_tokens(row, COMMERCE_CONTACT_REF_FIELDS)
    # 2+3. Grow over commerce and contact rows until nothing new appears.
    # Monotonic finite closure: do not stop at an arbitrary depth.
    while True:
        before = len(tokens)
        for table in COMMERCE_TABLES:
            for i, row in enumerate(rows[table]):
                if i in protected[table]:
                    continue
                if tokens and _mentions(raws[table][i], tokens):
                    protected[table].add(i)
                    tokens |= _row_tokens(row, ID_FIELDS)
        for i, row in enumerate(rows["ContactsTable"]):
            if i in protected["ContactsTable"]:
                continue
            if (tokens and _mentions(raws["ContactsTable"][i], tokens)) or (
                    contact_refs and _mentions(raws["ContactsTable"][i], contact_refs)):
                protected["ContactsTable"].add(i)
                tokens |= _row_tokens(row, CONTACT_ID_FIELDS)
        if len(tokens) == before:
            break

    # 4. Everything else: keep if it mentions a protected identifier.
    keep_counts: Dict[str, int] = {}
    delete_rows: Dict[str, List[Dict[str, Any]]] = {}
    delete_items: Dict[str, List[Dict[str, Any]]] = {}
    referenced_keys: Set[str] = set()
    for table in TARGET_TABLES:
        if table in absent:
            continue
        key_attrs = store.key_attrs(table_prefix + table) if rows[table] else []
        kept = 0
        for i, row in enumerate(rows[table]):
            raw = raws[table][i]
            # Never delete from a COMMERCE_TABLES table: every commerce row is kept.
            keep = (table in COMMERCE_TABLES or i in protected[table] or _always_keep(table, row, raw)
                    or (bool(tokens) and _mentions(raw, tokens)))
            if keep:
                kept += 1
                referenced_keys.update(_S3_KEY_RE.findall(raw))
            else:
                if not key_attrs or any(a not in row for a in key_attrs):
                    raise PlanIncomplete(f"missing primary key attributes in {table}")
                delete_rows.setdefault(table, []).append(row)
                delete_items.setdefault(table, []).append({a: row[a] for a in key_attrs})
        keep_counts[table] = kept

    keep_objects: Dict[str, int] = {}
    delete_objects: Dict[str, List[str]] = {}
    for prefix in MEDIA_PREFIXES:
        try:
            keys = [k for k in store.list_keys(prefix) if not k.endswith("/")]
        except Exception as exc:  # noqa: BLE001
            raise PlanIncomplete(f"could not list {prefix}: {type(exc).__name__}") from exc
        kept = 0
        for key in keys:
            if key in referenced_keys or (tokens and _mentions(key, tokens)):
                kept += 1
            else:
                delete_objects.setdefault(prefix, []).append(key)
        keep_objects[prefix] = kept

    contacts = []
    for i in sorted(protected["ContactsTable"]):
        row = rows["ContactsTable"][i]
        contacts.append({
            "contactId": str(_plain(row.get("id")) or _plain(row.get("contactId")) or ""),
            "name": str(_plain(row.get("name")) or ""),
            "phone": _mask_phone(str(_plain(row.get("phone")) or "")),
        })

    return Plan(tokens=tokens, protected_contacts=contacts, paid_references=sorted(paid_refs),
                keep_counts=keep_counts, delete_rows=delete_rows, delete_items=delete_items,
                keep_objects=keep_objects, delete_objects=delete_objects, absent_tables=absent)


# ─── applying ────────────────────────────────────────────────────────────────

@dataclass
class ApplyResult:
    deleted_rows: Dict[str, int]
    deleted_objects: Dict[str, int]
    errors: List[str]
    complete: bool


def plan_touches_commerce(plan: Plan) -> bool:
    """True if the plan would delete a commerce row or a non-WhatsApp file."""
    if any(plan.delete_items.get(t) for t in COMMERCE_TABLES):
        return True
    return any(keys for p, keys in plan.delete_objects.items() if p not in DELETABLE_MEDIA_PREFIXES)


def apply_plan(store: Store, plan: Plan, *, table_prefix: str = TABLE_PREFIX,
               time_left: Optional[Callable[[], float]] = None,
               min_seconds_left: float = 20.0) -> ApplyResult:
    """Delete what `plan` marked. Each delete is idempotent, so a cut-short run can be
    re-planned and re-applied. Stops early (complete=False) when `time_left()` runs low.
    Fails closed, deleting nothing, if the plan holds any COMMERCE_TABLES row."""
    if plan_touches_commerce(plan):
        return ApplyResult({}, {}, [FRESH_START_BLOCK_REASON], False)
    deleted_rows: Dict[str, int] = {}
    deleted_objects: Dict[str, int] = {}
    errors: List[str] = []
    def out_of_time() -> bool:
        return time_left is not None and time_left() < min_seconds_left
    for table, keys in plan.delete_items.items():
        for key in keys:
            if out_of_time():
                return ApplyResult(deleted_rows, deleted_objects, errors, False)
            try:
                store.delete_item(table_prefix + table, key)
                deleted_rows[table] = deleted_rows.get(table, 0) + 1
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{table}: {type(exc).__name__}")
    for prefix, keys in plan.delete_objects.items():
        for key in keys:
            if out_of_time():
                return ApplyResult(deleted_rows, deleted_objects, errors, False)
            try:
                store.delete_object(key)
                deleted_objects[prefix] = deleted_objects.get(prefix, 0) + 1
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{prefix}: {type(exc).__name__}")
    return ApplyResult(deleted_rows, deleted_objects, errors, not errors)
class Boto3Store:
    """`Store` over boto3 low-level clients. Scans use consistent reads."""

    def __init__(self, dynamodb_client: Any, s3_client: Any, bucket: str = MEDIA_BUCKET):
        self._ddb, self._s3, self._bucket = dynamodb_client, s3_client, bucket
        self._keys: Dict[str, List[str]] = {}

    def key_attrs(self, table: str) -> List[str]:
        if table not in self._keys:
            desc = self._ddb.describe_table(TableName=table)["Table"]["KeySchema"]
            self._keys[table] = [k["AttributeName"] for k in desc]
        return self._keys[table]

    def scan(self, table: str) -> List[Dict[str, Any]]:
        items: List[Dict[str, Any]] = []
        for page in self._ddb.get_paginator("scan").paginate(TableName=table, ConsistentRead=True):
            items.extend(page.get("Items", []))
        return items

    def delete_item(self, table: str, key: Dict[str, Any]) -> None:
        self._ddb.delete_item(TableName=table, Key=key)

    def list_keys(self, prefix: str) -> List[str]:
        keys: List[str] = []
        for page in self._s3.get_paginator("list_objects_v2").paginate(Bucket=self._bucket, Prefix=prefix):
            keys.extend(o["Key"] for o in page.get("Contents", []))
        return keys

    def delete_object(self, key: str) -> None:
        self._s3.delete_object(Bucket=self._bucket, Key=key)

    def get_object_bytes(self, key: str) -> bytes:
        return self._s3.get_object(Bucket=self._bucket, Key=key)["Body"].read()
