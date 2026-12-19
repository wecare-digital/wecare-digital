"""The one customer-facing payment state, derived on the server.

The browser must not decide whether an ambiguous earlier payment is safe to retry. The status
endpoint projects the stored attempt status plus the provider read-back result onto this
vocabulary and the browser only renders it.

READY and PAYMENT_OPEN exist only in the browser (nothing has been prepared yet, or the provider
window is open). PENDING is also a browser escalation: when the bounded verification window ends
without certainty the browser shows PENDING while the backend keeps reconciling.

A closed window, a timeout or an expired window is never evidence of non-payment. RETRY_ALLOWED
is returned only for a definitive failure/expiry, or when the provider read-back of the same
order found no authorised or captured payment (`resume_available`).
"""
from typing import Optional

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

_PAID = frozenset({"PAYMENT_PAID"})
_RETRYABLE = frozenset({"PAYMENT_FAILED", "PAYMENT_EXPIRED"})
_CANCELLED = frozenset({"PAYMENT_CANCELLED"})
_IN_FLIGHT = frozenset({"CREATED", "PAYMENT_READINESS_CHECKED", "PAYMENT_REQUEST_SENT",
                        "PAYMENT_PENDING"})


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
        return RETRY_ALLOWED if (resume_available is True and value == "PAYMENT_PENDING") else VERIFYING
    return UNAVAILABLE


def may_transition(current: str, proposed: str) -> bool:
    """Whether a newly received state may replace the one already shown."""
    return proposed in TRANSITIONS.get(current, set())
