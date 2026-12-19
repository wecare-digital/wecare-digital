"""In-process per-client request cap for anonymous public routes.

Why this exists next to ``rate_limit.check_client_rate_limit``
---------------------------------------------------------------
``check_client_rate_limit`` is the shared DynamoDB-backed limiter. It costs one
DynamoDB write per request and needs the function role to hold ``dynamodb:UpdateItem``
on the RateLimit table. The anonymous read routes this module protects (short-link
redirect, ``/auth/validate``) either cannot take that grant without an IAM change or
would pay a write on every hit. This cap needs neither: it is a fixed window held in the
warm Lambda container's memory, keyed on the caller's IP from ``lambda_utils.client_ip``.

What it does and does not give
------------------------------
* It bounds how fast ONE caller can drive ONE container. Sequential floods from a single
  client keep landing on the same warm containers, so the cap bites.
* It is not a global or exact limit: N concurrent containers allow up to N x the cap,
  and a cold start resets the window. Spend-bearing routes must keep using the
  fail-closed DynamoDB counters. This is a floor under the routes that had none.
* It fails open on any internal error and never stores a raw IP beyond the window.
* The limit is read from an environment variable; a missing, non-numeric or
  non-positive value falls back to the default. It is never "unlimited".
"""
from __future__ import annotations

import os
import time
from typing import Any, Callable, Dict, Mapping, Tuple

from lambda_utils.client_ip import client_ip

#: Hard bound on tracked clients so a spray of source addresses cannot grow memory.
MAX_TRACKED_CLIENTS = 4096


def limit_from_env(name: str, default: int) -> int:
    """A positive integer from the environment, else ``default``. Never zero or unlimited."""
    try:
        value = int(str(os.environ.get(name, "")).strip())
    except ValueError:
        return default
    return value if value > 0 else default


class LocalClientCap:
    """Fixed-window per-key counter held in process memory."""

    def __init__(self, limit: int, window_seconds: int = 60,
                 clock: Callable[[], float] = time.monotonic) -> None:
        self.limit = max(1, int(limit))
        self.window = max(1, int(window_seconds))
        self._clock = clock
        self._slots: Dict[str, Tuple[float, int]] = {}

    def allow(self, key: str) -> Tuple[bool, int]:
        """Count one request for ``key``. Returns ``(allowed, retry_after_seconds)``."""
        try:
            now = self._clock()
            start, count = self._slots.get(key, (now, 0))
            if now - start >= self.window:
                start, count = now, 0
            if count >= self.limit:
                return False, max(1, int(self.window - (now - start)) + 1)
            if key not in self._slots and len(self._slots) >= MAX_TRACKED_CLIENTS:
                self._evict(now)
            self._slots[key] = (start, count + 1)
            return True, 0
        except Exception:  # noqa: BLE001 - fail open, never break the route
            return True, 0

    def _evict(self, now: float) -> None:
        expired = [k for k, (start, _) in self._slots.items() if now - start >= self.window]
        for k in expired:
            del self._slots[k]
        if len(self._slots) >= MAX_TRACKED_CLIENTS:
            # Still full of live windows: drop the oldest quarter rather than refuse callers.
            oldest = sorted(self._slots, key=lambda k: self._slots[k][0])[: MAX_TRACKED_CLIENTS // 4]
            for k in oldest:
                del self._slots[k]

    def allow_event(self, event: Mapping[str, Any]) -> Tuple[bool, int]:
        """`allow` keyed on the client IP of an API Gateway event."""
        try:
            key = client_ip(event) or "unknown"
        except Exception:  # noqa: BLE001
            key = "unknown"
        return self.allow(key)
