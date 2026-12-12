"""Website F004: a note bound to one paid existing-order service.

Only authenticated checkout can reserve a form. The immutable per-click reservation
and conditional per-order active pointer precede any payable message. A lost send
response never frees that pointer. The paid invoice hook uses one FlowSubmission
claim per attempt, not a fabricated Meta message or a second order.
"""
from __future__ import annotations

import hashlib
import json
import re
import time
from typing import Any
from dataclasses import dataclass

from lambda_utils import canonical_flows, contact_key, contact_store, flow_completion, shared_tables
from lambda_utils.ecommerce import customer_checkout_slot, finalization, order_keys, payment_attempt, website_pickup

VERSION = "F004-website-v1"
SERVICE = "SUBMIT_REQUEST"
CAPABILITY = "submit_request"
CLOSED_REQUEST_STATUSES = frozenset(("closed", "cancelled"))
KEY_RE = re.compile(r"[a-f0-9]{32}")
NOTE_LIMIT = 300
PROVIDER_RECHECK_SECONDS = 30


@dataclass(frozen=True)
class WebsiteRequestSpec:
    version: str
    service: str
    capability: str
    key_prefix: str
    token_prefix: str
    label: str
    reference_prefix: str
    flow_code: str
    flow_name: str
    flow_type: str


APPLICATION_VERSION = "application-v1"
SUBMIT = WebsiteRequestSpec(VERSION, SERVICE, CAPABILITY, "WEBF004", "website:f004:",
                            "Submit Request", "WD-SR", "01.WD_SR", "WD-F004-Submit-Request", "form_submit")
AMENDMENT = WebsiteRequestSpec("F005-website-v1", "REQUEST_AMENDMENT", "amend_request",
                               "WEBF005", "website:f005:", "Request Amendment",
                               "WD-AMD", "WD_AMEND", "WD-F004-Request-Amendment", "amendment")
PICKUP = WebsiteRequestSpec(website_pickup.VERSION, "REQUEST_PICKUP", "request_pickup",
                            "WEBPICKUP", "website:pickup:", "Pickup Request",
                            "WD-PU", "WD-F005-Pick-Up-Request", "Pickup Request", "pickup_request")
SPECS = {spec.service: spec for spec in (SUBMIT, AMENDMENT, PICKUP)}


def _non_submit_sku(spec):
    return "RAM5Q8K4" if spec is AMENDMENT else website_pickup.SKU if spec is PICKUP else ""


def _pickup_fields(attempt, note):
    fields = website_pickup.clean(attempt.get("websitePickup"))
    if fields["package_description"] != note:
        raise ValueError("INVALID_PICKUP_FIELDS")
    return fields


def _pickup_saved_matches(saved, attempt):
    try:
        fields = _pickup_fields(attempt, clean_note(attempt.get("websiteRequestNote")))
        stored_form = json.loads(saved.get("formData") or "")
        return (isinstance(stored_form, dict)
                and all(stored_form.get(k) == v for k, v in fields.items())
                and saved.get("serviceCode") == PICKUP.service)
    except (ValueError, TypeError):
        return False


def clean_existing_request(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("INVALID_EXISTING_REQUEST")
    if not value.strip() or len(value.encode("utf-16-le")) // 2 > 100:
        raise ValueError("INVALID_EXISTING_REQUEST")
    return value.strip()


def amendment_parent(candidate, *, owner, contact_id, order_id):
    """Do not link a typed reference to a foreign request or a different order."""
    if (not isinstance(candidate, dict) or not candidate.get("submissionId")
            or candidate.get("orderId") != order_id
            or candidate.get("flowCode") != SUBMIT.flow_code):
        return {}
    row_owner = candidate.get("customerId")
    if row_owner:
        return candidate if row_owner == owner else {}
    return candidate if contact_id and candidate.get("contactId") == contact_id else {}


def clean_note(value: Any) -> str:
    if not isinstance(value, str):
        raise ValueError("NOTE_REQUIRED")
    value = value.strip()
    # Count UTF-16 code units, exactly the browser maxlength contract.
    if not value or len(value.encode("utf-16-le")) // 2 > NOTE_LIMIT:
        raise ValueError("INVALID_NOTE")
    return value


def valid_key(value: Any) -> bool:
    return isinstance(value, str) and KEY_RE.fullmatch(value) is not None


def _read(table, key_name, key):
    return table.get_item(Key={key_name: key}, ConsistentRead=True).get("Item") or {}


def _pointer_id(order_id, spec=SUBMIT):
    return spec.key_prefix + "#" + order_id


def _click_id(owner, key, spec=SUBMIT):
    return spec.key_prefix + "KEY#" + owner + "#" + key


def _owned_pointer(keys, owner, order_id, number, spec=SUBMIT):
    row = _read(keys, "orderId", _pointer_id(order_id, spec))
    if row and (row.get("kind") != spec.version or row.get("customerId") != owner
                or row.get("selectedOrderId") != order_id or row.get("selectedOrderNumber") != number):
        raise RuntimeError("F004 pointer ownership mismatch")
    return row


def _owned_attempt(attempts, pointer, spec=SUBMIT):
    aid = str(pointer.get("paymentAttemptId") or "")
    row = _read(attempts, "paymentAttemptId", aid) if aid else {}
    if row and (row.get("websiteForm") != spec.version
                or row.get("customerId") != pointer.get("customerId")
                or row.get("selectedOrderId") != pointer.get("selectedOrderId")
                or row.get("selectedOrderNumber") != pointer.get("selectedOrderNumber")
                or row.get("websiteRequestKey") != pointer.get("requestKey")
                or row.get("serviceCode") != spec.service
                or (spec is not SUBMIT and (row.get("serviceSku") != _non_submit_sku(spec)
                                           or row.get("flowCapability") != spec.capability))
                or row.get("singleOrderService") is not True):
        raise RuntimeError("F004 attempt ownership mismatch")
    if row and spec is PICKUP:
        _pickup_fields(row, clean_note(row.get("websiteRequestNote")))
    return row


def is_saved_website_request(row, spec=None):
    aid = row.get("paymentAttemptId")
    candidates = (spec,) if spec is not None else tuple(SPECS.values())
    return bool(isinstance(aid, str) and aid and row.get("channel") == flow_completion.CHANNEL_WEBSITE
                and any(row.get("flowToken") == candidate.token_prefix + aid
                        and (candidate is SUBMIT or row.get("flowCode") == candidate.flow_code)
                        for candidate in candidates))


def _request_saved(submissions, attempt, *, owner, order_id, number, spec=SUBMIT):
    sid = str(attempt.get("websiteSubmissionId") or "")
    saved = _read(submissions, "submissionId", sid) if sid else {}
    return (is_saved_website_request(saved, spec)
            and saved.get("paymentAttemptId") == attempt.get("paymentAttemptId")
            and saved.get("customerId") == owner and saved.get("orderId") == order_id
            and saved.get("orderNumber") == number
            and saved.get("applicationSnapshot") == attempt.get("applicationSnapshot")
            and (spec is not PICKUP or _pickup_saved_matches(saved, attempt)))


def _definitive_unpaid(pointer, attempt):
    """Only a proven refusal can expire a website request immediately.

    A local timeout, a dismissed modal or a failed payment is not proof that
    a previously created Standard Checkout order cannot capture later.
    Preserve the legacy WhatsApp expiry contract without applying its expiry
    timestamp to website gateway orders. Never free a contradictory capture.
    """
    if any(attempt.get(field) for field in (
            "paidAt", "verifiedProviderPaymentId", "verifiedCapturedPaise")):
        return False
    if pointer.get("sendRefused") is True and not attempt.get("providerOrderId"):
        return True
    from lambda_utils.ecommerce import website_checkout
    if (attempt.get("checkoutMode") == website_checkout.CHECKOUT_MODE_WEBSITE
            or str(attempt.get("providerOrderId") or "").startswith("order_")):
        return False
    # A legacy native payment may have a terminal status and the native
    # request's expiry. This does not make an unknown/no-attempt reservation safe.
    expiry = finalization.integer_paise(attempt.get("paymentRequestExpiresAt"))
    return (payment_attempt.may_retry(attempt)
            and expiry is not None and 0 < expiry <= int(time.time()))


def state(keys, attempts, *, orders, submissions, owner, order_id, number, spec=SUBMIT):
    """No note, customer id or provider details escape this projection.

    A support case may remain open while a new independent paid request is
    raised. An ambiguous payment still holds the per-order create lock.
    """
    pointer = _owned_pointer(keys, owner, order_id, number, spec)
    attempt = _owned_attempt(attempts, pointer, spec)
    status = str(attempt.get("status") or "")
    if not pointer:
        phase = "idle"
    elif status == payment_attempt.PAYMENT_PAID:
        # Captured payment on its own is never a successful request.
        phase = "received" if _request_saved(
            submissions, attempt, owner=owner, order_id=order_id, number=number, spec=spec) else "saving"
    elif _definitive_unpaid(pointer, attempt):
        phase = "failed"
    else:
        phase = "pending"
    result = {"state": phase, "orderNumber": number}
    if pointer:
        result["requestKey"] = pointer["requestKey"]
    if phase in ("pending", "saving", "received"):
        # A completed receipt uses the verified attempt, never the draft pointer.
        amount = finalization.integer_paise(attempt.get("amountPaise") if phase == "received"
                                          else attempt.get("amountPaise", pointer.get("amountPaise")))
        if amount is not None and amount > 0:
            result["amountPaise"] = amount
        reference = attempt.get("referenceId")
        result["supportReference"] = (
            reference if isinstance(reference, str) and reference.startswith("WD-PAY-")
            and order_keys.is_valid_meta_reference_id(reference) else number)
    if phase == "pending":
        options = resume_options(keys, attempts, owner=owner, order_id=order_id, number=number,
                                 request_key=pointer["requestKey"], spec=spec)
        if options:
            result.update(resumeAvailable=True, amountPaise=options["amountPaise"])
    elif phase == "received":
        # A durably saved request is never a lock on future independently paid
        # requests. Keep the payment pointer until capture + save only.
        result["canSubmitAnother"] = True
    return result


def can_start(current):
    return current["state"] in ("idle", "failed") or current.get("canSubmitAnother") is True


def resume_options(keys, attempts, *, owner, order_id, number, request_key=None, spec=SUBMIT):
    """Reopen ONLY the same owner-bound website gateway order, never mint another.

    Legacy WhatsApp attempts and unbound/ambiguous creates are status-only. The
    amount comes from the frozen attempt and is checked against both bindings.
    """
    from lambda_utils.ecommerce import website_checkout
    pointer = _owned_pointer(keys, owner, order_id, number, spec)
    if (not pointer or pointer.get("sendRefused")
            or request_key is not None and pointer["requestKey"] != request_key):
        return None
    attempt = _owned_attempt(attempts, pointer, spec)
    if (attempt.get("checkoutMode") != website_checkout.CHECKOUT_MODE_WEBSITE
            or attempt.get("status") != payment_attempt.PAYMENT_PENDING
            or attempt.get("paidAt") or attempt.get("verifiedProviderPaymentId")
            or attempt.get("verifiedCapturedPaise")):
        return None
    aid = str(attempt.get("paymentAttemptId") or "")
    gateway = str(attempt.get("providerOrderId") or "")
    reference = str(attempt.get("referenceId") or "")
    amount = finalization.integer_paise(attempt.get("amountPaise"))
    if (not aid or not gateway or not reference or not amount or amount <= 0
            or attempt.get("currency") != "INR"
            or finalization.integer_paise(attempt.get("razorpayChargedPaise")) != amount):
        return None
    slot_row, active = customer_checkout_slot.active(keys, attempts, customer_id=owner, now=int(time.time()))
    if (not slot_row or slot_row.get("phase") != customer_checkout_slot.POST_STARTED
            or slot_row.get("requestKey") != pointer["requestKey"]
            or slot_row.get("paymentAttemptId") != aid
            or active.get("paymentAttemptId") != aid
            or active.get("providerOrderId") != gateway
            or active.get("websiteRequestKey") != pointer["requestKey"]):
        return None
    binding = order_keys.resolve_gateway_order(keys, gateway) or {}
    payref = order_keys.resolve_payment_reference(keys, reference) or {}
    line = payref.get("serviceLine") or {}
    if (binding.get("customerId") != owner or binding.get("paymentAttemptId") != aid
            or binding.get("gatewayOrderId") != gateway or binding.get("referenceId") != reference
            or binding.get("requestKey") != pointer["requestKey"]
            or binding.get("currency") != "INR" or binding.get("amountPaise") != amount
            or not binding.get("accountKeyId")
            or binding.get("accountMode") not in ("test", "live")
            or not str(binding["accountKeyId"]).startswith("rzp_" + binding["accountMode"] + "_")
            or payref.get("customerId") != owner or payref.get("paymentAttemptId") != aid
            or payref.get("checkoutMode") != website_checkout.CHECKOUT_MODE_WEBSITE
            or payref.get("websiteForm") != spec.version or payref.get("amountPaise") != amount
            or line.get("singleOrder") is not True or line.get("serviceCode") != spec.service
            or (spec is not SUBMIT and (line.get("sku") != _non_submit_sku(spec)
                                       or line.get("flowCapability") != spec.capability))
            or line.get("selectedOrderId") != order_id or line.get("selectedOrderNumber") != number):
        return None
    return website_checkout._browser_options(
        key_id=str(binding["accountKeyId"]), gateway_order_id=gateway,
        amount_paise=amount, currency="INR", prefill={}, payment_attempt_id=aid)


def recheck_payment(keys, attempts, *, owner, order_id, number, now,
                    active_key, read_capture, settle, spec=SUBMIT):
    """Check only the existing owned gateway order. Never create or release an attempt."""
    from lambda_utils.ecommerce import website_checkout
    pointer = _owned_pointer(keys, owner, order_id, number, spec)
    attempt = _owned_attempt(attempts, pointer, spec)
    if not attempt:
        return "review"
    options = resume_options(keys, attempts, owner=owner, order_id=order_id, number=number,
                             request_key=pointer["requestKey"], spec=spec)
    if (not options or options["paymentAttemptId"] != attempt.get("paymentAttemptId")
            or options["orderId"] != attempt.get("providerOrderId")):
        return "review"
    if options["keyId"] != active_key():
        return "review"
    checked_at = finalization.integer_paise(attempt.get("f004NoCaptureAt"))
    if (checked_at is not None and checked_at == attempt.get("f004RecheckAt")
            and now - PROVIDER_RECHECK_SECONDS < checked_at <= now):
        return "not_captured"
    try:
        attempts.update_item(
            Key={"paymentAttemptId": options["paymentAttemptId"]},
            UpdateExpression="SET f004RecheckAt = :now",
            ConditionExpression=("customerId = :owner AND websiteRequestKey = :key "
                                 "AND providerOrderId = :gateway AND #status = :pending "
                                 "AND (attribute_not_exists(f004RecheckAt) OR f004RecheckAt <= :cutoff)"),
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={
                ":owner": owner, ":key": pointer["requestKey"], ":gateway": options["orderId"],
                ":pending": payment_attempt.PAYMENT_PENDING, ":now": now,
                ":cutoff": now - PROVIDER_RECHECK_SECONDS,
            })
    except Exception as error:
        if order_keys.is_conditional_failure(error):
            return "recent"
        raise
    captured, provider_id, amount, currency = read_capture(attempt)
    if not captured:
        try:
            attempts.update_item(
                Key={"paymentAttemptId": options["paymentAttemptId"]},
                UpdateExpression="SET f004NoCaptureAt = :now",
                ConditionExpression="f004RecheckAt = :now AND #status = :pending AND providerOrderId = :gateway",
                ExpressionAttributeNames={"#status": "status"},
                ExpressionAttributeValues={
                    ":now": now, ":pending": payment_attempt.PAYMENT_PENDING, ":gateway": options["orderId"],
                })
        except Exception as error:
            if order_keys.is_conditional_failure(error):
                return "recent"
            raise
        return "not_captured"
    if not provider_id or amount != options["amountPaise"] or currency != "INR":
        return "review"
    result = website_checkout.CallbackResult(
        status=website_checkout.CALLBACK_VERIFIED_PAID, payment_attempt_id=options["paymentAttemptId"],
        gateway_order_id=options["orderId"], payment_id=provider_id, amount_paise=amount, currency=currency)
    return "captured" if settle(attempt, result) else "unavailable"


def prepare_native(*, keys, attempts, orders, submissions, owner, order_id, number, key, note, snapshot,
                   expected_amount, now, initiation_enabled, create_order,
                   find_order_by_receipt, account_mode_of, payref_fields,
                   attempt_fields, reserve_attempt, prefill, spec=SUBMIT, existing_request="", pickup_fields=None):
    """Use the proven Standard Checkout engine with the F004 per-order lock.

    Only the winning allocation may contact the provider. A second key, stale
    click or ambiguous response must not create another payable order. The
    caller has already owner-checked the original order and freshly priced its SKU.
    """
    from lambda_utils.ecommerce import website_checkout
    from lambda_utils.integrations import razorpay_orders
    context = dict(orders=orders, submissions=submissions, owner=owner, order_id=order_id, number=number, spec=spec)
    current = state(keys, attempts, **context)
    if not can_start(current):
        return current
    if not initiation_enabled:
        raise ValueError("PAYMENT_INITIATION_DISABLED")
    if quote(snapshot, number)["totalPayablePaise"] != expected_amount:
        raise ValueError("SERVICE_PRICE_CHANGED")
    # A request key is single-use even after its previous attempt completed.
    if _read(keys, "orderId", _click_id(owner, key, spec)):
        raise ValueError("REQUEST_KEY_CONFLICT")
    allocation = {}

    def allocate(aid, amount):
        if amount != expected_amount or not reserve(
                keys, attempts, key=key, note=note, amount=amount, attempt_id=aid, existing_request=existing_request,
                pickup_fields=pickup_fields, **context):
            raise website_checkout.CheckoutRejected("F004_REQUEST_ALREADY_RESERVED")
        try:
            reference = order_keys.allocate_payment_reference(
                keys, payment_attempt_id=aid, extra=payref_fields)
        except Exception:
            # No provider call has taken place. Release only this exact reservation.
            refused(keys, order_id=order_id, attempt_id=aid, spec=spec)
            raise
        allocation.update(attempt=aid, reference=reference)
        return reference

    def create(**kwargs):
        # The generic checkout engine supports a stale-key recovery create; F004
        # deliberately does NOT. Only a fresh winning per-order allocation may create.
        if not allocation:
            raise website_checkout.CheckoutRejected("F004_CREATE_NOT_OWNED")
        try:
            return create_order(**kwargs)
        except razorpay_orders.RazorpayCreateNotStarted:
            # This fresh winning allocation has local proof that no POST was sent.
            allocation["providerNotStarted"] = True
            raise

    def find(receipt):
        return find_order_by_receipt(receipt) if allocation else None

    def persist(attempt):
        if (attempt.get("paymentAttemptId") != allocation.get("attempt")
                or attempt.get("referenceId") != allocation.get("reference")):
            raise RuntimeError("F004_ATTEMPT_BINDING_MISMATCH")
        reserve_attempt(dict(attempt, **attempt_fields))

    try:
        prepared = website_checkout.prepare_checkout(
            customer_id=owner, snapshot=snapshot,
            presented_snapshot_hash=snapshot.snapshot_hash, request_key=key, now=now,
            keys_table=keys, attempts_table=attempts, create_order=create,
            find_order_by_receipt=find, account_mode_of=account_mode_of,
            initiation_enabled=initiation_enabled, prefill=prefill,
            reserve_attempt=persist, allocate_reference=allocate,
            purchased_snapshot=snapshot.frozen_data)
    except website_checkout.CheckoutRejected:
        # A lost claim is not a payment failure. Read the active reservation.
        current = state(keys, attempts, **context)
        if not can_start(current):
            return current
        raise
    if prepared.reason in (website_checkout.CUSTOMER_PAYMENT_IN_FLIGHT,
                           website_checkout.CUSTOMER_PAYMENT_REVIEW_REQUIRED):
        raise website_checkout.CheckoutRejected(prepared.reason)
    # Keep generic correlation unchanged. A correlated gateway order, an
    # attempt row or an unknown provider response always takes precedence.
    if (allocation.get("providerNotStarted") is True
            and prepared.status == website_checkout.CHECKOUT_AMBIGUOUS
            and prepared.reason == "CREATE_UNCONFIRMED"
            and prepared.payment_attempt_id == allocation.get("attempt")
            and not prepared.gateway_order_id and not prepared.options):
        pointer = _owned_pointer(keys, owner, order_id, number, spec)
        if (pointer.get("paymentAttemptId") == allocation["attempt"]
                and pointer.get("requestKey") == key
                and not _owned_attempt(attempts, pointer, spec)):
            refused(keys, order_id=order_id, attempt_id=allocation["attempt"], spec=spec)
    current = state(keys, attempts, **context)
    if (allocation and prepared.status == website_checkout.CHECKOUT_OPTIONS_READY
            and current.get("requestKey") == key and current["state"] == "pending"):
        options = resume_options(keys, attempts, owner=owner, order_id=order_id, number=number, spec=spec)
        if options and options["paymentAttemptId"] == allocation["attempt"]:
            current["options"] = options
    return current


def reserve(keys, attempts, *, orders, submissions, owner, order_id, number, key, note, amount, attempt_id,
            spec=SUBMIT, existing_request="", pickup_fields=None):
    """One create right. A competing click or any uncertain write cannot send.

    Per-click anchors are never removed, even after a newer request succeeds.
    An orphaned reservation after a crash fails closed for reconciliation.
    """
    if not valid_key(key):
        raise ValueError("INVALID_REQUEST_KEY")
    note = clean_note(note)
    fields = [order_id, number, note, amount]
    if spec is AMENDMENT:
        fields.append(clean_existing_request(existing_request))
    if spec is PICKUP:
        pickup_fields = website_pickup.clean(pickup_fields)
        if pickup_fields["package_description"] != note:
            raise ValueError("INVALID_PICKUP_FIELDS")
        fields.append([pickup_fields[k] for k in sorted(pickup_fields)])
    fingerprint = hashlib.sha256(json.dumps(
        fields, ensure_ascii=True, separators=(",", ":")
    ).encode()).hexdigest()
    click_id = _click_id(owner, key, spec)
    old_click = _read(keys, "orderId", click_id)
    if old_click:
        if (old_click.get("kind") != spec.version or old_click.get("intentFingerprint") != fingerprint
                or old_click.get("customerId") != owner):
            raise ValueError("REQUEST_KEY_CONFLICT")
        return False
    previous = _owned_pointer(keys, owner, order_id, number, spec)
    current = state(keys, attempts, orders=orders, submissions=submissions,
                    owner=owner, order_id=order_id, number=number, spec=spec)
    if not can_start(current):
        return False
    row = {
        "kind": spec.version, "customerId": owner, "selectedOrderId": order_id,
        "selectedOrderNumber": number, "requestKey": key,
        "paymentAttemptId": attempt_id, "reservedAt": int(time.time()), "amountPaise": amount,
    }
    try:
        keys.put_item(Item={"orderId": click_id, **row, "intentFingerprint": fingerprint},
                      ConditionExpression="attribute_not_exists(orderId)")
    except Exception as exc:
        if order_keys.is_conditional_failure(exc):
            return False
        raise
    try:
        if previous:
            keys.put_item(Item={"orderId": _pointer_id(order_id, spec), **row},
                          ConditionExpression="paymentAttemptId = :previous AND customerId = :owner",
                          ExpressionAttributeValues={":previous": previous["paymentAttemptId"], ":owner": owner})
        else:
            keys.put_item(Item={"orderId": _pointer_id(order_id, spec), **row},
                          ConditionExpression="attribute_not_exists(orderId)")
    except Exception as exc:
        if order_keys.is_conditional_failure(exc):
            return False
        raise
    return True


def refused(keys, *, order_id, attempt_id, spec=SUBMIT):
    """Only a proven pre-send failure or explicit sender refusal may release."""
    keys.update_item(Key={"orderId": _pointer_id(order_id, spec)},
                     UpdateExpression="SET sendRefused=:yes",
                     ConditionExpression="paymentAttemptId=:attempt",
                     ExpressionAttributeValues={":yes": True, ":attempt": attempt_id})


def quote(snapshot, number):
    frozen = snapshot.frozen_data
    items = frozen.get("items") or []
    meta = frozen.get("pricingMetadata") or {}
    if len(items) != 1 or items[0].get("quantity") != 1:
        raise ValueError("INVALID_F004_QUOTE")
    q = snapshot.quote
    parts = {
        "itemSubtotalPaise": items[0].get("unitPricePaise"),
        "supplyGstPaise": meta.get("supplyGstPaise"),
        "delightPaise": meta.get("discountPaise"),
        "expressPaise": meta.get("expressPaise"),
        "convenienceFeePaise": q.convenience_fee_paise,
        "convenienceGstPaise": q.convenience_gst_paise,
        "totalPayablePaise": q.total_payable_paise,
    }
    if (q.currency != "INR" or any(type(v) is not int or v < 0 for v in parts.values())
            or parts["totalPayablePaise"] <= 0
            or parts["itemSubtotalPaise"] + parts["supplyGstPaise"] - parts["delightPaise"]
            + parts["expressPaise"] + parts["convenienceFeePaise"] + parts["convenienceGstPaise"]
            != parts["totalPayablePaise"]):
        raise ValueError("INVALID_F004_QUOTE")
    return {"orderNumber": number, "currency": q.currency, **parts}


def complete(db, attempts, attempt, *, contact, phone, reference_id, spec=SUBMIT):
    """Called only by the existing verified post-invoice internal dispatcher.

    Verify the paid attempt, its original order and exact service activity, then
    use the shared completion writer. Never launch a WhatsApp form for web F004.
    """
    aid = str(attempt.get("paymentAttemptId") or "")
    owner = str(attempt.get("customerId") or "")
    oid = str(attempt.get("selectedOrderId") or "")
    number = str(attempt.get("selectedOrderNumber") or "")
    cid = contact_key.resolve(contact)
    note = clean_note(attempt.get("websiteRequestNote"))
    if (attempt.get("websiteForm") != spec.version or not valid_key(attempt.get("websiteRequestKey"))
            or attempt.get("serviceCode") != spec.service or attempt.get("flowCapability") != spec.capability
            or (spec is not SUBMIT and attempt.get("serviceSku") != _non_submit_sku(spec))
            or attempt.get("singleOrderService") is not True or not all((aid, owner, oid, number, cid, phone))
            or attempt.get("status") != payment_attempt.PAYMENT_PAID
            or attempt.get("finalizationStage") != "ORDER_FINALIZED"
            or attempt.get("orderId") != oid or attempt.get("orderNumber") != number
            or not reference_id or attempt.get("referenceId") != reference_id
            or not attempt.get("verifiedProviderPaymentId")
            or attempt.get("verifiedCapturedPaise") != attempt.get("amountPaise")
            or contact.get("checkoutCustomerId") != owner
            or contact_store.digits(attempt.get("customerPhone")) != contact_store.digits(phone)):
        raise ValueError("UNVERIFIED_F004_PAYMENT")
    orders = db.Table(shared_tables.orders_table_name())
    order = _read(orders, "orderId", oid)
    activities = [(i, a) for i, a in enumerate(order.get("serviceActivities") or [])
                  if isinstance(a, dict) and a.get("paymentAttemptId") == aid
                  and a.get("serviceCode") == spec.service and a.get("flowCapability") == spec.capability
                  and (spec is SUBMIT or a.get("sku") == _non_submit_sku(spec))
                  and a.get("providerPaymentId") == attempt.get("verifiedProviderPaymentId")
                  and a.get("amountPaise") == attempt.get("amountPaise")]
    if (order.get("customerId") != owner or order.get("orderNumber") != number
            or aid not in (order.get("serviceActivityPaymentIds") or []) or len(activities) != 1):
        raise ValueError("UNVERIFIED_F004_ORDER_ACTIVITY")
    form = {"selected_target": "order:" + number, "note": note, "order_id": oid,
            "subject": spec.label, "description": note}
    name = str(contact.get("name") or "").strip()
    token = spec.token_prefix + aid
    status = "open"
    parent = {}
    amendment_extra = {}
    if spec is AMENDMENT:
        from lambda_utils import request_amendment_response
        existing = clean_existing_request(attempt.get("websiteExistingRequest"))
        table = db.Table(shared_tables.flow_submissions_table_name())
        parent = amendment_parent(request_amendment_response._find_parent(table, existing),
                                  owner=owner, contact_id=cid, order_id=oid)
        status = "submitted" if parent else "awaiting_order_verification"
        form = {"selected_target": "order:" + number, "reference_number": number,
                "request_number": existing, "change_requested": note, "amendment": note,
                "order_id": oid, "subject": spec.label, "description": note}
        amendment_extra = {"customerRequestReference": existing,
                           "customerOrderReference": number, "amendmentType": "Customer amendment",
                           "parentVerification": "verified" if parent else "unverified"}
        if parent:
            amendment_extra["parentSubmissionId"] = parent["submissionId"]
            if parent.get("submissionNumber"):
                amendment_extra["parentSubmissionNumber"] = parent["submissionNumber"]
    if spec is PICKUP:
        pickup_fields = _pickup_fields(attempt, note)
        form = {"selected_target": "order:" + number, "order_id": oid,
                "subject": spec.label, "description": note, **pickup_fields, "notes": ""}
        status = "pending_confirmation"
        amendment_extra = {"serviceCode": spec.service, "schemaVersion": "2"}
    if attempt.get("applicationSnapshot"):
        application = json.loads(attempt["applicationSnapshot"])
        if (spec is not SUBMIT or application["order"] != number
                or application["quote"]["totalPaise"] != attempt["verifiedCapturedPaise"]):
            raise ValueError("INVALID_APPLICATION_PAYMENT")
        form["application"] = application
        amendment_extra["applicationSnapshot"] = attempt["applicationSnapshot"]
    result = flow_completion.claim_completion(
        flow_token=token, screen="CONFIRMATION", flow_code=spec.flow_code,
        flow_type=spec.flow_type, phone=contact_store.digits(phone), contact_id=cid,
        sender_name=name, form_data=form, reference_prefix=spec.reference_prefix, status=status,
        channel=flow_completion.CHANNEL_WEBSITE, ttl_seconds=0,
        extra={
            "flowId": canonical_flows.canonical_flow_id(spec.capability),
            "flowName": spec.flow_name, "flowVersion": "7.3", "schemaVersion": "1",
            "source": "website", "customerId": owner, "customerPhone": contact_store.digits(phone),
            "customerName": name, "targetType": "order", "targetReference": number,
            "orderId": oid, "orderNumber": number, "paymentAttemptId": aid,
            "referenceId": reference_id, "singleOrderService": True, "paymentStatus": "paid",
            "subject": spec.label, "description": note, **amendment_extra,
        },
    )
    if result.status not in ("created", "duplicate"):
        raise RuntimeError("F004_SUBMISSION_UNAVAILABLE")
    sid = result.submission_id
    saved = _read(db.Table(shared_tables.flow_submissions_table_name()), "submissionId", sid)
    if (saved.get("paymentAttemptId") != aid or saved.get("customerId") != owner
            or saved.get("orderId") != oid or saved.get("orderNumber") != number
            or saved.get("channel") != flow_completion.CHANNEL_WEBSITE
            or saved.get("applicationSnapshot") != attempt.get("applicationSnapshot")
            or saved.get("description") != note or saved.get("flowToken") != token
            or (spec is AMENDMENT and saved.get("customerRequestReference") != existing)
            or (spec is PICKUP and (saved.get("flowCode") != spec.flow_code
                                    or not _pickup_saved_matches(saved, attempt)))):
        raise RuntimeError("F004_SUBMISSION_READBACK_MISMATCH")
    index = activities[0][0]
    prefix = f"serviceActivities[{index}]"
    update = f"SET {prefix}.flowStatus=:done, {prefix}.flowSubmissionId=:sid"
    values = {":owner": owner, ":aid": aid, ":done": "COMPLETED", ":sid": sid}
    if attempt.get("applicationSnapshot"):
        update += f", {prefix}.applicationVersion=:application"
        values[":application"] = APPLICATION_VERSION
    orders.update_item(Key={"orderId": oid}, UpdateExpression=update,
                       ConditionExpression=f"customerId=:owner AND {prefix}.paymentAttemptId=:aid",
                       ExpressionAttributeValues=values)
    # The actual saved row is also the staff Flow Responses record. Update the
    # existing contact projection without inventing a WhatsApp conversation message.
    stamp = saved.get("createdAt")
    if stamp and spec is SUBMIT:
        try:
            db.Table(shared_tables.contacts_table_name()).update_item(
                Key={"id": cid},
                UpdateExpression="SET openServiceRequestId=:sid, openServiceRequestAt=:at, lastFlowSubmissionId=:sid",
                ConditionExpression="attribute_exists(id) AND checkoutCustomerId=:owner AND (attribute_not_exists(openServiceRequestAt) OR openServiceRequestAt <= :at)",
                ExpressionAttributeValues={":sid": sid, ":at": stamp, ":owner": owner})
        except Exception as exc:
            if not order_keys.is_conditional_failure(exc):
                raise
    if spec in (AMENDMENT, PICKUP):
        # Keep the original request as parent; only update the contact projection.
        try:
            db.Table(shared_tables.contacts_table_name()).update_item(
                Key={"id": cid}, UpdateExpression="SET lastFlowSubmissionId=:sid",
                ConditionExpression="attribute_exists(id) AND checkoutCustomerId=:owner",
                ExpressionAttributeValues={":sid": sid, ":owner": owner})
        except Exception as exc:
            if not order_keys.is_conditional_failure(exc):
                raise
    attempts.update_item(Key={"paymentAttemptId": aid},
                         UpdateExpression="SET websiteSubmissionId=:sid, websiteRequestCompletedAt=:now",
                         ConditionExpression="#s=:paid AND websiteForm=:version AND customerId=:owner AND (attribute_not_exists(websiteSubmissionId) OR websiteSubmissionId=:sid)",
                         ExpressionAttributeNames={"#s": "status"},
                         ExpressionAttributeValues={":sid": sid, ":now": int(time.time()), ":paid": payment_attempt.PAYMENT_PAID,
                                                    ":version": spec.version, ":owner": owner})
    return {"outcome": "WEBSITE_REQUEST_COMPLETED", "serviceCode": spec.service}
