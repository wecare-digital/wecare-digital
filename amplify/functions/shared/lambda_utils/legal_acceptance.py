"""Versioned Terms and Privacy acceptance, recorded server-side.

Pure helpers with no AWS import, so the handlers, checkout gate and tests share one rule.
The frontend mirror is `src/lib/legalDocuments.ts`; a test keeps the two version lists equal.

The customer identity on a record always comes from the verified session, never from the
request body. The body may only NAME the versions the customer saw, and each must equal the
current version or the request is refused as stale.

Bump a version here and in `src/lib/legalDocuments.ts` when the published document changes in
a way that needs fresh acceptance. Every customer is then asked again at their next checkout.
"""
from __future__ import annotations

from decimal import Decimal
from typing import Any, Dict, Mapping, Optional

#: Contact-row attribute holding the latest acceptance. A map, so one write replaces it whole.
ATTRIBUTE = "legalAcceptance"
#: Contact-row attribute holding earlier acceptances (append-only evidence trail).
HISTORY_ATTRIBUTE = "legalAcceptanceHistory"
#: Keep the evidence trail bounded: a document changes rarely, so this is generous.
HISTORY_LIMIT = 20

#: document id -> current version. Keep in step with src/lib/legalDocuments.ts.
LEGAL_DOCUMENTS: Dict[str, str] = {
    "terms": "2026-12-08",
    "privacy": "2026-12-08",
}

#: What each stored entry means. Terms are agreed to (consent to the contract). Privacy is
#: acknowledged (a notice was shown); it is not consent to optional processing. Entries stored
#: before `basis` existed have none and stay valid: `is_current` checks only version and time.
BASIS: Dict[str, str] = {
    "terms": "agreement",
    "privacy": "acknowledgement",
}

#: Optional request field naming the two separate customer actions. Older clients omit it.
CONFIRMATIONS_FIELD = "confirmations"
CONFIRMATION_KEYS = ("termsAgreed", "privacyAcknowledged")

SOURCE_CHECKOUT = "website_checkout"
#: Optional request field saying how the customer accepted. Absent means a legacy client.
ACCEPTANCE_METHOD_FIELD = "acceptanceMethod"
ACCEPTANCE_METHODS = frozenset({"pay-click", "checkbox"})


class StaleOrInvalidVersion(ValueError):
    """The submitted versions are not exactly the current ones."""


def current_versions() -> Dict[str, str]:
    return dict(LEGAL_DOCUMENTS)


def validate_submitted(documents: Any) -> Dict[str, str]:
    """Return the current versions iff the caller named exactly them; else raise."""
    if not isinstance(documents, Mapping) or set(documents) != set(LEGAL_DOCUMENTS):
        raise StaleOrInvalidVersion("DOCUMENTS_MISMATCH")
    for doc_id, version in LEGAL_DOCUMENTS.items():
        if documents.get(doc_id) != version:
            raise StaleOrInvalidVersion("VERSION_STALE")
    return current_versions()


def validate_confirmations(confirmations: Any) -> None:
    """Absent is allowed (older clients). When present, both separate actions must be true."""
    if confirmations is None:
        return
    if (not isinstance(confirmations, Mapping) or set(confirmations) != set(CONFIRMATION_KEYS)
            or any(confirmations.get(key) is not True for key in CONFIRMATION_KEYS)):
        raise StaleOrInvalidVersion("CONFIRMATIONS_INVALID")


def validate_acceptance_method(method: Any) -> Optional[str]:
    """Absent (None) is legacy. Otherwise it must be exactly one allowlisted string."""
    if method is None:
        return None
    if not isinstance(method, str) or method not in ACCEPTANCE_METHODS:
        raise StaleOrInvalidVersion("ACCEPTANCE_METHOD_INVALID")
    return method
def epoch_seconds(value: Any) -> Optional[int]:
    """A positive whole-second timestamp as `int`, or None.

    boto3's DynamoDB resource returns every stored number as `decimal.Decimal`, so a value this
    module wrote as `int` comes back as `Decimal`. Accept both (never `bool`), and only integral
    values, so a row read from the table is judged exactly like the record that was written.
    """
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value if value > 0 else None
    if isinstance(value, Decimal) and value.is_finite() and value == value.to_integral_value():
        number = int(value)
        return number if number > 0 else None
    return None


def is_current(row: Optional[Mapping[str, Any]]) -> bool:
    """True when the stored acceptance covers every document at its current version."""
    stored = (row or {}).get(ATTRIBUTE)
    if not isinstance(stored, Mapping):
        return False
    documents = stored.get("documents")
    if not isinstance(documents, Mapping):
        return False
    for doc_id, version in LEGAL_DOCUMENTS.items():
        entry = documents.get(doc_id)
        if not isinstance(entry, Mapping) or entry.get("version") != version:
            return False
        if epoch_seconds(entry.get("acceptedAt")) is None:
            return False
    owner = stored.get("customerId")
    if not owner:
        return False
    # A re-claimed contact must not inherit an earlier customer's acceptance: the
    # evidence counts only for the row's current checkout owner.
    current_owner = (row or {}).get("checkoutCustomerId")
    if current_owner is not None and current_owner != owner:
        return False
    return True


def build_record(*, customer_id: str, now: int, source: str = SOURCE_CHECKOUT,
                 acceptance_method: Optional[str] = None) -> Dict[str, Any]:
    """The stored acceptance: document id, version, timestamp and verified customer identity.
    `acceptanceMethod` is stored only when supplied, so legacy records keep their exact shape.
    Superseded records move whole into the history list, which carries the method with them.
    """
    if not customer_id:
        raise ValueError("CUSTOMER_REQUIRED")
    validate_acceptance_method(acceptance_method)
    record = {
        "customerId": customer_id,
        "source": source,
        "acceptedAt": int(now),
        "documents": {doc_id: {"version": version, "acceptedAt": int(now), "basis": BASIS[doc_id]}
                      for doc_id, version in LEGAL_DOCUMENTS.items()},
    }
    if acceptance_method is not None:
        record[ACCEPTANCE_METHOD_FIELD] = acceptance_method
    return record


def status_payload(row: Optional[Mapping[str, Any]]) -> Dict[str, Any]:
    """Public view of acceptance state. Never echoes identity."""
    accepted = is_current(row)
    stored = (row or {}).get(ATTRIBUTE) if accepted else None
    return {
        "legalAccepted": accepted,
        "legalVersions": current_versions(),
        "legalAcceptedAt": int(stored["acceptedAt"]) if accepted and stored.get("acceptedAt") else None,
    }
