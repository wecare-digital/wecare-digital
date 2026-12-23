"""One rule for "is this customer's profile complete, and therefore Subscribe-only?".

OWNER RULE: a customer fills the customer information pages once. After that the website
never writes those details again; they change only through the WhatsApp Flow `Subscribe`
(flows/subscribe_profile.py, which writes the contact directly and never calls the website
profile route). Staff edits in the Workspace go through `core/contacts` and are unaffected.

`profile_complete` and `address_complete` are the checkout completeness rule, moved here so
checkout's `profileComplete` and the customer-profile write lock cannot drift apart.
"""
from __future__ import annotations

import re
from typing import Any, Dict, Optional

PROFILE_LOCKED = "PROFILE_LOCKED"
PERSONAL_FIELDS = frozenset({
    "fullName", "username", "firstName", "lastName", "companyName", "designation",
    "email", "emailProof", "address",
})


def profile_complete(row: Optional[Dict[str, Any]]) -> bool:
    return bool(row and all(isinstance(row.get(field), str) and row[field].strip()
                            for field in ("firstName", "lastName", "companyName", "designation")))


def address_complete(address: Optional[Dict[str, Any]]) -> bool:
    if not address or not all(isinstance(address.get(field), str) and address[field].strip()
                              for field in ("addressLine1", "addressLine2", "locality", "city",
                                            "state", "postalCode", "country", "countryCode")):
        return False
    return address["countryCode"].upper() != "IN" or bool(re.fullmatch(r"[1-9][0-9]{5}", address["postalCode"]))


def is_locked(row: Optional[Dict[str, Any]], stored_address: Optional[Dict[str, Any]]) -> bool:
    """True when the stored profile is complete (details and delivery address)."""
    return profile_complete(row) and address_complete(stored_address)


def touches_personal_fields(body: Dict[str, Any]) -> bool:
    return bool(set(body) & PERSONAL_FIELDS)
