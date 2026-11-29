"""Sinch India enterprise SMS adapter - text-only DLT SMS over the Push API (v3.7).

Contract
--------
Sinch India "User Guide - API Specification Push (v3.7)", section 5.3.1 Single JSON:

    POST https://push3.aclgateway.com/v1/enterprises/messages.json
    Content-Type: application/json
    {"appid", "userId", "pass", "contenttype": "1", "from", "to", "alert": "1",
     "selfid": "true", "intflag": "false", "dpi", "dtm", "tc", "text", "msgid"}

    accepted:  {"respid": "...", "accepted": "true", "msgid": ""}
    rejected:  {"accepted": "false", "msgid": "", "error": "-1"}      (section 9.1 codes)

``dpi`` is the DLT principal entity id, ``dtm`` the DLT template id, ``tc=3`` Service
Implicit, ``alert=1`` an alert message (not a DND-checked promotional push). ``text`` is
the approved body byte for byte; JSON encoding carries the LFs and the spaces in AlertWA
unchanged. There is no media field: this is text SMS only.

``msgid`` is a deterministic hash of the per-channel claim key, so the same alert always
carries the same id and Sinch answers a repeat with -12 "Repeated Message Id Received"
rather than sending twice.

Credential
----------
Secrets Manager ``wecare/sinch/sms`` with keys ``appid``, ``userId``, ``pass`` (and optional
``subappid``). It is separate from the RCS credential. Until it exists, or while
``SINCH_SMS_TRANSPORT_ENABLED`` is not ``true``, :func:`default_adapter` has no transport and
every send returns ``NOT_READY`` without leaving the process. Nothing here substitutes
another provider or route.

Readiness still to confirm with Sinch (not provable from the document): whether the
account requires source-IP whitelisting for the Push API (Lambda has no fixed egress IP),
whether ``selfid=true`` keeps our ``msgid``, and the DLR callback URL registration.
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


PUSH_URL = "https://push3.aclgateway.com/v1/enterprises/messages.json"
TEMPLATE_CATEGORY_SERVICE_IMPLICIT = "3"
#: Section 9.1 rejection codes. Refusals: nothing was sent.
_PERMANENT_CODES = {"-1", "-2", "-3", "-4", "-5", "-6", "-7", "-8", "-10", "-11", "-13",
                    "-14", "-15", "-16", "-17", "-18", "-19", "-27", "-75"}
#: Sinch already holds this msgid: an earlier attempt reached it. Never resend.
_DUPLICATE_CODES = {"-12"}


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
                    "errorCode": "SINCH_SMS_NOT_CONFIGURED"}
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


def client_message_id(claim_key: str) -> str:
    """Stable per-alert, per-channel id for Sinch ``msgid`` (max 100 chars)."""
    import hashlib
    return "wc-" + hashlib.sha256(claim_key.encode()).hexdigest()[:40]


def build_push_payload(request: Dict[str, Any], credentials: Dict[str, str]) -> Dict[str, Any]:
    """Section 5.3.1 Single JSON body. The text is passed through untouched."""
    payload = {
        "appid": credentials["appid"],
        "userId": credentials["userId"],
        "pass": credentials["pass"],
        "contenttype": "1",
        "from": request["senderId"],
        "to": request["destination"].lstrip("+"),
        "alert": "1",
        "selfid": "true",
        "intflag": "false",
        "dpi": request["entityId"],
        "dtm": request["templateId"],
        "tc": TEMPLATE_CATEGORY_SERVICE_IMPLICIT,
        "text": request["body"],
    }
    if request.get("clientMessageId"):
        payload["msgid"] = request["clientMessageId"]
    if credentials.get("subappid"):
        payload["subappid"] = credentials["subappid"]
    return payload


def classify_push_response(http_status: int, body: Any) -> Dict[str, Any]:
    """Map a Push API answer to the adapter vocabulary."""
    if http_status in (429, 502, 503, 504):
        return {"status": RETRYABLE, "providerMessageId": "", "errorCode": f"HTTP_{http_status}"}
    if http_status >= 500:
        # The gateway took the request and failed while handling it: may have been sent.
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": f"HTTP_{http_status}"}
    if not isinstance(body, dict):
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": "UNREADABLE_RESPONSE"}
    accepted = str(body.get("accepted", "")).strip().lower() == "true"
    respid = str(body.get("respid") or "").strip()
    if accepted and respid:
        return {"status": ACCEPTED, "providerMessageId": respid, "errorCode": ""}
    code = str(body.get("error") or "").strip()
    if code in _DUPLICATE_CODES:
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": f"SINCH_{code}_REPEATED_MSGID"}
    if code in _PERMANENT_CODES or (code.startswith("-") and code[1:].isdigit()):
        return {"status": FAILED, "providerMessageId": "", "errorCode": f"SINCH_{code}"}
    if 400 <= http_status < 500:
        return {"status": FAILED, "providerMessageId": "", "errorCode": f"HTTP_{http_status}"}
    return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
            "errorCode": "UNEXPECTED_RESPONSE"}


def push_transport(credentials: Dict[str, str], *, opener: Any = None,
                   timeout: float = 10.0) -> Transport:
    """A transport that POSTs one text SMS to the Push API. Never logs the credential."""
    import json
    import urllib.error
    import urllib.request

    open_url = opener or urllib.request.urlopen

    def send(request: Dict[str, Any]) -> Dict[str, Any]:
        data = json.dumps(build_push_payload(request, credentials),
                          ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(PUSH_URL, data=data, method="POST",
                                     headers={"Content-Type": "application/json"})
        try:
            with open_url(req, timeout=timeout) as resp:
                status, raw = int(getattr(resp, "status", 200)), resp.read()
        except urllib.error.HTTPError as exc:
            status, raw = int(exc.code), (exc.read() if exc.fp else b"")
        except urllib.error.URLError as exc:
            reason = getattr(exc, "reason", None)
            if isinstance(reason, TimeoutError) or "timed out" in str(reason).lower():
                return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                        "errorCode": "TIMEOUT"}
            # DNS failure, refused or reset before a response: urllib had not finished
            # sending, and Sinch rejects a repeated msgid anyway, so a retry is safe.
            return {"status": RETRYABLE, "providerMessageId": "",
                    "errorCode": "CONNECT_FAILED"}
        except TimeoutError:
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": "TIMEOUT"}
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            body = None
        return classify_push_response(status, body)

    return send


_REQUIRED_SECRET_KEYS = ("appid", "userId", "pass")
_credential_cache: Dict[str, Any] = {}


def load_credentials(secrets_client: Any = None) -> Dict[str, str]:
    """``wecare/sinch/sms`` or ``{}``. Never logs a value."""
    if _credential_cache.get("loaded"):
        return _credential_cache["value"]
    import json
    import os
    try:
        client = secrets_client
        if client is None:
            import boto3
            client = boto3.client("secretsmanager",
                                  region_name=os.environ.get("AWS_REGION", "us-east-1"))
        data = json.loads(client.get_secret_value(SecretId=SECRET_ID)["SecretString"])
        value = {k: str(data.get(k) or "").strip() for k in (*_REQUIRED_SECRET_KEYS, "subappid")}
        if not all(value[k] for k in _REQUIRED_SECRET_KEYS):
            value = {}
    except Exception:  # noqa: BLE001 - missing secret means not ready, not a crash
        value = {}
    _credential_cache.update(loaded=True, value=value)
    return value


def default_adapter(secrets_client: Any = None) -> SinchSmsAdapter:
    """Ready only with SINCH_SMS_TRANSPORT_ENABLED=true AND a complete credential."""
    import os
    if os.environ.get("SINCH_SMS_TRANSPORT_ENABLED", "").strip().lower() != "true":
        return SinchSmsAdapter(transport=None)
    credentials = load_credentials(secrets_client)
    if not credentials:
        return SinchSmsAdapter(transport=None)
    return SinchSmsAdapter(transport=push_transport(credentials))
