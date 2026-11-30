"""Exact statutory invoice acceptance proof for native F003.

A caller-provided invoice ID is only a lookup hint. Require the same paid
attempt, original order, provider capture, amount and engine delivery claim,
plus the exact accepted delivery-log WAMID. Never send or alter an invoice.
"""
from boto3.dynamodb.conditions import Key

from lambda_utils import payment_status
from lambda_utils.ecommerce import order_keys, service_invoice_ledger, website_drop_docs_paid as paid


def confirmed(keys, invoices, delivery, invoice_id, a, order):
    if not isinstance(invoice_id, str) or not invoice_id:
        return False
    invoice = paid._read(invoices, "invoiceId", invoice_id)
    provider = invoice.get("providerPaymentId") or invoice.get("paymentId")
    ref = a.get("referenceId")
    claim = order_keys.resolve_payment_reference(keys, ref) or {}
    if (invoice.get("invoiceId") != invoice_id or not invoice.get("invoiceNumber")
            or invoice.get("referenceId") != ref or provider != a.get("verifiedProviderPaymentId")
            or invoice.get("orderId") != a.get("providerOrderId")
            or invoice.get("internalOrderId") != order.get("orderId")
            or invoice.get("orderNumber") != order.get("orderNumber")
            or invoice.get("contactId") != a.get("contactId") or not a.get("contactId")
            or invoice.get("customerPhone") != a.get("customerPhone") or not a.get("customerPhone")
            or payment_status.canonical(invoice.get("paymentStatus") or invoice.get("status")) != payment_status.CAPTURED
            or invoice.get("currency", "INR") != "INR"
            or service_invoice_ledger._paise(invoice.get("total")) != paid._integer(a.get("amountPaise"))
            or claim.get("paymentAttemptId") != a.get("paymentAttemptId")
            or claim.get("customerId") != a.get("customerId")
            or claim.get("websiteForm") != paid.VERSION
            or claim.get(paid.HASH_FIELD) != a.get(paid.HASH_FIELD)):
        return False
    if a.get("invoiceId") and a["invoiceId"] != invoice_id:
        return False
    proof = order_keys.resolve_invoice_delivery(keys, invoice_id, channel="whatsapp") or {}
    mid = proof.get("waMessageId")
    if (proof.get("invoiceId") != invoice_id or proof.get("channel") != "whatsapp"
            or proof.get("deliveryStatus") != order_keys.DELIVERY_CONFIRMED
            or not isinstance(mid, str) or not mid.startswith("wamid.")):
        return False
    # Bounded strong reads of only this invoice. If evidence is missing or too
    # old for this bounded window, hold for reconciliation rather than infer.
    page = delivery.query(KeyConditionExpression=Key("invoiceId").eq(invoice_id),
                          ConsistentRead=True, ScanIndexForward=False, Limit=50)
    return any(row.get("invoiceId") == invoice_id and row.get("channel") == "whatsapp"
               and row.get("waMessageId") == mid and row.get("contactId") == a["contactId"]
               and row.get("toNumber") == a["customerPhone"] and row.get("imageS3Key")
               and row.get("status") in ("accepted", "sent", "delivered", "read")
               for row in page.get("Items", []))
