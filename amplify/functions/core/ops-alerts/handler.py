"""WECARE.DIGITAL operations alerts to WhatsApp.

Triggers
  SNS      wecare-alarm-notifications (CloudWatch alarm state changes) and wecare-security-findings.
  Schedule a daily {"heartbeat": true} event. It proves the whole path works; if it stops arriving,
           WhatsApp alerting is broken (nothing else would tell the owner).

Sends the approved template wecare_ops_alert_v1 (4 body variables: alarm, state, detail, UTC time)
through the existing sender wecare-whatsapp-business-api:live, the way travel-share does. Meta
credentials stay inside the sender. The recipient comes from OPS_ALERT_TO (E.164) in the function
environment. Only handler.py is packaged: stdlib plus boto3.

A failed send raises, so Lambda's asynchronous retries (SNS) run and the failure shows as a Lambda
error. Phone numbers are never logged. A message that is not a CloudWatch alarm is still forwarded
(subject and first characters of the message), so a security finding is never silently dropped.
"""
import datetime as dt
import json
import logging
import os
import re
from typing import Any, Dict, List

import boto3

LOG = logging.getLogger()
LOG.setLevel(logging.INFO)

WABA1_PHONE_NUMBER_ID = "1016149501586345"  # same sender id travel-share and customer auth use
SENDER_FUNCTION = os.environ.get("OPS_ALERT_SENDER_FUNCTION", "wecare-whatsapp-business-api:live")
TEMPLATE = os.environ.get("OPS_ALERT_TEMPLATE", "wecare_ops_alert_v1")
LANGUAGE = "en"
E164 = re.compile(r"^\+[1-9][0-9]{7,14}$")
LIMITS = (60, 20, 200, 20)  # alarm, state, detail, time: keeps each variable short and single-line

_lambda = None


class SendFailed(Exception):
    pass


def _client():
    global _lambda
    if _lambda is None:
        _lambda = boto3.client("lambda")
    return _lambda


def _clean(value: Any, limit: int) -> str:
    """Meta rejects newlines, tabs and runs of spaces inside a template variable."""
    text = re.sub(r"\s+", " ", str(value if value is not None else "")).strip()
    return (text[: limit - 1] + "\u2026") if len(text) > limit else (text or "-")


def _utc(value: str = "") -> str:
    parsed = None
    if value:
        try:
            parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            parsed = None
    parsed = (parsed or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    return parsed.strftime("%Y-%m-%d %H:%M")


def fields_from_sns(record: Dict[str, Any]) -> List[str]:
    sns = record.get("Sns") or {}
    message = sns.get("Message") or ""
    try:
        body = json.loads(message)
    except (TypeError, ValueError):
        body = None
    if isinstance(body, dict) and body.get("AlarmName"):
        return [body["AlarmName"], body.get("NewStateValue", "UNKNOWN"),
                body.get("NewStateReason", ""), _utc(body.get("StateChangeTime", ""))]
    return [sns.get("Subject") or "Notification", "NOTICE", message, _utc()]


def heartbeat_fields() -> List[str]:
    return ["alerts heartbeat", "OK", "Daily check, no action needed", _utc()]


def build_send_event(to: str, fields: List[str]) -> Dict[str, Any]:
    params = [{"type": "text", "text": _clean(v, n)} for v, n in zip(fields, LIMITS)]
    body = {"to": to, "phoneId": WABA1_PHONE_NUMBER_ID, "templateName": TEMPLATE, "language": LANGUAGE,
            "components": [{"type": "body", "parameters": params}]}
    return {"httpMethod": "POST", "path": "/wa-business/messages/send/template", "body": json.dumps(body)}


def send(to: str, fields: List[str]) -> None:
    try:
        reply = _client().invoke(FunctionName=SENDER_FUNCTION, InvocationType="RequestResponse",
                                 Payload=json.dumps(build_send_event(to, fields)).encode("utf-8"))
        raw = reply["Payload"].read()
        result = json.loads(raw.decode("utf-8")) if raw else {}
    except Exception as exc:  # noqa: BLE001
        LOG.error("ops_alert_send_error type=%s", type(exc).__name__)
        raise SendFailed() from exc
    status = int(result.get("statusCode") or 500) if isinstance(result, dict) else 500
    if reply.get("FunctionError") or status >= 300:
        LOG.error("ops_alert_send_refused sender_status=%s function_error=%s", status, bool(reply.get("FunctionError")))
        raise SendFailed()


def handler(event: Dict[str, Any], _context: Any = None) -> Dict[str, Any]:
    to = os.environ.get("OPS_ALERT_TO", "").strip()
    if not E164.match(to):
        LOG.error("ops_alert_not_configured")
        raise SendFailed()
    records = event.get("Records") if isinstance(event, dict) else None
    if isinstance(event, dict) and event.get("heartbeat"):
        batches = [heartbeat_fields()]
    elif records:
        batches = [fields_from_sns(r) for r in records if isinstance(r, dict) and r.get("Sns")]
    else:
        batches = []
    failures = 0
    for fields in batches:
        try:
            send(to, fields)
        except SendFailed:
            failures += 1
    LOG.info("ops_alert_done sent=%s failed=%s", len(batches) - failures, failures)
    if failures:
        raise SendFailed()
    return {"sent": len(batches)}
