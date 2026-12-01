"""Original-invoice website collection: offline transaction plans, NOT an active rail.

Plans are built only from trusted server-side reads. No function in this module
executes a transaction, creates a gateway order, or calls the generic cart
finalizer. The distinct checkout mode must be routed through a dedicated
verified callback/webhook before any production use.
"""
from dataclasses import dataclass
from decimal import Decimal
from types import SimpleNamespace
import re
import os
import hashlib
import json

from boto3.dynamodb.types import TypeSerializer

from lambda_utils import payment_status
from lambda_utils.ecommerce import customer_checkout_slot as slot
from lambda_utils.ecommerce import customer_dues, order_keys, order_record, payment_attempt

# Recovery remains enabled across an initiation rollback; never strand captured
# payments by switching off the recovery/receipt contract.
VERSION = "DUE-website-v1"
ENABLED = os.environ.get("WEBSITE_DUES_ENABLED") == VERSION
INITIATION_ENABLED = ENABLED and os.environ.get("WEBSITE_DUES_INITIATION_ENABLED") == VERSION
MODE = payment_attempt.WEBSITE_DUE_MODE
FENCE = slot.DUE_HOLD
FINALIZED = "ORIGINAL_INVOICE_FINALIZED"
PAYMENT_CLAIM_KIND = "WEBSITE_DUE_INVOICE_PAYMENT_CLAIM"

# First rollout deliberately excludes historical/reissued, special-fulfilment
# and previously initiated invoices; absence of a claim alone is not proof.
NO_PRIOR = ("paymentId", "providerPaymentId", "paidAt", "providerOrderId",
            "paymentAttemptId", "paymentLinkId", "paymentRequestId",
            "previousReferenceId", "sendStatus", "vaultFileId",
            "fixedPresetId", "postPaymentProcessState")
INVOICE_FIELDS = ("invoiceNumber", "referenceId", "contactId", "customerUuid",
                  "customerPhone", "status", "paymentStatus", "currency",
                  "total", "collectionSeq", "entryPoint", "updatedAt",
                  "subtotal", "discount", "shipping", "handling", "tax",
                  "gstRate", "convenienceFee", "orderId", *NO_PRIOR)
SER = TypeSerializer()


class CollectionRefused(ValueError):
    pass


@dataclass(frozen=True)
class Tables:
    invoices: str
    keys: str
    attempts: str
    contacts: str

    def __post_init__(self):
        names = (self.invoices, self.keys, self.attempts, self.contacts)
        if not all(isinstance(x, str) and x for x in names) or len(set(names)) != 4:
            raise CollectionRefused("distinct table names required")


def _integer(value):
    if isinstance(value, bool) or not isinstance(value, (int, Decimal)):
        raise CollectionRefused("exact integer required")
    if isinstance(value, Decimal) and not value.is_finite():
        raise CollectionRefused("exact integer required")
    if value != int(value):
        raise CollectionRefused("exact integer required")
    return int(value)


def _account(key_id, mode):
    return (isinstance(key_id, str) and mode in ("live", "test")
            and key_id.startswith("rzp_" + mode + "_")
            and len(key_id) > len("rzp_" + mode + "_"))


def _av(row):
    return {k: SER.serialize(v) for k, v in row.items()}


def _snapshot_hash(invoice):
    # Pin the original fields across reservation, provider binding and
    # settlement, not just the final total. Unknown data fails closed.
    snapshot = _av({k: invoice[k] for k in INVOICE_FIELDS if k in invoice})
    return hashlib.sha256(json.dumps(snapshot, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _key(table, pk, value):
    return {"TableName": table, "Key": _av({pk: value})}


def _match(row, fields, *, prefix="g"):
    """Exact snapshot CAS, including absence; no aliases or raw values from HTTP."""
    names, values, parts = {}, {}, []
    for i, field in enumerate(dict.fromkeys(fields)):
        n, v = f"#{prefix}{i}", f":{prefix}{i}"
        names[n] = field
        if field in row:
            values[v] = row[field]
            parts.append(f"{n} = {v}")
        else:
            parts.append(f"attribute_not_exists({n})")
    return parts, names, values


def _guard(row, pk, fields):
    parts, names, values = _match(row, (pk, *fields))
    return {"ConditionExpression": " AND ".join(parts),
            "ExpressionAttributeNames": names,
            "ExpressionAttributeValues": _av(values)}


def _put(table, pk, row):
    return {"Put": {"TableName": table, "Item": _av(row),
                    "ConditionExpression": f"attribute_not_exists({pk})"}}


def _update(table, pk, key, row, fields, changes):
    parts, names, values = _match(row, (pk, *fields))
    setters = []
    for i, (field, value) in enumerate(changes.items()):
        n, v = f"#u{i}", f":u{i}"
        names[n], values[v] = field, value
        setters.append(f"{n} = {v}")
    return {"Update": {**_key(table, pk, key),
                       "UpdateExpression": "SET " + ", ".join(setters),
                       "ConditionExpression": " AND ".join(parts),
                       "ExpressionAttributeNames": names,
                       "ExpressionAttributeValues": _av(values)}}


def eligible(invoice, owner, *, reviewed_paise, reviewed_sequence):
    """The browser's reviewed values are assertions, never price authority."""
    summary = customer_dues.invoice_summary(invoice, owner)
    if not summary or _integer(reviewed_paise) != summary["amountPaise"]:
        raise CollectionRefused("invoice changed or unavailable")
    sequence = _integer(invoice.get("collectionSeq", 0))
    if sequence != 0 or _integer(reviewed_sequence) != sequence:
        raise CollectionRefused("historical collection requires review")
    if (invoice.get("status") != "created"
            or payment_status.canonical(invoice.get("paymentStatus"))
            not in (payment_status.CREATED, payment_status.PENDING)
            or invoice.get("entryPoint") != "manual"
            or not order_keys.is_valid_meta_reference_id(invoice["referenceId"])
            or FENCE in invoice or any(invoice.get(f) for f in NO_PRIOR)):
        raise CollectionRefused("invoice needs collection review")
    return summary


def reservation_plan(*, tables, invoices, contacts, keys, attempts, owner,
                     invoice_id, reviewed_paise, reviewed_sequence, now,
                     configuration_name, account_key_id, account_mode, attempt_id):
    """Compose one atomic transaction; a native claim or another tab must lose.

    This is not an executable route. The production gate remains false.
    Contact/invoice and account slot are strongly read, and guarded again in
    the transaction. All provider I/O must follow a distinct POST fence.
    """
    if not isinstance(invoice_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", invoice_id):
        raise CollectionRefused("invalid invoice")
    if not isinstance(attempt_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", attempt_id):
        raise CollectionRefused("invalid attempt")
    now = _integer(now)
    if now <= 0 or not configuration_name or not _account(account_key_id, account_mode):
        raise CollectionRefused("invalid reservation configuration")
    invoice = invoices.get_item(Key={"invoiceId": invoice_id}, ConsistentRead=True).get("Item") or {}
    if invoice.get("invoiceId") != invoice_id:
        raise CollectionRefused("invoice unavailable")
    contact = contacts.get_item(Key={"id": owner.contact_id}, ConsistentRead=True).get("Item") or {}
    if customer_dues.owner_from_contact(contact, SimpleNamespace(
            customer_id=owner.customer_id, phone=owner.phone)) != owner:
        raise CollectionRefused("owner changed")
    summary = eligible(invoice, owner, reviewed_paise=reviewed_paise,
                       reviewed_sequence=reviewed_sequence)
    reference = invoice["referenceId"]
    request = f"INVPAY#{invoice_id}#0"
    if (order_keys.resolve_invoice_collection(keys, invoice_id) is not None
            or order_keys.resolve_payment_reference(keys, reference) is not None
            or order_keys.resolve_checkout_request_key(keys, customer_id=owner.customer_id,
                                                       request_key=request) is not None):
        raise CollectionRefused("existing collection requires reconciliation")
    prior, _, replaceable = slot._current(keys, attempts, owner.customer_id, now)
    if not replaceable:
        raise CollectionRefused("existing customer payment")
    common = {"customerId": owner.customer_id, "customerUuid": owner.customer_uuid,
              "contactId": owner.contact_id, "invoiceId": invoice_id, "referenceId": reference,
              "paymentAttemptId": attempt_id, "checkoutMode": MODE,
              "collectionSeq": 0, "amountPaise": summary["amountPaise"], "currency": "INR",
              "accountKeyId": account_key_id, "accountMode": account_mode,
              "invoiceSnapshotHash": _snapshot_hash(invoice)}
    attempt = payment_attempt.build(customer_id=owner.customer_id, reference_id=reference,
                                    amount_paise=summary["amountPaise"], currency="INR",
                                    configuration_name=configuration_name,
                                    payment_attempt_id=attempt_id, customer_uuid=owner.customer_uuid,
                                    now=now)
    attempt.update(common, invoiceNumber=summary["invoiceNumber"], requestKey=request,
                   razorpayChargedPaise=summary["amountPaise"], finalizationStage="NOT_STARTED",
                   channel="website", duePhase=slot.RESERVED)
    claim = {**common, "orderId": order_keys.INVOICE_COLLECT_PREFIX + invoice_id,
             "kind": order_keys.INVOICE_COLLECT_KIND, FENCE: attempt_id,
             "claimedAt": now, "duePhase": slot.RESERVED}
    anchor = {**common, "orderId": order_keys.REQUEST_KEY_PREFIX + owner.customer_id + "#" + request,
              "kind": "CHECKOUT_REQUEST_KEY", "requestKey": request, "reservedAt": now}
    payref = {**common, "orderId": order_keys.PAYMENT_REFERENCE_PREFIX + reference,
              "kind": "PAYMENT_REFERENCE", "payablePaise": summary["amountPaise"],
              "configurationName": configuration_name, "channel": "website",
              "createdAt": now, "reservedAt": now}
    customer_slot = {"orderId": slot.PREFIX + owner.customer_id, "kind": slot.KIND,
                     "customerId": owner.customer_id, "paymentAttemptId": attempt_id,
                     "requestKey": request, "phase": slot.RESERVED, "reservedAt": now,
                     slot.DUE_HOLD: attempt_id}
    slot_put = _put(tables.keys, "orderId", customer_slot)
    if prior:
        slot_put["Put"].pop("ConditionExpression")
        slot_put["Put"].update(_guard(prior, "orderId", ("kind", "customerId",
            "paymentAttemptId", "requestKey", "phase", "reservedAt",
            slot.HISTORICAL_ORDER_IDS, slot.HISTORICAL_REFERENCE_IDS, slot.DUE_HOLD)))
    return [
        {"ConditionCheck": {**_key(tables.contacts, "id", owner.contact_id),
            **_guard(contact, "id", ("contactId", "checkoutCustomerId", "customerUuid",
                                     "phone", "deletedAt", "isDeleted"))}},
        _update(tables.invoices, "invoiceId", invoice_id, invoice,
                (*INVOICE_FIELDS, FENCE), {FENCE: attempt_id}),
        _put(tables.keys, "orderId", claim), _put(tables.keys, "orderId", anchor),
        _put(tables.keys, "orderId", payref),
        {"ConditionCheck": {**_key(tables.keys, "orderId", order_keys.LEGACY_REFERENCE_PREFIX + reference),
                            "ConditionExpression": "attribute_not_exists(orderId)"}},
        _put(tables.attempts, "paymentAttemptId", attempt), slot_put,
    ]


def _collection_binding(invoice, attempt, claim, customer_slot, payref, *, phase):
    aid, iid = attempt.get("paymentAttemptId"), invoice.get("invoiceId")
    ref, owner = attempt.get("referenceId"), attempt.get("customerId")
    amount = _integer(attempt.get("amountPaise"))
    if (not aid or not iid or not ref or not owner or amount <= 0
            or attempt.get("checkoutMode") != MODE or attempt.get("invoiceId") != iid
            or attempt.get("invoiceNumber") != invoice.get("invoiceNumber")
            or attempt.get("invoiceSnapshotHash") != _snapshot_hash(invoice)
            or attempt.get("duePhase") != phase or claim.get("duePhase") != phase
            or attempt.get("status") != payment_attempt.CREATED
            or attempt.get("collectionSeq") != 0 or attempt.get("currency") != "INR"
            or _integer(attempt.get("razorpayChargedPaise")) != amount
            or not _account(attempt.get("accountKeyId"), attempt.get("accountMode"))
            or invoice.get(FENCE) != aid or invoice.get("referenceId") != ref
            or invoice.get("status") != "created"
            or payment_status.canonical(invoice.get("paymentStatus"))
            not in (payment_status.CREATED, payment_status.PENDING)
            or any(invoice.get(f) for f in NO_PRIOR)
            or invoice.get("entryPoint") != "manual" or invoice.get("currency") != "INR"
            or _integer(invoice.get("collectionSeq", 0)) != 0
            or invoice.get("contactId") != attempt.get("contactId")
            or invoice.get("customerUuid") != attempt.get("customerUuid")
            or order_record.paise_from_rupees(invoice.get("total")) != amount
            or claim.get("orderId") != order_keys.INVOICE_COLLECT_PREFIX + iid
            or claim.get("kind") != order_keys.INVOICE_COLLECT_KIND or claim.get(FENCE) != aid
            or payref.get("orderId") != order_keys.PAYMENT_REFERENCE_PREFIX + ref
            or payref.get("kind") != "PAYMENT_REFERENCE"
            or customer_slot.get("orderId") != slot.PREFIX + owner
            or customer_slot.get("kind") != slot.KIND
            or customer_slot.get("customerId") != owner
            or customer_slot.get("paymentAttemptId") != aid
            or customer_slot.get("requestKey") != attempt.get("requestKey")
            or customer_slot.get(slot.DUE_HOLD) != aid
            or customer_slot.get("phase") != phase or slot._historical_hold(customer_slot)):
        raise CollectionRefused("collection binding inconsistent")
    for row in (claim, payref):
        for field in ("customerId", "customerUuid", "contactId", "invoiceId", "referenceId",
                      "paymentAttemptId", "checkoutMode", "collectionSeq", "amountPaise",
                      "currency", "accountKeyId", "accountMode", "invoiceSnapshotHash"):
            if row.get(field) != attempt.get(field):
                raise CollectionRefused("collection binding inconsistent")
    if any("providerOrderId" in r for r in (attempt, claim, payref)):
        raise CollectionRefused("provider order already bound")
    return aid, iid, ref, amount


ATTEMPT_GUARD = ("customerId", "customerUuid", "contactId", "invoiceId", "invoiceNumber",
                 "referenceId", "amountPaise", "razorpayChargedPaise", "currency",
                 "collectionSeq", "checkoutMode", "accountKeyId", "accountMode",
                 "requestKey", "invoiceSnapshotHash", "duePhase", "status", "attemptRank", "providerOrderId",
                 "providerPaymentId", "finalizationStage")
CLAIM_GUARD = ("kind", FENCE, "customerId", "customerUuid", "contactId", "invoiceId",
               "referenceId", "paymentAttemptId", "checkoutMode", "collectionSeq",
               "amountPaise", "currency", "accountKeyId", "accountMode", "invoiceSnapshotHash", "duePhase",
               "providerOrderId")
SLOT_GUARD = ("kind", "customerId", "paymentAttemptId", "requestKey", "phase",
              "reservedAt", slot.HISTORICAL_ORDER_IDS, slot.HISTORICAL_REFERENCE_IDS, slot.DUE_HOLD)
REF_GUARD = ("kind", "customerId", "customerUuid", "contactId", "invoiceId", "referenceId",
             "paymentAttemptId", "checkoutMode", "collectionSeq", "amountPaise", "currency",
             "accountKeyId", "accountMode", "invoiceSnapshotHash", "providerOrderId")


def _check(table, pk, row, fields):
    return {"ConditionCheck": {**_key(table, pk, row[pk]), **_guard(row, pk, fields)}}


def provider_post_plan(*, tables, invoice, attempt, claim, customer_slot, payref):
    """Only the winner of this transaction may make ONE provider POST.

    If the response is lost, never call this plan again with a new attempt.
    Recover by independently verifying the exact immutable receipt and account.
    """
    aid, iid, _, _ = _collection_binding(invoice, attempt, claim, customer_slot,
                                          payref, phase=slot.RESERVED)
    return [
        _check(tables.invoices, "invoiceId", invoice, (*INVOICE_FIELDS, FENCE)),
        _check(tables.keys, "orderId", payref, REF_GUARD),
        _update(tables.attempts, "paymentAttemptId", aid, attempt, ATTEMPT_GUARD,
                {"duePhase": slot.POST_STARTED}),
        _update(tables.keys, "orderId", claim["orderId"], claim, CLAIM_GUARD,
                {"duePhase": slot.POST_STARTED}),
        _update(tables.keys, "orderId", customer_slot["orderId"], customer_slot,
                SLOT_GUARD, {"phase": slot.POST_STARTED}),
    ]


def gateway_binding_plan(*, tables, invoice, attempt, claim, customer_slot, payref,
                         provider_order, verified_account_key_id, verified_account_mode, now):
    """Persist an independently read exact receipt/order before exposing any SDK options."""
    aid, iid, ref, amount = _collection_binding(invoice, attempt, claim, customer_slot,
                                                payref, phase=slot.POST_STARTED)
    now = _integer(now)
    oid = provider_order.get("id")
    status = provider_order.get("status")
    paid = _integer(provider_order.get("amount_paid"))
    due = _integer(provider_order.get("amount_due"))
    if (now <= 0 or not isinstance(oid, str) or not oid.startswith("order_")
            or not _account(verified_account_key_id, verified_account_mode)
            or attempt.get("accountKeyId") != verified_account_key_id
            or attempt.get("accountMode") != verified_account_mode
            or provider_order.get("receipt") != ref or provider_order.get("currency") != "INR"
            or _integer(provider_order.get("amount")) != amount
            or not ((status in ("created", "attempted") and paid == 0 and due == amount)
                    or (status == "paid" and paid == amount and due == 0))):
        raise CollectionRefused("provider order inconsistent")
    binding = {"orderId": order_keys.GATEWAY_ORDER_PREFIX + oid, "kind": "GATEWAY_ORDER_BINDING",
               "gatewayOrderId": oid, "paymentAttemptId": aid, "referenceId": ref,
               "requestKey": attempt["requestKey"], "invoiceId": iid,
               "customerId": attempt["customerId"], "checkoutMode": MODE,
               "amountPaise": amount, "currency": "INR", "accountKeyId": verified_account_key_id,
               "accountMode": verified_account_mode, "boundAt": now}
    return [
        _check(tables.invoices, "invoiceId", invoice, (*INVOICE_FIELDS, FENCE)),
        _check(tables.keys, "orderId", customer_slot, SLOT_GUARD),
        _put(tables.keys, "orderId", binding),
        _update(tables.attempts, "paymentAttemptId", aid, attempt, ATTEMPT_GUARD,
                {"duePhase": "BOUND", "providerOrderId": oid, "updatedAt": now,
                 "status": payment_attempt.PAYMENT_PENDING,
                 "attemptRank": payment_attempt.rank(payment_attempt.PAYMENT_PENDING)}),
        _update(tables.keys, "orderId", claim["orderId"], claim, CLAIM_GUARD,
                {"duePhase": "BOUND", "providerOrderId": oid}),
        _update(tables.keys, "orderId", payref["orderId"], payref, REF_GUARD,
                {"providerOrderId": oid}),
    ]


def settlement_plan(*, tables, invoice, attempt, claim, binding, customer_slot, payref,
                    order, payment, verified_account_key_id, verified_account_mode, now):
    """Plan original-invoice settlement from independently authenticated provider reads.

    Callers must never pass a browser body or webhook entity as provider truth.
    This atomically claims a payment ID in the shared namespace, marks the
    existing invoice and attempt paid, and preserves immutable invoice fields.
    A conditional failure must be reread and reconciled; never retry via cart.
    """
    now = _integer(now)
    aid, iid = attempt.get("paymentAttemptId"), invoice.get("invoiceId")
    ref, oid, pid = attempt.get("referenceId"), order.get("id"), payment.get("id")
    amount = _integer(attempt.get("amountPaise"))
    if (now <= 0 or not aid or not iid or not ref or amount <= 0
            or not isinstance(oid, str) or not oid.startswith("order_")
            or not isinstance(pid, str) or not pid.startswith("pay_")
            or attempt.get("checkoutMode") != MODE or attempt.get("invoiceId") != iid
            or attempt.get("invoiceNumber") != invoice.get("invoiceNumber")
            or attempt.get("invoiceSnapshotHash") != _snapshot_hash(invoice)
            or attempt.get("currency") != "INR"
            or attempt.get("collectionSeq") != 0
            or attempt.get("duePhase") != "BOUND"
            or attempt.get("providerOrderId") != oid
            or attempt.get("providerPaymentId") not in (None, "", pid)
            or attempt.get("verifiedProviderPaymentId") not in (None, "", pid)
            or attempt.get("status") not in (payment_attempt.PAYMENT_PENDING,
                                              payment_attempt.PAYMENT_REQUEST_SENT)
            or _integer(attempt.get("razorpayChargedPaise")) != amount
            or claim.get("orderId") != order_keys.INVOICE_COLLECT_PREFIX + iid
            or claim.get("kind") != order_keys.INVOICE_COLLECT_KIND
            or claim.get(FENCE) != aid or claim.get("duePhase") != "BOUND"
            or claim.get("paymentAttemptId") != aid or claim.get("invoiceId") != iid
            or claim.get("referenceId") != ref or claim.get("providerOrderId") != oid
            or claim.get("customerId") != attempt.get("customerId")
            or claim.get("checkoutMode") != MODE
            or claim.get("invoiceSnapshotHash") != attempt.get("invoiceSnapshotHash")
            or claim.get("customerUuid") != attempt.get("customerUuid")
            or claim.get("contactId") != attempt.get("contactId")
            or _integer(claim.get("amountPaise")) != amount or claim.get("currency") != "INR"
            or claim.get("collectionSeq") != 0
            or binding.get("kind") != "GATEWAY_ORDER_BINDING"
            or binding.get("orderId") != order_keys.GATEWAY_ORDER_PREFIX + oid
            or binding.get("gatewayOrderId") != oid or binding.get("paymentAttemptId") != aid
            or binding.get("referenceId") != ref or binding.get("currency") != "INR"
            or binding.get("invoiceId") != iid or binding.get("checkoutMode") != MODE
            or binding.get("customerId") != attempt.get("customerId")
            or binding.get("requestKey") != attempt.get("requestKey")
            or _integer(binding.get("amountPaise")) != amount
            or binding.get("accountKeyId") != verified_account_key_id
            or not _account(verified_account_key_id, verified_account_mode)
            or binding.get("accountMode") != verified_account_mode
            or attempt.get("accountKeyId") != verified_account_key_id
            or attempt.get("accountMode") != verified_account_mode
            or claim.get("accountKeyId") != verified_account_key_id
            or claim.get("accountMode") != verified_account_mode
            or customer_slot.get("orderId") != slot.PREFIX + str(attempt.get("customerId") or "")
            or customer_slot.get("kind") != slot.KIND
            or customer_slot.get("customerId") != attempt.get("customerId")
            or customer_slot.get("paymentAttemptId") != aid
            or customer_slot.get("requestKey") != attempt.get("requestKey")
            or customer_slot.get("phase") != slot.POST_STARTED
            or customer_slot.get(slot.DUE_HOLD) != aid
            or slot._historical_hold(customer_slot)
            or invoice.get(FENCE) != aid or invoice.get("referenceId") != ref
            or not attempt.get("customerUuid") or not attempt.get("contactId")
            or invoice.get("customerUuid") != attempt.get("customerUuid")
            or invoice.get("contactId") != attempt.get("contactId")
            or invoice.get("status") != "created"
            or payment_status.canonical(invoice.get("paymentStatus"))
            not in (payment_status.CREATED, payment_status.PENDING)
            or any(invoice.get(f) for f in NO_PRIOR)
            or invoice.get("entryPoint") != "manual" or invoice.get("currency") != "INR"
            or _integer(invoice.get("collectionSeq", 0)) != 0
            or order_record.paise_from_rupees(invoice.get("total")) != amount
            or order.get("status") != "paid" or order.get("currency") != "INR"
            or order.get("receipt") != ref
            or _integer(order.get("amount")) != amount
            or _integer(order.get("amount_paid")) != amount
            or _integer(order.get("amount_due")) != 0
            or payment.get("status") != "captured" or payment.get("captured") is not True
            or payment.get("order_id") != oid or payment.get("currency") != "INR"
            or _integer(payment.get("amount")) != amount
            or _integer(payment.get("amount_refunded")) != 0):
        raise CollectionRefused("capture or original invoice binding inconsistent")
    if (payref.get("orderId") != order_keys.PAYMENT_REFERENCE_PREFIX + ref
            or payref.get("kind") != "PAYMENT_REFERENCE" or payref.get("providerOrderId") != oid
            or any(payref.get(field) != attempt.get(field) for field in (
                "customerId", "customerUuid", "contactId", "invoiceId", "referenceId",
                "paymentAttemptId", "checkoutMode", "collectionSeq", "amountPaise",
                "currency", "accountKeyId", "accountMode", "invoiceSnapshotHash"))):
        raise CollectionRefused("payment reference inconsistent")
    money_claim = {"orderId": order_keys.PROVIDER_PAYMENT_PREFIX + pid,
                   "kind": PAYMENT_CLAIM_KIND, "providerTransactionId": pid,
                   "invoiceIdRef": iid, "referenceId": ref, "paymentAttemptId": aid,
                   "amountPaise": amount, "claimedAt": now}
    return [
        _put(tables.keys, "orderId", money_claim),
        _check(tables.keys, "orderId", payref, REF_GUARD),
        {"ConditionCheck": {**_key(tables.keys, "orderId", binding["orderId"]),
                            **_guard(binding, "orderId", ("kind", "gatewayOrderId",
                              "paymentAttemptId", "referenceId", "currency", "amountPaise",
                              "accountMode", "accountKeyId", "invoiceId", "checkoutMode",
                              "customerId", "requestKey"))}},
        {"ConditionCheck": {**_key(tables.keys, "orderId", customer_slot["orderId"]),
                            **_guard(customer_slot, "orderId", ("kind", "customerId",
                              "paymentAttemptId", "requestKey", "phase",
                              slot.HISTORICAL_ORDER_IDS, slot.HISTORICAL_REFERENCE_IDS, slot.DUE_HOLD))}},
        _update(tables.invoices, "invoiceId", iid, invoice, (*INVOICE_FIELDS, FENCE),
                {"status": "paid", "paymentStatus": "captured", "paymentId": pid,
                 "providerPaymentId": pid, "paidAt": now, "updatedAt": now}),
        _update(tables.attempts, "paymentAttemptId", aid, attempt, (
            "checkoutMode", "customerId", "customerUuid", "contactId", "invoiceId", "invoiceNumber",
            "referenceId", "currency", "amountPaise", "razorpayChargedPaise",
            "invoiceSnapshotHash", "requestKey", "collectionSeq", "duePhase", "providerOrderId", "accountKeyId", "accountMode", "status", "attemptRank",
            "providerPaymentId", "verifiedProviderPaymentId", "finalizationStage"),
            {"status": payment_attempt.PAYMENT_PAID,
             "attemptRank": payment_attempt.rank(payment_attempt.PAYMENT_PAID),
             "duePhase": FINALIZED, "finalizationStage": FINALIZED,
             "providerPaymentId": pid, "verifiedProviderPaymentId": pid,
             "verifiedCapturedPaise": amount, "paidAt": now, "updatedAt": now,
             "postCapturePending": "PENDING", "postCapturePaymentId": pid,
             "postCaptureStep": "due_receipt", "postCapturePendingAt": now,
             "postCaptureUpdatedAt": now}),
        _update(tables.keys, "orderId", claim["orderId"], claim, (
            "kind", FENCE, "paymentAttemptId", "invoiceId", "referenceId", "customerId", "customerUuid", "contactId",
            "amountPaise", "currency", "collectionSeq", "accountKeyId", "accountMode", "checkoutMode",
            "invoiceSnapshotHash", "duePhase", "providerOrderId"),
            {"duePhase": FINALIZED, "providerPaymentId": pid, "settledAt": now}),
    ]
