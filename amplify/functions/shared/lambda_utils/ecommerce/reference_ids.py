"""One place that mints and validates customer-facing reference IDs (search, request, order-like).

IDs are canonical lowercase UUIDs. They are correlation handles, never credentials: every read
still proves ownership from the verified customer identity.
"""
import uuid


def valid_uuid(value):
    """True only for a canonical lowercase UUID string."""
    try:
        return isinstance(value, str) and str(uuid.UUID(value)) == value
    except (ValueError, TypeError):
        return False


def new_reference():
    """A fresh random reference for a new search, request or order-like record."""
    return str(uuid.uuid4())


def derived_reference(parent, *parts):
    """A repeatable reference: the same parent and parts always give the same ID, so a retry
    of one customer action is one record."""
    if not valid_uuid(parent):
        raise ValueError("invalid parent reference")
    return str(uuid.uuid5(uuid.UUID(parent), ":".join(str(part) for part in parts)))
