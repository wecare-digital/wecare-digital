"""WECARE.DIGITAL flight price alerts: confirm the emailed link (PR13, OFF by default).

  GET  /travel/alerts/confirm?t=<token>   page with one Confirm button (no state change)
  POST /travel/alerts/confirm             t in the query or a form field; activates the alert

GET changes nothing on purpose: mail scanners open every link in a message, and a scanner that
confirmed would defeat the double opt-in. The token is "<emailKey>.<alertId>.<secret>"; only
sha256(secret) is stored, compared in constant time, and removed once used.
Design: docs/design/travel-price-alerts.md. Only handler.py is packaged: stdlib plus boto3.
"""
import base64
import datetime as dt
import hashlib
import hmac
import html
import json
import logging
import os
import re
import time
import urllib.parse
from typing import Any, Dict, Optional

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
ALERTS_TABLE = os.environ.get("TRAVEL_ALERTS_TABLE", "stack-wecare-digital-TravelAlerts")
SITE = "https://wecare.digital"
API = SITE + "/api"
ALLOWED_ORIGINS = {o.strip() for o in os.environ.get("TRAVEL_ALLOWED_ORIGINS", SITE).split(",") if o.strip()}
ALERT_LIFETIME_DAYS = 30
TTL_GRACE_SECONDS = 7 * 24 * 3600
TOKEN = re.compile(r"^([0-9a-f]{32})\.([0-9a-f]{32})\.([0-9a-f]{32})$")
_ddb = None


def _enabled() -> bool:
    return os.environ.get("TRAVEL_ALERTS_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"}


def _client():
    global _ddb
    _ddb = _ddb or boto3.client("dynamodb", region_name=REGION)
    return _ddb


def _log(event: str, **fields: Any) -> None:
    logger.info(json.dumps({"event": event, **fields}))


def _page(status: int, title: str, message: str, form_token: Optional[str] = None) -> Dict[str, Any]:
    form = ""
    if form_token:
        form = (f'<form method="post" action="{API}/travel/alerts/confirm">'
                f'<input type="hidden" name="t" value="{html.escape(form_token)}">'
                '<button type="submit">Confirm alert</button></form>')
    doc = ("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
           "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
           "<meta name=\"robots\" content=\"noindex\">"
           f"<title>{html.escape(title)}</title></head><body style=\"font-family:system-ui,sans-serif;"
           "max-width:32rem;margin:3rem auto;padding:0 1rem\">"
           f"<h1>{html.escape(title)}</h1><p>{html.escape(message)}</p>{form}"
           f'<p><a href="{SITE}/elsewhere/flight/">Back to flight search</a></p></body></html>')
    return {"statusCode": status, "body": doc, "headers": {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' " + SITE}}


def _token(event: Dict[str, Any]) -> str:
    value = ((event.get("queryStringParameters") or {}).get("t") or "").strip()
    if not value and event.get("body"):
        raw = event["body"]
        if event.get("isBase64Encoded"):
            try:
                raw = base64.b64decode(raw, validate=True).decode("utf-8")
            except Exception:
                return ""
        if len(raw) <= 512:
            value = (urllib.parse.parse_qs(raw).get("t") or [""])[0].strip()
    return value if TOKEN.match(value) else ""


def _origin_ok(event: Dict[str, Any]) -> bool:
    headers = event.get("headers") or {}
    origin = headers.get("origin") or headers.get("Origin") or ""
    return not origin or origin in ALLOWED_ORIGINS or origin == "null"


def confirm(token: str) -> bool:
    """True when the token matched a pending alert inside its window and the alert is now ACTIVE."""
    key, alert_id, secret = TOKEN.match(token).groups()
    now = int(time.time())
    item = _client().get_item(TableName=ALERTS_TABLE, ConsistentRead=True,
                              Key={"emailKey": {"S": key}, "alertId": {"S": alert_id}}).get("Item")
    stored = ((item or {}).get("confirmHash") or {}).get("S", "")
    # Always compare something, so a missing alert and a wrong secret cost the same.
    ok = hmac.compare_digest(stored or "0" * 64, hashlib.sha256(secret.encode()).hexdigest())
    if not item or not stored or not ok or item["status"]["S"] != "PENDING" or int(item["alertExpiresAt"]["N"]) <= now:
        return False
    first_day = dt.datetime.strptime(item["dates"]["S"].split(",")[0], "%Y-%m-%d").replace(tzinfo=dt.timezone.utc)
    expires = min(now + ALERT_LIFETIME_DAYS * 86400, int(first_day.timestamp()))
    if expires <= now:
        return False
    iso = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        _client().update_item(
            TableName=ALERTS_TABLE, Key={"emailKey": {"S": key}, "alertId": {"S": alert_id}},
            ConditionExpression="#s = :pending",
            UpdateExpression="SET #s = :active, confirmedAt = :iso, alertExpiresAt = :exp, expiresAt = :ttl "
                             "REMOVE confirmHash",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":pending": {"S": "PENDING"}, ":active": {"S": "ACTIVE"}, ":iso": {"S": iso},
                                       ":exp": {"N": str(expires)}, ":ttl": {"N": str(expires + TTL_GRACE_SECONDS)}})
    except _client().exceptions.ConditionalCheckFailedException:
        return False
    return True


NOT_VALID = ("This link is not valid, has expired or was already used.",
             "You can set the alert up again from the flight search page.")


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    method = (((event.get("requestContext") or {}).get("http") or {}).get("method") or "").upper()
    try:
        if not _enabled():
            return _page(404, "Alerts are not available", "Price alerts are switched off right now.")
        token = _token(event)
        if method == "GET":
            if not token:
                return _page(400, "Link not valid", " ".join(NOT_VALID))
            return _page(200, "Confirm your fare alert", "Press the button to start this alert.", token)
        if method != "POST" or not _origin_ok(event):
            return _page(403, "Not allowed", "This request was not accepted.")
        if not token or not confirm(token):
            _log("travel_alerts_confirm", outcome="invalid")
            return _page(400, "Link not valid", " ".join(NOT_VALID))
        _log("travel_alerts_confirm", outcome="confirmed", ref=token[:8])
        return _page(200, "Alert confirmed", "We will email you if a fare drops below your amount. "
                     "Every email has an unsubscribe link.")
    except Exception as exc:  # noqa: BLE001
        _log("travel_alerts_error", error_type=type(exc).__name__)
        return _page(500, "Something went wrong", "Please try the link again in a few minutes.")
