"""Financial completion for original-invoice website collections.

These are transaction builders, never provider initiation or invoice numbering.
Callers must supply consistent server-owned rows and authenticated provider
readback. The production initiation gate remains disabled.
"""
from dataclasses import dataclass

from lambda_utils import payment_status
from lambda_utils.ecommerce import (
    customer_checkout_slot as slot, customer_receipt, order_keys,
    order_record, payment_attempt, website_due_collection as plan,
)

CAPTURE_PREFIX = "DUECAPTURE#"
CAPTURE_KIND = "WEBSITE_DUE_VERIFIED_CAPTURE"
RECEIPT_ATTEMPT = "websiteDueReceiptAttemptId"
RECEIPT_PAYMENT = "websiteDueReceiptPaymentId"
RELEASED_AT = "websiteDueSlotReleasedAt"
RECEIPT_OWNER = "websiteDueReceiptOwnerId"
RECEIPT_TYPE = "websiteDueReceiptAssetType"
LEDGER_FIELDS = (
    "paymentId", "orderId", "referenceId", "invoiceIdRef", "paymentAttemptId",
    "customerId", "amount", "currency", "status", payment_status.RANK_ATTRIBUTE,
    "captured", "refundAmountPaise", "refundStatus", "refundIds", "disputeId",
    "disputeStatus", "websiteDueAccountKeyId", "websiteDueAccountMode", "updatedAt",
)


@dataclass(frozen=True)
class FinancialTables:
    payments: str
    assets: str

    def validate(self, tables, *, test_only):
        names = (tables.invoices, tables.keys, tables.attempts, tables.contacts,
                 self.payments, self.assets)
        if (not all(isinstance(n, str) and n for n in names)
                or len(set(names)) != len(names)
                or test_only and not all(n.startswith("wecare-dues-test-") for n in names)):
            raise plan.CollectionRefused("isolated distinct financial stores required")


def _unrefunded(row):
    return (row.get("refundAmountPaise", 0) == 0
            and not any(row.get(k) for k in ("refundStatus", "refundIds", "refundId",
                                            "lastRefundId", "disputeId", "disputeStatus")))


def _evidence_matches(evidence, attempt, payment_id):
    return (
        evidence.get("orderId") == CAPTURE_PREFIX + payment_id
        and evidence.get("kind") == CAPTURE_KIND
        and evidence.get("paymentId") == payment_id
        and evidence.get("providerOrderId") == attempt.get("providerOrderId")
        and all(evidence.get(k) == attempt.get(k) for k in (
            "paymentAttemptId", "invoiceId", "referenceId", "customerId",
            "amountPaise", "currency", "accountKeyId", "accountMode"))
    )


def ledger_matches(ledger, attempt):
    pid = attempt.get("verifiedProviderPaymentId")
    return (
        isinstance(pid, str) and pid.startswith("pay_")
        and ledger.get("id") == pid and ledger.get("paymentId") == pid
        and ledger.get("orderId") == attempt.get("providerOrderId")
        and ledger.get("referenceId") == attempt.get("referenceId")
        and ledger.get("invoiceIdRef") == attempt.get("invoiceId")
        and ledger.get("paymentAttemptId") == attempt.get("paymentAttemptId")
        and ledger.get("customerId") == attempt.get("customerId")
        and ledger.get("currency") == "INR" and ledger.get("captured") is True
        and ledger.get("status") == payment_status.CAPTURED
        and ledger.get(payment_status.RANK_ATTRIBUTE) == payment_status.rank(payment_status.CAPTURED)
        and ledger.get("websiteDueAccountKeyId") == attempt.get("accountKeyId")
        and ledger.get("websiteDueAccountMode") == attempt.get("accountMode")
        and plan._integer(ledger.get("amount")) == plan._integer(attempt.get("amountPaise"))
        and _unrefunded(ledger)
    )


def settlement_with_ledger(*, financial, existing_ledger, evidence, **args):
    """Invoice, attempt, provider claim and captured ledger commit all or none."""
    tables, attempt = args["tables"], args["attempt"]
    payment, now = args["payment"], plan._integer(args["now"])
    pid, amount = payment.get("id"), plan._integer(attempt.get("amountPaise"))
    financial.validate(tables, test_only=attempt.get("accountMode") == "test")
    if not _unrefunded(args["invoice"]) or not _unrefunded(attempt):
        raise plan.CollectionRefused("refund or dispute requires review")
    operations = plan.settlement_plan(**args)
    # Include the exact existing refund/dispute fields in each relevant CAS.
    # The state may have changed after provider readback.
    fields = ("refundAmountPaise", "refundStatus", "refundIds", "refundId",
              "lastRefundId", "disputeId", "disputeStatus")
    for operation in operations:
        update = operation.get("Update")
        if not update or update["TableName"] not in (tables.invoices, tables.attempts):
            continue
        row = args["invoice"] if update["TableName"] == tables.invoices else attempt
        parts, names, values = plan._match(row, fields, prefix="refund")
        update["ConditionExpression"] += " AND " + " AND ".join(parts)
        update["ExpressionAttributeNames"].update(names)
        update["ExpressionAttributeValues"].update(plan._av(values))
    if not _evidence_matches(evidence, attempt, pid):
        raise plan.CollectionRefused("capture evidence missing or changed")
    record = {
        "id": pid, "paymentId": pid, "orderId": attempt["providerOrderId"],
        "referenceId": attempt["referenceId"], "invoiceIdRef": attempt["invoiceId"],
        "paymentAttemptId": attempt["paymentAttemptId"], "customerId": attempt["customerId"],
        "amount": amount, "amountInRupees": payment_status.rupees_str(amount),
        "currency": "INR", "status": payment_status.CAPTURED,
        payment_status.RANK_ATTRIBUTE: payment_status.rank(payment_status.CAPTURED),
        "captured": True, "websiteDueAccountKeyId": attempt["accountKeyId"],
        "websiteDueAccountMode": attempt["accountMode"], "updatedAt": now,
    }
    # Preserve any legitimate earlier authorized/pending ledger row and never
    # overwrite a refund/dispute or a row bound to another invoice or attempt.
    for field, source in (("fee", "fee"), ("tax", "tax"), ("razorpayCreatedAt", "created_at")):
        if payment.get(source) is not None:
            v = plan._integer(payment[source])
            if v < 0:
                raise plan.CollectionRefused("invalid provider ledger component")
            record[field] = v
    existing = existing_ledger or {}
    if existing:
        if existing.get("id") != pid or not _unrefunded(existing):
            raise plan.CollectionRefused("existing ledger requires review")
        for field in ("paymentId", "orderId", "referenceId", "invoiceIdRef",
                      "paymentAttemptId", "customerId", "amount", "currency",
                      "websiteDueAccountKeyId", "websiteDueAccountMode"):
            if field in existing and existing[field] not in ("", record[field]):
                raise plan.CollectionRefused("existing ledger identity mismatch")
        state = payment_status.canonical(existing.get("status"))
        rank = existing.get(payment_status.RANK_ATTRIBUTE, payment_status.rank(state))
        if (state not in (payment_status.CREATED, payment_status.PENDING,
                          payment_status.AUTHORIZED, payment_status.CAPTURED)
                or plan._integer(rank) > payment_status.rank(payment_status.CAPTURED)):
            raise plan.CollectionRefused("existing ledger state requires review")
        changes = {k: v for k, v in record.items() if k != "id"}
        operations.append(plan._update(financial.payments, "id", pid, existing,
            (*LEDGER_FIELDS, "refundId", "lastRefundId", "fee", "tax", "razorpayCreatedAt"),
            changes))
    else:
        record["createdAt"] = now
        operations.append(plan._put(financial.payments, "id", record))
    operations.append(plan._check(tables.keys, "orderId", evidence,
        ("kind", "paymentId", "providerOrderId", "paymentAttemptId", "invoiceId",
         "referenceId", "customerId", "amountPaise", "currency", "accountKeyId", "accountMode")))
    return operations


def receipt_matches(asset, invoice, attempt):
    """A timestamp alone cannot distinguish a same-second unpaid preview."""
    kind = asset.get("assetType")
    valid_kind = (kind == "image" or isinstance(kind, str)
                  and kind.startswith("image#v") and kind[7:].isascii()
                  and kind[7:].isdigit() and len(kind[7:]) <= 3
                  and int(kind[7:]) >= 2)
    if (not valid_kind or asset.get("invoiceId") != invoice.get("invoiceId")
            or asset.get("invoiceNumber") != invoice.get("invoiceNumber")
            or asset.get("referenceId") != invoice.get("referenceId")
            or asset.get(RECEIPT_ATTEMPT) != attempt.get("paymentAttemptId")
            or asset.get(RECEIPT_PAYMENT) != attempt.get("verifiedProviderPaymentId")
            or asset.get("contentType") != "image/png"):
        return False
    try:
        if plan._integer(asset.get("generatedAt")) < plan._integer(invoice.get("paidAt")):
            return False
        if not asset.get("s3Key"):
            return False
        customer_receipt.assert_private_key(asset["s3Key"])
    except Exception:
        return False
    return True


def release_after_receipt(*, tables, financial, invoice, attempt, collection, claim,
                          evidence, ledger, asset, customer_slot, now):
    """Release only the exact dues slot after the original paid receipt and ledger.

    The invoice fence and all financial claims remain. A stale callback cannot
    delete a newer customer slot, and a historical migration hold is never
    discharged here. Caller must independently prove the stored asset exists.
    """
    financial.validate(tables, test_only=attempt.get("accountMode") == "test")
    aid, iid = attempt.get("paymentAttemptId"), invoice.get("invoiceId")
    pid = attempt.get("verifiedProviderPaymentId")
    ref, owner = attempt.get("referenceId"), attempt.get("customerId")
    amount, now = plan._integer(attempt.get("amountPaise")), plan._integer(now)
    if (not aid or not iid or not owner or not ref or not isinstance(pid, str)
            or not pid.startswith("pay_") or amount <= 0 or now <= 0
            or attempt.get("checkoutMode") != plan.MODE
            or attempt.get("invoiceId") != iid or attempt.get("invoiceNumber") != invoice.get("invoiceNumber")
            or attempt.get("duePhase") != plan.FINALIZED
            or attempt.get("finalizationStage") != plan.FINALIZED
            or attempt.get("status") != payment_attempt.PAYMENT_PAID
            or attempt.get("providerPaymentId") != pid
            or plan._integer(attempt.get("verifiedCapturedPaise")) != amount
            or RELEASED_AT in attempt or RELEASED_AT in invoice
            or invoice.get(plan.FENCE) != aid or invoice.get("referenceId") != ref
            or invoice.get("contactId") != attempt.get("contactId")
            or invoice.get("customerUuid") != attempt.get("customerUuid")
            or invoice.get("status") != "paid"
            or payment_status.canonical(invoice.get("paymentStatus")) != payment_status.CAPTURED
            or invoice.get("paymentId") != pid or invoice.get("providerPaymentId") != pid
            or order_record.paise_from_rupees(invoice.get("total")) != amount
            or not _unrefunded(invoice) or not _unrefunded(attempt)
            or collection.get("orderId") != order_keys.INVOICE_COLLECT_PREFIX + iid
            or collection.get("kind") != order_keys.INVOICE_COLLECT_KIND
            or collection.get(plan.FENCE) != aid or collection.get("duePhase") != plan.FINALIZED
            or collection.get("paymentAttemptId") != aid or collection.get("providerPaymentId") != pid
            or any(collection.get(k) != attempt.get(k) for k in (
                "invoiceId", "referenceId", "customerId", "customerUuid", "contactId",
                "providerOrderId", "amountPaise", "currency", "accountMode", "accountKeyId"))
            or claim.get("orderId") != order_keys.PROVIDER_PAYMENT_PREFIX + pid
            or claim.get("kind") != plan.PAYMENT_CLAIM_KIND
            or claim.get("invoiceIdRef") != iid or claim.get("paymentAttemptId") != aid
            or claim.get("referenceId") != ref or claim.get("providerTransactionId") != pid
            or claim.get("amountPaise") != amount
            or not _evidence_matches(evidence, attempt, pid)
            or not ledger_matches(ledger, attempt)
            or not receipt_matches(asset, invoice, attempt)
            or customer_slot.get("orderId") != slot.PREFIX + owner
            or customer_slot.get("kind") != slot.KIND or customer_slot.get("customerId") != owner
            or customer_slot.get("paymentAttemptId") != aid or customer_slot.get(slot.DUE_HOLD) != aid
            or customer_slot.get("requestKey") != attempt.get("requestKey")
            or customer_slot.get("phase") != slot.POST_STARTED or slot._historical_hold(customer_slot)):
        raise plan.CollectionRefused("paid original invoice release evidence incomplete")
    refund_fields = ("refundAmountPaise", "refundStatus", "refundIds", "refundId",
                     "lastRefundId", "disputeId", "disputeStatus")
    # InvoiceAssets has a composite key; both key fields must be present in the
    # condition as well as the Key map. No S3 URL is stored or returned here.
    asset_fields = ("assetType", "s3Key", "invoiceNumber", "referenceId", RECEIPT_ATTEMPT,
                    RECEIPT_PAYMENT, "contentType", "generatedAt")
    asset_check = {"ConditionCheck": {
        "TableName": financial.assets,
        "Key": plan._av({"invoiceId": iid, "assetType": asset["assetType"]}),
        **plan._guard(asset, "invoiceId", asset_fields)}}
    return [
        plan._update(tables.invoices, "invoiceId", iid, invoice,
                     (*plan.INVOICE_FIELDS, plan.FENCE, *refund_fields, RELEASED_AT,
                      RECEIPT_OWNER, RECEIPT_TYPE, RECEIPT_ATTEMPT, RECEIPT_PAYMENT),
                     {RELEASED_AT: now, RECEIPT_OWNER: owner, RECEIPT_TYPE: asset["assetType"],
                      RECEIPT_ATTEMPT: aid, RECEIPT_PAYMENT: pid}),
        plan._check(tables.keys, "orderId", collection,
                    (*plan.CLAIM_GUARD, "providerPaymentId", "settledAt")),
        plan._check(tables.keys, "orderId", claim,
                    ("kind", "invoiceIdRef", "paymentAttemptId", "referenceId",
                     "providerTransactionId", "amountPaise")),
        plan._check(tables.keys, "orderId", evidence,
                    ("kind", "paymentId", "providerOrderId", "paymentAttemptId", "invoiceId",
                     "referenceId", "customerId", "amountPaise", "currency", "accountKeyId", "accountMode")),
        plan._check(financial.payments, "id", ledger, (*LEDGER_FIELDS, *refund_fields)),
        asset_check,
        plan._update(tables.attempts, "paymentAttemptId", aid, attempt,
                     (*plan.ATTEMPT_GUARD, "verifiedCapturedPaise", "verifiedProviderPaymentId",
                      RELEASED_AT, "postCapturePending", "postCapturePaymentId",
                      "postCaptureStep", *refund_fields),
                     {RELEASED_AT: now, RECEIPT_TYPE: asset["assetType"],
                      "postCapturePending": "COMPLETED", "postCapturePaymentId": pid,
                      "postCaptureStep": "due_receipt_complete", "postCaptureSettledAt": now,
                      "postCaptureUpdatedAt": now}),
        {"Delete": {**plan._key(tables.keys, "orderId", customer_slot["orderId"]),
                    **plan._guard(customer_slot, "orderId", plan.SLOT_GUARD)}},
    ]
