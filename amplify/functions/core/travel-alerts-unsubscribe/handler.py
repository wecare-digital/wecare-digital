"""WECARE.DIGITAL flight price alerts: one-click unsubscribe (PR13).

  GET  /travel/alerts/unsubscribe?t=<token>   unsubscribes at once (a prefetch can only remove mail)
  POST /travel/alerts/unsubscribe             RFC 8058 one-click (List-Unsubscribe=One-Click) or a form

This route works whatever TRAVEL_ALERTS_ENABLED says: withdrawing consent must never depend on
the feature flag. The token is "<emailKey>.<alertId>.<mac>", where mac is an HMAC of the key and
alert id under the secret wecare/travel-alerts-pepper, so any mail can carry the link without the
table holding the token. A valid token turns the row into a tombstone: address, search and
threshold are removed; the consent record (version, timestamp) stays, keyed by a keyed hash, until TTL.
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
from typing import Any, Dict

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
ALERTS_TABLE = os.environ.get("TRAVEL_ALERTS_TABLE", "stack-wecare-digital-TravelAlerts")
PEPPER_SECRET = os.environ.get("TRAVEL_ALERTS_PEPPER_SECRET", "wecare/travel-alerts-pepper")
SITE = "https://wecare.digital"
ALLOWED_ORIGINS = {o.strip() for o in os.environ.get("TRAVEL_ALLOWED_ORIGINS", SITE).split(",") if o.strip()}
TOMBSTONE_SECONDS = 180 * 24 * 3600
TOKEN = re.compile(r"^([0-9a-f]{32})\.([0-9a-f]{32})\.([0-9a-f]{32})$")
_ddb = None
_secrets = None
_pepper_cache: Dict[str, bytes] = {}


def _client():
    global _ddb
    _ddb = _ddb or boto3.client("dynamodb", region_name=REGION)
    return _ddb


def _pepper() -> bytes:
    global _secrets
    if "v" not in _pepper_cache:
        _secrets = _secrets or boto3.client("secretsmanager", region_name=REGION)
        value = _secrets.get_secret_value(SecretId=PEPPER_SECRET)["SecretString"].strip()
        if len(value) < 32:
            raise RuntimeError("alerts pepper too short")
        _pepper_cache["v"] = value.encode("utf-8")
    return _pepper_cache["v"]


def _mac(label: str, *parts: str) -> str:
    return hmac.new(_pepper(), "|".join((label,) + parts).encode("utf-8"), hashlib.sha256).hexdigest()


def _log(event: str, **fields: Any) -> None:
    logger.info(json.dumps({"event": event, **fields}))


def _page(status: int, title: str, message: str) -> Dict[str, Any]:
    doc = ("<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">"
           "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\">"
           f"<title>{html.escape(title)}</title></head><body style=\"font-family:system-ui,sans-serif;"
           f"max-width:32rem;margin:3rem auto;padding:0 1rem\"><h1>{html.escape(title)}</h1>"
           f"<p>{html.escape(message)}</p><p><a href=\"{SITE}/elsewhere/flight/\">Back to flight search</a></p></body></html>")
    return {"statusCode": status, "body": doc, "headers": {
        "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"}}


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


def unsubscribe(token: str) -> bool:
    """True when the token is genuine (whether or not a row was left to change). Idempotent."""
    key, alert_id, mac = TOKEN.match(token).groups()
    if not hmac.compare_digest(mac, _mac("unsub", key, alert_id)[:32]):
        return False
    now = int(time.time())
    iso = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        _client().update_item(
            TableName=ALERTS_TABLE, Key={"emailKey": {"S": key}, "alertId": {"S": alert_id}},
            ConditionExpression="attribute_exists(alertId)",
            UpdateExpression="SET #s = :u, unsubscribedAt = :iso, alertExpiresAt = :now, expiresAt = :ttl "
                             "REMOVE email, origins, destinations, dates, adults, children, infants, cabin, "
                             "currency, threshold, searchHash, confirmHash, consentText",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":u": {"S": "UNSUBSCRIBED"}, ":iso": {"S": iso}, ":now": {"N": str(now)},
                                       ":ttl": {"N": str(now + TOMBSTONE_SECONDS)}})
    except _client().exceptions.ConditionalCheckFailedException:
        pass  # already gone: the visitor's goal is met
    return True


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    method = (((event.get("requestContext") or {}).get("http") or {}).get("method") or "").upper()
    try:
        if method not in ("GET", "POST"):
            return _page(405, "Not allowed", "This request was not accepted.")
        headers = event.get("headers") or {}
        origin = headers.get("origin") or headers.get("Origin") or ""
        if method == "POST" and origin and origin not in ALLOWED_ORIGINS and origin != "null":
            return _page(403, "Not allowed", "This request was not accepted.")
        token = _token(event)
        if not token or not unsubscribe(token):
            _log("travel_alerts_unsubscribe", outcome="invalid")
            return _page(400, "Link not valid", "This unsubscribe link is not valid. Reply to any alert email "
                         "and we will remove you.")
        _log("travel_alerts_unsubscribe", outcome="done", ref=token[:8])
        return _page(200, "You are unsubscribed", "We removed this fare alert and your email address from it.")
    except Exception as exc:  # noqa: BLE001
        _log("travel_alerts_error", error_type=type(exc).__name__)
        return _page(500, "Something went wrong", "Please try the link again in a few minutes.")
