"""Shared request-reference validation and errors for Arogya assistance requests."""
from __future__ import annotations
import uuid
class InvalidPlan(ValueError):
    pass


class DraftConflict(RuntimeError):
    pass


def draft_id(value):
    if not isinstance(value, str):
        raise InvalidPlan('Invalid draft reference.')
    try:
        if str(uuid.UUID(value, version=4)) != value:
            raise ValueError
    except ValueError:
        raise InvalidPlan('Invalid draft reference.') from None
    return value
