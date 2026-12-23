"""WECARE.DIGITAL "send these flight results to WhatsApp" (design: docs/design/travel-whatsapp-share.md).

Routes (API Gateway HTTP API, https://wecare.digital/api):
  GET  /travel/share/status   {"enabled": bool, "crm": false, "consentVersion": "..."}
  POST /travel/share          send one search summary to the visitor's own verified WhatsApp number

Everything here is behind TRAVEL_SHARE_ENABLED (default ON; an explicit false/0/no/off is the emergency kill switch). While it is off the status route
says so, the page shows nothing, and POST answers 404 "disabled" before reading the body.

Decisions the owner approved (design doc, A to F):
  A  The destination is never typed. The visitor first signs in with the existing customer
     WhatsApp OTP; this Lambda checks the resulting Cognito access token (GetUser) and sends
     to the phone_number on that account. A typed number is not accepted at all.
  B  Template text is the design doc's. Nothing is registered or invented here: the template
     name is read from TRAVEL_SHARE_TEMPLATE (default empty). Empty means "not configured" and
     the feature reports itself disabled even when the flag is on.
  C  Both consent strings live in this file. The body carries only the version id; the server
     compares it and stores its own verbatim text with the record.
  D  Caps per UTC day: 2 per phone, 3 per IP, 300 global. All fail closed (503 cap_unavailable).
  E  CRM lead: consent plumbing only. CRM_WIRED is False, so crm consent is refused and the
     status route reports crm=false. See docs/design/travel-whatsapp-share-build.md.
  F  Sender is WABA1 (phone number id below).

Invariants: no prices anywhere; no phone number, token, IP or summary text in a log line (a
12-character SHA-256 prefix of the phone only); the body is built from validated fields, never
from client text. Only handler.py is packaged: stdlib plus boto3.
"""
import base64
import datetime as dt
import hashlib
import ipaddress
import json
import logging
import os
import re
import time
from typing import Any, Dict, List, Optional, Tuple

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
ALLOWED_ORIGINS = {
    o.strip() for o in os.environ.get("TRAVEL_ALLOWED_ORIGINS", "https://wecare.digital").split(",") if o.strip()
}
MAX_BODY_BYTES = 2048
TRUE = {"1", "true", "yes", "on"}

# ---- configuration read per call, so a flag change needs no code change ----------------
def _flag_on() -> bool:
    raw = os.environ.get("TRAVEL_SHARE_ENABLED")
    if raw is None or not raw.strip():
        return True  # live by default; only an explicit false switches it off
    return raw.strip().lower() in TRUE


def _template() -> str:
    """Approved Meta template name, supplied by the owner. Empty until they have one."""
    value = os.environ.get("TRAVEL_SHARE_TEMPLATE", "").strip()
    return value if re.fullmatch(r"[a-z0-9_]{1,512}", value) else ""


def _enabled() -> bool:
    return _flag_on() and bool(_template())


def _cap(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default  # 0 or less means the default, never unlimited


# ---- fixed constants -------------------------------------------------------------------
TEMPLATE_LANGUAGE = "en"
WABA1_PHONE_NUMBER_ID = "1016149501586345"  # decision F; same id customer-whatsapp-auth pins
SENDER_FUNCTION = os.environ.get("TRAVEL_SHARE_SENDER_FUNCTION", "wecare-whatsapp-business-api:live")
RATE_TABLE = os.environ.get("TRAVEL_DAILY_CAP_TABLE", "stack-wecare-digital-RateLimitTable")
RECORD_TABLE = os.environ.get("TRAVEL_SHARE_TABLE", "wecare-travel-share-records")
CUSTOMER_POOL_ID = os.environ.get("TRAVEL_SHARE_CUSTOMER_POOL", "us-east-1_46ULYuukt")
CUSTOMER_CLIENT_ID = os.environ.get("TRAVEL_SHARE_CUSTOMER_CLIENT", "4avmt9n4gpmkvkdk88qbtit33o")
RETENTION_DAYS = _cap("TRAVEL_SHARE_RETENTION_DAYS", 365)  # owner has not set one; see build doc
COUNTER_TTL_SECONDS = 3 * 24 * 60 * 60

# Consent wording from the design doc (decision C). Changing a string means a new version id.
WA_CONSENT_VERSION = "TRAVEL-SHARE-WA-consent-v1"
WA_CONSENT_TEXT = ("Send this search summary to my WhatsApp number. I confirm this number is mine. "
                   "No prices are sent.")
CRM_CONSENT_VERSION = "TRAVEL-SHARE-CRM-consent-v1"
CRM_CONSENT_TEXT = ("Let WECARE.DIGITAL keep this search summary with my number and contact me "
                    "about this trip.")
# The lead write needs an internal path the CRM Lambda does not have yet (build doc).
CRM_WIRED = False

CABINS = {"ECONOMY": ("Economy", "E"), "PREMIUM_ECONOMY": ("Premium economy", "P"),
          "BUSINESS": ("Business", "B"), "FIRST": ("First", "F")}
TRIPS = {"oneway": "o", "return": "r", "multi": "m"}
IATA = re.compile(r"^[A-Za-z]{3}\+?$")
DATE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
E164 = re.compile(r"^\+[1-9][0-9]{7,14}$")
JWT = re.compile(r"^[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{8,4096}\.[A-Za-z0-9_-]{8,4096}$")
MAX_LEGS = 6
MAX_DAYS_AHEAD = 366
ALLOWED_FIELDS = {"trip", "legs", "returnDate", "adults", "children", "infants", "infantSeats", "cabin",
                  "consentVersion", "whatsappConsent", "crmConsentVersion", "crmConsent"}

_ddb = None
_cognito = None
_lambda = None


class BadRequest(ValueError):
    pass


class Unverified(Exception):
    pass


class CapExceeded(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__("cap exceeded")
        self.retry_after = retry_after


class CapUnavailable(Exception):
    pass


class SendFailed(Exception):
    pass


# ---- plumbing --------------------------------------------------------------------------
def _clients() -> Tuple[Any, Any, Any]:
    global _ddb, _cognito, _lambda
    if _ddb is None:
        _ddb = boto3.client("dynamodb", region_name=REGION)
    if _cognito is None:
        _cognito = boto3.client("cognito-idp", region_name=REGION)
    if _lambda is None:
        _lambda = boto3.client("lambda", region_name=REGION)
    return _ddb, _cognito, _lambda


def _headers(event: Dict[str, Any]) -> Dict[str, str]:
    return {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items() if v is not None}


def _origin_allowed(event: Dict[str, Any]) -> bool:
    headers = _headers(event)
    origin = headers.get("origin", "")
    if origin:
        return origin in ALLOWED_ORIGINS
    return headers.get("sec-fetch-site", "").lower() == "same-origin"


def _response(event: Dict[str, Any], status: int, body: Any) -> Dict[str, Any]:
    origin = _headers(event).get("origin", "")
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": origin if origin in ALLOWED_ORIGINS else "https://wecare.digital",
            "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Wecare-Client",
            "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
            "Vary": "Origin",
            "Cache-Control": "no-store",
        },
        "body": json.dumps(body, ensure_ascii=False),
    }


def _emf(metric: str, value: float = 1, unit: str = "Count") -> None:
    """One CloudWatch embedded-metric line (namespace WECARE/Travel, no dimensions)."""
    print(json.dumps({
        "_aws": {"Timestamp": int(time.time() * 1000), "CloudWatchMetrics": [{
            "Namespace": "WECARE/Travel", "Dimensions": [[]], "Metrics": [{"Name": metric, "Unit": unit}]}]},
        metric: value,
    }), flush=True)


def _hash(value: str, length: int = 64) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:length]


def _log(event_name: str, **fields: Any) -> None:
    """Structured line. Callers pass outcome and error type only; never a phone, token or summary."""
    logger.info(json.dumps({"event": event_name, **fields}))


# ---- client IP (inlined from travel-flights; only handler.py is packaged) ---------------
_trusted_cache: Dict[str, Tuple[Any, ...]] = {}


def _trusted_proxies() -> Tuple[Any, ...]:
    raw = os.environ.get("TRAVEL_TRUSTED_PROXY_CIDRS", "")
    if raw not in _trusted_cache:
        nets: List[Any] = []
        for part in re.split(r"[\s,]+", raw.strip()):
            if not part:
                continue
            try:
                net = ipaddress.ip_network(part, strict=True)
            except ValueError:
                continue
            if net.prefixlen == net.max_prefixlen:  # exact addresses only, never widened
                nets.append(net)
        _trusted_cache[raw] = tuple(nets)
    return _trusted_cache[raw]


def _parse_ip(value: Any) -> Optional[Any]:
    text = str(value or "").strip()
    if not text or len(text) > 64:
        return None
    if text.startswith("["):
        host, sep, _rest = text[1:].partition("]")
        text = host if sep else ""
    elif text.count(":") == 1:
        text = text.split(":")[0]
    try:
        address = ipaddress.ip_address(text)
    except ValueError:
        return None
    if address.version == 6 and address.ipv4_mapped:
        return address.ipv4_mapped
    return address


def _is_trusted(address: Any, networks: Tuple[Any, ...]) -> bool:
    return any(address.version == net.version and address in net for net in networks)


def _client_ip(event: Dict[str, Any]) -> str:
    peer = str(((event.get("requestContext") or {}).get("http") or {}).get("sourceIp") or "").strip()[:64]
    address = _parse_ip(peer)
    if address is None:
        return peer or "unknown"
    networks = _trusted_proxies()
    if not _is_trusted(address, networks):
        return peer
    forwarded = [e.strip() for k, v in _headers(event).items() if k == "x-forwarded-for" for e in v.split(",")]
    for entry in reversed(forwarded):
        hop = _parse_ip(entry)
        if hop is None:
            return peer
        if not _is_trusted(hop, networks):
            return str(hop)
    return peer


def _ip_bucket(raw_ip: str) -> str:
    address = _parse_ip(raw_ip)
    if address is None:
        return "unknown"
    if address.version == 6:
        return str(ipaddress.ip_network(f"{address}/64", strict=False).network_address) + "/64"
    return str(address)


# ---- validation and the server-built summary -------------------------------------------
def _count(body: Dict[str, Any], name: str, default: int = 0) -> int:
    value = body.get(name, default)
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 9:
        raise BadRequest(f"{name} must be a whole number from 0 to 9")
    return value


def _day(value: Any) -> dt.date:
    if not isinstance(value, str) or not DATE.match(value):
        raise BadRequest("dates must be YYYY-MM-DD")
    try:
        return dt.date.fromisoformat(value)
    except ValueError:
        raise BadRequest("dates must be YYYY-MM-DD")


def _long_date(day: dt.date) -> str:
    return f"{day.day} {day.strftime('%b')} {day.year}"  # no locale dependence


def _bare(code: str) -> str:
    return code.rstrip("+")


def _link_code(code: str) -> str:
    """Link token code: an airport pick ("LCY+") is written lowercase, because "+" reads as a space in a URL."""
    return code[:3].lower() if code.endswith("+") else code


def validate_search(body: Dict[str, Any], today: Optional[dt.date] = None) -> Dict[str, Any]:
    """Strictly validate the search fields and build the summary. Free text is rejected."""
    today = today or dt.datetime.now(dt.timezone.utc).date()
    trip = body.get("trip")
    if trip not in TRIPS:
        raise BadRequest("trip must be oneway, return or multi")
    raw_legs = body.get("legs")
    if not isinstance(raw_legs, list) or not 1 <= len(raw_legs) <= MAX_LEGS:
        raise BadRequest("legs needs 1 to 6 items")
    if trip != "multi" and len(raw_legs) != 1:
        raise BadRequest("oneway and return take exactly one leg")
    if trip == "multi" and len(raw_legs) < 2:
        raise BadRequest("multi needs at least 2 legs")
    legs: List[Tuple[str, str, dt.date]] = []
    for leg in raw_legs:
        if not isinstance(leg, dict) or set(leg) - {"from", "to", "date"}:
            raise BadRequest("invalid leg")
        origin, destination = leg.get("from"), leg.get("to")
        if not isinstance(origin, str) or not IATA.match(origin) or not isinstance(destination, str) \
                or not IATA.match(destination):
            raise BadRequest("invalid airport code")
        # Keep a trailing "+" (one specific airport); display strips it, the link token lowercases it.
        legs.append((origin.upper(), destination.upper(), _day(leg.get("date"))))
    if trip == "return":
        legs.append((legs[0][1], legs[0][0], _day(body.get("returnDate"))))
    elif body.get("returnDate") not in (None, ""):
        raise BadRequest("returnDate only applies to a return trip")
    earliest = today - dt.timedelta(days=1)  # tolerate timezones west of UTC, as travel-flights does
    previous = earliest
    for origin, destination, day in legs:
        if _bare(origin) == _bare(destination):
            raise BadRequest("origin and destination must differ")
        if day < previous:
            raise BadRequest("dates must be today or later and in order")
        if day > today + dt.timedelta(days=MAX_DAYS_AHEAD):
            raise BadRequest("date is too far ahead")
        previous = day
    adults = _count(body, "adults", 1)
    children = _count(body, "children")
    infants = _count(body, "infants")
    seats = _count(body, "infantSeats")
    if adults + children < 1:
        raise BadRequest("at least one adult or child is required")
    if adults + children + seats > 9:
        raise BadRequest("at most 9 travellers with seats")
    if infants + seats > adults:
        raise BadRequest("each infant needs an adult")
    cabin = body.get("cabin", "ECONOMY")
    if cabin not in CABINS:
        raise BadRequest("invalid cabin")

    route = " then ".join(f"{_bare(o)} to {_bare(d)}" for o, d, _ in (legs if trip == "multi" else legs[:1]))
    dates = _long_date(legs[0][2])
    if trip == "return":
        dates += f", return {_long_date(legs[1][2])}"
    elif trip == "multi":
        dates = ", ".join(_long_date(d) for _, _, d in legs)
    parts = []
    for number, singular, plural in ((adults, "adult", "adults"), (children, "child", "children"),
                                     (infants, "infant", "infants"), (seats, "infant with seat", "infants with seat")):
        if number:
            parts.append(f"{number} {singular if number == 1 else plural}")
    travellers = ", ".join(parts)
    cabin_label, cabin_code = CABINS[cabin]
    token = "~".join([
        TRIPS[trip],
        "_".join(f"{_link_code(o)}-{_link_code(d)}-{day.strftime('%Y%m%d')}" for o, d, day in legs),
        f"{adults}.{children}.{infants}.{seats}",
        cabin_code,
    ])
    return {"route": route, "dates": dates, "travellers": travellers, "cabin": cabin_label, "token": token}


def validate_body(body: Any) -> Dict[str, Any]:
    if not isinstance(body, dict) or set(body) - ALLOWED_FIELDS:
        raise BadRequest("invalid request")
    if body.get("consentVersion") != WA_CONSENT_VERSION or body.get("whatsappConsent") is not True:
        raise BadRequest("consent_required")
    wants_crm = body.get("crmConsent") not in (None, False) or body.get("crmConsentVersion") not in (None, "")
    if wants_crm and not CRM_WIRED:
        raise BadRequest("crm_not_enabled")
    return validate_search(body)


# ---- verification: the existing customer OTP session -----------------------------------
def _bearer(event: Dict[str, Any]) -> str:
    value = _headers(event).get("authorization", "")
    token = value[7:].strip() if value.lower().startswith("bearer ") else ""
    return token if JWT.match(token) else ""


def _unverified_claims(token: str) -> Dict[str, Any]:
    try:
        payload = token.split(".")[1]
        return json.loads(base64.urlsafe_b64decode(payload + "=" * (-len(payload) % 4)).decode("utf-8"))
    except Exception:  # noqa: BLE001
        return {}


def verified_phone(event: Dict[str, Any]) -> str:
    """The E.164 phone of the signed-in customer, or raise Unverified.

    GetUser proves Cognito accepts the token and is unsigned (no IAM). The token must then name
    the customer pool and app client and be an access token, so a staff-pool or other-pool token
    is refused. The phone comes from the account, never from the request.
    """
    token = _bearer(event)
    if not token:
        raise Unverified()
    try:
        user = _clients()[1].get_user(AccessToken=token)
    except Exception as exc:  # noqa: BLE001
        _log("travel_share_verify_failed", error_type=type(exc).__name__)
        raise Unverified()
    claims = _unverified_claims(token)
    issuer = f"https://cognito-idp.{REGION}.amazonaws.com/{CUSTOMER_POOL_ID}"
    if claims.get("iss") != issuer or claims.get("token_use") != "access" \
            or claims.get("client_id") != CUSTOMER_CLIENT_ID:
        _log("travel_share_verify_failed", error_type="WrongPool")
        raise Unverified()
    attributes = {a.get("Name"): a.get("Value") for a in user.get("UserAttributes") or []}
    phone = str(attributes.get("phone_number") or "")
    if not E164.match(phone):
        _log("travel_share_verify_failed", error_type="NoPhone")
        raise Unverified()
    return phone


# ---- caps and idempotency (DynamoDB) ----------------------------------------------------
def _bump(counter_id: str, now: int) -> int:
    resp = _clients()[0].update_item(
        TableName=RATE_TABLE, Key={"id": {"S": counter_id}},
        UpdateExpression=("SET messageCount = if_not_exists(messageCount, :zero) + :one, "
                          "channel = :ch, lastUpdatedAt = :exp, expiresAt = :exp"),
        ExpressionAttributeValues={":zero": {"N": "0"}, ":one": {"N": "1"}, ":ch": {"S": "travel-share"},
                                   ":exp": {"N": str(now + COUNTER_TTL_SECONDS)}},
        ReturnValues="UPDATED_NEW")
    return int(resp["Attributes"]["messageCount"]["N"])


def enforce_caps(ip_bucket: str, phone_hash: str, now: int) -> None:
    """Per-IP, per-phone and global daily caps. A caller over its own cap never spends the global one."""
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    retry_after = 86400 - (now % 86400)
    try:
        if _bump(f"travel-share:ip:{_hash(ip_bucket, 32)}:{day}", now) > _cap("TRAVEL_SHARE_IP_DAILY_CAP", 3):
            raise CapExceeded(retry_after)
        if _bump(f"travel-share:phone:{phone_hash}:{day}", now) > _cap("TRAVEL_SHARE_PHONE_DAILY_CAP", 2):
            raise CapExceeded(retry_after)
        used = _bump(f"travel-share:global:{day}", now)
        global_cap = _cap("TRAVEL_SHARE_GLOBAL_DAILY_CAP", 300)
        _emf("ShareGlobalCapUsed", round(100.0 * used / global_cap, 1), "Percent")
        if used > global_cap:
            raise CapExceeded(retry_after)
    except CapExceeded:
        raise
    except Exception as exc:  # noqa: BLE001
        _log("travel_share_cap_unavailable", error_type=type(exc).__name__)
        raise CapUnavailable()


def _is_conditional_failure(exc: Exception) -> bool:
    return (getattr(exc, "response", None) or {}).get("Error", {}).get("Code") == "ConditionalCheckFailedException"


def idempotency_key(phone: str, summary: Dict[str, Any], now: int) -> str:
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    basis = "|".join([phone, summary["route"], summary["dates"], summary["travellers"], summary["cabin"], day])
    return _hash(basis)


def claim(key: str, phone_hash: str, now: int) -> bool:
    """Conditional write before sending. False means this exact request was already handled today.

    A claim left in 'failed' may be claimed again, so a failed send can be retried; one left in
    'sending' (a crashed invocation) blocks until the UTC day changes, which prefers no message
    to a double message.
    """
    expires = now + RETENTION_DAYS * 86400
    try:
        _clients()[0].put_item(
            TableName=RECORD_TABLE,
            Item={"id": {"S": key}, "status": {"S": "sending"}, "phoneHash": {"S": phone_hash},
                  "consentVersion": {"S": WA_CONSENT_VERSION}, "consentText": {"S": WA_CONSENT_TEXT},
                  "crmConsent": {"BOOL": False}, "createdAt": {"N": str(now)}, "expiresAt": {"N": str(expires)}},
            ConditionExpression="attribute_not_exists(id) OR #s = :failed",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":failed": {"S": "failed"}})
        return True
    except Exception as exc:  # noqa: BLE001
        if _is_conditional_failure(exc):
            return False
        _log("travel_share_claim_unavailable", error_type=type(exc).__name__)
        raise CapUnavailable()


def _set_status(key: str, status: str) -> None:
    try:
        _clients()[0].update_item(
            TableName=RECORD_TABLE, Key={"id": {"S": key}},
            UpdateExpression="SET #s = :s", ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":s": {"S": status}})
    except Exception as exc:  # noqa: BLE001
        _log("travel_share_status_update_failed", error_type=type(exc).__name__)


def _release(key: str) -> None:
    try:
        _clients()[0].delete_item(TableName=RECORD_TABLE, Key={"id": {"S": key}})
    except Exception as exc:  # noqa: BLE001
        _log("travel_share_release_failed", error_type=type(exc).__name__)


# ---- send through the existing sender, the way customer-whatsapp-auth does ---------------
def build_send_event(phone: str, summary: Dict[str, Any]) -> Dict[str, Any]:
    """An internal invoke event: no requestContext, so the sender's auth check treats it as internal.

    IAM lambda:InvokeFunction on the sender alias is the access control, scoped in the deploy script.
    """
    body = {
        "to": phone,
        "phoneId": WABA1_PHONE_NUMBER_ID,
        "templateName": _template(),
        "language": TEMPLATE_LANGUAGE,
        "components": [
            {"type": "body", "parameters": [{"type": "text", "text": summary[k]}
                                            for k in ("route", "dates", "travellers", "cabin")]},
            {"type": "button", "sub_type": "url", "index": "0",
             "parameters": [{"type": "text", "text": summary["token"]}]},
        ],
    }
    return {"httpMethod": "POST", "path": "/wa-business/messages/send/template", "body": json.dumps(body)}


def send(phone: str, summary: Dict[str, Any]) -> None:
    try:
        reply = _clients()[2].invoke(FunctionName=SENDER_FUNCTION, InvocationType="RequestResponse",
                                     Payload=json.dumps(build_send_event(phone, summary)).encode("utf-8"))
        raw = reply["Payload"].read()
        result = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception as exc:  # noqa: BLE001
        _log("travel_share_send_error", error_type=type(exc).__name__)
        raise SendFailed()
    status = int(result.get("statusCode") or 500) if isinstance(result, dict) else 500
    if reply.get("FunctionError") or status >= 300:
        _log("travel_share_send_refused", sender_status=status, function_error=bool(reply.get("FunctionError")))
        raise SendFailed()


# ---- routes -----------------------------------------------------------------------------
def _status(event: Dict[str, Any]) -> Dict[str, Any]:
    return _response(event, 200, {"enabled": _enabled(), "crm": bool(_enabled() and CRM_WIRED),
                                  "consentVersion": WA_CONSENT_VERSION})


def _read_body(event: Dict[str, Any]) -> Any:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        try:
            raw = base64.b64decode(raw, validate=True).decode("utf-8")
        except Exception:  # noqa: BLE001
            raise BadRequest("invalid body")
    if len(raw.encode("utf-8")) > MAX_BODY_BYTES:
        raise OverflowError()
    if "application/json" not in _headers(event).get("content-type", "").lower():
        raise BadRequest("body must be JSON")
    try:
        return json.loads(raw)
    except ValueError:
        raise BadRequest("body must be JSON")


def _share(event: Dict[str, Any]) -> Dict[str, Any]:
    try:
        body = _read_body(event)
    except OverflowError:
        return _response(event, 413, {"error": "body_too_large"})
    summary = validate_body(body)
    phone = verified_phone(event)
    phone_hash = _hash(phone, 12)
    now = int(time.time())
    key = idempotency_key(phone, summary, now)
    if not claim(key, phone_hash, now):
        _log("travel_share_duplicate", phone=phone_hash)
        return _response(event, 200, {"status": "already_sent"})
    try:
        enforce_caps(_ip_bucket(_client_ip(event)), phone_hash, now)
    except (CapExceeded, CapUnavailable):
        _release(key)  # nothing was sent, so the same request may be tried again
        raise
    try:
        send(phone, summary)
    except SendFailed:
        _set_status(key, "failed")
        _emf("ShareSendFailed")
        _log("travel_share_failed", phone=phone_hash)
        return _response(event, 502, {"error": "send_failed"})
    _set_status(key, "sent")
    _emf("ShareSent")
    _log("travel_share_sent", phone=phone_hash)
    return _response(event, 200, {"status": "sent"})


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    path = event.get("rawPath") or event.get("path") or ""
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method") or event.get("httpMethod") or ""
    if method == "OPTIONS":
        return _response(event, 200, {})
    try:
        if method == "GET" and path.endswith("/travel/share/status"):
            if not _origin_allowed(event):
                return _response(event, 403, {"error": "Not allowed from this origin"})
            return _status(event)
        if method == "POST" and path.endswith("/travel/share"):
            if not _origin_allowed(event):
                return _response(event, 403, {"error": "Not allowed from this origin"})
            if not _enabled():
                return _response(event, 404, {"error": "disabled"})
            return _share(event)
        return _response(event, 404, {"error": "Not found"})
    except BadRequest as exc:
        return _response(event, 400, {"error": str(exc)})
    except Unverified:
        return _response(event, 401, {"error": "verification_required"})
    except CapExceeded as exc:
        _emf("ShareCapHits")
        response = _response(event, 429, {"error": "daily_cap_exceeded", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        return response
    except CapUnavailable:
        return _response(event, 503, {"error": "cap_unavailable"})
    except Exception as exc:  # noqa: BLE001
        _log("travel_share_unhandled", error_type=type(exc).__name__)  # type only: no traceback with values
        return _response(event, 500, {"error": "Travel share unavailable"})
