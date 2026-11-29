"""Sinch India enterprise SMS adapter: text-only DLT SMS over the ACL Push v3 Single JSON API.

Contract (Sinch "User Guide API Specification Push v3.7", Jan 2024)
-------------------------------------------------------------------
``POST https://push3.aclgateway.com/v1/enterprises/messages.json`` with a JSON object of
string fields: ``appid``, ``userId``, ``pass`` (and optional ``subappid``) from the secret;
``contenttype`` "1" (7-bit text), ``from`` (sender header), ``to`` ("91" + 10 digits),
``alert`` "1", ``selfid`` "true", ``intflag`` "false", ``dpi`` (DLT principal entity id),
``dtm`` (DLT template id), ``tc`` (template category, default "3" Service Implicit),
``text`` (the approved body, byte for byte) and ``msgid`` (a hash of the alert claim key).
The DLT chain id has no API field: it is bound to the sender on the Sinch account side.
This is the Push API, not the InstaAlert (OTP) API, which is not used.

Gates (nothing sends on deploy)
-------------------------------
* ``NOTIF_ALERT_SMS_ENABLED=true`` on the notification worker (checked by alerts.py).
* ``SINCH_SMS_CONTRACT_VERIFIED=true`` on the same Lambda: the explicit opt-in that the
  Push contract and account setup were confirmed. Without it the adapter has no transport
  and refuses with ``SINCH_SMS_CONTRACT_UNVERIFIED``.
* Secrets Manager secret ``wecare/sinch/sms`` with ``appid``, ``userId``, ``pass`` (and
  optional ``subappid``). Missing or incomplete: refuses with ``SINCH_SMS_NOT_CONFIGURED``
  before any claim or HTTP call. Only field names are ever logged, never values.

Outcomes
--------
One attempt per call; the worker owns retries. Accepted: ``respid`` is the provider message
id. A timeout, connection reset, unreadable reply or 5xx may mean the gateway accepted the
message, so those map to RECONCILIATION_REQUIRED. HTTP 429 and 503 are RETRYABLE. Gateway
rejection codes are permanent (FAILED), except -12 ("repeated message id"): the gateway
already holds this ``msgid``, so it is reconciled, never failed and never resent.

Text only
---------
The request has no media, card or URL field. The URL inside the approved ``Alert`` body is
part of that body's exact text, nothing more.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request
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
_CATEGORIES = ("1", "2", "3", "4")  # Transactional, Promotional, Service Implicit/Explicit

ENDPOINT = "https://push3.aclgateway.com/v1/enterprises/messages.json"
TIMEOUT_SECONDS = 15
VERIFIED_FLAG = "SINCH_SMS_CONTRACT_VERIFIED"
REASON_UNVERIFIED = "SINCH_SMS_CONTRACT_UNVERIFIED"
REASON_NOT_CONFIGURED = "SINCH_SMS_NOT_CONFIGURED"
SECRET_TTL_SECONDS = 300

#: Synchronous gateway rejections (Push v3.7). All permanent except -12.
REJECTIONS = {
    "-1": "user or password incorrect, or appid missing", "-2": "userId missing",
    "-3": "password missing", "-4": "content type missing", "-5": "sender missing",
    "-6": "MSISDN missing", "-7": "text missing", "-8": "msgid missing",
    "-10": "authentication failed", "-11": "service blocked for user",
    "-12": "repeated message id", "-13": "invalid content type",
    "-14": "international not allowed", "-15": "invalid packet", "-16": "invalid alert flag",
    "-17": "direct pushing not allowed", "-18": "CLI not registered",
    "-19": "operator-specific MSISDN blocked", "-27": "blocked text",
    "-75": "invalid JSON", "-79": "batch size exceeded",
}
DUPLICATE_MESSAGE_ID = "-12"


class SmsRequestError(ValueError):
    """The request cannot be built from this configuration. Never sent."""


def build_request(*, destination_e164: str, sender_id: str, entity_id: str,
                  template_id: str, chain_id: str, body: str,
                  template_category: str = "3") -> Dict[str, Any]:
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
    if template_category not in _CATEGORIES:
        raise SmsRequestError("template category must be 1, 2, 3 or 4")
    return {
        "destination": destination_e164,
        "senderId": sender_id,
        "entityId": entity_id,
        "templateId": template_id,
        "chainId": chain_id,
        "templateCategory": template_category,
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
    def not_ready_reason(self) -> str:
        """Empty when a send may proceed, else the refusal code."""
        if self._transport is None:
            return REASON_UNVERIFIED
        check = getattr(self._transport, "readiness", None)
        return str(check() or "") if callable(check) else ""

    @property
    def ready(self) -> bool:
        return not self.not_ready_reason

    def send(self, request: Dict[str, Any]) -> Dict[str, Any]:
        reason = self.not_ready_reason
        if reason:
            return {"status": NOT_READY, "providerMessageId": "", "errorCode": reason}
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


def _digits(destination_e164: str) -> str:
    if not re.match(r"^\+91\d{10}$", destination_e164 or ""):
        raise SmsRequestError("destination must be +91 followed by 10 digits")
    return destination_e164[1:]


def message_id(key: str) -> str:
    """Enterprise msgid (max 100 chars): a hash of the claim key, so it is stable and safe."""
    return "wc" + hashlib.sha256(str(key).encode("utf-8")).hexdigest()[:48]


def build_payload(request: Dict[str, Any], credentials: Dict[str, str]) -> Dict[str, str]:
    """The Push v3 Single JSON body. All values are strings; ``text`` is untouched."""
    payload = {
        "appid": credentials["appid"], "userId": credentials["userId"],
        "pass": credentials["pass"],
        "contenttype": "1", "from": request["senderId"], "to": _digits(request["destination"]),
        "alert": "1", "selfid": "true", "intflag": "false",
        "dpi": request["entityId"], "dtm": request["templateId"],
        "tc": request.get("templateCategory") or "3", "text": request["body"],
    }
    if credentials.get("subappid"):
        payload["subappid"] = credentials["subappid"]
    if request.get("messageKey"):
        payload["msgid"] = message_id(request["messageKey"])
    return payload


def classify_response(status: int, body: str) -> Dict[str, Any]:
    """Map one HTTP reply to an adapter outcome. Pure."""
    data: Any = None
    try:
        data = json.loads(body)
    except (TypeError, ValueError):
        pass
    data = data if isinstance(data, dict) else {}
    error = str(data.get("error") or "").strip()
    if 200 <= status < 300 or error in REJECTIONS:
        if error == DUPLICATE_MESSAGE_ID:
            # The gateway already holds this msgid: reconcile, never fail or resend.
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": "SINCH_-12"}
        if error in REJECTIONS:
            return {"status": FAILED, "providerMessageId": "", "errorCode": f"SINCH_{error}"}
        accepted = str(data.get("accepted")).strip().lower()
        respid = str(data.get("respid") or "").strip()
        if accepted == "true" and respid:
            return {"status": ACCEPTED, "providerMessageId": respid, "errorCode": ""}
        if accepted == "false":
            return {"status": FAILED, "providerMessageId": "",
                    "errorCode": f"SINCH_{error}" if error else "SINCH_REJECTED"}
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": "SINCH_UNREADABLE_REPLY"}
    if status in (429, 503):
        return {"status": RETRYABLE, "providerMessageId": "", "errorCode": f"HTTP_{status}"}
    if status >= 500:
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": f"HTTP_{status}"}
    return {"status": FAILED, "providerMessageId": "", "errorCode": f"HTTP_{status}"}


def _post(url: str, data: bytes, timeout: int) -> "tuple[int, str]":
    req = urllib.request.Request(url, data=data, method="POST",
                                 headers={"Content-type": "application/JSON"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed https URL
            return resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8", "replace")


class PushTransport:
    """Sends one request through the Push v3 API. Credentials come from Secrets Manager only."""

    def __init__(self, *, secrets_client: Any = None, post: Optional[Callable[..., Any]] = None,
                 clock: Callable[[], float] = time.time) -> None:
        self._secrets = secrets_client
        self._post = post or _post
        self._clock = clock
        self._cache: Dict[str, Any] = {"value": None, "at": 0.0}
        self.missing: tuple = ()

    def _credentials(self) -> Optional[Dict[str, str]]:
        now = self._clock()
        if self._cache["value"] is not None and now - self._cache["at"] < SECRET_TTL_SECONDS:
            return self._cache["value"]
        from lambda_utils.logging import get_logger, log_event
        logger = get_logger(__name__)
        try:
            client = self._secrets
            if client is None:
                import boto3
                client = boto3.client("secretsmanager", region_name="us-east-1")
            raw = json.loads(client.get_secret_value(SecretId=SECRET_ID)["SecretString"])
        except Exception as exc:  # noqa: BLE001 - never log the secret or the exception text
            log_event(logger, "sinch_sms_secret_unavailable", level="error",
                      error=type(exc).__name__)
            self.missing = ("secret",)
            return None
        raw = raw if isinstance(raw, dict) else {}
        missing = tuple(f for f in ("appid", "userId", "pass")
                        if not isinstance(raw.get(f), str) or not raw[f].strip())
        if missing:
            log_event(logger, "sinch_sms_secret_incomplete", level="error",
                      missingFields=list(missing))
            self.missing = missing
            return None
        creds = {f: raw[f] for f in ("appid", "userId", "pass")}
        if isinstance(raw.get("subappid"), str) and raw["subappid"].strip():
            creds["subappid"] = raw["subappid"]
        self.missing = ()
        self._cache.update(value=creds, at=now)
        return creds

    def readiness(self) -> str:
        if not os.environ.get(VERIFIED_FLAG, "").strip().lower() == "true":
            return REASON_UNVERIFIED
        return "" if self._credentials() else REASON_NOT_CONFIGURED

    def __call__(self, request: Dict[str, Any]) -> Dict[str, Any]:
        reason = self.readiness()
        if reason:
            return {"status": NOT_READY, "providerMessageId": "", "errorCode": reason}
        try:
            payload = build_payload(request, self._credentials() or {})
        except (SmsRequestError, KeyError):
            return {"status": FAILED, "providerMessageId": "", "errorCode": "SINCH_BAD_REQUEST"}
        data = json.dumps(payload).encode("utf-8")
        try:
            status, body = self._post(ENDPOINT, data, TIMEOUT_SECONDS)
        except Exception as exc:  # noqa: BLE001 - timeout/reset after send: may have been accepted
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": type(exc).__name__}
        return classify_response(int(status), body)


def parse_dlr(payload: Any) -> Dict[str, str]:
    """Normalise a Push DLR (POST JSON form). Pure; no webhook is wired to it yet.

    Returns ``messageId`` (our msgid), ``providerMessageId`` (respid), ``status`` one of
    DELIVERED / FAILED / PENDING, the operator ``errorCode`` (ACL_100..ACL_233) and times.
    """
    data = payload if isinstance(payload, dict) else {}
    raw = str(data.get("sms_delv_status") or "").strip().lower()
    remarks = str(data.get("remarks") or "").strip()
    if raw == "delivered":
        status = "DELIVERED"
    elif raw in ("failed", "undelivered", "rejected", "expired") or remarks.upper().startswith("ACL_"):
        status = "FAILED"
    else:
        status = "PENDING"
    return {"messageId": str(data.get("msg_id") or ""),
            "providerMessageId": str(data.get("rqst_ack_id") or ""), "status": status,
            "errorCode": remarks if remarks.upper().startswith("ACL_") else "",
            "deliveredAt": str(data.get("sms_delv_dttime") or ""),
            "submitTime": str(data.get("submitTime") or ""),
            "handsetTime": str(data.get("handsetTime") or "")}


def default_adapter() -> SinchSmsAdapter:
    """The production adapter. Its transport refuses until SINCH_SMS_CONTRACT_VERIFIED=true
    and the ``wecare/sinch/sms`` secret is complete."""
    return SinchSmsAdapter(transport=PushTransport())
