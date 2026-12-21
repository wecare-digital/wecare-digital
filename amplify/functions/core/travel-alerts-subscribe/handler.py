"""WECARE.DIGITAL flight price alerts: subscribe (PR13, OFF by default).

Routes (API Gateway HTTP API, https://wecare.digital/api):
  GET  /travel/alerts/status   {"enabled": bool}; the page shows the form only when true
  POST /travel/alerts          save a search and email a confirmation link (double opt-in)

Design: docs/design/travel-price-alerts.md. Nothing here stores or returns a fare. The saved search
holds route, dates, travellers, cabin, currency and the threshold the visitor typed. The address is
stored only so mail can be sent, and is cleared on unsubscribe or expiry. The handler answers 404
`disabled` unless TRAVEL_ALERTS_ENABLED is true. Only handler.py is packaged: stdlib plus boto3.
"""
import datetime as dt
import hashlib
import hmac
import ipaddress
import html
import json
import logging
import os
import re
import secrets
import time
from typing import Any, Dict, List, Optional, Tuple

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
ALERTS_TABLE = os.environ.get("TRAVEL_ALERTS_TABLE", "stack-wecare-digital-TravelAlerts")
RATE_TABLE = os.environ.get("TRAVEL_DAILY_CAP_TABLE", "stack-wecare-digital-RateLimitTable")
PEPPER_SECRET = os.environ.get("TRAVEL_ALERTS_PEPPER_SECRET", "wecare/travel-alerts-pepper")
CONFIGURATION_SET = os.environ.get("SES_CONFIGURATION_SET", "wecare-digital")
SENDER = os.environ.get("TRAVEL_ALERTS_SENDER", "one@wecare.digital")
SITE = "https://wecare.digital"
API = SITE + "/api"
ALLOWED_ORIGINS = {o.strip() for o in os.environ.get("TRAVEL_ALLOWED_ORIGINS", SITE).split(",") if o.strip()}

# Consent text and version are fixed here and stored from here, never from the request body.
CONSENT_VERSION = "TRAVEL-ALERT-EMAIL-v1"
CONSENT_TEXT = ("Email me when a fare for this search drops below the amount I entered. "
                "I can unsubscribe from any email. No prices are included in the email.")
MAX_ACTIVE_PER_EMAIL = 3
CONFIRM_WINDOW_SECONDS = 24 * 3600
ALERT_LIFETIME_DAYS = 30
TTL_GRACE_SECONDS = 7 * 24 * 3600
MAX_BODY_BYTES = 2048
MAX_DAYS_AHEAD = 330  # inside the shortest airline booking window (about 354 days)
CABINS = {"ECONOMY", "PREMIUM_ECONOMY", "BUSINESS", "FIRST"}
CURRENCIES = {"INR", "USD", "EUR", "GBP", "AED", "SGD", "AUD", "CAD", "JPY", "THB"}
MAX_THRESHOLD = 10_000_000
IATA = re.compile(r"^[A-Z]{3}\+?$")  # trailing "+": one specific airport
DATE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
EMAIL = re.compile(r"^[^@\s<>\"',;()\[\]\\]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$")

_ddb = None
_ses = None
_secrets = None
_pepper_cache: Dict[str, bytes] = {}


class BadRequest(ValueError):
    pass


class Unavailable(Exception):
    """A counter or the store failed: fail closed, no mail."""


class TooMany(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__("rate limited")
        self.retry_after = retry_after


def _enabled() -> bool:
    return os.environ.get("TRAVEL_ALERTS_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"}


def _cap(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


def _client(kind: str):
    global _ddb, _ses, _secrets
    if kind == "ddb":
        _ddb = _ddb or boto3.client("dynamodb", region_name=REGION)
        return _ddb
    if kind == "ses":
        _ses = _ses or boto3.client("sesv2", region_name=REGION)
        return _ses
    _secrets = _secrets or boto3.client("secretsmanager", region_name=REGION)
    return _secrets


def _pepper() -> bytes:
    if "v" not in _pepper_cache:
        value = _client("secrets").get_secret_value(SecretId=PEPPER_SECRET)["SecretString"].strip()
        if len(value) < 32:
            raise RuntimeError("alerts pepper too short")
        _pepper_cache["v"] = value.encode("utf-8")
    return _pepper_cache["v"]


def _mac(label: str, *parts: str) -> str:
    return hmac.new(_pepper(), "|".join((label,) + parts).encode("utf-8"), hashlib.sha256).hexdigest()


def email_key(email: str) -> str:
    """Pseudonymous partition key. Keyed, so a leaked table cannot be checked against an address list."""
    return _mac("email", email)[:32]


def unsubscribe_token(key: str, alert_id: str) -> str:
    return f"{key}.{alert_id}.{_mac('unsub', key, alert_id)[:32]}"


def _log(event: str, **fields: Any) -> None:
    """Outcome lines only. Never an address, IP, token, threshold or fare."""
    logger.info(json.dumps({"event": event, **fields}))


def _response(event: Dict[str, Any], status: int, body: Any) -> Dict[str, Any]:
    headers = event.get("headers") or {}
    origin = headers.get("origin") or headers.get("Origin") or ""
    return {"statusCode": status, "body": json.dumps(body), "headers": {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Origin": origin if origin in ALLOWED_ORIGINS else SITE,
        "Vary": "Origin", "Cache-Control": "no-store"}}


def _origin_allowed(event: Dict[str, Any]) -> bool:
    headers = event.get("headers") or {}
    origin = headers.get("origin") or headers.get("Origin") or ""
    if origin:
        return origin in ALLOWED_ORIGINS
    return (headers.get("sec-fetch-site") or "").lower() == "same-origin"


# ---- client address (same rule as travel-flights: only exact trusted peers may speak for a client) ----
def _trusted() -> List[Any]:
    nets = []
    for part in re.split(r"[\s,]+", os.environ.get("TRAVEL_TRUSTED_PROXY_CIDRS", "").strip()):
        try:
            net = ipaddress.ip_network(part, strict=True) if part else None
        except ValueError:
            net = None
        if net is not None and net.prefixlen == net.max_prefixlen:
            nets.append(net)
    return nets


def _client_ip(event: Dict[str, Any]) -> str:
    peer = str(((event.get("requestContext") or {}).get("http") or {}).get("sourceIp") or "unknown")
    try:
        peer_ip = ipaddress.ip_address(peer)
    except ValueError:
        return peer
    nets = _trusted()
    if not any(peer_ip in n for n in nets):
        return peer
    headers = event.get("headers") or {}
    forwarded = [p.strip() for p in (headers.get("x-forwarded-for") or "").split(",") if p.strip()]
    for hop in reversed(forwarded):
        try:
            ip = ipaddress.ip_address(hop)
        except ValueError:
            return peer
        if not any(ip in n for n in nets):
            return str(ip)
    return peer


def _bump(counter_id: str, ttl: int) -> int:
    now = int(time.time())
    exp = str(now + ttl)
    resp = _client("ddb").update_item(
        TableName=RATE_TABLE, Key={"id": {"S": counter_id}},
        UpdateExpression="SET messageCount = if_not_exists(messageCount, :z) + :one, channel = :ch, "
                         "lastUpdatedAt = :exp, expiresAt = :exp",
        ExpressionAttributeValues={":z": {"N": "0"}, ":one": {"N": "1"}, ":ch": {"S": "travel-alerts"},
                                   ":exp": {"N": exp}},
        ReturnValues="UPDATED_NEW")
    return int(resp["Attributes"]["messageCount"]["N"])


def _enforce_caps(event: Dict[str, Any], key: str) -> None:
    """Per-IP minute and day, per-address day, global day. All fail closed. Counter ids hold hashes only."""
    now = int(time.time())
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    ip = hashlib.sha256(_client_ip(event).encode("utf-8")).hexdigest()[:32]
    checks = [(f"travel-alerts:ipmin:{ip}:{now // 60}", 600, _cap("TRAVEL_ALERTS_IP_PER_MINUTE", 3), 60 - now % 60),
              (f"travel-alerts:ipday:{ip}:{day}", 3 * 86400, _cap("TRAVEL_ALERTS_IP_DAILY_CAP", 10), 86400 - now % 86400),
              (f"travel-alerts:mailday:{key}:{day}", 3 * 86400, _cap("TRAVEL_ALERTS_EMAIL_DAILY_CAP", 3), 86400 - now % 86400),
              (f"travel-alerts:subglobal:{day}", 3 * 86400, _cap("TRAVEL_ALERTS_GLOBAL_DAILY_CAP", 200), 86400 - now % 86400)]
    for counter_id, ttl, limit, retry in checks:
        try:
            count = _bump(counter_id, ttl)
        except Exception as exc:  # noqa: BLE001
            _log("travel_alerts_cap_unavailable", error_type=type(exc).__name__)
            raise Unavailable() from None
        if count > limit:
            raise TooMany(retry)


# ---- validation ----
def _legs(body: Dict[str, Any]) -> Tuple[List[str], List[str], List[str]]:
    lists = []
    for name in ("origins", "destinations", "dates"):
        value = body.get(name)
        if not isinstance(value, list) or not 1 <= len(value) <= 6 or not all(isinstance(v, str) for v in value):
            raise BadRequest(f"{name} needs 1 to 6 items")
        lists.append([v.strip().upper() if name != "dates" else v.strip() for v in value])
    origins, destinations, dates = lists
    if not len(origins) == len(destinations) == len(dates):
        raise BadRequest("origins, destinations and dates must have the same length")
    if any(not IATA.match(c) for c in origins + destinations):
        raise BadRequest("invalid airport code")
    if any(o.rstrip("+") == d.rstrip("+") for o, d in zip(origins, destinations)):
        raise BadRequest("origin and destination must differ")
    today = dt.datetime.now(dt.timezone.utc).date()
    previous = today + dt.timedelta(days=1)
    for value in dates:
        try:
            day = dt.date.fromisoformat(value) if DATE.match(value) else None
        except ValueError:
            day = None
        if day is None or day < previous or day > today + dt.timedelta(days=MAX_DAYS_AHEAD):
            raise BadRequest("dates must be in the future and in order")
        previous = day
    return origins, destinations, dates


def _count(body: Dict[str, Any], name: str, default: int) -> int:
    value = body.get(name, default)
    if isinstance(value, bool) or not isinstance(value, int) or not 0 <= value <= 9:
        raise BadRequest(f"{name} must be 0 to 9")
    return value


def validate(body: Any) -> Dict[str, Any]:
    """Return the cleaned saved search. Free text is rejected, never stored."""
    if not isinstance(body, dict):
        raise BadRequest("invalid body")
    if body.get("consent") is not True or body.get("consentVersion") != CONSENT_VERSION:
        raise BadRequest("consent is required")
    email = body.get("email")
    if not isinstance(email, str) or len(email) > 254 or not EMAIL.match(email.strip()) or ".." in email:
        raise BadRequest("invalid email")
    return dict(_validate_search(body), email=email.strip().lower())


def _validate_search(body):
    origins, destinations, dates = _legs(body)
    adults, children = _count(body, "adults", 1), _count(body, "children", 0)
    infants = _count(body, "infants", 0)
    if adults + children < 1 or adults + children > 9 or infants > adults:
        raise BadRequest("invalid travellers")
    cabin = str(body.get("cabin", "ECONOMY")).upper()
    currency = str(body.get("currency", "")).upper()
    if cabin not in CABINS or currency not in CURRENCIES:
        raise BadRequest("invalid cabin or currency")
    threshold = body.get("threshold")
    if isinstance(threshold, bool) or not isinstance(threshold, int) or not 1 <= threshold <= MAX_THRESHOLD:
        raise BadRequest("threshold must be a whole number")
    return {"origins": origins, "destinations": destinations, "dates": dates,
            "adults": adults, "children": children, "infants": infants, "cabin": cabin,
            "currency": currency, "threshold": threshold}


def search_hash(s: Dict[str, Any]) -> str:
    """Identity of the search without the threshold, so two alerts on one search share one upstream call."""
    canon = json.dumps([s["origins"], s["destinations"], s["dates"], s["adults"], s["children"], s["infants"],
                        s["cabin"], s["currency"]], separators=(",", ":"))
    return hashlib.sha256(canon.encode("utf-8")).hexdigest()[:32]


# ---- mail ----
def route_text(origins: List[str], destinations: List[str]) -> str:
    origins, destinations = [o.rstrip("+") for o in origins], [d.rstrip("+") for d in destinations]
    if len(origins) == 2 and origins[0] == destinations[1] and destinations[0] == origins[1]:
        return f"{origins[0]} to {destinations[0]} and back"
    return " then ".join(f"{o} to {d}" for o, d in zip(origins, destinations))


def confirmation_message(s: Dict[str, Any], confirm_url: str, unsub_url: str) -> Dict[str, Any]:
    route, dates = route_text(s["origins"], s["destinations"]), ", ".join(s["dates"])
    amount = f"{s['threshold']} {s['currency']}"
    text = (f"You asked WECARE.DIGITAL to email you when a fare for {route} on {dates} drops below {amount}.\n\n"
            f"Confirm to start the alert:\n{confirm_url}\n\n"
            "If you did not ask for this, ignore this email and nothing will be sent.\n"
            f"Unsubscribe: {unsub_url}\n")
    body = (f"<p>You asked WECARE.DIGITAL to email you when a fare for <b>{html.escape(route)}</b> on "
            f"{html.escape(dates)} drops below {html.escape(amount)}.</p>"
            f"<p><a href=\"{html.escape(confirm_url)}\">Confirm this alert</a></p>"
            "<p>If you did not ask for this, ignore this email and nothing will be sent.</p>"
            f"<p><a href=\"{html.escape(unsub_url)}\">Unsubscribe</a></p>")
    return {"Simple": {
        "Subject": {"Data": "Confirm your WECARE.DIGITAL fare alert", "Charset": "UTF-8"},
        "Body": {"Text": {"Data": text, "Charset": "UTF-8"}, "Html": {"Data": body, "Charset": "UTF-8"}},
        "Headers": [{"Name": "List-Unsubscribe", "Value": f"<{unsub_url}>"},
                    {"Name": "List-Unsubscribe-Post", "Value": "List-Unsubscribe=One-Click"}]}}


def send_confirmation(s: Dict[str, Any], confirm_url: str, unsub_url: str) -> None:
    _client("ses").send_email(
        FromEmailAddress=f"WECARE.DIGITAL <{SENDER}>", Destination={"ToAddresses": [s["email"]]},
        Content=confirmation_message(s, confirm_url, unsub_url), ConfigurationSetName=CONFIGURATION_SET)


# ---- store ----
def _active_items(key: str, now: int) -> List[Dict[str, Any]]:
    resp = _client("ddb").query(
        TableName=ALERTS_TABLE, ConsistentRead=True, KeyConditionExpression="emailKey = :k",
        ExpressionAttributeValues={":k": {"S": key}},
        ProjectionExpression="alertId, searchHash, #s, alertExpiresAt", ExpressionAttributeNames={"#s": "status"})
    return [i for i in resp.get("Items", [])
            if i["status"]["S"] in ("PENDING", "ACTIVE") and int(i["alertExpiresAt"]["N"]) > now]


def _item(s: Dict[str, Any], key: str, alert_id: str, secret_hash: str, now: int) -> Dict[str, Any]:
    iso = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    pending_until = now + CONFIRM_WINDOW_SECONDS
    return {
        "emailKey": {"S": key}, "alertId": {"S": alert_id}, "status": {"S": "PENDING"},
        "email": {"S": s["email"]}, "searchHash": {"S": search_hash(s)},
        "origins": {"S": ",".join(s["origins"])}, "destinations": {"S": ",".join(s["destinations"])},
        "dates": {"S": ",".join(s["dates"])}, "adults": {"N": str(s["adults"])},
        "children": {"N": str(s["children"])}, "infants": {"N": str(s["infants"])},
        "cabin": {"S": s["cabin"]}, "currency": {"S": s["currency"]}, "threshold": {"N": str(s["threshold"])},
        "channel": {"S": "email"}, "consentVersion": {"S": CONSENT_VERSION}, "consentText": {"S": CONSENT_TEXT},
        "consentAt": {"S": iso}, "confirmHash": {"S": secret_hash}, "notifyCount": {"N": "0"},
        "alertExpiresAt": {"N": str(pending_until)}, "expiresAt": {"N": str(pending_until + TTL_GRACE_SECONDS)},
    }


WA_VERSION = "TRAVEL-ALERT-WA-30D-v1"
WA_TEXT = ("Send me one WhatsApp fare alert for this search within 30 days of activation or before departure, whichever comes first. "
           "Reply STOP FARES to cancel.")


def _wa_allowed(sender):
    # A missing pilot setting cannot accidentally open delivery to the public.
    audience = os.environ.get("TRAVEL_ALERTS_WA_AUDIENCE", "")
    return audience == "public" or (bool(sender) and audience == sender)


def _wa_mode():
    return os.environ.get("TRAVEL_ALERTS_CHANNEL") == "whatsapp_fare"


def _prepare_wa(event, body):
    if (not isinstance(body, dict) or body.get("channel") != "whatsapp_fare"
            or body.get("consentVersion") != WA_VERSION or body.get("consent") is not True
            or "email" in body or "phone" in body):
        raise BadRequest("WhatsApp consent required")
    search = _validate_search(body)
    seats = _count(body, "infantSeats", 0)
    if (search["adults"] < 1 or seats + search["infants"] > search["adults"]
            or seats + search["children"] + search["adults"] > 9):
        raise BadRequest("invalid travellers")
    _enforce_caps(event, _mac("wa-request", _client_ip(event))[:32])
    now = int(time.time())
    token = secrets.token_hex(16)
    item = {"emailKey": {"S": "wa-pending:" + _mac("wa-code", token)}, "alertId": {"S": "setup"},
            "status": {"S": "SETUP"}, "expiresAt": {"N": str(now + 600)},
            "request": {"S": json.dumps(dict(search, infantSeats=seats))}}
    _client("ddb").put_item(TableName=ALERTS_TABLE, Item=item, ConditionExpression="attribute_not_exists(alertId)")
    return _response(event, 202, {"code": token})


def _wa_command(event):
    # Direct invocation by the authenticated inbox handler only, never HTTP body fields.
    sender, command, stamp = event["waSender"], event["command"], event["receivedAt"]
    now = int(time.time())
    if (not re.fullmatch(r"[1-9][0-9]{6,14}", sender) or type(stamp) is not int
            or not 0 <= now - stamp < 600):
        raise BadRequest("invalid activation")
    key = {"emailKey": {"S": "wa:" + _mac("wa-sender", sender)}, "alertId": {"S": "current"}}
    db = _client("ddb")
    if command == "STOP FARES":
        db.delete_item(TableName=ALERTS_TABLE, Key=key)
        return _response({}, 200, {"reply": "WhatsApp fare alerts stopped."})
    if not _wa_allowed(sender) or not _enabled() or not _wa_mode() or not re.fullmatch("[a-f0-9]{32}", command):
        raise BadRequest("inactive")
    setup = {"emailKey": {"S": "wa-pending:" + _mac("wa-code", command)}, "alertId": {"S": "setup"}}
    draft = db.get_item(TableName=ALERTS_TABLE, Key=setup, ConsistentRead=True).get("Item", {})
    if int(draft.get("expiresAt", {}).get("N", "0")) <= now:
        raise BadRequest("expired")
    s = _validate_search(json.loads(draft["request"]["S"]))
    seats = json.loads(draft["request"]["S"])["infantSeats"]
    departure = int(dt.datetime.fromisoformat(s["dates"][0] + "T00:00:00+05:30").timestamp())
    expiry = min(stamp + 30 * 86400, departure)
    next_check = now // 86400 * 86400 + 3 * 3600 + 1800
    if next_check <= now:
        next_check += 86400
    if next_check >= expiry:
        return _response({}, 200, {"reply": "Your trip starts before the next fare check. No alert was set."})
    item = {**key, "status": {"S": "ACTIVE"}, "channel": {"S": "whatsapp_fare"},
            "phone": {"S": sender}, "consentAt": {"N": str(stamp)}, "consentText": {"S": WA_TEXT},
            "consentVersion": {"S": WA_VERSION}, "alertExpiresAt": {"N": str(expiry)},
            "expiresAt": {"N": str(expiry)}, "notifyCount": {"N": "0"}, "infantSeats": {"N": str(seats)},
            "searchHash": {"S": f"wa:{search_hash(s)}:{seats}"}, "revision": {"S": secrets.token_hex(16)}}
    for field, value in s.items():
        item[field] = {"N": str(value)} if isinstance(value, int) else {"S": ",".join(value) if isinstance(value, list) else value}
    db.transact_write_items(TransactItems=[
        {"Delete": {"TableName": ALERTS_TABLE, "Key": setup, "ConditionExpression": "expiresAt > :now",
                    "ExpressionAttributeValues": {":now": {"N": str(now)}}}},
        {"Put": {"TableName": ALERTS_TABLE, "Item": item}}])
    return _response({}, 200, {"reply": "Fare alert active for up to 30 days or until departure. Reply STOP FARES to cancel."})


def subscribe(event: Dict[str, Any]) -> Dict[str, Any]:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        import base64
        try:
            raw = base64.b64decode(raw, validate=True).decode("utf-8")
        except Exception:
            raise BadRequest("invalid body")
    if len(raw.encode("utf-8")) > MAX_BODY_BYTES:
        return _response(event, 413, {"error": "body_too_large"})
    try:
        body = json.loads(raw)
    except ValueError:
        raise BadRequest("invalid body")
    if _wa_mode():
        return _prepare_wa(event, body)
    s = validate(body)
    key = email_key(s["email"])
    _enforce_caps(event, key)
    now = int(time.time())
    try:
        existing = _active_items(key, now)
    except Exception as exc:  # noqa: BLE001
        _log("travel_alerts_store_unavailable", error_type=type(exc).__name__)
        raise Unavailable() from None
    # The same answer for a new address, a repeat and a full address: the form must not reveal
    # whether an address already has alerts.
    accepted = _response(event, 202, {"status": "check_email"})
    if len(existing) >= MAX_ACTIVE_PER_EMAIL or any(i["searchHash"]["S"] == search_hash(s) for i in existing):
        _log("travel_alerts_subscribe", outcome="skipped", ref=key[:8])
        return accepted
    alert_id, secret = secrets.token_hex(16), secrets.token_hex(16)
    try:
        _client("ddb").put_item(TableName=ALERTS_TABLE, ConditionExpression="attribute_not_exists(alertId)",
                                Item=_item(s, key, alert_id, hashlib.sha256(secret.encode()).hexdigest(), now))
        try:
            send_confirmation(s, f"{API}/travel/alerts/confirm?t={key}.{alert_id}.{secret}",
                              f"{API}/travel/alerts/unsubscribe?t={unsubscribe_token(key, alert_id)}")
        except Exception:
            _client("ddb").delete_item(TableName=ALERTS_TABLE, Key={"emailKey": {"S": key}, "alertId": {"S": alert_id}})
            raise
    except Exception as exc:  # noqa: BLE001
        _log("travel_alerts_subscribe", outcome="failed", error_type=type(exc).__name__)
        raise Unavailable() from None
    _log("travel_alerts_subscribe", outcome="pending", ref=key[:8])
    return accepted


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    method = (((event.get("requestContext") or {}).get("http") or {}).get("method") or "").upper()
    path = (event.get("rawPath") or "").rstrip("/")
    try:
        if set(event) == {"waSender", "command", "receivedAt"}:
            return _wa_command(event)
        if method == "GET" and path.endswith("/travel/alerts/status"):
            if _wa_mode():
                return _response(event, 200, {"enabled": _enabled() and _wa_allowed(None), "channel": "whatsapp_fare"})
            return _response(event, 200, {"enabled": _enabled()})
        if not _enabled():
            return _response(event, 404, {"error": "disabled"})
        if method != "POST" or not path.endswith("/travel/alerts"):
            return _response(event, 404, {"error": "not_found"})
        if not _origin_allowed(event):
            return _response(event, 403, {"error": "forbidden"})
        return subscribe(event)
    except BadRequest as exc:
        return _response(event, 400, {"error": str(exc)})
    except TooMany as exc:
        response = _response(event, 429, {"error": "rate_limited", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        return response
    except Unavailable:
        return _response(event, 503, {"error": "unavailable"})
    except Exception as exc:  # noqa: BLE001
        _log("travel_alerts_error", error_type=type(exc).__name__)
        return _response(event, 500, {"error": "unavailable"})
