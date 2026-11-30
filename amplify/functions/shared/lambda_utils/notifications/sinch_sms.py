"""Sinch India enterprise SMS with exact DLT text: GET API (live) or OAuth v12 (pending).

GET API (the working path). Sinch onboarded App ID wecarealt on the Push GET API
on 30 Nov 2026. The request is the Push API v3.7 section 5.1.1 URL on
jumbo.aclgateway.com, which is reachable from any IP (push3 is not):
  GET https://jumbo.aclgateway.com/servlet/com.aclwireless.pushconnectivity.listeners.TextListener
      ?appid&userId&pass&contenttype=1&from&to&text&alert=1&selfid=true&intflag=false
      &dpi=<PE ID>&dtm=<DLT template ID>&tc=3
Success is a bare response id (``wecarealt-1796041863849-8764-0401``); a refusal is a
bare negative code from section 9.1 (``-10`` authentication failed). Both approved
templates were delivered this way on 30 Nov 2026. The chain ID has no GET parameter;
Sinch binds it to the account. The URL carries the password, so it is never logged.

OAuth v12 (not usable yet). jumbo.aclgateway.com/v12/enterprises/messages.json needs
a Sinch-issued bearer token; Sinch says that requires a fresh integration. Kept for
that future integration, behind SINCH_SMS_OAUTH_DLT_VERIFIED.

Readiness requires SINCH_SMS_TRANSPORT_ENABLED=true and then either
SINCH_SMS_GET_API_ENABLED=true with appid/userId/pass in wecare/sinch/sms, or
SINCH_SMS_OAUTH_DLT_VERIFIED=true with an OAuth credential. GET wins when both are set.
Missing prerequisites fail closed. No RCS credential reuse, no fixed-IP provisioning.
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


OAUTH_HOST = "jumbo.aclgateway.com"
OAUTH_URL = "https://jumbo.aclgateway.com/v12/enterprises/messages.json"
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


def build_oauth_payload(request: Dict[str, Any], credentials: Dict[str, str]) -> Dict[str, Any]:
    """Proposed v12 multi-message DLT envelope; enabled only after Sinch confirmation.

    The exact DLT text is never transformed. The PE, template and service category
    are carried in the envelope, following the documented v4 multi-JSON placement.
    The chain ID stays in the validated local configuration, not an invented API field.
    """
    msgid = str(request.get("clientMessageId") or "")
    if not re.fullmatch(r"wc-[0-9a-f]{40}", msgid):
        raise SmsRequestError("stable client message id required")
    return {
        "appid": credentials["appid"],
        "contenttype": "1",
        "selfid": "true",
        "alert": "1",
        "intflag": "false",
        "dpi": request["entityId"],
        "msgid": msgid,
        "messages": [{
            "id": "1",
            "to": request["destination"].lstrip("+"),
            "from": request["senderId"],
            "msg": request["body"],
            "dtm": request["templateId"],
            "tc": TEMPLATE_CATEGORY_SERVICE_IMPLICIT,
        }],
    }


def classify_oauth_response(http_status: int, body: Any) -> Dict[str, Any]:
    """Never infer delivery from HTTP success or retry an uncertain submission."""
    if http_status == 429:
        return {"status": RETRYABLE, "providerMessageId": "", "errorCode": "HTTP_429"}
    if http_status >= 500 or 300 <= http_status < 400:
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": f"HTTP_{http_status}"}
    if 400 <= http_status < 500:
        return {"status": FAILED, "providerMessageId": "", "errorCode": f"HTTP_{http_status}"}
    if not isinstance(body, dict) or not 200 <= http_status < 300:
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": "UNREADABLE_RESPONSE"}
    accepted = str(body.get("accepted", "")).strip().lower() == "true"
    respid = str(body.get("respid") or body.get("responseid") or "").strip()
    if accepted and respid:
        return {"status": ACCEPTED, "providerMessageId": respid, "errorCode": ""}
    code = str(body.get("error") or "").strip()
    if code in _DUPLICATE_CODES:
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": f"SINCH_{code}_REPEATED_MSGID"}
    if not accepted and (code in _PERMANENT_CODES or (code.startswith("-") and code[1:].isdigit())):
        return {"status": FAILED, "providerMessageId": "", "errorCode": f"SINCH_{code}"}
    return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
            "errorCode": "UNEXPECTED_RESPONSE"}


def oauth_transport(credentials: Dict[str, str], *, opener: Any = None,
                    timeout: float = 10.0) -> Transport:
    """POST to the fixed India OAuth endpoint, never logging or forwarding the token."""
    import json
    import socket
    import urllib.error
    import urllib.request

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    open_url = opener or urllib.request.build_opener(NoRedirect()).open

    def send(request: Dict[str, Any]) -> Dict[str, Any]:
        try:
            data = json.dumps(build_oauth_payload(request, credentials),
                              ensure_ascii=False).encode("utf-8")
        except (SmsRequestError, KeyError, TypeError, ValueError):
            return {"status": FAILED, "providerMessageId": "", "errorCode": "INVALID_SMS_REQUEST"}
        req = urllib.request.Request(
            OAUTH_URL, data=data, method="POST",
            headers={"Content-Type": "application/json",
                     "Authorization": "Bearer " + credentials["oauth_token"]})
        try:
            with open_url(req, timeout=timeout) as resp:
                status, raw = int(getattr(resp, "status", 200)), resp.read()
        except urllib.error.HTTPError as exc:
            status, raw = int(exc.code), (exc.read() if exc.fp else b"")
        except urllib.error.URLError as exc:
            reason = getattr(exc, "reason", None)
            if isinstance(reason, (socket.gaierror, ConnectionRefusedError)):
                return {"status": RETRYABLE, "providerMessageId": "", "errorCode": "CONNECT_FAILED"}
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": "TRANSPORT_OUTCOME_UNKNOWN"}
        except (TimeoutError, OSError):
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": "TRANSPORT_OUTCOME_UNKNOWN"}
        try:
            body = json.loads(raw or b"{}")
        except ValueError:
            body = None
        return classify_oauth_response(status, body)

    return send


GET_HOST = "jumbo.aclgateway.com"
GET_URL = ("https://jumbo.aclgateway.com/servlet/"
           "com.aclwireless.pushconnectivity.listeners.TextListener")
#: Section 5.1.1: the GET request is limited to 1024 characters.
GET_MAX_URL_LENGTH = 1024
_GET_RESPID = re.compile(r"^[A-Za-z0-9_.]+(?:-[A-Za-z0-9_.]+){2,}$")
_GET_CODE = re.compile(r"^-\d+$")
_ACCOUNT_ID = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")


def build_get_url(request: Dict[str, Any], credentials: Dict[str, str]) -> str:
    """The section 5.1.1 GET URL. The approved text is URL-encoded, never altered."""
    import urllib.parse
    query = urllib.parse.urlencode({
        "appid": credentials["appid"],
        "userId": credentials["userId"],
        "pass": credentials["pass"],
        "contenttype": "1",
        "from": request["senderId"],
        "to": request["destination"].lstrip("+"),
        "text": request["body"],
        "alert": "1",
        "selfid": "true",
        "intflag": "false",
        "dpi": request["entityId"],
        "dtm": request["templateId"],
        "tc": TEMPLATE_CATEGORY_SERVICE_IMPLICIT,
    })
    url = GET_URL + "?" + query
    if len(url) > GET_MAX_URL_LENGTH:
        raise SmsRequestError("GET request exceeds 1024 characters")
    return url


def classify_get_response(http_status: int, raw: Any) -> Dict[str, Any]:
    """Bare response id = accepted; bare negative code = refused. Never infer delivery."""
    if http_status == 429:
        return {"status": RETRYABLE, "providerMessageId": "", "errorCode": "HTTP_429"}
    if http_status >= 500 or 300 <= http_status < 400:
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": f"HTTP_{http_status}"}
    if 400 <= http_status < 500:
        return {"status": FAILED, "providerMessageId": "", "errorCode": f"HTTP_{http_status}"}
    if not 200 <= http_status < 300:
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": "UNREADABLE_RESPONSE"}
    try:
        text = (raw.decode("utf-8") if isinstance(raw, (bytes, bytearray)) else str(raw or ""))
    except UnicodeDecodeError:
        text = ""
    text = text.strip()
    if _GET_CODE.match(text):
        if text in _DUPLICATE_CODES:
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": f"SINCH_{text}_REPEATED_MSGID"}
        return {"status": FAILED, "providerMessageId": "", "errorCode": f"SINCH_{text}"}
    if _GET_RESPID.match(text) and len(text) <= 120:
        return {"status": ACCEPTED, "providerMessageId": text, "errorCode": ""}
    return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
            "errorCode": "UNEXPECTED_RESPONSE"}


def get_transport(credentials: Dict[str, str], *, opener: Any = None,
                  timeout: float = 10.0) -> Transport:
    """GET to the fixed India Push URL. The URL holds the password: never log or return it."""
    import socket
    import urllib.error
    import urllib.request

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    open_url = opener or urllib.request.build_opener(NoRedirect()).open

    def send(request: Dict[str, Any]) -> Dict[str, Any]:
        try:
            url = build_get_url(request, credentials)
        except (SmsRequestError, KeyError, TypeError, ValueError, AttributeError):
            return {"status": FAILED, "providerMessageId": "", "errorCode": "INVALID_SMS_REQUEST"}
        req = urllib.request.Request(url, method="GET")
        try:
            with open_url(req, timeout=timeout) as resp:
                status, raw = int(getattr(resp, "status", 200)), resp.read()
        except urllib.error.HTTPError as exc:
            status, raw = int(exc.code), (exc.read() if exc.fp else b"")
        except urllib.error.URLError as exc:
            reason = getattr(exc, "reason", None)
            if isinstance(reason, (socket.gaierror, ConnectionRefusedError)):
                return {"status": RETRYABLE, "providerMessageId": "", "errorCode": "CONNECT_FAILED"}
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": "TRANSPORT_OUTCOME_UNKNOWN"}
        except (TimeoutError, OSError):
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": "TRANSPORT_OUTCOME_UNKNOWN"}
        return classify_get_response(status, raw)

    return send


_get_credential_cache: Dict[str, Any] = {}


def load_get_credentials(secrets_client: Any = None) -> Dict[str, str]:
    """appid, userId (defaults to appid) and pass from wecare/sinch/sms; {} when incomplete."""
    import json
    import os
    import time
    stamp = time.monotonic()
    if _get_credential_cache.get("expires", 0) > stamp:
        return _get_credential_cache["value"]
    try:
        client = secrets_client
        if client is None:
            import boto3
            client = boto3.client("secretsmanager",
                                  region_name=os.environ.get("AWS_REGION", "us-east-1"))
        data = json.loads(client.get_secret_value(SecretId=SECRET_ID)["SecretString"])
        app = str(data.get("appid") or "").strip()
        legacy_app = str(data.get("app_id") or "").strip()
        if app and legacy_app and app != legacy_app:
            return {}
        app = app or legacy_app
        user = str(data.get("userId") or data.get("user_id") or app).strip()
        password = str(data.get("pass") or "")
        if (not _ACCOUNT_ID.match(app) or not _ACCOUNT_ID.match(user) or not password
                or any(c in password for c in "\r\n\x00")):
            return {}
        value = {"appid": app, "userId": user, "pass": password}
    except Exception:
        return {}
    _get_credential_cache.update(expires=stamp + 300, value=value)
    return value


_credential_cache: Dict[str, Any] = {}


def load_credentials(secrets_client: Any = None) -> Dict[str, str]:
    """Load only OAuth-specific credentials. Accept the existing app_id/appid alias.

    Cache successful reads briefly to accommodate rotation; never cache failure.
    Do not accept arbitrary hosts or substitute the portal, RCS, or Push password.
    """
    import json
    import os
    import time
    stamp = time.monotonic()
    if _credential_cache.get("expires", 0) > stamp:
        return _credential_cache["value"]
    try:
        client = secrets_client
        if client is None:
            import boto3
            client = boto3.client("secretsmanager",
                                  region_name=os.environ.get("AWS_REGION", "us-east-1"))
        data = json.loads(client.get_secret_value(SecretId=SECRET_ID)["SecretString"])
        app = str(data.get("appid") or "").strip()
        legacy_app = str(data.get("app_id") or "").strip()
        if app and legacy_app and app != legacy_app:
            return {}
        app = app or legacy_app
        host = str(data.get("oauth_host") or OAUTH_HOST).strip()
        token = str(data.get("oauth_token") or "").strip()
        if token.lower().startswith("bearer "):
            token = token[7:].strip()
        if (not app or host != OAUTH_HOST or not token
                or not re.fullmatch(r"[A-Za-z0-9._~+/=-]+", token)):
            return {}
        value = {"appid": app, "oauth_host": host, "oauth_token": token}
    except Exception:
        return {}
    _credential_cache.update(expires=stamp + 300, value=value)
    return value


def default_adapter(secrets_client: Any = None) -> SinchSmsAdapter:
    """GET API when enabled, else OAuth v12 only after its DLT envelope is verified."""
    import os
    if os.environ.get("SINCH_SMS_TRANSPORT_ENABLED", "").strip().lower() != "true":
        return SinchSmsAdapter(transport=None)
    if os.environ.get("SINCH_SMS_GET_API_ENABLED", "").strip().lower() == "true":
        get_credentials = load_get_credentials(secrets_client)
        if not get_credentials:
            return SinchSmsAdapter(transport=None)
        return SinchSmsAdapter(transport=get_transport(get_credentials))
    if os.environ.get("SINCH_SMS_OAUTH_DLT_VERIFIED", "").strip().lower() != "true":
        return SinchSmsAdapter(transport=None)
    credentials = load_credentials(secrets_client)
    if not credentials:
        return SinchSmsAdapter(transport=None)
    return SinchSmsAdapter(transport=oauth_transport(credentials))
