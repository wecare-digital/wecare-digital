"""The one customer-facing payment state, derived on the server.

The browser must not decide whether an ambiguous earlier payment is safe to retry. The status
endpoint projects the stored attempt status plus the provider read-back result onto this
vocabulary and the browser only renders it.

READY and PAYMENT_OPEN exist only in the browser (nothing has been prepared yet, or the provider
window is open). PENDING is also a browser escalation: when the bounded verification window ends
without certainty the browser shows PENDING while the backend keeps reconciling.

A closed window, a timeout or an expired window is never evidence of non-payment. RETRY_ALLOWED
is returned for a definitive failure/expiry (PAYMENT_FAILED, PAYMENT_EXPIRED). For PAYMENT_PENDING
it requires `resume_available`, which the checkout `_status` handler sets only after the
structural resume binding, INITIATION enabled, a non-Magic-era attempt, a matching Razorpay
account key/mode and a provider read-back of the same order answering `retry` (no authorised or
captured payment). An unreadable or ambiguous provider answer leaves the state VERIFYING.
PAYMENT_CANCELLED is in `payment_attempt.RETRYABLE_STATES` (a new attempt may be created) but is
shown as CANCELLED here, a distinct customer state that may move to READY/PAYMENT_OPEN.
The status sets below are derived from `payment_attempt`, not duplicated.
"""
from typing import Optional
from lambda_utils.ecommerce import payment_attempt

READY = "READY"
PAYMENT_OPEN = "PAYMENT_OPEN"
VERIFYING = "VERIFYING"
PENDING = "PENDING"
RETRY_ALLOWED = "RETRY_ALLOWED"
FINALIZING = "FINALIZING"
SUCCESS = "SUCCESS"
CANCELLED = "CANCELLED"
UNAVAILABLE = "UNAVAILABLE"

STATES = (READY, PAYMENT_OPEN, VERIFYING, PENDING, RETRY_ALLOWED, FINALIZING, SUCCESS,
          CANCELLED, UNAVAILABLE)

#: Permitted transitions. SUCCESS and FINALIZING never go back to a payable state.
TRANSITIONS = {
    READY: {PAYMENT_OPEN, UNAVAILABLE},
    PAYMENT_OPEN: {VERIFYING, CANCELLED, RETRY_ALLOWED, UNAVAILABLE},
    VERIFYING: {VERIFYING, PENDING, RETRY_ALLOWED, CANCELLED, FINALIZING, SUCCESS, UNAVAILABLE},
    PENDING: {PENDING, VERIFYING, RETRY_ALLOWED, CANCELLED, FINALIZING, SUCCESS, UNAVAILABLE},
    RETRY_ALLOWED: {READY, PAYMENT_OPEN, VERIFYING, FINALIZING, SUCCESS, UNAVAILABLE},
    CANCELLED: {READY, PAYMENT_OPEN, VERIFYING, FINALIZING, SUCCESS},
    FINALIZING: {FINALIZING, SUCCESS},
    SUCCESS: {SUCCESS},
    UNAVAILABLE: set(STATES),
}

_PAID = payment_attempt.ORDER_ELIGIBLE_STATES
_CANCELLED = frozenset({payment_attempt.PAYMENT_CANCELLED})
_RETRYABLE = payment_attempt.RETRYABLE_STATES - _CANCELLED
_IN_FLIGHT = payment_attempt.IN_FLIGHT_STATES
def derive(status: Optional[str], order_number: Optional[str], resume_available: bool) -> str:
    """Map a stored attempt status to the customer-facing state. Unknown -> UNAVAILABLE."""
    value = str(status or "").strip().upper()
    if value in _PAID:
        return SUCCESS if order_number else FINALIZING
    if value in _CANCELLED:
        return CANCELLED
    if value in _RETRYABLE:
        return RETRY_ALLOWED
    if value in _IN_FLIGHT:
        return RETRY_ALLOWED if (resume_available is True and value == payment_attempt.PAYMENT_PENDING) else VERIFYING
    return UNAVAILABLE


def may_transition(current: str, proposed: str) -> bool:
    """Whether a newly received state may replace the one already shown."""
    return proposed in TRANSITIONS.get(current, set())
