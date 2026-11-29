"""Opt-in-only Sinch India dual-channel service alerts.

A separate event namespace keeps call/message IDs from colliding with the legacy
connected-call notification workflow. Producers MUST authenticate the provider and
resolve the contact from the canonical customer store before calling this module.
No provider requests occur in a webhook. Live activation requires explicit
cutover, provider binding verification, and the separate worker adapters.
"""
from __future__ import annotations

import hashlib
import os
import re
import time
from datetime import datetime, timezone
from dataclasses import dataclass
from typing import Mapping

from lambda_utils.comms import numbers
from lambda_utils.identity import consent
from . import events, keys, policy, store
from lambda_utils.logging import get_logger, log_event

logger = get_logger(__name__)

FLAG = "NOTIF_SINCH_SERVICE_ALERTS_ENABLED"
VERSION = "service-v1"
SENDER = "WCDIGI"
ENTITY_ID = "1701179454998928358"
CHAIN_ID = "1715471547870811008"
CONFIG_PARAMETER = "/wecare/config/sms-dlt-india"
HEADER_URL = "https://wecare-digital-get.s3.us-east-1.amazonaws.com/secure/d/public/whatsapp/wa-tpl/rcs-header.png"
PROVIDER_SMS = "sinch-sms-service"
PROVIDER_RCS = "sinch-rcs-service"
CHANNELS = ("sms", "rcs")
INCOMING_EVENTS = frozenset({
    "whatsapp_message_received", "whatsapp_call_received", "plivo_call_received",
    "sms_message_received", "rcs_message_received",
})
OUTGOING_EVENT = "whatsapp_service_update_sent"
EVENT_PROVIDERS = {
    "whatsapp_message_received": "meta", "whatsapp_call_received": "meta",
    "plivo_call_received": "plivo", "sms_message_received": "sinch",
    "rcs_message_received": "sinch", OUTGOING_EVENT: "meta",
}

@dataclass(frozen=True)
class TemplatePair:
    sms_name: str
    sms_id: str
    sms_body: str
    rcs_name: str
    rcs_title: str
    rcs_description: str
    rcs_button: str
    rcs_url: str

INCOMING = TemplatePair(
    "Alert", "1777179463224608235",
    "Thank you for contacting WECARE.DIGITAL! Submit your service request at https://wecare.digital. Our team will review and respond if needed.",
    "wecareivralert", "Thank you for contacting WECARE.DIGITAL!",
    "Submit your service request at https://wecare.digital. Our team will review and respond if needed.",
    "Start here", "https://wecare.digital",
)
OUTGOING = TemplatePair(
    "AlertWA", "1777179461096551225",
    "An important update about your order or request has been sent to your registered WhatsApp. Please check and respond if needed.\n \n \nWECARE.DIGITAL",
    "smsalert", "Alert",
    "An important update about your order or request has been sent to your registered WhatsApp. Please check and respond if needed.\n\nWECARE.DIGITAL",
    "Open WhatsApp", "https://wa.me/message/APDM5HUWH26SG1",
)
TEMPLATES = {pair.sms_name: pair for pair in (INCOMING, OUTGOING)}

def flag(name: str) -> bool:
    return os.environ.get(name, "").strip().lower() == "true"

def template_for(event_type: str) -> TemplatePair:
    if event_type in INCOMING_EVENTS:
        return INCOMING
    if event_type == OUTGOING_EVENT:
        return OUTGOING
    raise ValueError("unsupported service alert event")

def validate_dlt_config(config: Mapping, key: str) -> TemplatePair:
    """Read-back must match the approved IDs and exact body, including LF spaces."""
    pair = TEMPLATES[key]
    item = config.get("templates", {}).get(key, {})
    if (config.get("senderId") != SENDER or config.get("entityId") != ENTITY_ID
            or item.get("templateId") != pair.sms_id or item.get("body") != pair.sms_body):
        raise ValueError("DLT configuration mismatch")
    return pair

def valid_recipient(phone: str) -> str:
    value = numbers.to_e164(phone)
    if not value or not re.fullmatch(r"\+91[6-9][0-9]{9}", value):
        return ""
    return "" if events.is_business_number(value) else value

def resolve_contact(phone: str) -> Mapping:
    """Use the canonical contact lookup; never trust a webhook opt-in flag."""
    import boto3
    from lambda_utils import contact_store, shared_tables
    table = boto3.resource("dynamodb", region_name=os.environ.get("AWS_REGION", "us-east-1")).Table(
        shared_tables.contacts_table_name())
    return contact_store.lookup(table, phone) or {}

def permitted(contact: Mapping, channel: str, now: int) -> bool:
    # Respect an explicit withdrawal across purposes as well as requiring service
    # evidence. An imported phone number or legacy boolean alone is not consent.
    if consent.current_state(contact, channel.upper(), now=now) == consent.OPTED_OUT:
        return False
    return consent.is_sendable(contact, channel.upper(), now=now, purpose=consent.SERVICE)

@dataclass(frozen=True)
class ServiceEvent:
    provider: str
    canonical_call_id: str
    direction: str
    external_party: str
    trigger: str
    connected_at: int
    business_number: str = ""
    iso_country: str = "IN"

    @property
    def parent_claim_key(self) -> str:
        return keys.parent_claim_key(self.provider, self.canonical_call_id, VERSION)

    def child_claim_key(self, channel: str) -> str:
        return keys.child_of(self.parent_claim_key, channel)

def decisions_for(pair: TemplatePair, contact: Mapping, *, now: int) -> dict:
    result = {}
    for channel, provider, ready in (
        ("sms", PROVIDER_SMS, False),  # No verified Sinch India SMS contract/account yet.
        ("rcs", PROVIDER_RCS, flag("SINCH_RCS_ENABLED") and
         flag("NOTIF_SINCH_RCS_HEADER_APPROVED")),
    ):
        allowed = permitted(contact, channel, now)
        result[channel] = policy.ChannelDecision(
            channel, eligible=allowed and ready, provider=provider,
            reason=("consent_required" if not allowed else
                    "provider_readiness_required" if not ready else "eligible_service_alert"),
            region="us-east-1",
            dlt_template_key=pair.sms_name if channel == "sms" else "",
            template_id=pair.sms_id if channel == "sms" else "",
            template_name=pair.rcs_name if channel == "rcs" else "",
        )
    return result

def enqueue_verified_event(*, event_type: str, source_id: str, phone: str,
                           occurred_at: int,
                           automated: bool = False, opted_out: bool = False,
                           whatsapp_confirmed: bool = False,
                           request_id: str = "") -> dict:
    """Internal API only; never expose as an unauthenticated webhook.

    Source IDs must be provider canonical message/call IDs, not webhook delivery
    IDs. The caller must authenticate the source and apply suppression/STOP.
    The store claims the per-recipient cooldown in the same outbox transaction. A new event type cannot be silently interpreted as an incoming one.
    """
    def skip(reason):
        return {"claimed": False, "reason": reason}
    if not flag(FLAG):
        return skip("feature_disabled")
    if event_type not in EVENT_PROVIDERS or not isinstance(source_id, str) or not source_id.strip():
        return skip("invalid_event")
    if automated or opted_out:
        return skip("suppressed")
    if event_type == OUTGOING_EVENT and not whatsapp_confirmed:
        return skip("whatsapp_update_unconfirmed")
    destination = valid_recipient(phone)
    if not destination:
        return skip("recipient_unverified")
    now = int(time.time())
    try:
        cutover = int(os.environ.get("NOTIF_SINCH_SERVICE_ALERTS_CUTOVER", "0"))
        timestamp = int(occurred_at)
    except (TypeError, ValueError):
        return skip("invalid_timestamp")
    if cutover <= 0 or timestamp < cutover or timestamp > now + 60:
        return skip("outside_cutover")
    try:
        # Re-resolve by the normalized number, not the caller's contact assertion.
        contact = resolve_contact(destination)
    except Exception:
        return skip("contact_lookup_failed")
    if not contact:
        return skip("recipient_unverified")
    pair = template_for(event_type)
    # One intent per provider event, irrespective of webhook retry/status ID.
    digest = hashlib.sha256((event_type + "\0" + source_id).encode()).hexdigest()
    event = ServiceEvent(EVENT_PROVIDERS[event_type], digest,
                         "outbound" if event_type == OUTGOING_EVENT else "inbound",
                         destination, event_type, timestamp)
    decisions = decisions_for(pair, contact, now=now)
    # Incoming events share a cooldown across providers; outgoing updates are
    # deduplicated by their canonical WhatsApp message ID, not by recipient.
    cooldown_key = ""
    cooldown_seconds = 0
    if event_type in INCOMING_EVENTS and any(d.eligible for d in decisions.values()):
        try:
            cooldown_seconds = int(os.environ.get("NOTIF_SINCH_SERVICE_ALERTS_COOLDOWN", "300"))
        except ValueError:
            return skip("invalid_cooldown")
        if not 1 <= cooldown_seconds <= 86400:
            return skip("invalid_cooldown")
        cooldown_key = "service-alert-cooldown:" + hashlib.sha256(destination.encode()).hexdigest()
    return store.claim_event_and_publish(event, decisions, request_id=request_id,
                                         cooldown_key=cooldown_key, cooldown_seconds=cooldown_seconds)

def provider_timestamp(raw) -> int:
    """Provider-supplied epoch seconds or timezone-aware ISO time; no invented time."""
    try:
        if isinstance(raw, bool) or raw in (None, ""):
            return 0
        if isinstance(raw, (int, float)) or str(raw).isdigit():
            n = int(raw)
            return n if 0 < n < 10000000000 else 0
        dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        return int(dt.timestamp()) if dt.tzinfo else 0
    except (TypeError, ValueError, OverflowError):
        return 0

def optout_text(text) -> bool:
    normalized = re.sub(r"[^a-z ]", " ", str(text or "").lower()).strip()
    return normalized in {"stop", "unsubscribe", "opt out", "stop all", "cancel", "end", "quit"}

def publish_from_verified_handler(*, event_type, source_id, phone, timestamp,
                                  text="", automated=False,
                                  whatsapp_confirmed=False, request_id=""):
    """Best-effort handler adapter: never delay webhook with provider sends.

    A store failure is logged distinctly for repair; no unsafe direct-send fallback.
    Only trusted authenticated producer paths may call this helper.
    """
    if not flag(FLAG):
        return {"claimed": False, "reason": "feature_disabled"}
    try:
        outcome = enqueue_verified_event(
            event_type=event_type, source_id=source_id, phone=phone,
            occurred_at=provider_timestamp(timestamp),
            opted_out=optout_text(text), automated=automated,
            whatsapp_confirmed=whatsapp_confirmed, request_id=request_id)
        log_event(logger, "service_alert_publish", eventType=event_type,
                  claimed=bool(outcome.get("claimed")), reason=outcome.get("reason", ""),
                  requestId=request_id)
        return outcome
    except Exception as exc:
        log_event(logger, "service_alert_publish_failed", level="error",
                  errorType=type(exc).__name__, eventType=event_type,
                  requestId=request_id)
        return {"claimed": False, "reason": "publish_failed"}

def recipient_hash(phone: str) -> str:
    normalized = valid_recipient(phone)
    return hashlib.sha256(normalized.encode()).hexdigest() if normalized else ""
