"""Sinch India enterprise SMS adapter - text-only DLT SMS. NOT READY: refuses every send.

Why this adapter cannot send yet
--------------------------------
The Sinch India *enterprise SMS* API contract for this account (endpoint, auth scheme,
request schema, DLT field names, delivery-callback shape) has not been verified, and no
credential exists: ``wecare/sinch/sms`` is absent from Secrets Manager in us-east-1 and
ap-south-1 (checked 2026-11-29). The RCS credential (``wecare/sinch/rcs``, Keycloak password
grant against the ACL Conversation API) is a different product and is NOT assumed to
authorise SMS.

Rather than invent an endpoint, the adapter is a closed boundary:

* :func:`build_request` produces the provider-neutral request every SMS send carries - the
  exact approved body (byte for byte, LF and spaces preserved), sender header, entity id,
  template id and chain id. It is pure and fully tested.
* :class:`SinchSmsAdapter` sends through an injected ``transport``. With no transport - the
  production default until the readiness gate clears - every send returns ``NOT_READY`` and
  nothing leaves the process. Nothing here substitutes another provider.

Enabling it later is two changes, both reviewable: implement ``transport`` against the
verified contract, and set ``NOTIF_ALERT_SMS_ENABLED=true`` once the readiness gate passes.

Text only
---------
The request has no media, card or URL field. The URL inside the approved ``Alert`` body is
part of that body's exact text, nothing more.
"""

from __future__ import annotations

import re
from typing import Any, Callable, Dict, Optional

PROVIDER_ID = "sinch-sms"
SECRET_ID = "wecare/sinch/sms"

ACCEPTED = "ACCEPTED"
NOT_READY = "NOT_READY"
FAILED = "FAILED"
RETRYABLE = "RETRYABLE"
RECONCILIATION_REQUIRED = "RECONCILIATION_REQUIRED"

_DIGITS = re.compile(r"^\d{12,25}$")
_HEADER = re.compile(r"^[A-Z]{6}$")


class SmsRequestError(ValueError):
    """The request cannot be built from this configuration. Never sent."""


def build_request(*, destination_e164: str, sender_id: str, entity_id: str,
                  template_id: str, chain_id: str, body: str) -> Dict[str, Any]:
    """The provider-neutral text SMS request. The body is passed through untouched."""
    if not re.match(r"^\+91\d{10}$", destination_e164 or ""):
        raise SmsRequestError("destination must be +91 followed by 10 digits")
    if not _HEADER.match(sender_id or ""):
        raise SmsRequestError("sender header must be 6 capital letters")
    for name, value in (("entity_id", entity_id), ("template_id", template_id),
                        ("chain_id", chain_id)):
        if not _DIGITS.match(value or ""):
            raise SmsRequestError(f"{name} missing or not numeric")
    if not isinstance(body, str) or not body.strip():
        raise SmsRequestError("body missing")
    return {
        "destination": destination_e164,
        "senderId": sender_id,
        "entityId": entity_id,
        "templateId": template_id,
        "chainId": chain_id,
        "body": body,
        "type": "text",
    }


Transport = Callable[[Dict[str, Any]], Dict[str, Any]]


class SinchSmsAdapter:
    """Sends one text SMS through ``transport``; with no transport, refuses.

    ``transport(request) -> {"status": ACCEPTED|FAILED|RETRYABLE|RECONCILIATION_REQUIRED,
    "providerMessageId": str, "errorCode": str}``. It must classify a timeout after the
    request left the process as RECONCILIATION_REQUIRED, never as RETRYABLE.
    """

    def __init__(self, transport: Optional[Transport] = None) -> None:
        self._transport = transport

    @property
    def ready(self) -> bool:
        return self._transport is not None

    def send(self, request: Dict[str, Any]) -> Dict[str, Any]:
        if self._transport is None:
            return {"status": NOT_READY, "providerMessageId": "",
                    "errorCode": "SINCH_SMS_CONTRACT_UNVERIFIED"}
        try:
            result = self._transport(request) or {}
        except Exception as exc:  # noqa: BLE001 - an adapter must not raise
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": type(exc).__name__}
        status = str(result.get("status") or FAILED)
        if (status not in (ACCEPTED, FAILED, RETRYABLE, RECONCILIATION_REQUIRED)
                or (status == ACCEPTED and not result.get("providerMessageId"))):
            status = RECONCILIATION_REQUIRED
        return {"status": status,
                "providerMessageId": str(result.get("providerMessageId") or ""),
                "errorCode": str(result.get("errorCode") or "")}


def default_adapter() -> SinchSmsAdapter:
    """The production adapter. Not ready until the verified transport is implemented."""
    return SinchSmsAdapter(transport=None)
