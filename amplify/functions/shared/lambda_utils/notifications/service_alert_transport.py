"""Worker-only transport for the narrow Sinch service-alert workflow.

No SMS endpoint is guessed. RCS uses the established India Lambda and never
calls the legacy IVR fallback chain. The image is a release gate: an approved
template with the old media cannot be sent by this workflow.
"""
from __future__ import annotations

import json
import os
import time

from . import service_alerts as alerts

def _invoke(client, body):
    payload = {"requestContext": {"http": {"method": "POST"}},
               "body": json.dumps(body)}
    response = client.invoke(
        FunctionName="wecare-rcs-send:live",
        InvocationType="RequestResponse",
        Payload=json.dumps(payload).encode(),
    )
    if response.get("FunctionError"):
        raise RuntimeError("RCS function error")
    raw = json.loads(response["Payload"].read())
    return int(raw.get("statusCode") or 0), json.loads(raw.get("body") or "{}")

def rcs_binding_matches(template, pair):
    """Require an exact approved card, including the desired media and action.

    Sinch may rehost an uploaded image. If so, the approved replacement must
    be explicitly reconciled and this gate revised using verified evidence;
    it must not silently accept any Sinch CDN URL.
    """
    if template.get("name") != pair.rcs_name or template.get("type") != "rich_card":
        return False
    if template.get("status") != "approved":
        return False
    card = template.get("component", {}).get("richCard", {}).get("standaloneCard", {})
    content = card.get("cardContent", {})
    media = content.get("media", {})
    info = media.get("contentInfo", {})
    action = {"action": {"text": pair.rcs_button, "postbackData": pair.rcs_name,
                         "openUrlAction": {"url": pair.rcs_url, "application": "BROWSER"}}}
    return (
        card.get("cardOrientation") == "VERTICAL"
        and content.get("title") == pair.rcs_title
        and content.get("description") == pair.rcs_description
        and media.get("height") == "SHORT"
        and info.get("fileUrl") == alerts.HEADER_URL
        and info.get("forceRefresh") is False
        and content.get("suggestions") == [action]
    )

def send_sms(delivery, *, request_id=""):
    """Intentionally fail closed until the India SMS contract is verified."""
    return "permanent", "", "SINCH_SMS_CONTRACT_UNVERIFIED"

def send_rcs(delivery, *, request_id="", client=None, contact_lookup=None):
    if not (alerts.flag(alerts.FLAG) and alerts.flag("SINCH_RCS_ENABLED")
            and alerts.flag("NOTIF_SINCH_RCS_HEADER_APPROVED")):
        return "permanent", "", "SERVICE_RCS_NOT_ENABLED"
    phone = alerts.valid_recipient(delivery.get("destination", ""))
    if not phone:
        return "permanent", "", "INVALID_DESTINATION"
    name = delivery.get("templateName")
    pair = next((p for p in alerts.TEMPLATES.values() if p.rcs_name == name), None)
    if pair is None:
        return "permanent", "", "TEMPLATE_UNVERIFIED"
    # Consent may have changed while the outbox job was waiting.
    try:
        contact = (contact_lookup or alerts.resolve_contact)(phone)
        if not alerts.permitted(contact, "rcs", int(time.time())):
            return "permanent", "", "CONSENT_REQUIRED"
    except Exception:
        return "retry", "", "CONTACT_LOOKUP_UNAVAILABLE"
    try:
        if client is None:
            import boto3
            from botocore.config import Config
            # A synchronous Lambda invoke can outlive the client connection.
            # Disable client retries so a lost response cannot invoke twice.
            client = boto3.client("lambda", region_name="us-east-1",
                                  config=Config(retries={"total_max_attempts": 1},
                                                read_timeout=70))
        status, response = _invoke(client, {"action": "templates"})
        if status != 200:
            return "retry", "", "RCS_TEMPLATE_READ_UNAVAILABLE"
        if not any(rcs_binding_matches(t, pair) for t in response.get("templates", [])):
            return "permanent", "", "RCS_HEADER_OR_TEMPLATE_UNAPPROVED"
    except Exception:
        return "retry", "", "RCS_TEMPLATE_READ_UNAVAILABLE"
    # After initiating a send, an exception or unrecognized response is ambiguous.
    # Reconcile rather than retrying an uncertain submission.
    try:
        status, result = _invoke(client, {
            "action": "send", "phoneNumber": phone,
            "template": pair.rcs_name, "language": "en",
            "metadata": "service-alert:" + str(delivery.get("deliveryId", "")),
        })
        message_id = result.get("messageId")
        if status == 200 and result.get("success") is True and message_id:
            return "sent", str(message_id), ""
        if status in (400, 401, 403, 404, 422, 429):
            if status == 429:
                return "retry", "", "RCS_THROTTLED"
            return "permanent", "", "RCS_PROVIDER_REJECTED"
    except Exception:
        pass
    return "reconcile", "", "RCS_ACCEPTANCE_UNKNOWN"
