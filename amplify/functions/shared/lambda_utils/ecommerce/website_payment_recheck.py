"""Bounded automatic capture readback for an existing website payment.

The caller supplies the same owner/slot/gateway binding check as explicit
resume. This module cannot create, resume, cancel or release a provider order.
No-capture, a failed payment, and a timeout never constitute expiry evidence.
"""
from lambda_utils.ecommerce import finalization, order_keys, payment_attempt, website_checkout

RECHECK_SECONDS = 30


def reconcile(*, attempts, owner, attempt, binding, now, active_key, account_mode,
              read_capture, settle):
    aid = attempt.get("paymentAttemptId")
    gateway = attempt.get("providerOrderId")
    amount = finalization.integer_paise(attempt.get("amountPaise"))
    if (not isinstance(aid, str) or not aid or attempt.get("customerId") != owner
            or attempt.get("checkoutMode") != website_checkout.CHECKOUT_MODE_WEBSITE
            or attempt.get("status") != payment_attempt.PAYMENT_PENDING
            or any(attempt.get(k) for k in ("paidAt", "verifiedProviderPaymentId", "verifiedCapturedPaise"))
            or not isinstance(gateway, str) or not gateway.startswith("order_")
            or not amount or amount <= 0 or attempt.get("currency") != "INR"
            or not binding or binding.get("customerId") != owner
            or binding.get("paymentAttemptId") != aid or binding.get("gatewayOrderId") != gateway
            or binding.get("referenceId") != attempt.get("referenceId")
            or not isinstance(binding.get("referenceId"), str) or not binding["referenceId"]
            or binding.get("currency") != "INR"
            or finalization.integer_paise(binding.get("amountPaise")) != amount
            or not isinstance(binding.get("accountKeyId"), str) or not binding["accountKeyId"]):
        return "review"
    # The durable compare-and-set bounds readback across every tab and worker.
    # It does not change financial state or consume/release the payment slot.
    try:
        attempts.update_item(
            Key={"paymentAttemptId": aid},
            UpdateExpression="SET websiteProviderRecheckAt = :now",
            ConditionExpression=(
                "customerId = :owner AND providerOrderId = :gateway AND "
                "referenceId = :reference AND amountPaise = :amount AND "
                "checkoutMode = :mode AND #status = :pending AND "
                "attribute_not_exists(paidAt) AND attribute_not_exists(verifiedProviderPaymentId) AND "
                "attribute_not_exists(verifiedCapturedPaise) AND "
                "(attribute_not_exists(websiteProviderRecheckAt) OR websiteProviderRecheckAt <= :cutoff)"
            ),
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={
                ":owner": owner, ":gateway": gateway, ":reference": binding["referenceId"],
                ":amount": amount, ":mode": website_checkout.CHECKOUT_MODE_WEBSITE,
                ":pending": payment_attempt.PAYMENT_PENDING, ":now": now,
                ":cutoff": now - RECHECK_SECONDS,
            })
    except Exception as error:
        if order_keys.is_conditional_failure(error):
            return "recent"
        raise
    key = active_key()
    if binding["accountKeyId"] != key or binding.get("accountMode") != account_mode(key):
        return "review"
    outcome = read_capture(gateway, amount)
    if outcome.get("state") != "captured":
        return "unconfirmed"
    pid = outcome.get("paymentId")
    if (not isinstance(pid, str) or not pid.startswith("pay_")
            or type(outcome.get("amountPaise")) is not int or outcome["amountPaise"] != amount
            or outcome.get("currency") != "INR"):
        return "review"
    result = website_checkout.CallbackResult(
        status=website_checkout.CALLBACK_VERIFIED_PAID, payment_attempt_id=aid,
        gateway_order_id=gateway, payment_id=pid, amount_paise=amount, currency="INR")
    return "captured" if settle(attempt, result) else "unavailable"
