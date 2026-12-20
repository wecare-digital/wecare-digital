"""F009 endpointless search. Only the visitor's browser requests live offers."""
import hashlib
import json
import re
from datetime import date, datetime, timezone

from lambda_utils import canonical_flows, flow_completion, flow_launch, subscribe_messages

CAPABILITY = "flight_search"
CONTRACT = canonical_flows.canonical_contract(CAPABILITY)
FLOW_ID = canonical_flows.canonical_flow_id(CAPABILITY)
FLOW_CODE = CONTRACT["flowCode"]
TRIPS = {"One-way": "o", "Return": "r", "Multi-city": "m"}
CABINS = {"Economy": "E", "Premium economy": "P", "Business": "B", "First": "F"}


def payload(message):
    interactive = message.get("interactive") or {}
    if (message.get("type") != "interactive" or not isinstance(interactive, dict)
            or interactive.get("type") != "nfm_reply"):
        return None
    reply = interactive.get("nfm_reply")
    if not isinstance(reply, dict) or reply.get("name") == "address_message":
        return None
    raw = reply.get("response_json")
    try:
        data = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        return None
    if isinstance(data, dict) and data.get("flow_key") == "wd_f009_flight":
        return data
    return None


def clean(data, today=None):
    """Allowlist visible fields only. Ignore stale answers after changing trip type."""
    today = today or datetime.now(timezone.utc).date()
    trip, cabin = data.get("trip"), data.get("cabin")
    if (data.get("schema_version") != "1" or not isinstance(trip, str) or trip not in TRIPS
            or not isinstance(cabin, str) or cabin not in CABINS):
        raise ValueError("Invalid search")
    count = str(data.get("leg_count")) if trip == "Multi-city" else "1"
    if trip == "Multi-city" and not re.fullmatch("[2-6]", count):
        raise ValueError("Choose 2 to 6 flights")
    keys = ("adults", "children", "infants", "infant_seats")
    pax = [str(data.get(k)) for k in keys]
    if not all(re.fullmatch("[0-9]", n) for n in pax):
        raise ValueError("Check traveller counts")
    adults, children, infants, seats = map(int, pax)
    if adults + children < 1 or adults + children + seats > 9 or infants + seats > adults:
        raise ValueError("Choose up to 9 seats and at most one infant per adult")
    legs = []
    previous = today
    for i in range(1, 3 if trip == "Return" else int(count) + 1):
        if trip == "Return" and i == 2:
            origin, dest, day = legs[0][1], legs[0][0], data.get("return_date")
        else:
            origin, dest = (str(data.get(f"{key}_{i}", "")).strip() for key in ("from", "to"))
            day = data.get(f"date_{i}")
        if not all(re.fullmatch("[a-zA-Z]{3}", code) for code in (origin, dest)) or origin.upper() == dest.upper():
            raise ValueError("Choose different three-letter airport codes")
        if not isinstance(day, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", day):
            raise ValueError("Check flight dates")
        current = date.fromisoformat(day)
        if current < previous or (current - today).days > 366:
            raise ValueError("Choose dates in order within the booking window")
        previous = current
        legs.append((origin.upper(), dest.upper(), day))
    route = "_".join(f"{a}-{b}-{d.replace('-', '')}" for a, b, d in legs)
    token = "~".join((TRIPS[trip], route, ".".join(pax), CABINS[cabin]))
    itinerary = " · ".join(f"{a} → {b} ({d})" for a, b, d in legs)
    return {"trip": trip, "itinerary": itinerary, "cabin": cabin, **dict(zip(keys, pax)),
            "subject": f"Flight search · {trip}", "description": itinerary,
            "searchUrl": "https://wecare.digital/elsewhere/flight/?s=" + token}


def save(form, contact, phone, sender_name, message_id, request_id):
    contact_id = contact.get("contactId") or contact.get("id")
    if not contact_id or not phone or not message_id:
        raise ValueError("Missing WhatsApp identity")
    result = flow_completion.claim_completion(
        flow_token=message_id, screen="CONFIRMATION", flow_code=FLOW_CODE,
        flow_type=CAPABILITY, phone=phone, contact_id=contact_id, sender_name=sender_name,
        form_data=form, reference_prefix=CONTRACT["submissionPrefix"], requires_payment=False,
        status="open", request_id=request_id, channel=flow_completion.CHANNEL_WHATSAPP,
        extra={"flowId": FLOW_ID, "flowName": "WD-F009-Flight", "flowVersion": "7.3",
               "schemaVersion": "1", "whatsappMessageId": message_id, "source": "whatsapp",
               "subject": form["subject"], "description": form["description"],
               "customerName": sender_name, "whatsappDisplayName": sender_name,
               **({"customerUuid": contact["customerUuid"]} if contact.get("customerUuid") else {})})
    if result.status == "error":
        raise RuntimeError("F009 submission failed")
    answers = [{"question": k.replace("_", " ").capitalize(), "answer": form[k]}
               for k in ("trip", "itinerary", "adults", "children", "infants", "infant_seats", "cabin")]
    return {"flowId": FLOW_ID, "flowCode": FLOW_CODE, "flowType": CAPABILITY,
            "flowScreen": "CONFIRMATION", "flowSubmissionId": result.submission_id,
            "flowReference": result.reference, "flowAnswers": answers, "flowAttachments": []}


def session_reply(db, message_id, form=None, invalid=False, *, sender=""):
    """Require explicit publication and operator opt-in even for same-chat results."""
    if canonical_flows.canonical_flow_status(CAPABILITY) != "PUBLISHED":
        return None
    row = flow_launch.read_registry_row(db.Table(flow_launch.registry_table_name()), FLOW_ID)
    if not row or row.get("metaStatus") != "PUBLISHED" or row.get("wabaId") != CONTRACT["wabaId"]:
        return None
    table = db.Table(subscribe_messages.system_config_table_name())
    config = table.get_item(Key={"id": "flow_triggers_config"}, ConsistentRead=True).get("Item", {})
    value = config.get("configValue") or {}
    if isinstance(value, str):
        value = json.loads(value)
    entry = value.get(CAPABILITY)
    if not isinstance(entry, dict):
        return None
    # Only the verified webhook sender can qualify for a restricted rollout.
    if entry.get("audience") == "test":
        if not re.fullmatch(r"[1-9][0-9]{6,14}", sender):
            return None
        if hashlib.sha256(sender.encode("ascii")).hexdigest() != entry.get("testSenderSha256"):
            return None
    elif entry.get("audience") != "all":
        return None
    trigger = flow_launch.runtime_trigger(CAPABILITY, entry)
    if "flight" not in trigger["keywords"] or not flow_launch.keyword_launch_decision(
            capability=CAPABILITY, registry_row=row, trigger=trigger).allowed:
        return None
    if invalid or form:
        body = ("Check your airport codes, dates and traveller counts. Type FLIGHT to try again."
                if invalid else "Tap to see current flight options and availability.\n" + form["searchUrl"])
        return {"type": "text", "text": {"preview_url": False, "body": body}}
    return {"type": "interactive", "interactive": {
        "type": "flow", "body": {"text": "Where would you like to fly?"},
        "action": {"name": "flow", "parameters": {
            "flow_message_version": "3", "flow_id": FLOW_ID, "flow_token": "flight_search:" + message_id,
            "flow_cta": "Search flights", "flow_action": "navigate",
            "flow_action_payload": {"screen": "TRIP"}}}}}
