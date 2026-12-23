"""Customer alerts: one text SMS and one RCS rich card per qualifying event, independently.

Event-to-template registry (the one authoritative mapping)
----------------------------------------------------------
============================================  ===========  ================
Qualifying event                              Sinch SMS    Sinch RCS card
============================================  ===========  ================
Incoming WhatsApp message                     Alert        wecareivralert
Incoming WhatsApp call                        Alert        wecareivralert
Incoming Plivo IVR/PSTN call                  Alert        wecareivralert
Incoming customer RCS (SMS has no inbound)    Alert        wecareivralert
Outgoing WhatsApp service/order update sent   AlertWA      smsalert
============================================  ===========  ================

SMS template ids, sender, entity and the exact approved bodies come from the SSM parameter
``/wecare/config/sms-dlt-india`` (us-east-1). The constant :data:`APPROVED_SMS_REFERENCE`
is the copy the owner supplied; the processor refuses the SMS channel if SSM and the
reference disagree on any byte, because a body that differs from the DLT registration is
accepted by the API and then dropped by the operator.

Neither channel is a fallback for the other. Each has its own flag, idempotency claim,
provider message id and status, so one channel failing never blocks, retries or duplicates
the other. An unexpected exception in one channel is contained to that channel (logged,
never retried, because it may have been sent); only :class:`AlertRetryable` retries.

Flow
----
``request_alert`` (inside a webhook Lambda) -> async invoke ``wecare-notification-worker:live``
with ``{"action": "alert"}`` -> ``process_alert``. The webhook never waits on a provider.

Per channel, in order: flag -> provider readiness -> RCS reachability marker -> idempotency
claim -> RCS template verification (skipped for a duplicate, cached 5 minutes once verified)
-> send -> record. There is no consent or opt-out check and no cooldown: every number is
opted in and each qualifying event sends (owner decision, 1 Dec 2026). A not-ready channel
takes no claim, so it cannot block a later genuine event.

Outcomes
--------
``ACCEPTED`` means the provider accepted the request. Handset delivery is a separate fact:
RCS delivery reports update the message row through ``wecare-rcs-dlr``; SMS delivery is
``UNKNOWN_NO_RECEIPTS`` until the Sinch SMS callback contract exists.

``RETRYABLE`` (definitely not sent) raises :class:`AlertRetryable` so Lambda's async retry
runs again; already-accepted channels then hit their claim and are skipped.
``RECONCILIATION_REQUIRED`` (may have been sent: a timeout after the request left, or a
claim found stale mid-send) is never retried automatically.
"""

from __future__ import annotations

import hashlib
import json
import os
import time
from typing import Any, Dict, Iterable, Optional

from lambda_utils import rcs_reachability
from lambda_utils.comms import numbers
from lambda_utils.logging import get_logger, log_event

from . import sinch_sms

logger = get_logger(__name__)

# ── intents and registry ───────────────────────────────────────────────────────

INTENT_INBOUND = "INBOUND_CONTACT"
INTENT_WA_UPDATE = "WA_UPDATE_SENT"

SOURCE_WHATSAPP_MESSAGE = "whatsapp_message"
SOURCE_WHATSAPP_CALL = "whatsapp_call"
SOURCE_PLIVO_CALL = "plivo_call"
SOURCE_RCS_INBOUND = "rcs_inbound"
SOURCE_SMS_INBOUND = "sms_inbound"
SOURCE_WHATSAPP_UPDATE = "whatsapp_update"

INTENT_SOURCES = {
    INTENT_INBOUND: frozenset({SOURCE_WHATSAPP_MESSAGE, SOURCE_WHATSAPP_CALL,
                               SOURCE_PLIVO_CALL, SOURCE_RCS_INBOUND, SOURCE_SMS_INBOUND}),
    INTENT_WA_UPDATE: frozenset({SOURCE_WHATSAPP_UPDATE}),
}

CHANNEL_SMS = "sms"
CHANNEL_RCS = "rcs"
CHANNELS = (CHANNEL_SMS, CHANNEL_RCS)

#: intent -> SSM SMS template key. Fixed: changing it means a new DLT registration.
SMS_TEMPLATE_KEYS = {INTENT_INBOUND: "Alert", INTENT_WA_UPDATE: "AlertWA"}

#: intent -> (env override, approved RCS template). The override exists for one purpose:
#: switching to an approved, read-back successor (for example the S3-header versions)
#: without a deploy, and switching back the same way.
RCS_TEMPLATES = {
    INTENT_INBOUND: ("NOTIF_ALERT_RCS_TEMPLATE_INBOUND", "wecareivralert"),
    INTENT_WA_UPDATE: ("NOTIF_ALERT_RCS_TEMPLATE_WA_UPDATE", "smsalert"),
}

#: The exact text the owner supplied, parsed once. "\n" here is a real LF; AlertWA keeps the
#: single space on each of its two blank-looking lines.
APPROVED_SMS_REFERENCE = json.loads(r'''{
  "senderId": "WCDIGI",
  "entityId": "1701179454998928358",
  "templates": {
    "Alert": {
      "templateId": "1777179463224608235",
      "body": "Thank you for contacting WECARE.DIGITAL! Submit your service request at https://wecare.digital. Our team will review and respond if needed."
    },
    "AlertWA": {
      "templateId": "1777179461096551225",
      "body": "An important update about your order or request has been sent to your registered WhatsApp. Please check and respond if needed.\n \n \nWECARE.DIGITAL"
    }
  }
}''')

#: Sinch DLT chain for WCDIGI. Not in the SSM parameter yet; read from there first.
DEFAULT_SINCH_CHAIN_ID = "1715471547870811008"

# ── configuration ─────────────────────────────────────────────────────────────

CONFIG_PARAMETER = os.environ.get("NOTIF_ALERT_CONFIG_PARAMETER", "/wecare/config/sms-dlt-india")
CONFIG_REGION = "us-east-1"
CONFIG_TTL_SECONDS = 300

WORKER_FUNCTION = os.environ.get("NOTIF_ALERT_WORKER_FUNCTION", "wecare-notification-worker:live")
RCS_FUNCTION = os.environ.get("RCS_SEND_FUNCTION", "wecare-rcs-send:live")
DEDUP_TABLE = os.environ.get("WEBHOOK_DEDUP_TABLE", "stack-wecare-digital-WebhookDedup")
CONTACTS_TABLE = os.environ.get("CONTACTS_TABLE", "stack-wecare-digital-ContactsTable")

CLAIM_VERSION = "v1"
CLAIM_TTL_SECONDS = 30 * 24 * 3600
#: Longer than the worker timeout (120 s), so a live attempt is never mistaken for a crash.
CLAIM_LEASE_SECONDS = 300

#: Per-customer cooldown defaults (seconds). Inbound contact: at most one Alert pair a day,
#: however many messages or calls arrive. WhatsApp updates: at most one AlertWA pair an hour.
DEFAULT_COOLDOWNS = {INTENT_INBOUND: 86400, INTENT_WA_UPDATE: 3600}
COOLDOWN_ENV = {INTENT_INBOUND: "NOTIF_ALERT_COOLDOWN_SECONDS_INBOUND",
                INTENT_WA_UPDATE: "NOTIF_ALERT_COOLDOWN_SECONDS_WA_UPDATE"}

# claim states
CLAIMED = "CLAIMED"
ACCEPTED = "ACCEPTED"
SKIPPED = "SKIPPED"
#: RCS leg not attempted: rcs-dlr recorded a recent RCS_DISABLED verdict for this contact.
SKIPPED_RCS_UNREACHABLE = "SKIPPED_RCS_UNREACHABLE"
FAILED = "FAILED"
RETRYABLE = "RETRYABLE"
RECONCILIATION_REQUIRED = "RECONCILIATION_REQUIRED"
NOT_READY = "NOT_READY"
DELIVERY_UNKNOWN = "UNKNOWN_NO_RECEIPTS"
DELIVERY_PENDING = "PENDING_RECEIPT"

# Loop prevention: WhatsApp message types that are a customer reaching out. Excludes system,
# reaction, revoke, unsupported, errors, request_welcome and order/payment plumbing.
QUALIFYING_WHATSAPP_TYPES = frozenset({
    "text", "image", "audio", "video", "document", "sticker", "location", "contacts",
    "interactive", "button",
})
#: Our own card postbacks. A tap on "Start here" or "Open WhatsApp" is not a new contact.
OWN_POSTBACKS = frozenset({"wecareivralert", "smsalert", "wecareivralert_v2", "smsalert_v2"})
#: Fulfilment statuses a person changed. `processing` is emitted automatically at capture,
#: and `pending` precedes payment, so both are acknowledgements, not updates.
DEFAULT_WA_UPDATE_ORDER_STATUSES = "partially-shipped,shipped,completed,canceled"


def flag(name: str) -> bool:
    """Exact 'true' only, read per call so an env change applies to warm sandboxes."""
    return os.environ.get(name, "").strip().lower() == "true"





def mask(phone: str) -> str:
    digits = "".join(c for c in str(phone or "") if c.isdigit())
    return f"+{digits[:2]}******{digits[-4:]}" if len(digits) >= 8 else "***"


def phone_hash(phone_e164: str) -> str:
    return hashlib.sha256(phone_e164.encode()).hexdigest()[:24]


def rcs_template(intent: str) -> str:
    env, default = RCS_TEMPLATES[intent]
    return os.environ.get(env, "").strip() or default


def cooldown_seconds(intent: str) -> int:
    try:
        return max(0, int(os.environ.get(COOLDOWN_ENV[intent], DEFAULT_COOLDOWNS[intent])))
    except (TypeError, ValueError):
        return DEFAULT_COOLDOWNS[intent]


def wa_update_statuses() -> frozenset:
    raw = os.environ.get("NOTIF_ALERT_WA_UPDATE_ORDER_STATUSES", DEFAULT_WA_UPDATE_ORDER_STATUSES)
    return frozenset(s.strip().lower() for s in raw.split(",") if s.strip())


class AlertRetryable(Exception):
    """Nothing was sent on at least one channel, and a later attempt may succeed."""


class ConfigError(Exception):
    def __init__(self, message: str, *, transient: bool = False) -> None:
        super().__init__(message)
        self.transient = transient


def _error_code(exc: BaseException) -> str:
    response = getattr(exc, "response", None)
    if isinstance(response, dict):
        code = (response.get("Error") or {}).get("Code")
        if code:
            return str(code)
    return type(exc).__name__


def parse_sms_config(text: str) -> Dict[str, Any]:
    """Parse the SSM JSON and reconcile it against the approved reference. Fail closed."""
    try:
        raw = json.loads(text)
    except (TypeError, ValueError) as exc:
        raise ConfigError("SMS config is not JSON") from exc
    if not isinstance(raw, dict) or not isinstance(raw.get("templates"), dict):
        raise ConfigError("SMS config has no templates")
    ref = APPROVED_SMS_REFERENCE
    for field in ("senderId", "entityId"):
        if raw.get(field) != ref[field]:
            raise ConfigError(f"SMS config {field} does not match the approved registration")
    for key, expected in ref["templates"].items():
        got = raw["templates"].get(key)
        if not isinstance(got, dict):
            raise ConfigError(f"SMS template {key} missing from config")
        if got.get("templateId") != expected["templateId"]:
            raise ConfigError(f"SMS template {key} id does not match the approved binding")
        if got.get("body") != expected["body"]:
            # Exact comparison: no strip, no normalisation. One byte off is a mismatch.
            raise ConfigError(f"SMS template {key} body differs from the approved text")
    chain = str(raw.get("sinchChainId") or os.environ.get("SINCH_SMS_CHAIN_ID")
                or DEFAULT_SINCH_CHAIN_ID)
    return {"senderId": raw["senderId"], "entityId": raw["entityId"], "chainId": chain,
            "templates": {k: dict(v) for k, v in raw["templates"].items()}}


_config_cache: Dict[str, Any] = {"value": None, "at": 0.0}


def load_sms_config(*, ssm_client: Any = None, now: Optional[float] = None) -> Dict[str, Any]:
    stamp = time.time() if now is None else now
    if _config_cache["value"] is not None and stamp - _config_cache["at"] < CONFIG_TTL_SECONDS:
        return _config_cache["value"]
    client = ssm_client
    if client is None:
        import boto3
        client = boto3.client("ssm", region_name=CONFIG_REGION)
    try:
        value = client.get_parameter(Name=CONFIG_PARAMETER)["Parameter"]["Value"]
    except Exception as exc:  # noqa: BLE001
        code = _error_code(exc)
        raise ConfigError(f"cannot read {CONFIG_PARAMETER}: {code}",
                          transient=code not in ("ParameterNotFound", "AccessDeniedException")
                          ) from exc
    config = parse_sms_config(value)
    _config_cache.update(value=config, at=stamp)
    return config


# ── producer ──────────────────────────────────────────────────────────────────


def request_alert(intent: str, phone: str, *, source: str, source_event_id: str,
                  call_id: str = "", conversation_id: str = "", customer_id: str = "",
                  correlation_id: str = "", request_id: str = "",
                  lambda_client: Any = None) -> Dict[str, Any]:
    """Queue one alert for asynchronous processing. Never raises, never waits."""
    if not flag("NOTIF_ALERT_PRODUCER_ENABLED"):
        return {"queued": False, "reason": "producer_disabled"}
    if intent not in INTENT_SOURCES or source not in INTENT_SOURCES[intent]:
        return {"queued": False, "reason": "unknown_intent_or_source"}
    if not source_event_id:
        # No stable id means no idempotency key; a redelivery could text twice.
        return {"queued": False, "reason": "missing_source_event_id"}
    e164 = numbers.to_e164(phone)
    if not e164:
        return {"queued": False, "reason": "invalid_phone"}
    if not numbers.is_india(e164):
        log_event(logger, "alert_skipped", reason="non_india_destination", source=source,
                  intent=intent, requestId=request_id)
        return {"queued": False, "reason": "non_india_destination"}


    alert = {
        "intent": intent, "phone": e164, "source": source,
        "sourceEventId": str(source_event_id)[:200], "callId": call_id or "",
        "conversationId": conversation_id or "", "customerId": customer_id or "",
        "correlationId": correlation_id or request_id or "",
        "requestedAt": int(time.time()),
    }
    try:
        client = lambda_client
        if client is None:
            import boto3
            client = boto3.client("lambda", region_name=os.environ.get("AWS_REGION", "us-east-1"))
        client.invoke(FunctionName=WORKER_FUNCTION, InvocationType="Event",
                      Payload=json.dumps({"action": "alert", "alert": alert}).encode())
    except Exception as exc:  # noqa: BLE001 - must never fail the webhook
        log_event(logger, "alert_enqueue_failed", level="error", source=source, intent=intent,
                  phone=mask(e164), error=_error_code(exc), alert="NOTIF_ALERT_ENQUEUE_FAILED",
                  requestId=request_id)
        return {"queued": False, "reason": "enqueue_failed"}
    log_event(logger, "alert_queued", source=source, intent=intent, phone=mask(e164),
              sourceEventId=alert["sourceEventId"][:80], requestId=request_id)
    return {"queued": True, "reason": "queued"}


# Qualification helpers, used by producers before calling request_alert.

def qualifies_whatsapp_message(msg_type: str, message: Optional[Dict[str, Any]] = None) -> bool:
    if str(msg_type or "").lower() not in QUALIFYING_WHATSAPP_TYPES:
        return False
    context = (message or {}).get("context") or {}
    # A reply generated by tapping one of our own interactive buttons/flows still counts as
    # the customer reaching out; only bot plumbing is excluded by type above.
    body = ((message or {}).get("text") or {}).get("body", "")
    del body  # opt-out words no longer suppress alerts (owner, 1 Dec 2026)
    return not context.get("from_me")

def optout_command(text: str) -> bool:
    return str(text or "").strip().lower().strip(" .!?,") in {
        "stop", "stop all", "unsubscribe", "opt out", "cancel", "end", "quit"}


def qualifies_rcs_inbound(contact_message: Dict[str, Any]) -> bool:
    postback = str((contact_message or {}).get("postback_data")
                   or ((contact_message or {}).get("suggestion_response") or {}).get("postback_data")
                   or "").strip().lower()
    if postback and postback in OWN_POSTBACKS:
        return False

    return any((contact_message or {}).get(k) for k in
               ("text_message", "media_message", "location_message", "postback_data",
                "choice_response_message", "suggestion_response"))


def qualifies_wa_update(*, order_status: str = "", notification_intent: str = "",
                        response: Optional[Dict[str, Any]] = None) -> str:
    """The provider message id when an outgoing WhatsApp send qualifies, else ''."""
    if not response or int(response.get("statusCode") or 0) != 200:
        return ""
    try:
        body = json.loads(response.get("body") or "{}")
    except (TypeError, ValueError):
        return ""
    wamid = str(body.get("whatsappMessageId") or "")
    if body.get("mode") != "LIVE" or body.get("status") != "sent" or not wamid:
        return ""
    if notification_intent == "service_update":
        return wamid
    if order_status and order_status.lower() in wa_update_statuses():
        return wamid
    return ""


# ── processor: stores ──────────────────────────────────────────────────────────


def claim_key(alert: Dict[str, Any], channel: str, template: str) -> str:
    # Template switches must not re-notify a previously claimed provider event.
    return (f"alert:{CLAIM_VERSION}:{alert['intent']}:{channel}:"
            f"{alert['source']}:{alert['sourceEventId']}")


def cooldown_key(intent: str, channel: str, phone_e164: str) -> str:
    return f"alertcooldown:{CLAIM_VERSION}:{intent}:{channel}:{phone_hash(phone_e164)}"


class AlertStore:
    """Strict claims and cooldowns in WebhookDedup. Store errors raise AlertRetryable."""

    def __init__(self, table: Any = None) -> None:
        self._table = table

    @property
    def table(self):
        if self._table is None:
            import boto3
            self._table = boto3.resource(
                "dynamodb", region_name=os.environ.get("AWS_REGION", "us-east-1")
            ).Table(DEDUP_TABLE)
        return self._table

    @staticmethod
    def _conditional_failed(exc: BaseException) -> bool:
        return _error_code(exc) == "ConditionalCheckFailedException"

    def claim(self, key: str, *, now: int, attrs: Dict[str, Any]) -> str:
        """'claimed' | 'duplicate' | 'in_progress' | 'reconcile'."""
        item = {"eventId": key, "source": "notification_alert", "processingStatus": CLAIMED,
                "leaseUntil": now + CLAIM_LEASE_SECONDS, "createdAt": now, "updatedAt": now,
                "attempts": 1, "ttl": now + CLAIM_TTL_SECONDS,
                "expiresAt": now + CLAIM_TTL_SECONDS, **attrs}
        try:
            self.table.put_item(Item=item, ConditionExpression="attribute_not_exists(eventId)")
            return "claimed"
        except Exception as exc:  # noqa: BLE001
            if not self._conditional_failed(exc):
                raise AlertRetryable(f"claim store: {_error_code(exc)}") from exc
        # Exists: only a RETRYABLE attempt (definitely not sent) may be retaken.
        try:
            self.table.update_item(
                Key={"eventId": key},
                UpdateExpression="SET processingStatus = :c, leaseUntil = :l, updatedAt = :n "
                                 "ADD attempts :one",
                ConditionExpression="processingStatus = :r",
                ExpressionAttributeValues={":c": CLAIMED, ":r": RETRYABLE, ":n": now,
                                           ":l": now + CLAIM_LEASE_SECONDS, ":one": 1})
            return "claimed"
        except Exception as exc:  # noqa: BLE001
            if not self._conditional_failed(exc):
                raise AlertRetryable(f"claim store: {_error_code(exc)}") from exc
        current = self._get(key)
        status = str(current.get("processingStatus") or "")
        if status == CLAIMED and int(current.get("leaseUntil") or 0) < now:
            # The previous worker died mid-attempt. It may have sent; never resend blind.
            self.finish(key, status=RECONCILIATION_REQUIRED, now=now,
                        fields={"errorCode": "STALE_CLAIM"})
            return "reconcile"
        return "in_progress" if status == CLAIMED else "duplicate"

    def _get(self, key: str) -> Dict[str, Any]:
        try:
            return self.table.get_item(Key={"eventId": key}, ConsistentRead=True).get("Item") or {}
        except Exception as exc:  # noqa: BLE001
            raise AlertRetryable(f"claim store: {_error_code(exc)}") from exc

    def exists_not_retryable(self, key: str) -> bool:
        """True only when a claim row exists and is not RETRYABLE. Any error or doubt is False
        (the caller then behaves as it did before this look existed)."""
        try:
            item = self.table.get_item(Key={"eventId": key}, ConsistentRead=True).get("Item")
        except Exception:  # noqa: BLE001
            return False
        return bool(item) and str(item.get("processingStatus") or "") != RETRYABLE

    def take_cooldown(self, key: str, *, owner: str, now: int, seconds: int) -> bool:
        if seconds <= 0:
            return True
        try:
            self.table.put_item(
                Item={"eventId": key, "source": "notification_alert_cooldown", "owner": owner,
                      "createdAt": now, "cooldownUntil": now + seconds,
                      "ttl": now + seconds + 3600, "expiresAt": now + seconds + 3600},
                ConditionExpression="attribute_not_exists(eventId) OR #o = :o OR cooldownUntil < :n",
                ExpressionAttributeNames={"#o": "owner"},
                ExpressionAttributeValues={":o": owner, ":n": now})
            return True
        except Exception as exc:  # noqa: BLE001
            if self._conditional_failed(exc):
                return False
            raise AlertRetryable(f"cooldown store: {_error_code(exc)}") from exc

    def release_cooldown(self, key: str, *, owner: str) -> None:
        try:
            self.table.delete_item(Key={"eventId": key}, ConditionExpression="#o = :o",
                                   ExpressionAttributeNames={"#o": "owner"},
                                   ExpressionAttributeValues={":o": owner})
        except Exception:  # noqa: BLE001 - worst case the customer waits out the cooldown
            pass

    def finish(self, key: str, *, status: str, now: int, fields: Dict[str, Any]) -> None:
        names = {"#s": "processingStatus", "#u": "updatedAt"}
        values: Dict[str, Any] = {":s": status, ":u": now}
        sets = ["#s = :s", "#u = :u"]
        for i, (name, value) in enumerate(sorted(fields.items())):
            if value in (None, ""):
                continue
            names[f"#f{i}"] = name
            values[f":f{i}"] = value
            sets.append(f"#f{i} = :f{i}")
        try:
            self.table.update_item(Key={"eventId": key}, UpdateExpression="SET " + ", ".join(sets),
                                   ExpressionAttributeNames=names,
                                   ExpressionAttributeValues=values)
        except Exception as exc:  # noqa: BLE001 - a lost status write must not cause a resend
            log_event(logger, "alert_record_failed", level="error", claimKey=key, status=status,
                      error=_error_code(exc), alert="NOTIF_ALERT_RECORD_FAILED")


# ── processor: consent ─────────────────────────────────────────────────────────




# ── processor: senders ─────────────────────────────────────────────────────────

# The exact proposed cards are deliberately not marked approved here. Provider
# inventory must report the same card and an approved status before a send.
RCS_SUCCESSOR_REFERENCE = json.loads(r'''{"wecareivralert_v2":{"richCard":{"standaloneCard":{"cardContent":{"description":"Submit your service request at https://wecare.digital. Our team will review and respond if needed.","media":{"height":"SHORT","contentInfo":{"fileUrl":"https://wecare.digital/get/secure/d/public/whatsapp/wa-tpl/rcs-header.png","forceRefresh":false}},"suggestions":[{"action":{"openUrlAction":{"application":"BROWSER","url":"https://wecare.digital"},"postbackData":"wecareivralert_v2","text":"Start here"}}],"title":"Thank you for contacting WECARE.DIGITAL!"},"cardOrientation":"VERTICAL"}}},"smsalert_v2":{"richCard":{"standaloneCard":{"cardContent":{"description":"An important update about your order or request has been sent to your registered WhatsApp. Please check and respond if needed.\n\nWECARE.DIGITAL","media":{"height":"SHORT","contentInfo":{"fileUrl":"https://wecare.digital/get/secure/d/public/whatsapp/wa-tpl/rcs-header.png","forceRefresh":false}},"suggestions":[{"action":{"openUrlAction":{"application":"BROWSER","url":"https://wa.me/message/APDM5HUWH26SG1"},"postbackData":"smsalert_v2","text":"Open WhatsApp"}}],"title":"Alert"},"cardOrientation":"VERTICAL"}}}}''')

#: template -> monotonic expiry of a successful verification. Only successes are cached, so
#: any doubt (miss, expiry, failure) falls back to the live read.
RCS_VERIFY_TTL_SECONDS = 300
_rcs_verified: Dict[str, float] = {}


def _rcs_reason(templates: Any, template: str) -> str:
    """'' when the template is the approved successor, else a short non-secret reason."""
    mine = [t for t in templates if isinstance(t, dict) and t.get("name") == template]
    if not mine:
        return "template_not_listed"
    for t in mine:
        if (t.get("type") == "rich_card" and str(t.get("status", "")).lower() == "approved"
                and t.get("component") == RCS_SUCCESSOR_REFERENCE.get(template)):
            return ""
    t = mine[0]
    if str(t.get("status", "")).lower() != "approved":
        return "status_" + (str(t.get("status", "")).lower() or "unknown")[:30]
    if t.get("type") != "rich_card":
        return "type_not_rich_card"
    return "component_mismatch"


def rcs_approval_verified(client, template: str, *, reason_out: Optional[list] = None) -> bool:
    cached = _rcs_verified.get(template)
    if cached is not None and time.monotonic() < cached:
        return True
    payload = {"requestContext": {"http": {"method": "POST"}},
               "body": json.dumps({"action": "templates"})}
    try:
        response = client.invoke(FunctionName=RCS_FUNCTION, InvocationType="RequestResponse",
                                 Payload=json.dumps(payload).encode())
        if response.get("FunctionError"):
            raise AlertRetryable("RCS template read failed")
        outer = json.loads(response["Payload"].read())
        if int(outer.get("statusCode") or 0) != 200:
            raise AlertRetryable("RCS template read unavailable")
        templates = json.loads(outer.get("body") or "{}").get("templates", [])
        reason = _rcs_reason(templates, template)
        if reason:
            _rcs_verified.pop(template, None)
            if reason_out is not None:
                reason_out.append(reason)
            return False
        _rcs_verified[template] = time.monotonic() + RCS_VERIFY_TTL_SECONDS
        return True
    except AlertRetryable:
        raise
    except Exception as exc:
        raise AlertRetryable("RCS template read unavailable") from exc



def send_rcs(lambda_client: Any, phone_e164: str, template: str, correlation: str = "") -> Dict[str, Any]:
    """Through wecare-rcs-send, which stores its own row and receives the DLRs."""
    payload = {"requestContext": {"http": {"method": "POST"}},
               "body": json.dumps({"action": "send", "phoneNumber": phone_e164,
                                   "template": template, "language": "en",
                                   "metadata": "service-alert:" + correlation})}
    try:
        resp = lambda_client.invoke(FunctionName=RCS_FUNCTION, InvocationType="RequestResponse",
                                    Payload=json.dumps(payload).encode())
    except Exception as exc:  # noqa: BLE001
        code = _error_code(exc)
        # The invocation might have reached the worker. Only an explicit SDK refusal is safe to retry.
        retryable = code in ("TooManyRequestsException", "ThrottlingException")
        return {"status": RETRYABLE if retryable else RECONCILIATION_REQUIRED,
                "providerMessageId": "", "errorCode": code}
    if resp.get("FunctionError"):
        # rcs-send crashed; it may have reached Sinch first.
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": "FunctionError"}
    try:
        outer = json.loads(resp["Payload"].read() or b"{}")
        body = json.loads(outer.get("body") or "{}")
    except Exception:  # noqa: BLE001
        return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                "errorCode": "UNREADABLE_RESPONSE"}
    status = int(outer.get("statusCode") or 0)
    error = str(body.get("error") or "")
    if status == 200 and body.get("success"):
        message_id = str(body.get("messageId") or "")
        if not message_id:
            return {"status": RECONCILIATION_REQUIRED, "providerMessageId": "",
                    "errorCode": "PROVIDER_MESSAGE_ID_MISSING"}
        return {"status": ACCEPTED, "providerMessageId": message_id, "errorCode": ""}
    return {"status": classify_rcs_send_error(status, error), "providerMessageId": "",
            "errorCode": (error or f"HTTP_{status}")[:80]}


def classify_rcs_send_error(status: int, error: str) -> str:
    """rcs-send passes Sinch's HTTP status through; a bare 500 wraps a local exception."""
    text = error.lower()
    if status == 500:
        if "auth" in text:
            return RETRYABLE          # token fetch failed before any send
        # urlopen timeout / reset / anything unexpected after the request was built
        return RECONCILIATION_REQUIRED
    if status == 429:
        return RETRYABLE              # explicit throttling before acceptance
    if status in (502, 503, 504):
        return RECONCILIATION_REQUIRED  # upstream may already have accepted
    return FAILED


def _record_sms(alert: Dict[str, Any], body: str, template_id: str, provider_message_id: str) -> None:
    from lambda_utils.message_store import put_message
    put_message(channel="sms", direction="outbound", contact_id=alert.get("customerId") or "",
                content=body, status="sent", provider_message_id=provider_message_id,
                call_id=alert.get("callId") or None, message_type="TRANSACTIONAL",
                provider=sinch_sms.PROVIDER_ID, phoneNumber=alert["phone"],
                senderId=APPROVED_SMS_REFERENCE["senderId"], dltTemplateId=template_id,
                notificationIntent=alert["intent"], deliveryStatus=DELIVERY_UNKNOWN,
                correlationId=alert.get("correlationId") or None)


# ── processor ──────────────────────────────────────────────────────────────────


def enabled_channels() -> Iterable[str]:
    return [c for c in CHANNELS if flag(f"NOTIF_ALERT_{c.upper()}_ENABLED")]


def process_alert(alert: Dict[str, Any], *, request_id: str = "", ssm_client: Any = None,
                  sms_adapter: Optional[sinch_sms.SinchSmsAdapter] = None,
                  lambda_client: Any = None, store: Optional[AlertStore] = None,
                  contacts_table: Any = None, now: Optional[int] = None) -> Dict[str, Any]:
    stamp = int(time.time() if now is None else now)
    intent = str(alert.get("intent") or "")
    source = str(alert.get("source") or "")
    if intent not in INTENT_SOURCES or source not in INTENT_SOURCES[intent]:
        return {"status": SKIPPED, "reason": "unknown_intent_or_source"}
    if not alert.get("sourceEventId"):
        return {"status": SKIPPED, "reason": "missing_source_event_id"}
    phone = numbers.to_e164(str(alert.get("phone") or ""))
    if not phone:
        return {"status": SKIPPED, "reason": "invalid_phone"}
    if not numbers.is_india(phone):
        return {"status": SKIPPED, "reason": "non_india_destination"}

    alert = {**alert, "phone": phone, "sourceEventId": str(alert["sourceEventId"])}

    channels = list(enabled_channels())
    if not channels:
        return {"status": SKIPPED, "reason": "feature_disabled"}

    store = store or AlertStore()
    adapter = sms_adapter or sinch_sms.default_adapter()
    results: Dict[str, Any] = {}
    retry = False

    for channel in channels:
        try:
            results[channel] = _process_channel(
                alert, channel, stamp=stamp, request_id=request_id, ssm_client=ssm_client,
                adapter=adapter, lambda_client=lambda_client, store=store,
                contacts_table=contacts_table)
        except AlertRetryable as exc:
            results[channel] = {"status": RETRYABLE, "errorCode": str(exc)[:120]}
        except Exception as exc:  # noqa: BLE001 - one channel must never block the other
            # Not retried: the provider may already have accepted this channel (a timed-out
            # SMS must never be resent). A claim left CLAIMED goes stale into
            # RECONCILIATION_REQUIRED, which is never retried either.
            log_event(logger, "alert_channel_exception", level="error", channel=channel,
                      intent=str(alert.get("intent") or ""), error=_error_code(exc),
                      alert="NOTIF_ALERT_CHANNEL_EXCEPTION", requestId=request_id)
            results[channel] = {"status": "ERROR", "errorCode": _error_code(exc)[:120]}
        if results[channel]["status"] == RETRYABLE:
            retry = True

    if retry:
        raise AlertRetryable(json.dumps(results, default=str)[:600])
    return {"status": "processed", "channels": results}


def _process_channel(alert: Dict[str, Any], channel: str, *, stamp: int, request_id: str,
                     ssm_client: Any, adapter: sinch_sms.SinchSmsAdapter, lambda_client: Any,
                     store: AlertStore, contacts_table: Any) -> Dict[str, Any]:
    intent, phone = alert["intent"], alert["phone"]

    # 1. readiness and template, before any claim
    sms_request: Optional[Dict[str, Any]] = None
    if channel == CHANNEL_SMS:
        if not adapter.ready:
            log_event(logger, "alert_channel_not_ready", channel=channel, intent=intent,
                      reason="SINCH_SMS_NOT_CONFIGURED", requestId=request_id)
            return {"status": NOT_READY, "reason": "SINCH_SMS_NOT_CONFIGURED"}
        try:
            config = load_sms_config(ssm_client=ssm_client)
        except ConfigError as exc:
            log_event(logger, "alert_config_error", level="error", error=str(exc),
                      alert="NOTIF_ALERT_CONFIG_ERROR", requestId=request_id)
            if exc.transient:
                raise AlertRetryable(str(exc)) from exc
            return {"status": SKIPPED, "reason": "config_invalid"}
        template = SMS_TEMPLATE_KEYS[intent]
        tpl = config["templates"][template]
        try:
            sms_request = sinch_sms.build_request(
                destination_e164=phone, sender_id=config["senderId"],
                entity_id=config["entityId"], template_id=tpl["templateId"],
                chain_id=config["chainId"], body=tpl["body"])
        except sinch_sms.SmsRequestError as exc:
            return {"status": SKIPPED, "reason": f"request_invalid: {exc}"}
        template_id = tpl["templateId"]
    else:
        template = rcs_template(intent)
        expected = RCS_TEMPLATES[intent][1] + "_v2"
        if not flag("NOTIF_ALERT_RCS_HEADER_APPROVED") or template != expected:
            return {"status": NOT_READY, "reason": "RCS_SUCCESSOR_UNVERIFIED"}
        template_id = template

    # 2. no consent / opt-out check: every number is opted in (owner, 1 Dec 2026)

    # Reachability, not consent: rcs-dlr marks a contact whose latest RCS attempt failed as
    # RCS-disabled / bot-not-launched. Skip only the RCS leg while that marker is under 14 days
    # old (retries resume by themselves after). The QA number is never skipped and any lookup
    # error sends as before (fail open). SMS is a separate channel pass and is unaffected.
    unreachable = None
    if channel == CHANNEL_RCS:
        unreachable = rcs_reachability.check_skip(phone, table=contacts_table, now=stamp)
    # 3. idempotency, then RCS template verification. The verification is a synchronous
    # rcs-send call, so a duplicate must not trigger it.
    key = claim_key(alert, channel, template)
    # Read-only look before claiming: a live (non-RETRYABLE) row means this is a duplicate,
    # in progress or stale, and claim() will say which without any verification call. Any
    # doubt (read error, no row) takes the verified path, as before.
    already = channel == CHANNEL_RCS and not unreachable and store.exists_not_retryable(key)
    client = lambda_client
    if channel == CHANNEL_RCS and not unreachable and not already:
        if client is None:
            import boto3
            from botocore.config import Config
            client = boto3.client("lambda", region_name=os.environ.get("AWS_REGION", "us-east-1"),
                                  config=Config(retries={"total_max_attempts": 1}, read_timeout=70))
        reason: list = []
        if not rcs_approval_verified(client, template, reason_out=reason):
            log_event(logger, "alert_rcs_not_ready", level="warning", channel=channel,
                      intent=intent, template=template, reason=(reason or ["read_failed"])[0],
                      alert="NOTIF_ALERT_RCS_NOT_READY", requestId=request_id)
            return {"status": NOT_READY, "reason": "RCS_SUCCESSOR_UNVERIFIED"}
    state = store.claim(key, now=stamp, attrs={
        "channel": channel, "intent": intent, "templateKey": template,
        "templateId": template_id, "alertSource": alert["source"],
        "sourceEventId": alert["sourceEventId"][:200], "callId": alert.get("callId") or None,
        "conversationId": alert.get("conversationId") or None,
        "customerId": alert.get("customerId") or None,
        "correlationId": alert.get("correlationId") or None,
        "phoneMasked": mask(phone), "phoneHash": phone_hash(phone),
        "provider": sinch_sms.PROVIDER_ID if channel == CHANNEL_SMS else "sinch-rcs",
    })
    if state == "claimed" and already:
        # The row vanished between the look and the claim (TTL). Nothing was verified or
        # sent; hand the claim back and let the retry take the verified path.
        store.finish(key, status=RETRYABLE, now=stamp, fields={"errorCode": "VERIFY_SKIPPED"})
        raise AlertRetryable("claim retaken without verification")
    if state != "claimed":
        log_event(logger, "alert_duplicate", channel=channel, intent=intent, state=state,
                  requestId=request_id)
        return {"status": RECONCILIATION_REQUIRED if state == "reconcile" else SKIPPED,
                "reason": state}

    # 4. no cooldown: 10 calls send 10 alerts (owner, 1 Dec 2026)

    if unreachable:
        store.finish(key, status=SKIPPED_RCS_UNREACHABLE, now=stamp, fields={
            "errorCode": "RCS_UNREACHABLE_MARKER"})
        log_event(logger, "alert_rcs_skipped_unreachable", level="warning", channel=channel,
                  intent=intent, source=alert["source"], status=SKIPPED_RCS_UNREACHABLE,
                  template=template, phone=mask(phone), markerAgeSeconds=unreachable["ageSeconds"],
                  markerReason=unreachable["reason"] or None, requestId=request_id)
        return {"status": SKIPPED_RCS_UNREACHABLE, "reason": "rcs_unreachable_marker",
                "markerAgeSeconds": unreachable["ageSeconds"]}
    # 5. send
    if channel == CHANNEL_SMS:
        sms_request = {**sms_request, "clientMessageId": sinch_sms.client_message_id(key)}
        outcome = adapter.send(sms_request)
    else:
        outcome = send_rcs(client, phone, template, hashlib.sha256(key.encode()).hexdigest())
    status = outcome["status"]
    if status == sinch_sms.NOT_READY:
        status = SKIPPED



    # 6. record
    delivery = None
    if status == ACCEPTED:
        delivery = DELIVERY_UNKNOWN if channel == CHANNEL_SMS else DELIVERY_PENDING
    store.finish(key, status=status, now=stamp, fields={
        "providerMessageId": outcome.get("providerMessageId"),
        "errorCode": outcome.get("errorCode"), "deliveryStatus": delivery})
    if status == ACCEPTED and channel == CHANNEL_SMS:
        _record_sms(alert, sms_request["body"], template_id, outcome.get("providerMessageId", ""))

    log_event(logger, "alert_channel_processed", level="info" if status == ACCEPTED else "error",
              channel=channel, intent=intent, source=alert["source"], status=status,
              template=template, templateId=template_id,
              providerMessageId=outcome.get("providerMessageId") or None,
              errorCode=outcome.get("errorCode") or None, deliveryStatus=delivery,
              callId=alert.get("callId") or None, phone=mask(phone),
              alert=None if status == ACCEPTED else f"NOTIF_ALERT_{status}",
              requestId=request_id)
    return {"status": status, "providerMessageId": outcome.get("providerMessageId") or None,
            "errorCode": outcome.get("errorCode") or None, "deliveryStatus": delivery}
