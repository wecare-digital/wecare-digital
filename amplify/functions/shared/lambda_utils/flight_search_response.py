"""F009 endpoint-assisted search. Sender-bound WhatsApp results with short-lived pagination."""
import hashlib
import json
import logging
import math
import os
import re
import secrets
import time
import unicodedata
import uuid
from datetime import date, datetime, timezone, timedelta

from lambda_utils import canonical_flows, flow_completion, flow_launch, subscribe_messages

CAPABILITY = "flight_search"
CONTRACT = canonical_flows.canonical_contract(CAPABILITY)
FLOW_ID = canonical_flows.canonical_flow_id(CAPABILITY)
FLOW_NAME = canonical_flows.CANONICAL_FLOWS[CAPABILITY][2]
FLOW_CODE = CONTRACT["flowCode"]
TRIPS = {"One-way", "Return", "Multi-city"}
CABINS = {"Economy", "Premium economy", "Business", "First"}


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
        if data.get("schema_version") == "2":
            from lambda_utils.flight_journey import unpack
            try:
                form = unpack(data["request"])
                token = data["flow_token"]
                if isinstance(token, str) and re.fullmatch(r"flight_search:[a-f0-9]{32}", token):
                    form["_launch"] = token
                    return form
            except (ValueError, TypeError, KeyError):
                pass
            return {}
        return data
    return None


def clean(data, today=None):
    """Allowlist visible fields only. Ignore stale answers after changing trip type."""
    today = today or datetime.now(timezone(timedelta(minutes=330))).date()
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
    itinerary = " · ".join(f"{a} → {b} ({d})" for a, b, d in legs)
    from lambda_utils.flight_description import checked_filters
    prefs = checked_filters(data.get("preferences", {}))
    return {**({"preferences": prefs} if prefs else {}), "trip": trip, "itinerary": itinerary, "cabin": cabin, **dict(zip(keys, pax)),
            "subject": f"Flight search · {trip}", "description": itinerary,
            "legs": [list(leg) for leg in legs]}


def exchange(action, screen, data, token):
    from lambda_utils.flight_journey import route
    return route(action, screen, data, token)


def _search_reference(value):
    """A canonical search UUID is a correlation ID, never an authorization token."""
    if not isinstance(value, str):
        return ""
    try:
        parsed = uuid.UUID(value)
    except ValueError:
        return ""
    return str(parsed) if parsed.version in (4, 5) and str(parsed) == value.lower() else ""


def save(form, contact, phone, sender_name, message_id, request_id, launch=None):
    form.pop("_verifiedCheckoutOwner", None)
    contact_id = contact.get("contactId") or contact.get("id")
    if not contact_id or not phone or not message_id:
        raise ValueError("Missing WhatsApp identity")
    # Reuse the same completion identity as the canonical request writer. A
    # redelivery must not allocate a second search UUID. No phone or raw token
    # appears in the UUID or provider request.
    token = launch or message_id
    completion_key, _ = flow_completion.completion_key(token, "CONFIRMATION", form)
    search_id = str(uuid.uuid5(uuid.NAMESPACE_URL, "wecare:flight-search:" + completion_key))
    result = flow_completion.claim_completion(
        flow_token=token, screen="CONFIRMATION", flow_code=FLOW_CODE,
        flow_type=CAPABILITY, phone=phone, contact_id=contact_id, sender_name=sender_name,
        form_data={**form, "flightSearchId": search_id},
        reference_prefix=CONTRACT["submissionPrefix"], requires_payment=False,
        status="open", request_id=request_id, channel=flow_completion.CHANNEL_WHATSAPP,
        extra={"flowId": FLOW_ID, "flowName": FLOW_NAME, "flowVersion": "7.3",
               "schemaVersion": "1", "whatsappMessageId": message_id, "source": "whatsapp",
               "flightSearchId": search_id,
               "subject": form["subject"], "description": form["description"],
               "customerName": sender_name, "whatsappDisplayName": sender_name,
               **({"customerUuid": contact["customerUuid"]} if contact.get("customerUuid") else {})})
    if result.status == "error":
        raise RuntimeError("F009 submission failed")
    # Historical submissions are never backfilled or rewritten. On a duplicate
    # only project a UUID that the winning row actually contains for this owner.
    if result.duplicate:
        previous = flow_completion._table().get_item(
            Key={"submissionId": result.submission_id}, ConsistentRead=True).get("Item") or {}
        if (previous.get("contactId") != contact_id or previous.get("flowId") != FLOW_ID
                or previous.get("flightSearchId") != search_id):
            search_id = ""
    answers = [{"question": k.replace("_", " ").capitalize(), "answer": form[k]}
               for k in ("trip", "itinerary", "adults", "children", "infants", "infant_seats", "cabin")]
    if search_id:
        form["flightSearchId"] = search_id
        # Only the contact resolved by the verified inbound sender can supply the
        # checkout owner. Never use the public customerUuid as an auth subject.
        owner = _search_reference(contact.get("checkoutCustomerId"))
        if (owner and not contact.get("deletedAt")
                and str(contact.get("phone") or "").lstrip("+") == str(phone).lstrip("+")):
            form["_verifiedCheckoutOwner"] = owner
        answers.append({"question": "Flight search ID", "answer": search_id})
    else:
        form.pop("flightSearchId", None)
        form.pop("_verifiedCheckoutOwner", None)
    return {"flowId": FLOW_ID, "flowCode": FLOW_CODE, "flowType": CAPABILITY,
            "flowScreen": "CONFIRMATION", "flowSubmissionId": result.submission_id,
            "flowReference": result.reference, "flowAnswers": answers, "flowAttachments": []}


PAGE = re.compile(r"f009_page:([0-9a-f]{32}):([0-9]{1,3})")
PAGE_SECONDS = 900
EXPIRED = "These fares have expired. Search again for current options."


def action_id(message):
    interactive = message.get("interactive")
    if (message.get("type") == "interactive" and isinstance(interactive, dict)
            and interactive.get("type") == "button_reply"):
        reply = interactive.get("button_reply")
        if isinstance(reply, dict) and isinstance(reply.get("id"), str):
            return reply["id"]
    return ""


def is_launch(message):
    if message.get("type") == "text":
        text = unicodedata.normalize("NFKC", str((message.get("text") or {}).get("body") or ""))
        phrase = " ".join(text.casefold().split()).strip(" .!?✈️")
        return phrase in CONTRACT["defaultKeywords"]
    return action_id(message) == "f009_search_again"


def _button(text, navigation=()):
    buttons = [*navigation, ("f009_search_again", "Search again")]
    return {"type": "interactive", "interactive": {
        "type": "button", "body": {"text": text}, "footer": {"text": "WECARE.DIGITAL"},
        "action": {"buttons": [{"type": "reply", "reply": {"id": key, "title": title}}
                               for key, title in buttons]}}}


def _key(sender, token):
    return "f009:" + hashlib.sha256(f"{FLOW_ID}:{sender}:{token}".encode()).hexdigest()


def _table(db):
    return db.Table(os.environ.get("TRAVEL_SHARE_TABLE", "wecare-travel-share-records"))


def _page(pages, token, index):
    nav = []
    if index + 1 < len(pages):
        nav.append((f"f009_page:{token}:{index + 1}", "More options"))
    if index:
        nav.append((f"f009_page:{token}:{index - 1}", "Previous options"))
    return _button(pages[index], nav)


def _read_page(db, sender, match):
    token, index = match[1], int(match[2])
    try:
        item = _table(db).get_item(Key={"id": _key(sender, token)}, ConsistentRead=True).get("Item") or {}
        pages = item.get("pages") or []
        if int(item.get("expiresAt", 0)) > time.time() and index < len(pages):
            return _page(pages, token, index)
    except Exception:
        logging.getLogger(__name__).warning('{"event":"f009_page_unavailable"}')
    return _button(EXPIRED)


def _paginate(db, sender, heading, options, overview=""):
    note = "_Local times · Fares may change_"
    pages, start = [], 0
    while start < len(options):
        lines = []
        for i in range(start, min(start + 3, len(options))):
            line = f"*{i+1}. {options[i]}"
            label = f"{start+1}–{i+1} of {len(options)}"
            page_heading = heading.replace("*Cheapest ·", "*More options ·", 1) if start else heading + overview
            body = "\n\n".join([page_heading, *lines, line, label, note])
            if len(body) > 1024:
                break
            lines.append(line)
            page = body
        if not lines:
            raise ValueError("Oversized flight details")
        pages.append(page)
        start += len(lines)
    if len(pages) == 1:
        return _button(pages[0])
    token = secrets.token_hex(16)
    try:
        _table(db).put_item(Item={"id": _key(sender, token), "pages": pages,
                                 "expiresAt": int(time.time()) + PAGE_SECONDS},
                            ConditionExpression="attribute_not_exists(id)")
    except Exception:
        logging.getLogger(__name__).warning('{"event":"f009_page_write_failed"}')
        return _button(pages[0].replace(note, "Search again for more flights."))
    return _page(pages, token, 0)


def _query(form):
    origins, destinations, dates = zip(*form["legs"])
    search_id = _search_reference(form.get("flightSearchId"))
    return {**({"tfl_id": search_id} if search_id else {}),
            "origins": ",".join(origins), "destinations": ",".join(destinations),
            "dates": ",".join(dates),
            "adults": form["adults"], "children": form["children"], "infants": form["infants"],
            "infants_with_seat": form["infant_seats"], "currency": "INR", "locale": "en-IN",
            "travel_class": form["cabin"].upper().replace(" ", "_"), "platform": "web"}


def _period(hour):
    # Match the website's departure buckets in airport-local time.
    if 5 <= hour < 12:
        return "Morning"
    if 12 <= hour < 17:
        return "Afternoon"
    if 17 <= hour < 21:
        return "Evening"
    return "Night"


def _price(amount):
    return f"{amount:,.2f}".removesuffix(".00")


PASSENGERS = (("adults", "Adult"), ("children", "Child"), ("infants", "Lap infant"),
              ("infant_seats", "Seated infant"))


def _breakdown(fare, form, total):
    rates = fare.get("per_person") or {}
    parts, subtotal = [], 0
    unit = "₹" if fare["currency"] == "INR" else fare["currency"] + " "
    for key, label in PASSENGERS:
        count = int(form[key])
        if not count:
            continue
        value = rates.get(key) if isinstance(rates, dict) else None
        if type(value) not in (float, int) or not 0 <= value <= 1e12:
            return ""
        subtotal += count * value
        quantity = f"{count} × " if count > 1 else ""
        parts.append(f"{label} {quantity}{unit}{_price(value)}")
    if round(subtotal, 2) != round(total, 2):
        return ""
    return " · ".join(parts)


def _option(offer, count, form):
    fare = offer.get("fare") or {}
    amount = (fare.get("itinerary_price") or {}).get("total_fare")
    bounds = offer.get("bounds") or []
    if (len(bounds) != count or type(amount) not in (float, int) or not math.isfinite(amount)
            or amount <= 0 or not re.fullmatch("[A-Z]{3}", fare.get("currency") or "")):
        return None
    lines = []
    terms = [b.get("terms") or "" for b in bounds]
    common = terms[0] if len(set(terms)) == 1 else ""
    for bound in bounds:
        flights = bound.get("flights") or []
        if not flights:
            return None
        first, last = flights[0], flights[-1]
        start, end = first["origin"]["airport"], last["destination"]["airport"]
        code = first.get("marketing_airline") or offer.get("merchant") or ""
        if not (re.fullmatch("[A-Z]{3}", start) and re.fullmatch("[A-Z]{3}", end)
                and re.fullmatch("[A-Z0-9]{2,3}", code)):
            return None
        dep = datetime.fromisoformat(first["departs_at"])
        if not lines:
            outbound = _period(dep.hour)
        arr = datetime.fromisoformat(last["arrives_at"])
        arrival = arr.strftime("%H:%M" if dep.date() == arr.date() else "%d %b %H:%M")
        stops = len(flights) - 1
        via = "nonstop" if not stops else ("1 stop" if stops == 1 else f"{stops} stops")
        number = str(first.get("flight_number") or "")
        label = code + (" " + number if re.fullmatch("[0-9]{1,5}[A-Z]?", number) else "")
        lines.append(f"*{label}* · {dep:%d %b} · {start} {dep:%H:%M} → {end} {arrival} · _{_period(dep.hour)}_ · _{via}_")
    times = lines.copy()
    if common:
        lines.append(f"_{common}_")
    else:
        lines = [line + (f"\n_{term}_" if term else "") for line, term in zip(lines, terms)]
    if any(int(form[key]) for key, _ in PASSENGERS[1:]):
        split = _breakdown(fare, form, amount)
        if split:
            lines.insert(0, split)
            times.insert(0, split)
    # Leave space for the header, overview and page controls on long multi-city trips.
    if len("\n".join(lines)) > 660:
        lines = times
    return outbound, f"{fare['currency']} {_price(amount)}*\n" + "\n".join(lines)


def _results(form, sender, client, db=None):
    unavailable = _button("We couldn’t check fares just now. Please try again shortly.")
    try:
        params = _query(form)
        owner = _search_reference(form.get("_verifiedCheckoutOwner"))
        result = client.invoke(FunctionName="wecare-travel-flights:live", InvocationType="RequestResponse",
                               Payload=json.dumps({"f009SenderDigest": hashlib.sha256(
                                   ("f009:" + sender).encode()).hexdigest(),
                                   **({"f009CheckoutOwner": owner} if owner and params.get("tfl_id") else {}),
                                   "queryStringParameters": params}).encode())
        if result.get("FunctionError"):
            return unavailable
        response = json.load(result["Payload"])
        if response["statusCode"] == 429:
            return _button("Search limit reached. Please try again later.")
        if response["statusCode"] != 200:
            return unavailable
        body = json.loads(response["body"])
        expected_id = _search_reference(form.get("flightSearchId"))
        result_id = _search_reference(body.get("tflId"))
        if expected_id and expected_id != result_id:
            return unavailable
        reference_note = f"\nSearch ID: {result_id}" if result_id else ""
        if not body.get("results"):
            return unavailable if body.get("errors") else _button(
                "No flights found. Try another date or route." + reference_note)
        travellers = sum(int(form[k]) for k in ("adults", "children", "infants", "infant_seats"))
        people = "1 traveller" if travellers == 1 else f"{travellers} travellers"
        trip = "Round trip" if form["trip"] == "Return" else form["trip"]

        options, seen = [], set()
        for offer in body["results"][:150]:
            try:
                option = _option(offer, len(form["legs"]), form)
            except (KeyError, ValueError, TypeError, AttributeError, OverflowError):
                continue
            prefs = form.get("preferences") or {}
            if option and prefs:
                segments = offer["bounds"][0]["flights"]
                if prefs.get("times") and option[0].lower() not in prefs["times"]:
                    continue
                if prefs.get("nonstop") and any(len(b["flights"]) != 1 for b in offer["bounds"]):
                    continue
                if prefs.get("airlines") and segments[0].get("marketing_airline") not in prefs["airlines"]:
                    continue
                if prefs.get("maxPrice") and (offer["fare"]["currency"] != "INR" or
                        offer["fare"]["itinerary_price"]["total_fare"] > prefs["maxPrice"]):
                    continue
            if not option or option in seen:
                continue
            seen.add(option)
            fare = offer["fare"]
            options.append((fare["currency"], fare["itinerary_price"]["total_fare"], option))
        if not options:
            if form.get("preferences"):
                return _button("No flights matched your preferences. Try another time, airline or budget." + reference_note)
            return unavailable
        comparable = len({item[0] for item in options}) == 1
        if comparable:
            options.sort(key=lambda item: item[1])
        title = "Cheapest" if comparable else "Flight options"
        heading = f"*{title} · {trip}*\n_{form['cabin']} · {people}_"
        family = any(int(form[key]) for key, _ in PASSENGERS[1:])
        if family:
            groups = []
            for key, label in PASSENGERS:
                count = int(form[key])
                if count:
                    name = label.lower() if count == 1 else ("children" if key == "children" else label.lower() + "s")
                    groups.append(f"{count} {name}")
            heading = f"*{title} · {trip}*\n_{form['cabin']} · {' · '.join(groups)}_"
        lines = []
        minima = {}
        for index, (currency, price, (period, option)) in enumerate(options, 1):
            if comparable:
                unit = "₹" if currency == "INR" else currency + " "
                minima.setdefault(period, f"{period} · {unit}{_price(price)} (#{index})")
            tags = [trip, form["cabin"]]
            if comparable and price == options[0][1]:
                tags.insert(0, "Cheapest")
            lines.append(option if family else option + "\n_" + " · ".join(tags) + "_")
        overview = ""
        if len(minima) > 1:
            periods = ("Morning", "Afternoon", "Evening", "Night")
            overview = "\n\n*Lowest total by departure*\n" + "\n".join(
                minima[p] for p in periods if p in minima)
        return _paginate(db, sender, heading + reference_note, lines, overview)
    except Exception:
        logging.getLogger(__name__).warning('{"event":"f009_search_unavailable"}')
        return unavailable


def session_reply(db, message_id, form=None, invalid=False, *, sender="", client=None, action=""):
    """Public traffic requires publication. A draft needs a per-sender test grant."""
    status = canonical_flows.canonical_flow_status(CAPABILITY)
    draft = status == "DRAFT"
    expiry = int(time.time()) + 3600
    if draft:
        if not re.fullmatch(r"[1-9][0-9]{6,14}", sender):
            return None
        grant = _table(db).get_item(Key={"id": _key("draft", sender)}, ConsistentRead=True).get("Item") or {}
        if (grant.get("flowId") != FLOW_ID or grant.get("mode") != "draft"
                or not time.time() < int(grant.get("expiresAt", 0)) <= time.time() + 86400):
            return None
        expiry = min(expiry, int(grant["expiresAt"]))
    elif status != "PUBLISHED" or not _published_enabled(db, sender):
        return None
    if action and action != "f009_search_again":
        match = PAGE.fullmatch(action)
        return _read_page(db, sender, match) if match else None
    if invalid or form:
        if invalid:
            return _button("Please check the airport codes, travel dates and number of travellers.")
        return _results(form, sender, client, db)
    token = "flight_search:" + secrets.token_hex(16)
    _table(db).put_item(Item={"id": _key("launch", token),
                              "digest": hashlib.sha256(("f009:" + sender).encode()).hexdigest(),
                              "expiresAt": expiry})
    return {"type": "interactive", "interactive": {
        "type": "flow", "body": {"text": "*Plan your trip*\nDescribe your journey or choose airports and dates."},
        "footer": {"text": "WECARE.DIGITAL"},
        "action": {"name": "flow", "parameters": {
            **({"mode": "draft"} if draft else {}),
            "flow_message_version": "3", "flow_id": FLOW_ID, "flow_token": token,
            "flow_cta": "Search flights", "flow_action": "navigate",
            "flow_action_payload": {"screen": "TRIP"}}}}}


def routing_controls(row, entry):
    """Read-only, sender-free F009 routing decision for staff and the session gate.

    No test handset, hash, token or customer data leaves this helper.
    """
    trigger = flow_launch.runtime_trigger(CAPABILITY, entry)
    stored = entry if isinstance(entry, dict) else {}
    audience = stored.get("audience")
    delivery = stored.get("delivery")
    reason = "allowed"
    if canonical_flows.canonical_flow_status(CAPABILITY) != "PUBLISHED":
        reason = "canonical_not_published"
    elif not row or row.get("metaStatus") != "PUBLISHED" or row.get("wabaId") != CONTRACT["wabaId"]:
        reason = "registry_or_meta_not_ready"
    elif delivery != "whatsapp_results":
        reason = "delivery_not_configured"
    elif audience not in ("all", "test"):
        reason = "audience_not_configured"
    elif audience == "test" and not re.fullmatch(r"[a-f0-9]{64}", str(stored.get("testSenderSha256") or "")):
        reason = "test_sender_not_configured"
    elif "flight" not in trigger["keywords"]:
        reason = "flight_keyword_missing"
    else:
        decision = flow_launch.keyword_launch_decision(capability=CAPABILITY, registry_row=row, trigger=trigger)
        if not decision.allowed:
            reason = decision.reason
    return {"state": ("test_only" if audience == "test" else "public") if reason == "allowed" else "paused",
            "reason": reason, "audience": audience if audience in ("all", "test") else "unknown",
            "delivery": "whatsapp_results" if delivery == "whatsapp_results" else "unconfigured",
            "matchedKeywords": list(CONTRACT["defaultKeywords"]),
            "configuredKeywords": trigger["keywords"]}


def _published_enabled(db, sender):
    row = flow_launch.read_registry_row(db.Table(flow_launch.registry_table_name()), FLOW_ID)
    table = db.Table(subscribe_messages.system_config_table_name())
    config = table.get_item(Key={"id": "flow_triggers_config"}, ConsistentRead=True).get("Item", {})
    value = config.get("configValue") or {}
    if isinstance(value, str):
        value = json.loads(value)
    entry = value.get(CAPABILITY) if isinstance(value, dict) else None
    controls = routing_controls(row, entry)
    if controls["state"] == "test_only":
        return bool(re.fullmatch(r"[1-9][0-9]{6,14}", sender)
                    and hashlib.sha256(sender.encode("ascii")).hexdigest() == entry.get("testSenderSha256"))
    return controls["state"] == "public"
