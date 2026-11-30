"""Native F003 Standard Checkout adapter. One original order, no new request ID.

All provider creation goes through the shared account-wide slot. The fresh
winner atomically persists the CREATED attempt and exact manifest BEFORE POST.
A crash/ambiguous write is a reconciliation hold, not a new payment right.
"""
from __future__ import annotations

import time

from lambda_utils import payment_status
from lambda_utils.ecommerce import (
    customer_checkout_slot as slot, order_keys, payment_attempt, website_checkout,
    website_drop_docs as upload, website_drop_docs_api as api,
    website_drop_docs_paid as paid,
)


def reserve_bound_attempt(keys, orders, attempts, *, manifest, attempt, click_key, now):
    owner = attempt["customerId"]
    aid = attempt["paymentAttemptId"]
    number = manifest["orderNumber"]
    order = upload.owned_order(keys, orders, owner, number)
    paid._require(payment_status.canonical(order.get("paymentStatus")) == payment_status.CAPTURED,
                  "ORDER_UNAVAILABLE")
    current = upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
    api.reviewable(current, now=now)
    paid._require(current["orderId"] == manifest["orderId"]
                  and current["verifiedHash"] == manifest["verifiedHash"]
                  and attempt["selectedOrderId"] == order["orderId"]
                  and attempt["selectedOrderNumber"] == number
                  and attempt.get("websiteForm") == paid.VERSION
                  and attempt.get("serviceCode") == paid.SERVICE
                  and attempt.get("serviceSku") == upload.SKU
                  and attempt.get("singleOrderService") is True
                  and attempt.get("flowCapability") == paid.CAPABILITY
                  and attempt.get("status") == payment_attempt.CREATED
                  and attempt.get("checkoutMode") == website_checkout.CHECKOUT_MODE_WEBSITE
                  and attempt.get("websiteRequestKey") == click_key
                  and not attempt.get("providerOrderId"), "UPLOAD_BINDING_UNAVAILABLE")
    row = dict(attempt, **{paid.MANIFEST_FIELD: current["orderId"], paid.HASH_FIELD: current["verifiedHash"]})
    values = {":owner": owner, ":aid": aid, ":key": click_key, ":kind": slot.KIND, ":phase": slot.RESERVED}
    ref = order_keys.resolve_payment_reference(keys, attempt["referenceId"]) or {}
    paid._require(ref.get("paymentAttemptId") == aid and ref.get("customerId") == owner
                  and ref.get("websiteForm") == paid.VERSION
                  and ref.get(paid.HASH_FIELD) == current["verifiedHash"]
                  and ref.get(paid.MANIFEST_FIELD) == current["orderId"],
                  "UPLOAD_REFERENCE_MISMATCH")
    writes = [
        paid._check(keys, {"orderId": slot.PREFIX + owner},
                    "customerId=:owner AND paymentAttemptId=:aid AND requestKey=:key "
                    "AND #kind=:kind AND #phase=:phase" + slot._NO_HISTORICAL_HOLD,
                    values, {"#kind": "kind", "#phase": "phase"}),
        paid._check(orders, {"orderId": order["orderId"]},
                    "customerId=:owner AND orderNumber=:number AND paymentStatus=:captured",
                    {":owner": owner, ":number": number, ":captured": order["paymentStatus"]}),
        paid._check(keys, {"orderId": order_keys.PAYMENT_REFERENCE_PREFIX + attempt["referenceId"]},
                    "paymentAttemptId=:aid AND customerId=:owner AND websiteForm=:form "
                    "AND websiteDropDocsVerifiedHash=:hash AND websiteDropDocsManifestKey=:manifest "
                    "AND amountPaise=:amount AND attribute_not_exists(providerOrderId)",
                    {":aid": aid, ":owner": owner, ":form": paid.VERSION,
                     ":hash": current["verifiedHash"], ":manifest": current["orderId"],
                     ":amount": attempt["amountPaise"]}),
        paid._update(keys, {"orderId": current["orderId"]},
                     "SET paymentAttemptId=:aid, paymentBoundAt=:now",
                     "customerId=:owner AND selectedOrderId=:oid AND orderNumber=:number "
                     "AND #kind=:kind AND verifiedHash=:hash AND uploadExpiresAt>:now "
                     "AND attribute_not_exists(paymentAttemptId) AND attribute_not_exists(publishedDocumentIds)",
                     {":aid": aid, ":now": now, ":owner": owner, ":oid": order["orderId"],
                      ":number": number, ":kind": upload.KIND, ":hash": current["verifiedHash"]},
                     {"#kind": "kind"}),
        {"Put": {"TableName": attempts.name, "Item": paid._marshal(row),
                 "ConditionExpression": "attribute_not_exists(paymentAttemptId)"}},
    ]
    paid._transact(keys, writes)
    saved = upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
    a = paid._read(attempts, "paymentAttemptId", aid)
    paid._require(saved.get("paymentAttemptId") == aid and a == row, "UPLOAD_BINDING_NOT_SAVED")
    return row


def bind_gateway_attempt(attempts, *, original, pending):
    """Never overwrite verified capture or immutable pre-provider fields."""
    aid = original["paymentAttemptId"]
    gateway = pending.get("providerOrderId")
    paid._require(isinstance(gateway, str) and gateway.startswith("order_")
                  and pending.get("paymentAttemptId") == aid
                  and pending.get("referenceId") == original["referenceId"]
                  and pending.get("customerId") == original["customerId"]
                  and pending.get("amountPaise") == original["amountPaise"]
                  and pending.get("snapshotHash") == original["snapshotHash"]
                  and pending.get("status") == payment_attempt.PAYMENT_PENDING,
                  "UPLOAD_PROVIDER_BINDING_MISMATCH")
    try:
        attempts.update_item(
            Key={"paymentAttemptId": aid},
            UpdateExpression="SET #status=:pending, #rank=:rank, providerOrderId=:gateway, updatedAt=:now",
            ConditionExpression="customerId=:owner AND referenceId=:ref AND #status=:created "
            "AND amountPaise=:amount AND snapshotHash=:snapshot AND websiteForm=:form "
            "AND websiteDropDocsManifestKey=:manifest AND websiteDropDocsVerifiedHash=:hash "
            "AND attribute_not_exists(providerOrderId) AND attribute_not_exists(verifiedProviderPaymentId)",
            ExpressionAttributeNames={"#status": "status", "#rank": payment_attempt.RANK_ATTRIBUTE},
            ExpressionAttributeValues={":pending": payment_attempt.PAYMENT_PENDING,
                                       ":rank": payment_attempt.rank(payment_attempt.PAYMENT_PENDING),
                                       ":gateway": gateway, ":now": pending["updatedAt"],
                                       ":owner": original["customerId"], ":ref": original["referenceId"],
                                       ":created": payment_attempt.CREATED, ":amount": original["amountPaise"],
                                       ":snapshot": original["snapshotHash"], ":form": paid.VERSION,
                                       ":manifest": original[paid.MANIFEST_FIELD], ":hash": original[paid.HASH_FIELD]})
    except Exception:
        # A concurrent capture or a lost response must never be overwritten.
        saved = paid._read(attempts, "paymentAttemptId", aid)
        if (saved.get("providerOrderId") != gateway or saved.get("referenceId") != original["referenceId"]
                or saved.get(paid.HASH_FIELD) != original[paid.HASH_FIELD]
                or saved.get(paid.MANIFEST_FIELD) != original[paid.MANIFEST_FIELD]
                or saved.get("status") not in (payment_attempt.PAYMENT_PENDING, payment_attempt.PAYMENT_PAID)):
            raise
    return paid._read(attempts, "paymentAttemptId", aid)


def prepare(*, keys, orders, attempts, manifest, owner, click_key, snapshot,
            expected_amount, now, initiation_enabled, payref_fields, attempt_fields,
            create_order, find_order_by_receipt, account_mode_of, prefill):
    api.reviewable(manifest, now=now)
    if not initiation_enabled or snapshot.quote.total_payable_paise != expected_amount:
        raise upload.UploadRejected("PAYMENT_NOT_READY")
    allocation = {}

    def allocate(aid, amount):
        paid._require(amount == expected_amount, "SERVICE_PRICE_CHANGED")
        return order_keys.allocate_payment_reference(
            keys, payment_attempt_id=aid,
            extra=dict(payref_fields, **{paid.MANIFEST_FIELD: manifest["orderId"],
                                        paid.HASH_FIELD: manifest["verifiedHash"]}))

    def before_post(aid, ref):
        a = payment_attempt.build(customer_id=owner, reference_id=ref,
                                  amount_paise=expected_amount,
                                  configuration_name=website_checkout.CHECKOUT_MODE_WEBSITE,
                                  cart_id=snapshot.cart_id, payment_attempt_id=aid, now=now)
        a.update(attempt_fields)
        a.update(checkoutMode=website_checkout.CHECKOUT_MODE_WEBSITE,
                 razorpayChargedPaise=expected_amount, snapshotHash=snapshot.snapshot_hash,
                 purchasedSnapshot=website_checkout._bounded_snapshot(
                     snapshot.frozen_data, website_checkout._ATTEMPT_BLOB_BUDGET_BYTES))
        allocation["attempt"] = reserve_bound_attempt(
            keys, orders, attempts, manifest=manifest, attempt=a, click_key=click_key, now=int(time.time()))

    def persist(pending):
        original = allocation.get("attempt")
        if not original:
            raise upload.UploadRejected("UPLOAD_BINDING_UNAVAILABLE")
        bind_gateway_attempt(attempts, original=original, pending=pending)

    def exact_order(result, receipt):
        original = allocation.get("attempt")
        if not original or not isinstance(result, dict):
            return None
        notes = result.get("notes")
        if (not isinstance(notes, dict) or result.get("receipt") != receipt
                or type(result.get("amount")) is not int or result["amount"] != expected_amount
                or result.get("currency") != "INR" or result.get("partial_payment", False) is not False
                or notes.get("referenceId") != original["referenceId"]
                or notes.get("paymentAttemptId") != original["paymentAttemptId"]
                or notes.get("customerId") != owner or notes.get("snapshotHash") != original["snapshotHash"]):
            return None
        return result

    def create(**kwargs):
        if not allocation.get("attempt"):
            raise upload.UploadRejected("UPLOAD_BINDING_UNAVAILABLE")
        result = exact_order(create_order(**kwargs), kwargs["receipt"])
        if result is None:
            raise upload.UploadRejected("UPLOAD_PROVIDER_BINDING_MISMATCH")
        return result

    def find(receipt):
        return exact_order(find_order_by_receipt(receipt), receipt) if allocation.get("attempt") else None

    return website_checkout.prepare_checkout(
        customer_id=owner, snapshot=snapshot, presented_snapshot_hash=snapshot.snapshot_hash,
        request_key=click_key, now=now, keys_table=keys, attempts_table=attempts,
        create_order=create, find_order_by_receipt=find,
        account_mode_of=account_mode_of, initiation_enabled=initiation_enabled,
        allocate_reference=allocate, reserve_attempt=persist, pre_provider=before_post,
        prefill=prefill, purchased_snapshot=snapshot.frozen_data)


def owned_bound(keys, orders, attempts, *, owner, number, click_key=None):
    """Find one exact bound batch, including after page reload; no table scan."""
    order = upload.owned_order(keys, orders, owner, number)
    if click_key is not None:
        manifest = upload.load_manifest(keys, orders, owner=owner, number=number, click_key=click_key)
    else:
        quota = upload._read(keys, api._quota_key(owner))
        if not quota:
            return {}, {}
        paid._require(quota.get("kind") == api.QUOTA_KIND and quota.get("customerId") == owner,
                      "UPLOAD_QUOTA_UNAVAILABLE")
        manifest = upload._read(keys, quota["lastManifestKey"])
        if manifest.get("selectedOrderId") != order["orderId"]:
            return {}, {}
        upload._check_owner(manifest, order, owner)
    aid = manifest.get("paymentAttemptId")
    if not aid:
        return manifest, {}
    a = paid._read(attempts, "paymentAttemptId", aid)
    actual_order, actual_manifest = paid._manifest_for_attempt(keys, orders, a)
    paid._require(actual_order["orderId"] == order["orderId"]
                  and actual_manifest["orderId"] == manifest["orderId"]
                  and a.get("paymentAttemptId") == aid and a.get("customerId") == owner
                  and a.get("websiteForm") == paid.VERSION and a.get("serviceCode") == paid.SERVICE
                  and a.get("serviceSku") == upload.SKU and a.get("flowCapability") == paid.CAPABILITY
                  and a.get("singleOrderService") is True
                  and manifest.get("paymentAttemptId") == aid, "UPLOAD_BINDING_MISMATCH")
    return manifest, a


def public_payment(manifest, a, number):
    if not a:
        return {"state": "idle", "orderNumber": number}
    # A capture is not a completed upload. Only exact atomic publication opens
    # a new batch. Re-read completion through the history projection as well.
    ids = [f["documentId"] for f, _ in paid.verified_entries(manifest)]
    complete = slot._paid(a) and manifest.get("publishedDocumentIds") == ids and a.get(paid.DOC_IDS_FIELD) == ids
    state = "received" if complete else ("saving" if a.get("status") == payment_attempt.PAYMENT_PAID else "pending")
    return {"state": state, "orderNumber": number, "amountPaise": paid._integer(a["amountPaise"]),
            "paymentAttemptId": a["paymentAttemptId"], "canSubmitAnother": complete}
