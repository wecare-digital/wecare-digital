"""Receive Razorpay Magic Checkout "abandoned checkout" notifications.

Route: POST /razorpay-abandoned-checkout (public as https://wecare.digital/api/razorpay-abandoned-checkout).

This endpoint is informational only. It never marks an order paid, never starts fulfilment,
never calls a payment API and never touches an invoice. It records that a checkout was
abandoned so the business can follow up. Payment state still comes only from
wecare-razorpay-webhook plus its independent Razorpay readback.

Trust model
-----------
Razorpay's abandoned-checkout webhook schema is not documented on the public Magic Checkout
web page, so the parser is deliberately tolerant and the handler stores only a small,
PII-safe summary. Every request must carry a valid `X-Razorpay-Signature` (HMAC-SHA256 of the
raw body with `wecare/razorpay-webhook:webhook_secret`, constant-time compare). A missing or
wrong signature returns 401 and nothing is written. If the secret cannot be read or is empty
the handler fails closed (503, logged as a config error) and writes nothing. The Razorpay
Dashboard webhook for this URL must therefore be configured with that same secret.
The subscription currently sends all 73 events, so payment and refund events also land here;
they are summarised the same way and ignored for payment state. The repository records that this
signing secret is in public git history, so a valid signature alone proves little.

Storage: one conditional PutItem per distinct delivery into the existing WebhookDedup table
(`eventId` hash key, `ttl` expiry). Identical redeliveries are acknowledged and not stored
twice. No raw body, name, phone, email or address is stored or logged; contact values are kept
only as SHA-256 digests.
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import time

import boto3
from botocore.exceptions import ClientError

logger = logging.getLogger()
logger.setLevel(os.environ.get("LOG_LEVEL", "INFO"))

REGION = os.environ.get("AWS_REGION", "us-east-1")
TABLE = os.environ.get("WEBHOOK_DEDUP_TABLE", "stack-wecare-digital-WebhookDedup")
SECRET_ID = os.environ.get("RAZORPAY_WEBHOOK_SECRET_ID", "wecare/razorpay-webhook")
RETENTION_DAYS = int(os.environ.get("ABANDONED_RETENTION_DAYS", "30"))
MAX_BODY_BYTES = 32 * 1024
SOURCE = "razorpay-abandoned-checkout"

_dynamodb = None
_secrets = None


def _table():
    global _dynamodb
    if _dynamodb is None:
        _dynamodb = boto3.resource("dynamodb", region_name=REGION)
    return _dynamodb.Table(TABLE)


def _webhook_secret():
    """Lazy read so a rotated secret is picked up when the sandbox recycles."""
    global _secrets
    if _secrets is None:
        _secrets = boto3.client("secretsmanager", region_name=REGION)
    raw = _secrets.get_secret_value(SecretId=SECRET_ID)["SecretString"]
    return str(json.loads(raw).get("webhook_secret") or "")


def _response(status, body):
    return {
        "statusCode": status,
        "headers": {"Content-Type": "application/json", "Cache-Control": "no-store"},
        "body": json.dumps(body),
    }


def _digest(value):
    text = str(value or "").strip().lower()
    return hashlib.sha256(text.encode("utf-8")).hexdigest() if text else ""


def _dig(obj, *paths):
    for path in paths:
        cur = obj
        for key in path:
            cur = cur.get(key) if isinstance(cur, dict) else None
            if cur is None:
                break
        if cur not in (None, "", {}):
            return cur
    return None


def _summarise(payload):
    """Extract a small PII-safe summary. Unknown schema: every field is optional."""
    order_id = _dig(payload,
                    ("order_id",), ("razorpay_order_id",),
                    ("payload", "order", "entity", "id"),
                    ("payload", "checkout", "entity", "order_id"),
                    ("data", "order_id"))
    amount = _dig(payload,
                  ("amount",), ("total_amount",), ("latestTotal",),
                  ("payload", "order", "entity", "amount"),
                  ("payload", "checkout", "entity", "amount"))
    contact = _dig(payload, ("contact",), ("customer", "contact"), ("customer_details", "contact"),
                   ("payload", "checkout", "entity", "contact"))
    email = _dig(payload, ("email",), ("customer", "email"), ("customer_details", "email"),
                 ("payload", "checkout", "entity", "email"))
    try:
        amount = int(amount) if amount is not None and not isinstance(amount, bool) else None
    except (TypeError, ValueError):
        amount = None
    return {
        "event": str(payload.get("event") or "")[:64],
        "orderId": str(order_id or "")[:64],
        "amountPaise": amount,
        "currency": str(payload.get("currency") or "INR")[:8],
        "contactSha256": _digest(contact),
        "emailSha256": _digest(email),
    }


def handler(event, context=None):
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method", "")
    if method != "POST":
        return _response(405, {"error": "Method not allowed"})

    body = event.get("body") or ""
    if event.get("isBase64Encoded"):
        try:
            raw = base64.b64decode(body)
        except (ValueError, TypeError):
            return _response(400, {"error": "Invalid body"})
    else:
        raw = body.encode("utf-8")
    if not raw or len(raw) > MAX_BODY_BYTES:
        return _response(400, {"error": "Invalid body size"})

    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    signature = str(headers.get("x-razorpay-signature") or "").strip()
    if not signature:
        logger.warning(json.dumps({"event": "abandoned_signature_missing"}))
        return _response(401, {"error": "Invalid signature"})
    try:
        secret = _webhook_secret()
    except Exception as exc:  # secret unreadable: fail closed
        logger.error(json.dumps({"event": "abandoned_secret_unavailable", "type": type(exc).__name__}))
        return _response(503, {"error": "Temporarily unavailable"})
    if not secret:
        logger.error(json.dumps({"event": "abandoned_secret_not_configured"}))
        return _response(503, {"error": "Temporarily unavailable"})
    expected = hmac.new(secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected.encode("utf-8"), signature.lower().encode("utf-8")):
        logger.warning(json.dumps({"event": "abandoned_signature_invalid"}))
        return _response(401, {"error": "Invalid signature"})
    sig_state = "verified"
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return _response(400, {"error": "Invalid JSON"})
    if not isinstance(payload, dict):
        return _response(400, {"error": "Invalid JSON"})

    summary = _summarise(payload)
    delivery_id = str(headers.get("x-razorpay-event-id") or "") or hashlib.sha256(raw).hexdigest()
    now = int(time.time())
    item = {
        "eventId": f"{SOURCE}:{delivery_id[:96]}",
        "source": SOURCE,
        "processedAt": now,
        "ttl": now + RETENTION_DAYS * 86400,
        "signature": sig_state,
        **{k: v for k, v in summary.items() if v not in (None, "")},
    }
    try:
        _table().put_item(Item=item, ConditionExpression="attribute_not_exists(eventId)")
        duplicate = False
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            duplicate = True
        else:
            logger.error(json.dumps({"event": "abandoned_store_failed",
                                     "code": exc.response.get("Error", {}).get("Code", "")}))
            return _response(500, {"error": "Storage error"})  # Razorpay retries

    logger.info(json.dumps({"event": "abandoned_checkout_received", "duplicate": duplicate,
                            "signature": sig_state, "orderId": summary["orderId"],
                            "amountPaise": summary["amountPaise"]}))
    return _response(200, {"ok": True, "duplicate": duplicate})
