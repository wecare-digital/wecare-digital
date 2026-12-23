"""WECARE.DIGITAL operations alerts to WhatsApp.

Triggers
  SNS      wecare-alarm-notifications (CloudWatch alarm state changes) and wecare-security-findings.
  Schedule a daily {"heartbeat": true} event. It proves the whole path works; if it stops arriving,
           WhatsApp alerting is broken (nothing else would tell the owner).
  Schedule {"monitor": true} and {"weeklySummary": true}: read-only platform checks and the weekly business
           summary (ops_monitor.py). They publish to the same SNS topic, so the path above delivers them.

Sends the approved template wecare_ops_alert_v1 (4 body variables: alarm, state, detail, UTC time)
through the existing sender wecare-whatsapp-business-api:live, the way travel-share does. Meta
credentials stay inside the sender. The recipient comes from OPS_ALERT_TO (E.164) in the function
environment. Only handler.py is packaged: stdlib plus boto3.

The sender phone id comes from OPS_ALERT_PHONE_ID (default WABA1). The recipient must not be the
sender's own number: Meta refuses that with (#100).
A transient failure (5xx, 408, 429, a sender exception or timeout) raises, so Lambda's asynchronous
retries (SNS) run and it shows as a Lambda error. A permanent provider refusal (other 4xx) on an
SNS-delivered alert is logged as a structured error and does NOT raise: retrying cannot fix it, and
the resulting Lambda error would feed alarm wecare-lambda-errors-any, whose action is the same SNS
topic (a loop). The heartbeat still raises on any failure, so a broken path is visible there.
Phone numbers are never logged. A message that is not a CloudWatch alarm is still forwarded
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
PHONE_ID = re.compile(r"^[0-9]{10,20}$")
TRANSIENT_STATUS = {408, 425, 429}
# Meta error codes that are temporary (server trouble, throttling). The sender turns EVERY Graph
# error into HTTP 400 with Meta's envelope in the body, so the body decides, not the status.
TRANSIENT_META_CODES = {1, 2, 4, 17, 32, 341, 613, 80007, 130429, 131000, 131016, 131056, 133004}
SENDER_FUNCTION = os.environ.get("OPS_ALERT_SENDER_FUNCTION", "wecare-whatsapp-business-api:live")
TEMPLATE = os.environ.get("OPS_ALERT_TEMPLATE", "wecare_ops_alert_v1")
LANGUAGE = "en"
E164 = re.compile(r"^\+[1-9][0-9]{7,14}$")
LIMITS = (60, 20, 200, 20)  # alarm, state, detail, time: keeps each variable short and single-line

_lambda = None


class SendFailed(Exception):
    pass
class SendRefused(SendFailed):
    """Permanent provider refusal (4xx): retrying the same message cannot succeed."""
def _meta_error(result: Any) -> Any:
    body = result.get("body") if isinstance(result, dict) else None
    if isinstance(body, str):
        try:
            body = json.loads(body)
        except ValueError:
            return None
    return body.get("error") if isinstance(body, dict) else None
def is_permanent(status: int, result: Any) -> bool:
    """True only when the refusal is positively known to be final. Unknown shapes retry."""
    if status in TRANSIENT_STATUS or status >= 500 or status < 400:
        return False
    error = _meta_error(result)
    if isinstance(error, str):  # the sender's own validation error (missing field, bad sender)
        return True
    if not isinstance(error, dict):
        return False
    nested = error.get("error")
    if isinstance(nested, dict):  # _graph_api wraps Meta's envelope: {"error": {"error": {...}}}
        error = nested
    elif "type" not in error:  # non-JSON Graph reply: code is the HTTP status
        try:
            return 400 <= int(error.get("code")) < 500 and int(error.get("code")) not in TRANSIENT_STATUS
        except (TypeError, ValueError):
            return False
    try:
        code = int(error.get("code"))
    except (TypeError, ValueError):
        return False
    return not (error.get("is_transient") is True or code in TRANSIENT_META_CODES)
def sender_phone_id() -> str:
    value = os.environ.get("OPS_ALERT_PHONE_ID", "").strip()
    if not value:
        return WABA1_PHONE_NUMBER_ID
    if not PHONE_ID.match(value):
        LOG.error(json.dumps({"event": "ops_alert_bad_phone_id"}))
        raise SendFailed()
    return value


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
    body = {"to": to, "phoneId": sender_phone_id(), "templateName": TEMPLATE, "language": LANGUAGE,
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
        function_error = bool(reply.get("FunctionError"))
        permanent = (not function_error) and is_permanent(status, result)
        LOG.error(json.dumps({"event": "ops_alert_send_refused", "sender_status": status,
                              "function_error": function_error, "permanent": permanent}))
        raise (SendRefused if permanent else SendFailed)()


def run_scheduled(event: Dict[str, Any]) -> Dict[str, Any] | None:
    """The monitor and weekly-summary schedules. Only an event with no SNS records and no API Gateway
    request context qualifies, so a crafted HTTP or SNS payload cannot start a run."""
    if not isinstance(event, dict) or event.get("Records") or event.get("requestContext"):
        return None
    if event.get("monitor") is True:
        import ops_monitor
        return ops_monitor.run_monitor()
    if event.get("weeklySummary") is True:
        import ops_monitor
        return ops_monitor.run_weekly()
    return None


def handler(event: Dict[str, Any], _context: Any = None) -> Dict[str, Any]:
    scheduled = run_scheduled(event)
    if scheduled is not None:
        return scheduled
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
    heartbeat_run = bool(isinstance(event, dict) and event.get("heartbeat"))
    failures = refused = 0
    for fields in batches:
        try:
            send(to, fields)
        except SendRefused:
            refused += 1
        except SendFailed:
            failures += 1
    LOG.info("ops_alert_done sent=%s failed=%s refused=%s", len(batches) - failures - refused, failures, refused)
    if failures or (refused and heartbeat_run):
        raise SendFailed()
    return {"sent": len(batches) - refused, "refused": refused}
