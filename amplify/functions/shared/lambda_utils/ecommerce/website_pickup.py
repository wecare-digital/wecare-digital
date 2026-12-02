"""Native pickup form contract for the existing owned-order payment rail.

No provider or storage calls. Native website initiation is independently gated.
The legacy Meta asset attestation applies only to the WhatsApp journey. A real
paid acceptance in an authorized isolated environment is required before
operators enable the native website release flag.
"""
from __future__ import annotations

from datetime import date
import os
import unicodedata

VERSION = "PICKUP-website-v1"
SKU = "SHP7Q4N9"
FLAG = "WEBSITE_PICKUP_ENABLED"
WINDOWS = frozenset({"morning", "afternoon", "evening", "flexible"})
FIELDS = frozenset({"pickup_address", "preferred_date", "pickup_window", "package_description"})


def ready():
    return os.environ.get(FLAG) == VERSION


def _text(value, limit):
    if not isinstance(value, str):
        raise ValueError("INVALID_PICKUP_FIELDS")
    value = unicodedata.normalize("NFC", value).strip()
    if (not value or len(value.encode("utf-16-le", errors="surrogatepass")) // 2 > limit
            or any(unicodedata.category(c).startswith("C") and c not in "\n\t" for c in value)):
        raise ValueError("INVALID_PICKUP_FIELDS")
    return value


def clean(raw):
    """Exact published fields and limits. No implicit booking or courier promise."""
    if not isinstance(raw, dict) or set(raw) != FIELDS:
        raise ValueError("INVALID_PICKUP_FIELDS")
    address = _text(raw["pickup_address"], 500)
    package = _text(raw["package_description"], 120)
    preferred = _text(raw["preferred_date"], 10)
    try:
        if date.fromisoformat(preferred).isoformat() != preferred:
            raise ValueError("INVALID_PICKUP_FIELDS")
    except ValueError:
        raise ValueError("INVALID_PICKUP_FIELDS") from None
    window = raw["pickup_window"]
    if not isinstance(window, str) or window not in WINDOWS:
        raise ValueError("INVALID_PICKUP_FIELDS")
    return {"pickup_address": address, "preferred_date": preferred,
            "pickup_window": window, "package_description": package}
