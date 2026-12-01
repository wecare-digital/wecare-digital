"""Dedicated original-invoice execution.

TestExecution remains isolated. LiveExecution is available only behind the
hard source gate; trusted runtime factories supply stores and pinned credentials.
The provider, stores, receipt proof and account mode are never request fields.
"""
from types import SimpleNamespace
import re

from lambda_utils import payment_status, receipt_links
from lambda_utils.ecommerce import customer_dues, customer_checkout_slot as slot
from lambda_utils.ecommerce import order_keys, payment_attempt, website_due_collection as plan
from lambda_utils.ecommerce import website_due_financial as financial

READY = "CHECKOUT_OPTIONS_READY"
REVIEW = "DUES_RECONCILIATION_REQUIRED"
CONFIRMING = "DUES_PAYMENT_CONFIRMING"
PAID = "ORIGINAL_INVOICE_PAID"
CAPTURE_PREFIX = financial.CAPTURE_PREFIX
CAPTURE_KIND = financial.CAPTURE_KIND


class ExecutionRefused(RuntimeError):
    pass


def _opaque(value, prefix=""):
    return (isinstance(value, str) and value.startswith(prefix)
            and bool(re.fullmatch(r"[A-Za-z0-9_-]{1,128}", value)))


def _read(table, name, value):
    return table.get_item(Key={name: value}, ConsistentRead=True).get("Item") or {}


def _review():
    return {"status": REVIEW, "paymentAvailable": False}


def _confirming():
    return {"status": CONFIRMING, "paymentAvailable": False}


class _Execution:
    """Execute the original-invoice plans under a pinned merchant account.

    A transaction with an uncertain response never grants a provider POST.
    The only create call is after an acknowledged POST-fence transaction.
    A recoverer reads the original immutable receipt and never creates anew
    after POST_STARTED. All provider reads use the same pinned session.
    """

    def __init__(self, *, mode, tables, financial_tables, dynamodb, client, provider, now,
                 receipt_exists):
        if (mode not in ("test", "live") or getattr(provider, "mode", None) != mode
                or not plan._account(getattr(provider, "key_id", None), mode)
                or mode == "live" and plan.ENABLED is not True):
            raise ExecutionRefused("matching enabled provider required")
        try:
            financial_tables.validate(tables, test_only=mode == "test")
        except plan.CollectionRefused as exc:
            raise ExecutionRefused("collection stores unavailable") from exc
        names = (tables.invoices, tables.keys, tables.attempts, tables.contacts,
                 financial_tables.payments, financial_tables.assets)
        if mode == "live" and any(n.startswith("wecare-dues-test-") for n in names):
            raise ExecutionRefused("test stores cannot be used in live mode")
        self.mode = mode
        if not callable(receipt_exists):
            raise ExecutionRefused("isolated receipt proof required")
        self.financial_tables, self.receipt_exists = financial_tables, receipt_exists
        self.tables, self.client, self.provider, self.now = tables, client, provider, now
        self.invoices = dynamodb.Table(tables.invoices)
        self.contacts = dynamodb.Table(tables.contacts)
        self.keys = dynamodb.Table(tables.keys)
        self.attempts = dynamodb.Table(tables.attempts)
        self.payments = dynamodb.Table(financial_tables.payments)
        self.assets = dynamodb.Table(financial_tables.assets)

    def _write(self, operations):
        self.client.transact_write_items(TransactItems=operations)

    def _owner_invoice(self, owner, invoice_id):
        if not _opaque(invoice_id):
            raise ExecutionRefused("invalid invoice")
        contact = _read(self.contacts, "id", owner.contact_id)
        actual = customer_dues.owner_from_contact(contact, SimpleNamespace(
            customer_id=owner.customer_id, phone=owner.phone))
        if actual != owner:
            raise ExecutionRefused("owner changed")
        invoice = _read(self.invoices, "invoiceId", invoice_id)
        if (invoice.get("invoiceId") != invoice_id
                or invoice.get("contactId") != owner.contact_id
                or invoice.get("customerUuid") != owner.customer_uuid
                or not customer_dues._same_full_phone(invoice.get("customerPhone"), owner.phone)):
            raise ExecutionRefused("invoice unavailable")
        return invoice

    def _rows(self, owner, invoice_id):
        invoice = self._owner_invoice(owner, invoice_id)
        aid = invoice.get(plan.FENCE)
        if not _opaque(aid):
            raise ExecutionRefused("no bound collection")
        attempt = _read(self.attempts, "paymentAttemptId", aid)
        if (attempt.get("paymentAttemptId") != aid
                or attempt.get("checkoutMode") != plan.MODE
                or attempt.get("customerId") != owner.customer_id
                or attempt.get("customerUuid") != owner.customer_uuid
                or attempt.get("contactId") != owner.contact_id
                or attempt.get("invoiceId") != invoice_id
                or attempt.get("referenceId") != invoice.get("referenceId")
                or attempt.get("accountKeyId") != self.provider.key_id
                or attempt.get("accountMode") != self.mode):
            raise ExecutionRefused("collection unavailable")
        claim = _read(self.keys, "orderId", order_keys.INVOICE_COLLECT_PREFIX + invoice_id)
        customer_slot = _read(self.keys, "orderId", slot.PREFIX + owner.customer_id)
        payref = order_keys.resolve_payment_reference(self.keys, attempt["referenceId"]) or {}
        return dict(tables=self.tables, invoice=invoice, attempt=attempt, claim=claim,
                    customer_slot=customer_slot, payref=payref)

    def _lookup(self, reference):
        # The provider contract returns a COMPLETE exact-receipt list or raises.
        # A missing list, duplicate or nonmatching record must not grant POST.
        orders = self.provider.find_orders(reference)
        if not isinstance(orders, list) or len(orders) > 1:
            raise ExecutionRefused("ambiguous provider receipt")
        if not orders:
            return None
        order = orders[0]
        if not isinstance(order, dict) or order.get("receipt") != reference:
            raise ExecutionRefused("unexpected receipt")
        return order

    def _order(self, rows, order):
        attempt = rows["attempt"]
        notes = order.get("notes") if isinstance(order, dict) else None
        if (not isinstance(notes, dict)
                or notes.get("purpose") != plan.MODE
                or notes.get("referenceId") != attempt["referenceId"]
                or notes.get("paymentAttemptId") != attempt["paymentAttemptId"]
                or notes.get("invoiceId") != attempt["invoiceId"]
                or not _opaque(order.get("id"), "order_")
                or order.get("receipt") != attempt["referenceId"]
                or order.get("currency") != "INR"
                or plan._integer(order.get("amount")) != plan._integer(attempt["amountPaise"])
                or order.get("partial_payment", False) is not False):
            raise ExecutionRefused("provider order not bound to this collection")
        return order

    def prepare(self, owner, invoice_id, *, reviewed_paise, reviewed_sequence):
        """Reserve once, then drive the single acknowledged provider-create right."""
        if self.mode == "live" and not plan.INITIATION_ENABLED:
            return _review()
        try:
            if plan._integer(reviewed_sequence) != 0:
                return _review()
            invoice = self._owner_invoice(owner, invoice_id)
            if plan.FENCE in invoice:
                return self.resume(owner, invoice_id, reviewed_paise=reviewed_paise)
            plan.eligible(invoice, owner, reviewed_paise=reviewed_paise,
                          reviewed_sequence=reviewed_sequence)
            # No adoption of an older provider order solely by its receipt.
            if self._lookup(invoice["referenceId"]) is not None:
                return _review()
            operations = plan.reservation_plan(
                tables=self.tables, invoices=self.invoices, contacts=self.contacts,
                keys=self.keys, attempts=self.attempts, owner=owner, invoice_id=invoice_id,
                reviewed_paise=reviewed_paise, reviewed_sequence=reviewed_sequence,
                now=self.now(), configuration_name="website-due-" + self.mode,
                account_key_id=self.provider.key_id, account_mode=self.mode,
                attempt_id=payment_attempt.new_payment_attempt_id())
            self._write(operations)
        except Exception:
            # Including a lost response: do not POST or retry the transaction here.
            return _review()
        return self.resume(owner, invoice_id, reviewed_paise=reviewed_paise)

    def resume(self, owner, invoice_id, *, reviewed_paise):
        """The same order, or review. Never a new order after POST_STARTED."""
        try:
            rows = self._rows(owner, invoice_id)
            a = rows["attempt"]
            if plan._integer(reviewed_paise) != plan._integer(a["amountPaise"]):
                return _review()
            if a.get("duePhase") == plan.FINALIZED:
                return self._paid_status(rows)
            if a.get("duePhase") == slot.RESERVED:
                if self.mode == "live" and not plan.INITIATION_ENABLED:
                    return _review()
                # Existing order before any acknowledged create right is suspicious.
                if self._lookup(a["referenceId"]) is not None:
                    return _review()
                self._write(plan.provider_post_plan(**rows))
                # This statement runs ONLY if the transaction returned successfully.
                # A timeout in this call or in create_order leaves POST_STARTED.
                self.provider.create_order(amount_paise=plan._integer(a["amountPaise"]),
                    receipt=a["referenceId"], notes={"purpose": plan.MODE,
                        "referenceId": a["referenceId"],
                        "paymentAttemptId": a["paymentAttemptId"], "invoiceId": invoice_id})
                rows = self._rows(owner, invoice_id)
                a = rows["attempt"]
            if a.get("duePhase") == slot.POST_STARTED:
                order = self._lookup(a["referenceId"])
                if order is None:
                    return _confirming()
                self._order(rows, order)
                self._write(plan.gateway_binding_plan(**rows, provider_order=order,
                    verified_account_key_id=self.provider.key_id, verified_account_mode=self.mode,
                    now=self.now()))
                rows = self._rows(owner, invoice_id)
                a = rows["attempt"]
            if a.get("duePhase") != "BOUND":
                return _review()
            return self._bound_status(rows)
        except Exception:
            # The durable lock survives all uncertainty. No CTA on an error.
            return _confirming()

    def _bound_status(self, rows, *, presented_payment_id=None, allow_options=True):
        a = rows["attempt"]
        oid = a.get("providerOrderId")
        if not _opaque(oid, "order_"):
            return _review()
        binding = order_keys.resolve_gateway_order(self.keys, oid) or {}
        order = self._order(rows, self.provider.read_order(oid))
        if order.get("id") != oid:
            return _review()
        if (binding.get("kind") != "GATEWAY_ORDER_BINDING"
                or binding.get("checkoutMode") != plan.MODE
                or binding.get("paymentAttemptId") != a["paymentAttemptId"]
                or binding.get("customerId") != a["customerId"]
                or binding.get("invoiceId") != a["invoiceId"]
                or binding.get("referenceId") != a["referenceId"]
                or binding.get("gatewayOrderId") != oid
                or binding.get("requestKey") != a["requestKey"]
                or binding.get("currency") != "INR"
                or binding.get("accountKeyId") != self.provider.key_id
                or binding.get("accountMode") != self.mode
                or plan._integer(binding.get("amountPaise")) != plan._integer(a["amountPaise"])):
            return _review()
        payments = self.provider.read_payments(oid)
        count = order.get("attempts")
        if (not isinstance(payments, list) or type(count) is not int
                or not 0 <= count <= 100 or len(payments) != count):
            return _confirming()
        amount = plan._integer(a["amountPaise"])
        seen, captured = set(), []
        for p in payments:
            if (not isinstance(p, dict) or not _opaque(p.get("id"), "pay_")
                    or p["id"] in seen or p.get("order_id") != oid
                    or p.get("currency") != "INR" or plan._integer(p.get("amount")) != amount):
                return _review()
            seen.add(p["id"])
            if p.get("status") == "captured":
                captured.append(p["id"])
        if len(captured) > 1:
            return _review()
        if captured:
            if presented_payment_id and presented_payment_id != captured[0]:
                return _review()
            p = self.provider.read_payment(captured[0])
            if p.get("id") != captured[0]:
                return _review()
            return self._settle(rows, binding, order, p)
        if presented_payment_id:
            # A callback is never permission to open another modal.
            return _confirming()
        # Revalidate the complete persisted collection before exposing options.
        # _collection_binding is for pre-bind phases; use exact current fields here.
        claim, customer_slot, payref, invoice = (rows[k] for k in
            ("claim", "customer_slot", "payref", "invoice"))
        if (a.get("status") != payment_attempt.PAYMENT_PENDING
                or a.get("duePhase") != "BOUND"
                or a.get("invoiceSnapshotHash") != plan._snapshot_hash(invoice)
                or invoice.get(plan.FENCE) != a["paymentAttemptId"]
                or claim.get("kind") != order_keys.INVOICE_COLLECT_KIND
                or claim.get(plan.FENCE) != a["paymentAttemptId"]
                or claim.get("duePhase") != "BOUND"
                or payref.get("kind") != "PAYMENT_REFERENCE"
                or customer_slot.get("kind") != slot.KIND
                or customer_slot.get("customerId") != a["customerId"]
                or customer_slot.get(slot.DUE_HOLD) != a["paymentAttemptId"]
                or customer_slot.get("paymentAttemptId") != a["paymentAttemptId"]
                or customer_slot.get("requestKey") != a["requestKey"]
                or customer_slot.get("phase") != slot.POST_STARTED
                or slot._historical_hold(customer_slot)):
            return _review()
        for row in (claim, payref):
            if any(row.get(f) != a.get(f) for f in ("customerId", "customerUuid",
                    "contactId", "invoiceId", "referenceId", "paymentAttemptId",
                    "checkoutMode", "collectionSeq", "amountPaise", "currency",
                    "accountKeyId", "accountMode", "invoiceSnapshotHash", "providerOrderId")):
                return _review()
        if (allow_options and (self.mode == "test" or plan.INITIATION_ENABLED)
                and order.get("status") in ("created", "attempted")
                and plan._integer(order.get("amount_paid")) == 0
                and plan._integer(order.get("amount_due")) == amount
                and all(p.get("status") == "failed" for p in payments)):
            return {"status": READY, "paymentAvailable": True,
                    "options": {"keyId": self.provider.key_id, "orderId": oid,
                        "amountPaise": amount, "currency": "INR",
                        "paymentAttemptId": a["paymentAttemptId"]}}
        return _confirming()

    def _capture_evidence(self, rows, order, payment):
        a = rows["attempt"]
        amount = plan._integer(a["amountPaise"])
        pid = payment.get("id")
        if (not _opaque(pid, "pay_") or payment.get("order_id") != order.get("id")
                or payment.get("status") != "captured" or payment.get("captured") is not True
                or payment.get("currency") != "INR"
                or plan._integer(payment.get("amount")) != amount
                or plan._integer(payment.get("amount_refunded")) != 0):
            raise ExecutionRefused("payment not proven captured")
        # This is evidence, not an invoice-paid or ledger mutation. Retain it
        # even when the settlement transaction loses a condition.
        row = {"orderId": CAPTURE_PREFIX + pid, "kind": CAPTURE_KIND,
               "paymentId": pid, "providerOrderId": order["id"],
               "paymentAttemptId": a["paymentAttemptId"], "invoiceId": a["invoiceId"],
               "referenceId": a["referenceId"], "customerId": a["customerId"],
               "amountPaise": amount, "currency": "INR",
               "accountKeyId": self.provider.key_id, "accountMode": self.mode}
        existing = _read(self.keys, "orderId", row["orderId"])
        if not existing:
            try:
                self._write([plan._put(self.tables.keys, "orderId", row)])
            except Exception:
                existing = _read(self.keys, "orderId", row["orderId"])
                if not existing:
                    raise
        if existing and any(existing.get(k) != v for k, v in row.items()):
            raise ExecutionRefused("capture evidence conflicts")
        return row

    def _settle(self, rows, binding, order, payment):
        evidence = self._capture_evidence(rows, order, payment)
        try:
            ledger = _read(self.payments, "id", payment["id"])
            self._write(financial.settlement_with_ledger(financial=self.financial_tables,
                existing_ledger=ledger, evidence=evidence, **rows, binding=binding, order=order,
                payment=payment, verified_account_key_id=self.provider.key_id,
                verified_account_mode=self.mode, now=self.now()))
        except Exception:
            # May have committed despite the response. Read durable state, not
            # the provider response alone, before returning paid.
            pass
        a = rows["attempt"]
        latest = {**rows,
            "invoice": _read(self.invoices, "invoiceId", a["invoiceId"]),
            "attempt": _read(self.attempts, "paymentAttemptId", a["paymentAttemptId"]),
            "claim": _read(self.keys, "orderId", rows["claim"]["orderId"])}
        return self._paid_status(latest)

    def _paid_status(self, rows):
        a, invoice, collection = rows["attempt"], rows["invoice"], rows["claim"]
        pid = a.get("verifiedProviderPaymentId")
        if (a.get("duePhase") != plan.FINALIZED or a.get("finalizationStage") != plan.FINALIZED
                or a.get("status") != payment_attempt.PAYMENT_PAID
                or not _opaque(pid, "pay_") or a.get("providerPaymentId") != pid
                or invoice.get("invoiceId") != a.get("invoiceId")
                or invoice.get("invoiceNumber") != a.get("invoiceNumber")
                or invoice.get("referenceId") != a.get("referenceId")
                or invoice.get("contactId") != a.get("contactId")
                or invoice.get("customerUuid") != a.get("customerUuid")
                or invoice.get(plan.FENCE) != a.get("paymentAttemptId")
                or invoice.get("status") != "paid"
                or payment_status.canonical(invoice.get("paymentStatus")) != payment_status.CAPTURED
                or invoice.get("paymentId") != pid or invoice.get("providerPaymentId") != pid
                or collection.get("duePhase") != plan.FINALIZED
                or collection.get("paymentAttemptId") != a.get("paymentAttemptId")
                or collection.get("providerPaymentId") != pid):
            return _confirming()
        amount = plan._integer(a.get("amountPaise"))
        if (amount <= 0 or plan._integer(a.get("verifiedCapturedPaise")) != amount
                or customer_dues.order_record.paise_from_rupees(invoice.get("total")) != amount):
            return _review()
        claim = _read(self.keys, "orderId", order_keys.PROVIDER_PAYMENT_PREFIX + pid)
        evidence = _read(self.keys, "orderId", CAPTURE_PREFIX + pid)
        if (claim.get("kind") != plan.PAYMENT_CLAIM_KIND
                or claim.get("invoiceIdRef") != a["invoiceId"]
                or claim.get("referenceId") != a["referenceId"]
                or claim.get("paymentAttemptId") != a["paymentAttemptId"]
                or claim.get("providerTransactionId") != pid
                or claim.get("amountPaise") != amount
                or evidence.get("kind") != CAPTURE_KIND
                or evidence.get("paymentId") != pid
                or evidence.get("providerOrderId") != a.get("providerOrderId")
                or evidence.get("invoiceId") != a["invoiceId"]
                or evidence.get("referenceId") != a["referenceId"]
                or evidence.get("customerId") != a["customerId"]
                or evidence.get("paymentAttemptId") != a["paymentAttemptId"]
                or evidence.get("amountPaise") != amount
                or evidence.get("currency") != "INR"
                or evidence.get("accountKeyId") != self.provider.key_id
                or evidence.get("accountMode") != self.mode):
            return _confirming()
        ledger = _read(self.payments, "id", pid)
        if not financial.ledger_matches(ledger, a) or not financial._unrefunded(invoice):
            return _confirming()
        receipt_ready = False
        asset_type = a.get("websiteDueReceiptAssetType")
        released = plan._integer(a[financial.RELEASED_AT]) if financial.RELEASED_AT in a else 0
        if released > 0 and isinstance(asset_type, str):
            asset = self.assets.get_item(Key={"invoiceId": a["invoiceId"], "assetType": asset_type},
                                         ConsistentRead=True).get("Item") or {}
            receipt_ready = financial.receipt_matches(asset, invoice, a) and self.receipt_exists(asset)
        return {"status": PAID, "paymentAvailable": False,
                "invoiceId": a["invoiceId"], "invoiceNumber": a["invoiceNumber"],
                "amountPaise": amount, "currency": "INR",
                "receiptAvailable": bool(receipt_ready), "slotReleased": released > 0}

    def finish_receipt(self, owner, invoice_id, *, asset_type):
        """Isolated operator completes the exact rendered paid receipt."""
        try:
            rows = self._rows(owner, invoice_id)
            invoice, attempt = rows["invoice"], rows["attempt"]
            if self._paid_status(rows).get("status") != PAID:
                return _confirming()
            if financial.RELEASED_AT in attempt:
                return self._paid_status(rows)
            pid = attempt["verifiedProviderPaymentId"]
            asset = self.assets.get_item(
                Key={"invoiceId": invoice_id, "assetType": asset_type},
                ConsistentRead=True).get("Item") or {}
            if not financial.receipt_matches(asset, invoice, attempt) or not self.receipt_exists(asset):
                return _confirming()
            # A refund/dispute may have landed while the paid rendition was
            # generated. Require fresh provider readback as well as the
            # conditional local ledger/receipt/invoice checks below.
            order = self._order(rows, self.provider.read_order(attempt["providerOrderId"]))
            payment = self.provider.read_payment(pid)
            amount = plan._integer(attempt["amountPaise"])
            if (order.get("id") != attempt["providerOrderId"] or order.get("status") != "paid"
                    or plan._integer(order.get("amount_paid")) != amount
                    or plan._integer(order.get("amount_due")) != 0
                    or payment.get("id") != pid or payment.get("status") != "captured"
                    or payment.get("captured") is not True
                    or payment.get("order_id") != order["id"] or payment.get("currency") != "INR"
                    or plan._integer(payment.get("amount")) != amount
                    or plan._integer(payment.get("amount_refunded")) != 0):
                return _confirming()
            operations = financial.release_after_receipt(
                tables=self.tables, financial=self.financial_tables, invoice=invoice,
                attempt=attempt, collection=rows["claim"],
                claim=_read(self.keys, "orderId", order_keys.PROVIDER_PAYMENT_PREFIX + pid),
                evidence=_read(self.keys, "orderId", CAPTURE_PREFIX + pid),
                ledger=_read(self.payments, "id", pid), asset=asset,
                customer_slot=rows["customer_slot"], now=self.now())
            try:
                self._write(operations)
            except Exception:
                pass  # Read back the committed release, not the request's result.
            return self._paid_status(self._rows(owner, invoice_id))
        except Exception:
            return _confirming()

    def download_receipt(self, owner, invoice_id, *, signer):
        """Read-only isolated download; sign only the exact settled asset.

        The injected signer is a trusted test-environment service, not a
        request field. Production customer-invoice IAM and routing are separate.
        """
        try:
            rows = self._rows(owner, invoice_id)
            status = self._paid_status(rows)
            if status.get("status") != PAID or status.get("receiptAvailable") is not True:
                return {"available": False}
            a, invoice = rows["attempt"], rows["invoice"]
            asset = self.assets.get_item(Key={"invoiceId": invoice_id,
                "assetType": a["websiteDueReceiptAssetType"]}, ConsistentRead=True).get("Item") or {}
            if not financial.receipt_matches(asset, invoice, a) or not self.receipt_exists(asset):
                return {"available": False}
            # Owner, invoice, payment and asset have been independently read.
            # Never forward a caller-provided S3 key or a stored signed URL.
            url = receipt_links.assert_not_permanent(signer(asset["s3Key"], invoice["invoiceNumber"]))
            if not isinstance(url, str) or not url.startswith("https://"):
                return {"available": False}
            return {"available": True, "url": url}
        except Exception:
            return {"available": False}

    def recover_capture(self, owner, invoice_id, *, order_id, payment_id):
        """Webhook-style recovery in isolated test mode; never has a POST right."""
        try:
            if not _opaque(order_id, "order_") or not _opaque(payment_id, "pay_"):
                return _review()
            rows = self._rows(owner, invoice_id)
            a = rows["attempt"]
            if a.get("duePhase") == plan.FINALIZED:
                return self._paid_status(rows) if a.get("verifiedProviderPaymentId") == payment_id else _review()
            if a.get("duePhase") == slot.POST_STARTED:
                order = self._lookup(a["referenceId"])
                if order is None or order.get("id") != order_id:
                    return _confirming()
                self._order(rows, order)
                self._write(plan.gateway_binding_plan(**rows, provider_order=order,
                    verified_account_key_id=self.provider.key_id,
                    verified_account_mode=self.mode, now=self.now()))
                rows = self._rows(owner, invoice_id)
                a = rows["attempt"]
            if a.get("duePhase") != "BOUND" or a.get("providerOrderId") != order_id:
                return _confirming()
            return self._bound_status(rows, presented_payment_id=payment_id)
        except Exception:
            return _confirming()

    def verify_callback(self, owner, invoice_id, *, presented_order_id, payment_id, signature):
        """Signature is a trigger; independently read and prove the capture."""
        try:
            rows = self._rows(owner, invoice_id)
            a = rows["attempt"]
            if (not _opaque(presented_order_id, "order_")
                    or presented_order_id != a.get("providerOrderId")
                    or not _opaque(payment_id, "pay_")
                    or not self.provider.verify_signature(presented_order_id, payment_id, signature)):
                return _review()
            if a.get("duePhase") == plan.FINALIZED:
                return self._paid_status(rows) if a.get("verifiedProviderPaymentId") == payment_id else _review()
            if a.get("duePhase") != "BOUND":
                return _confirming()
            return self._bound_status(rows, presented_payment_id=payment_id)
        except Exception:
            return _confirming()

    def recheck(self, owner, invoice_id):
        """Recover an existing capture without acquiring any provider POST right.

        Used for manual status checks and the scheduled recovery worker, including
        when new initiation is disabled. A RESERVED attempt remains read-only.
        """
        try:
            rows = self._rows(owner, invoice_id)
            a = rows["attempt"]
            if a.get("duePhase") == plan.FINALIZED:
                return self._paid_status(rows)
            if a.get("duePhase") == slot.POST_STARTED:
                order = self._lookup(a["referenceId"])
                if order is None:
                    return self.status(owner, invoice_id)
                self._order(rows, order)
                self._write(plan.gateway_binding_plan(**rows, provider_order=order,
                    verified_account_key_id=self.provider.key_id,
                    verified_account_mode=self.mode, now=self.now()))
                rows = self._rows(owner, invoice_id)
                a = rows["attempt"]
            if a.get("duePhase") == "BOUND":
                result = self._bound_status(rows, allow_options=False)
                if result.get("status") != CONFIRMING:
                    return result
            return self.status(owner, invoice_id)
        except Exception:
            # An unavailable provider or raced transaction never permits a new POST.
            return _confirming()

    def status(self, owner, invoice_id):
        """Read only; never creates, binds, settles, or returns a payment option."""
        try:
            rows = self._rows(owner, invoice_id)
            if rows["attempt"].get("duePhase") == plan.FINALIZED:
                return self._paid_status(rows)
            a, held = rows["attempt"], rows["customer_slot"]
            amount = plan._integer(a.get("amountPaise"))
            can_resume = ((self.mode == "test" or plan.INITIATION_ENABLED)
                          and a.get("duePhase") in (slot.RESERVED, slot.POST_STARTED, "BOUND")
                          and held.get(slot.DUE_HOLD) == a["paymentAttemptId"]
                          and held.get("paymentAttemptId") == a["paymentAttemptId"]
                          and held.get("customerId") == a["customerId"]
                          and held.get("requestKey") == a["requestKey"]
                          and not slot._historical_hold(held) and amount > 0)
            return {**_confirming(), "invoiceId": invoice_id,
                    "amountPaise": amount, "currency": "INR", "resumeAvailable": bool(can_resume)}
        except Exception:
            return _review()


class TestExecution(_Execution):
    def __init__(self, **trusted):
        super().__init__(mode="test", **trusted)


class LiveExecution(_Execution):
    def __init__(self, **trusted):
        if plan.ENABLED is not True:
            raise ExecutionRefused("live dues are disabled")
        super().__init__(mode="live", **trusted)
