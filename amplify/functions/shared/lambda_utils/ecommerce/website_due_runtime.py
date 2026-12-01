"""Gated HTTP/webhook adapter for original-invoice payments.

The hard source gate is checked before constructing AWS clients or reading
provider credentials. Never instantiate from browser or webhook fields.
No generic cart/order creation or messaging is invoked by this module.
"""
import json
import os
import time
from types import SimpleNamespace

from lambda_utils import media_paths, shared_tables
from lambda_utils.ecommerce import customer_dues, order_keys
from lambda_utils.ecommerce import website_due_collection as plan
from lambda_utils.ecommerce import website_due_execution as execution
from lambda_utils.ecommerce import website_due_financial as financial

REGION = os.environ.get("AWS_REGION", "us-east-1")
PAYMENTS_TABLE = os.environ.get("PAYMENTS_TABLE", "stack-wecare-digital-PaymentsTable")
MEDIA_BUCKET = os.environ.get("MEDIA_BUCKET", media_paths.BUCKET)
RECEIPT_FUNCTION = "wecare-commerce:live"
ACTIONS = frozenset(("customer-dues-payment-prepare", "customer-dues-payment-resume",
                     "customer-dues-payment-status", "customer-dues-payment-verify",
                     "customer-dues-payment-complete"))


def live_execution():
    if plan.ENABLED is not True:
        raise execution.ExecutionRefused("live dues disabled")
    import boto3
    from lambda_utils.integrations import razorpay_orders, razorpay_due_test
    tables = plan.Tables(shared_tables.invoices_table_name(),
                         shared_tables.commerce_keys_table_name(),
                         shared_tables.payment_attempts_table_name(),
                         shared_tables.contacts_table_name())
    stores = financial.FinancialTables(PAYMENTS_TABLE, shared_tables.invoice_assets_table_name())
    credentials = razorpay_orders._credentials()
    provider = razorpay_due_test.LiveProvider(key_id=credentials["key_id"],
                                              key_secret=credentials["key_secret"])
    db = boto3.resource("dynamodb", region_name=REGION)
    client = boto3.client("dynamodb", region_name=REGION)
    s3 = boto3.client("s3", region_name=REGION)

    def receipt_exists(asset):
        key = asset.get("s3Key")
        if (not isinstance(key, str) or not key.startswith(media_paths.INVOICE_CUSTOMER_IMAGE_PREFIX)
                or not key.endswith(".png")):
            return False
        head = s3.head_object(Bucket=MEDIA_BUCKET, Key=key)
        metadata = head.get("Metadata") or {}
        return (head.get("ContentType") == "image/png" and int(head.get("ContentLength") or 0) > 0
                and metadata.get("invoice-id") == asset.get("invoiceId")
                and metadata.get("asset-type") == asset.get("assetType")
                and metadata.get("invoice-number") == asset.get("invoiceNumber")
                and metadata.get("payment-reference") == asset.get("referenceId")
                and metadata.get("due-attempt-id") == asset.get(financial.RECEIPT_ATTEMPT)
                and metadata.get("due-payment-id") == asset.get(financial.RECEIPT_PAYMENT))

    return execution.LiveExecution(tables=tables, financial_tables=stores, dynamodb=db,
        client=client, provider=provider, now=lambda: int(time.time()),
        receipt_exists=receipt_exists)


def release_preflight():
    """Direct IAM invocation only: no customer record, order or charge created."""
    result = {"contract": plan.VERSION, "recoveryEnabled": plan.ENABLED,
              "initiationEnabled": plan.INITIATION_ENABLED,
              "existingLiveProvider": False, "readOnlyProviderProbe": False}
    if not plan.ENABLED:
        return result
    try:
        import uuid
        runner = live_execution()
        result["existingLiveProvider"] = runner.mode == "live"
        # Random, non-business receipt lookup; never POST or return provider data.
        result["readOnlyProviderProbe"] = runner.provider.find_orders("QA-" + uuid.uuid4().hex) == []
    except Exception:
        pass
    return result


def complete_receipt(runner, owner, invoice_id):
    """Render the existing invoice only after the atomic paid ledger readback.

    The renderer is invoked through the existing internal commerce interface.
    Neither an invoice number nor a signed URL is accepted from a browser.
    """
    current = runner.status(owner, invoice_id)
    if (current.get("status") != execution.PAID
            or current.get("slotReleased") is True):
        return current
    try:
        import boto3
        from boto3.dynamodb.conditions import Key
        result = boto3.client("lambda", region_name=REGION).invoke(
            FunctionName=RECEIPT_FUNCTION, InvocationType="RequestResponse",
            Payload=json.dumps({"rawPath": f"/invoices/{invoice_id}/ensure-image",
                "requestContext": {"http": {"method": "POST"}},
                "pathParameters": {"invoiceId": invoice_id},
                "body": json.dumps({"invoiceId": invoice_id})}).encode())
        if result.get("FunctionError"):
            return current
        reply = json.loads(result["Payload"].read())
        body = json.loads(reply.get("body") or "{}")
        if int(reply.get("statusCode") or 0) != 200 or not body.get("s3Key"):
            return current
        kwargs = {"KeyConditionExpression": Key("invoiceId").eq(invoice_id),
                  "ConsistentRead": True}
        found = []
        for _ in range(10):
            page = runner.assets.query(**kwargs)
            found.extend(a for a in page.get("Items", []) if a.get("s3Key") == body["s3Key"])
            cursor = page.get("LastEvaluatedKey")
            if not cursor:
                break
            kwargs["ExclusiveStartKey"] = cursor
        else:
            return current
        if len(found) != 1 or not isinstance(found[0].get("assetType"), str):
            return current
        return runner.finish_receipt(owner, invoice_id, asset_type=found[0]["assetType"])
    except Exception:
        # Paid is durable. Receipt recovery may be retried without another order.
        return current


def dispatch(owner, body, *, factory=live_execution, complete=complete_receipt):
    """Strict authenticated HTTP action contract, with no provider input authority."""
    if plan.ENABLED is not True:
        return 409, {"error": "DUES_PAYMENT_DISABLED"}
    if not isinstance(body, dict) or body.get("action") not in ACTIONS:
        return 400, {"error": "INVALID_REQUEST"}
    action, iid = body["action"], body.get("invoiceId")
    allowed = {"action", "invoiceId"}
    if action == "customer-dues-payment-prepare":
        allowed |= {"expectedTotalPaise", "collectionSequence"}
    elif action == "customer-dues-payment-resume":
        allowed.add("expectedTotalPaise")
    elif action == "customer-dues-payment-verify":
        allowed |= {"razorpay_order_id", "razorpay_payment_id", "razorpay_signature"}
    if set(body) != allowed or not execution._opaque(iid):
        return 400, {"error": "INVALID_REQUEST"}
    if "expectedTotalPaise" in body and (type(body["expectedTotalPaise"]) is not int
            or not 0 < body["expectedTotalPaise"] <= customer_dues.MAX_AMOUNT_PAISE):
        return 400, {"error": "INVALID_REQUEST"}
    if "collectionSequence" in body and (type(body["collectionSequence"]) is not int
            or body["collectionSequence"] != 0):
        return 400, {"error": "INVALID_REQUEST"}
    try:
        runner = factory()
        if action == "customer-dues-payment-prepare":
            result = runner.prepare(owner, iid, reviewed_paise=body["expectedTotalPaise"],
                                    reviewed_sequence=body["collectionSequence"])
        elif action == "customer-dues-payment-resume":
            result = runner.resume(owner, iid, reviewed_paise=body["expectedTotalPaise"])
        elif action == "customer-dues-payment-verify":
            result = runner.verify_callback(owner, iid, presented_order_id=body["razorpay_order_id"],
                payment_id=body["razorpay_payment_id"], signature=body["razorpay_signature"])
        elif action == "customer-dues-payment-complete":
            return 200, complete(runner, owner, iid)
        else:
            result = runner.recheck(owner, iid)
        # Capture may have completed through an earlier response or callback.
        # Rendering is idempotent, separate from the payment reservation.
        if result.get("status") == execution.PAID:
            return 200, complete(runner, owner, iid)
        return 200, result
    except Exception:
        return 503, {"error": "DUES_UNAVAILABLE"}


def recover_attempt(attempt_id):
    """Scheduled recovery of an exact persisted due attempt; never initiates."""
    if not plan.ENABLED or not execution._opaque(attempt_id):
        return "skipped"
    try:
        runner = live_execution()
        attempt = execution._read(runner.attempts, "paymentAttemptId", attempt_id)
        if (attempt.get("paymentAttemptId") != attempt_id
                or attempt.get("checkoutMode") != plan.MODE
                or not execution._opaque(attempt.get("invoiceId"))
                or not attempt.get("contactId")):
            return "skipped"
        contact = execution._read(runner.contacts, "id", attempt["contactId"])
        owner = customer_dues.owner_from_contact(contact, SimpleNamespace(
            customer_id=attempt["customerId"], phone=contact.get("phone")))
        if owner.customer_uuid != attempt.get("customerUuid"):
            return "errors"
        rows = runner._rows(owner, attempt["invoiceId"])
        if rows["attempt"].get("paymentAttemptId") != attempt_id:
            return "errors"
        result = runner.recheck(owner, attempt["invoiceId"])
        if result.get("status") == execution.PAID:
            result = complete_receipt(runner, owner, attempt["invoiceId"])
            return "reconciled" if result.get("slotReleased") is True else "errors"
        return "no_capture" if result.get("status") == execution.CONFIRMING else "errors"
    except Exception:
        return "errors"


def webhook_capture(order_id, payment_id):
    """Recover only from authenticated provider entities and stored due provenance."""
    if plan.ENABLED is not True:
        return False
    if not execution._opaque(order_id, "order_") or not execution._opaque(payment_id, "pay_"):
        return False
    runner = live_execution()
    payment = runner.provider.read_payment(payment_id)
    if payment.get("order_id") != order_id or payment.get("status") != "captured":
        return False
    order = runner.provider.read_order(order_id)
    ref = order.get("receipt")
    if not isinstance(ref, str) or not order_keys.is_valid_meta_reference_id(ref):
        return False
    payref = order_keys.resolve_payment_reference(runner.keys, ref) or {}
    if payref.get("checkoutMode") != plan.MODE or not payref.get("paymentAttemptId"):
        return False
    attempt = execution._read(runner.attempts, "paymentAttemptId", payref["paymentAttemptId"])
    if (attempt.get("checkoutMode") != plan.MODE or attempt.get("referenceId") != ref
            or attempt.get("paymentAttemptId") != payref["paymentAttemptId"]
            or attempt.get("invoiceId") != payref.get("invoiceId")
            or attempt.get("customerId") != payref.get("customerId")
            or not attempt.get("contactId")):
        return False
    contact = execution._read(runner.contacts, "id", attempt["contactId"])
    owner = customer_dues.owner_from_contact(contact, SimpleNamespace(
        customer_id=attempt["customerId"], phone=contact.get("phone")))
    if owner.customer_uuid != attempt.get("customerUuid"):
        return False
    result = runner.recover_capture(owner, attempt["invoiceId"], order_id=order_id,
                                    payment_id=payment_id)
    if result.get("status") != execution.PAID:
        return False
    # The money/ledger is already committed even if the receipt operation fails.
    complete_receipt(runner, owner, attempt["invoiceId"])
    return True
