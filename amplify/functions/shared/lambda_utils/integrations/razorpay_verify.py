"""Asking Razorpay whether a payment actually happened. The only thing that may assert it.

Why this is in the shared layer
-------------------------------
The pattern already existed, and it was right, but it lived inside one function:
`core/secure-files/razorpay_orders.order_is_paid`, reachable only by that handler. Meanwhile
`payments/razorpay-webhook` — the function that receives every real payment event — trusted the
event body.

Copying the check into the webhook would have given this codebase **two implementations of the one
question that decides whether money moved**, and the second would be the untested one. So it moves
here, and both callers use it.

Why a webhook body is not evidence
----------------------------------
`razorpay_orders`' own docstring records the reason, and it is specific rather than theoretical:
the webhook signing secret is present in this repository's **public git history**. Anyone who read
that history can forge a signature-valid `payment.captured`. Rotating the secret would close that;
taking the secret out of the decision closes it permanently and does not depend on a rotation ever
happening.

So a webhook is a trigger to verify. An authenticated response to a request *we* made is the
evidence.

Only `captured` counts
----------------------
`authorized` means the funds are held, not taken. Granting on it hands over goods for a payment
that can still fail. This module reports `captured` and nothing else as paid — the same line
`secure-files` drew.

Which secret
------------
`wecare/razorpay/api`, which holds `key_id` and `key_secret`. **Not** `wecare/razorpay-webhook`,
which has only ever held `webhook_secret`. Conflating them has already cost this codebase once:
`partner-onboarding` read the API pair out of the webhook secret, got empty strings, and every
customer-service top-up returned 501 until it was found.

Read lazily, at request time. A module-scope read is cached for the life of the execution
environment, so a rotation would not take effect until every warm sandbox recycled.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import urllib.error
import urllib.parse
import urllib.request
from typing import Dict, Optional, Tuple

logger = logging.getLogger(__name__)

#: key_id + key_secret. See the note above about the other secret.
RAZORPAY_SECRET_ID = os.environ.get("RAZORPAY_SECRET_ID", "wecare/razorpay/api")

API_BASE = "https://api.razorpay.com/v1"
TIMEOUT_SECONDS = 10
#: Webhook readbacks (authorized/pending) answer inside Razorpay's ~5s delivery window.
WEBHOOK_READBACK_TIMEOUT_SECONDS = 4

#: The only status that means the money is ours.
CAPTURED = "captured"

_secrets_client = None
from lambda_utils.secrets_access import JsonSecretCache, SecretAccessError

_credential_cache = JsonSecretCache(ttl_seconds=120)


class RazorpayUnavailable(RuntimeError):
    """Razorpay could not be reached or answered with an error.

    Distinct from "not paid", and the distinction is the whole point: an unreachable provider means
    we do not know, and not knowing must never create an order.

    `status` is the HTTP status when Razorpay answered with an error, and None for a network
    failure, timeout or a failure before any request (credentials, malformed entity).
    """

    def __init__(self, message: str = "", status: Optional[int] = None) -> None:
        super().__init__(message)
        self.status = status


def _client():
    global _secrets_client
    if _secrets_client is None:
        import boto3
        _secrets_client = boto3.client(
            "secretsmanager", region_name=os.environ.get("AWS_REGION", "us-east-1"))
    return _secrets_client


def _credentials() -> Dict[str, str]:
    """Resolve required API credentials with a bounded, rotation-aware cache."""
    try:
        return _credential_cache.read(
            _client(), RAZORPAY_SECRET_ID, required=("key_id", "key_secret"),
            generation=os.environ.get("SECRETS_REFRESHED_AT", ""),
        )
    except SecretAccessError:
        raise RazorpayUnavailable("required payment credentials unavailable") from None


def _get(path: str, timeout: Optional[float] = None) -> Dict:
    creds = _credentials()
    token = base64.b64encode(
        f"{creds['key_id']}:{creds['key_secret']}".encode("utf-8")).decode("ascii")
    request = urllib.request.Request(
        f"{API_BASE}{path}", method="GET",
        headers={"Authorization": f"Basic {token}"})
    try:
        with urllib.request.urlopen(request, timeout=timeout or TIMEOUT_SECONDS) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        # Status only. The request carried basic auth and Razorpay's error bodies echo request
        # context, so neither belongs in a log or an exception message.
        raise RazorpayUnavailable(f"Razorpay returned HTTP {exc.code}", status=exc.code) from None
    except (urllib.error.URLError, OSError):  # URLError, socket timeouts, resets
        raise RazorpayUnavailable("Razorpay unreachable") from None


def payment_is_captured(payment_id: str) -> Tuple[bool, int, str]:
    """`(captured, amount_paise, currency)` for one Razorpay payment id.

    Used when the event names a payment directly, which is the common case for
    `payment.captured`. Raises `RazorpayUnavailable` rather than reporting "not paid" when the
    answer is unknown.
    """
    if not payment_id:
        raise ValueError("payment_id is required")
    payment = _get(f"/payments/{urllib.parse.quote(payment_id, safe='')}")
    status = str(payment.get("status") or "")
    return (
        status == CAPTURED,
        int(payment.get("amount") or 0),
        str(payment.get("currency") or ""),
    )


def payment_capture_details(payment_id: str) -> Tuple[bool, int, str, str]:
    """`(captured, amount_paise, currency, provider_order_id)` for one Razorpay payment id.

    The same authoritative readback as `payment_is_captured`, but it also returns the payment's
    provider `order_id`. The legacy-invoice path needs that id to prove this capture belongs to the
    provider order recorded against the invoice (R2 binding): amount equality alone cannot
    establish that THIS payment settles THIS invoice. The order id is read from Razorpay's API
    response, never from the webhook event body. Raises `RazorpayUnavailable` rather than reporting
    "not paid" when the answer is unknown.
    """
    if not payment_id:
        raise ValueError("payment_id is required")
    payment = _get(f"/payments/{urllib.parse.quote(payment_id, safe='')}")
    status = str(payment.get("status") or "")
    return (
        status == CAPTURED,
        int(payment.get("amount") or 0),
        str(payment.get("currency") or ""),
        str(payment.get("order_id") or ""),
    )


def order_is_paid(order_id: str) -> Tuple[bool, str, int, str]:
    """`(paid, payment_id, amount_paise, currency)` for a Razorpay order.

    Same shape and same semantics as `secure-files.razorpay_orders.order_is_paid`, which this
    generalises: it now also returns the currency, because the reconciliation path has to compare
    it explicitly rather than assume INR.
    """
    if not order_id:
        raise ValueError("order_id is required")
    payload = _get(f"/orders/{urllib.parse.quote(order_id, safe='')}/payments")
    for payment in payload.get("items", []) or []:
        if str(payment.get("status") or "") == CAPTURED:
            return (
                True,
                str(payment.get("id") or ""),
                int(payment.get("amount") or 0),
                str(payment.get("currency") or ""),
            )
    return False, "", 0, ""


def _entity(path: str, entity_id: str, timeout: Optional[float] = None) -> Dict:
    """One Razorpay entity by id; refuses an answer naming a different id."""
    if not entity_id:
        raise ValueError("an entity id is required")
    entity = _get(f"{path}/{urllib.parse.quote(entity_id, safe='')}", timeout=timeout)
    if str(entity.get("id") or "") != entity_id:
        raise RazorpayUnavailable("provider returned an unexpected entity")
    return entity


def website_order_recovery(order_id: str, expected_paise: int) -> Dict:
    """Read the original provider order; never create, cancel or refund one.

    Return retry only when the complete payment list and the order agree that
    no money is paid/authorized and the full reviewed INR amount remains due.
    An incomplete list, unexpected entity, pending authorization, or provider
    outage is not a refusal and cannot permit a new payment.
    """
    if (not isinstance(order_id, str) or not order_id.startswith("order_")
            or type(expected_paise) is not int or expected_paise <= 0):
        raise RazorpayUnavailable("invalid stored website order")
    order = _entity("/orders", order_id)
    if (type(order.get("amount")) is not int or order["amount"] != expected_paise
            or order.get("currency") != "INR"):
        if type(order.get("amount")) is not int or order["amount"] != expected_paise:
            logger.error(json.dumps({
                "event": "magic_checkout_amount_drift", "site": "order_recovery",
                "orderId": order_id[:40], "expectedPaise": expected_paise,
                "orderPaise": order.get("amount") if type(order.get("amount")) is int else None}))
        raise RazorpayUnavailable("website order amount mismatch")
    body = _get(f"/orders/{urllib.parse.quote(order_id, safe='')}/payments")
    items, count = body.get("items"), order.get("attempts")
    if (not isinstance(items, list) or type(count) is not int or not 0 <= count <= 100
            or len(items) != count or type(body.get("count")) is not int
            or body["count"] != len(items)):
        return {"state": "pending"}
    seen = set()
    captured = []
    for item in items:
        if (not isinstance(item, dict) or not isinstance(item.get("id"), str)
                or not item["id"].startswith("pay_") or item["id"] in seen
                or item.get("order_id") != order_id or item.get("currency") != "INR"
                or type(item.get("amount")) is not int or item["amount"] != expected_paise):
            raise RazorpayUnavailable("website payment binding mismatch")
        seen.add(item["id"])
        if item.get("status") == CAPTURED:
            captured.append(item)
    if len(captured) > 1:
        raise RazorpayUnavailable("multiple captures require reconciliation")
    if captured:
        # A list status is not the whole proof: independently read the exact
        # captured payment and require the original order to be fully paid.
        # A refund or inconsistent read must not reopen or finalize checkout.
        entity = _entity("/payments", captured[0]["id"])
        if (order.get("status") != "paid"
                or type(order.get("amount_paid")) is not int or order["amount_paid"] != expected_paise
                or type(order.get("amount_due")) is not int or order["amount_due"] != 0
                or order.get("partial_payment", False) is not False
                or entity.get("status") != CAPTURED or entity.get("captured") is not True
                or entity.get("order_id") != order_id or entity.get("currency") != "INR"
                or type(entity.get("amount")) is not int or entity["amount"] != expected_paise
                or type(entity.get("amount_refunded")) is not int or entity["amount_refunded"] != 0):
            return {"state": "pending"}
        return {"state": "captured", "paymentId": entity["id"],
                "amountPaise": expected_paise, "currency": "INR"}
    if (order.get("status") in ("created", "attempted")
            and type(order.get("amount_paid")) is int and order["amount_paid"] == 0
            and type(order.get("amount_due")) is int and order["amount_due"] == expected_paise
            and order.get("partial_payment", False) is False
            and all(item.get("status") == "failed" for item in items)):
        return {"state": "retry"}
    return {"state": "pending"}


def payment_entity(payment_id: str, timeout: Optional[float] = None) -> Dict:
    """The full payment entity from `GET /payments/{id}`, for ledger rows built from evidence.

    `timeout` overrides TIMEOUT_SECONDS for one call; default behaviour is unchanged.
    """
    return _entity("/payments", payment_id, timeout=timeout)


def refund_entity(refund_id: str) -> Dict:
    """`GET /refunds/{id}`: status, amount and payment_id as Razorpay records them."""
    return _entity("/refunds", refund_id)


def payment_link_entity(payment_link_id: str) -> Dict:
    """`GET /payment_links/{id}`: carries `order_id` and the captured `payments` list."""
    return _entity("/payment_links", payment_link_id)


def dispute_entity(dispute_id: str) -> Dict:
    """`GET /disputes/{id}`: status, phase, amount and amount_deducted."""
    return _entity("/disputes", dispute_id)


def verifier_for_event(payment_id: str = "", order_id: str = "", *,
                       load_attempt=None, capture: Optional[Dict] = None):
    """Verify a capture bound to a trusted attempt, never just an event reference.

    The attempt must already carry a providerOrderId or providerPaymentId derived
    from payment initiation or an authenticated Meta lookup. A webhook must not
    supply its own binding. Missing bindings fail closed for reconciliation.

    `capture`, when given, receives the verified payment entity under `payment`, so a caller
    can build its records from the readback instead of fetching it again.
    """
    if not payment_id and not order_id:
        raise ValueError("a payment id or an order id is required to verify")

    def verify(reference_id: str) -> Tuple[bool, str, int, str]:
        from lambda_utils.ecommerce.money import positive_paise
        attempt = load_attempt(reference_id) if load_attempt else None
        if not attempt:
            raise RazorpayUnavailable("payment attempt binding is unavailable")
        bound_payment = str(attempt.get("providerPaymentId") or "")
        bound_order = str(attempt.get("providerOrderId") or "")
        if not bound_payment and not bound_order:
            raise RazorpayUnavailable("payment attempt has no verified provider binding")
        if bound_payment and payment_id and bound_payment != payment_id:
            raise RazorpayUnavailable("payment id disagrees with stored binding")
        target = bound_payment or payment_id
        if target:
            payment = _get(f"/payments/{urllib.parse.quote(target, safe='')}")
            payments = [payment]
        else:
            # Only a stored order id may select the payments being checked.
            payload = _get(f"/orders/{urllib.parse.quote(bound_order, safe='')}/payments")
            payments = payload.get("items") or []
        captured = []
        for payment in payments:
            actual_id = payment.get("id")
            if not actual_id or (target and actual_id != target):
                raise RazorpayUnavailable("provider returned an unexpected payment")
            if bound_order and payment.get("order_id") != bound_order:
                raise RazorpayUnavailable("payment belongs to another provider order")
            if str(payment.get("status") or "") == CAPTURED:
                captured.append(payment)
        if not captured:
            return False, "", 0, ""
        if len(captured) != 1:
            raise RazorpayUnavailable("multiple captures require reconciliation")
        paid = captured[0]
        if capture is not None:
            capture["payment"] = dict(paid)
        return True, paid["id"], positive_paise(paid.get("amount")), str(paid.get("currency") or "")

    return verify


__all__ = [
    "RAZORPAY_SECRET_ID",
    "CAPTURED",
    "RazorpayUnavailable",
    "payment_is_captured",
    "payment_capture_details",
    "payment_entity",
    "refund_entity",
    "payment_link_entity",
    "dispute_entity",
    "order_is_paid",
    "verifier_for_event",
]
