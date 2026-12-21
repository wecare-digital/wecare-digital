"""F009a data exchange. Only the inbound completion can trigger a fare request."""
from functools import lru_cache
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor

import boto3
from botocore.config import Config

from lambda_utils import flight_search_response as flight
from lambda_utils import flight_description as intent
from datetime import timedelta

INDIA = flight.timezone(timedelta(minutes=330))

LEGS = ("ITINERARY", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH")
PAX = ("adults", "children", "infants", "infant_seats", "cabin")


def verify_launch(token, db, sender=None):
    if not isinstance(token, str) or not re.fullmatch(r"flight_search:[a-f0-9]{32}", token):
        raise ValueError("Invalid launch")
    item = flight._table(db).get_item(Key={"id": flight._key("launch", token)},
                                      ConsistentRead=True).get("Item") or {}
    digest = item.get("digest", "")
    if int(item.get("expiresAt", 0)) <= time.time() or not re.fullmatch("[a-f0-9]{64}", digest):
        raise ValueError("Expired launch")
    if sender is not None and hashlib.sha256(("f009:" + sender.lstrip("+")).encode()).hexdigest() != digest:
        raise ValueError("Wrong sender")
    return digest


# Only public airport labels, never queries or passenger details.
_AIRPORT_NAMES = {}
# Short-lived selection evidence. Never cache raw queries or skip limits on new searches.
_SELECTIONS = {}


def _selection_key(digest, query):
    return hashlib.sha256(f"{digest}:{query.strip().casefold()}".encode()).digest()


def _remember(digest, query, rows):
    if len(_SELECTIONS) >= 512:
        _SELECTIONS.clear()
    _SELECTIONS[_selection_key(digest, query)] = (time.monotonic() + 300, {r["id"] for r in rows})


def _matches(digest, query, code):
    expiry, codes = _SELECTIONS.get(_selection_key(digest, query), (0, set()))
    return expiry > time.monotonic() and code in codes


# Public airport choices only. The existing TTL table expires rows on lastUpdatedAt.
# Selection evidence stays separate and sender-bound. Never persist free-text input.
_AIRPORT_TABLE = "stack-wecare-digital-RateLimitTable"
_AIRPORT_TTL = 86400


@lru_cache(maxsize=2)
def _airport_client(service):
    return boto3.client(service, config=Config(connect_timeout=0.5,
                        read_timeout=5 if service == "lambda" else 0.5,
                        retries={"total_max_attempts": 1}))


def _charge_airport_hit(db, digest):
    # Same atomic counter as travel-flights._enforce_ip_rate_limit("wa-places").
    # Cache misses are already charged there. Fail closed on counter errors.
    now = int(time.time())
    visitor = hashlib.sha256(("wa-" + digest).encode()).hexdigest()[:32]
    key = f"wa-places:ipmin:{visitor}:{now // 60}"
    db.update_item(TableName=_AIRPORT_TABLE, Key={"id": {"S": key}},
                   UpdateExpression="SET lastUpdatedAt = :exp, expiresAt = :exp, channel = :ch ADD messageCount :one",
                   ConditionExpression="attribute_not_exists(messageCount) OR messageCount < :limit",
                   ExpressionAttributeValues={":exp": {"N": str(now + 600)}, ":one": {"N": "1"},
                                              ":limit": {"N": "24"}, ":ch": {"S": "travel-flights"}})


def _cached_airports(db, key):
    try:
        item = db.get_item(TableName=_AIRPORT_TABLE, Key=key).get("Item", {})
        if not time.time() < int(item["lastUpdatedAt"]["N"]) <= time.time() + _AIRPORT_TTL:
            return None
        rows = json.loads(item["airports"]["S"])
        if (isinstance(rows, list) and 1 <= len(rows) <= 8 and
                all(isinstance(row, dict) and set(row) <= {"iataCode", "cityName", "name"}
                    and re.fullmatch("[A-Z]{3}", row["iataCode"])
                    and all(isinstance(v, str) and len(v) <= 150 for v in row.values()) for row in rows)):
            return rows
    except Exception:
        # An unavailable cache must still go through the normal limited lookup.
        return None
    return None


def _lookup(client, digest, query):
    folded = query.strip().casefold()
    if (not query.isascii() or not re.fullmatch("[0-9a-f]{64}", digest) or
            not (intent.known(folded) or re.fullmatch("[a-z]{3}", folded))):
        return _places(client, digest, query)
    db = _airport_client("dynamodb")
    key = {"id": {"S": "wdf1:airports:v1:" + hashlib.sha256(folded.encode()).hexdigest()}}
    rows = _cached_airports(db, key)
    if rows:
        _charge_airport_hit(db, digest)
        return _airport_choices(rows, query)
    return _places(client, digest, query, cache=(db, key))


def _places(client, digest, query, cache=None):
    event = {"f009SenderDigest": digest, "queryStringParameters": {"keyword": query, "subType": "AIRPORT"}}
    result = client.invoke(FunctionName="wecare-travel-flights:live", InvocationType="RequestResponse",
                           Payload=json.dumps(event).encode())
    response = json.load(result["Payload"])
    if response.get("statusCode") != 200:
        raise ValueError("Airport lookup unavailable")
    rows = json.loads(response["body"])["places"][:8]
    choices = _airport_choices(rows, query)
    if choices and cache:
        db, key = cache
        public = [{field: row.get(field) or "" for field in ("iataCode", "cityName", "name")} for row in rows]
        try:
            db.put_item(TableName=_AIRPORT_TABLE, Item={**key, "airports": {"S": json.dumps(public)},
                        "lastUpdatedAt": {"N": str(int(time.time()) + _AIRPORT_TTL)}})
        except Exception:
            pass  # The provider already returned validated choices.
    return choices


def _airport_choices(rows, query):
    matches = {}
    for place in rows:
        code = place.get("iataCode") or ""
        if re.fullmatch("[A-Z]{3}", code):
            name = place.get("name") or place.get("cityName") or code
            city = place.get("cityName") or ""
            label = " · ".join(dict.fromkeys(v.strip() for v in (city, name) if v and v != code))
            if label:
                _AIRPORT_NAMES[code] = label[:85].title()
            title = f"{code} · {str(city or name).title()}"[:30]
            matches[code] = {"id": code, "title": title}
            if city and name != city and name != code:
                matches[code]["description"] = name.title()[:72]
    exact = query.strip().upper()
    return [matches[exact]] if exact in matches else list(matches.values())


def airports(digest, origin, destination):
    client = _airport_client("lambda")
    _airport_client("dynamodb")  # Initialise the SDK session before starting worker threads.
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(_lookup, client, digest, q) for q in (origin, destination)]
        return [job.result() for job in jobs]


def _traveller_notice(data):
    values = [str(data.get(k, "")) for k in PAX[:4]]
    if all(re.fullmatch("[0-9]", n) for n in values):
        adults, children, lap, seated = map(int, values)
        if lap + seated > adults:
            if lap and seated:
                return ("Each infant needs an adult. Count each infant once. "
                        "For one lap infant, set Infants with a seat to 0.")
            return "Each infant needs an adult. Add an adult or reduce the infant count."
        if adults + children + seated > 9:
            return "Choose up to 9 seats. Lap infants don’t need a seat."
    return "Check the traveller counts and cabin."


def _form(trip, legs, pax):
    if trip not in flight.TRIPS or not isinstance(legs, list) or not 1 <= len(legs) <= 6:
        raise ValueError("Invalid itinerary")
    if trip != "Multi-city" and len(legs) != (2 if trip == "Return" else 1):
        raise ValueError("Invalid journey length")
    data = dict(trip=trip, schema_version="1", leg_count=len(legs))
    for i, leg in enumerate(legs, 1):
        if not isinstance(leg, list) or len(leg) != 3 or not all(isinstance(x, str) for x in leg):
            raise ValueError("Invalid leg")
        data[f"from_{i}"], data[f"to_{i}"], data[f"date_{i}"] = leg
    if trip == "Return":
        data["return_date"] = legs[1][2]
    data.update({k: pax[k] for k in PAX})
    if pax.get("preferences"):
        data["preferences"] = intent.checked_filters(pax["preferences"])
    flight.clean(data)
    return data


def unpack(request):
    if not isinstance(request, str) or len(request) > 2000:
        raise ValueError("Invalid request")
    obj = json.loads(request)
    return _form(obj["trip"], obj["legs"], obj)


def _route_data(trip, legs, notice=""):
    return dict(trip=trip, history=json.dumps(legs), origin=legs[-1][1] if legs else "",
                origins=[], destinations=[], ready=False, notice=notice,
                summary="\n".join(f"{a} → {b} · {day}" for a, b, day in legs))


def _itinerary(trip, legs, plan, digest):
    """Use the same airport fields for a typed route and a manual route."""
    state = _route_data(trip, legs)
    state.update(plan=plan, destination="", src="", dst="", departure="", return_date="", **DEFAULTS)
    index = len(legs)
    if not plan:
        return state
    from lambda_utils.flight_description import parse
    kind, routes, pax = parse(plan, flight.datetime.now(INDIA).date())
    state.update(pax)
    if kind != trip:
        # A new multi-city leg starts at the last chosen airport, not a discarded return.
        return state
    if index >= len(routes):
        return state
    origin, dest, day = routes[index]
    if index and origin == routes[index-1][1]:
        origin = legs[-1][1]
    state.update(origin=origin.upper() if len(origin) == 3 else origin.title(),
                 destination=dest.upper() if len(dest) == 3 else dest.title(),
                 departure=day, return_date=routes[1][2] if trip == "Return" else "")
    if not origin or not dest:
        state["notice"] = "Add your departure city." if not origin else "Add your destination."
        return state
    try:
        origins, destinations = airports(digest, state["origin"], state["destination"])
    except Exception:
        state["notice"] = "Airport search is unavailable. Try again shortly."
        return state
    _set_options(state, digest, origins, destinations)
    return state


def _set_options(state, digest, origins, destinations):
    state.update(origins=origins, destinations=destinations, ready=bool(origins and destinations))
    for key, query, rows in (("src", state["origin"], origins), ("dst", state["destination"], destinations)):
        _remember(digest, query, rows)
        state[key] = rows[0]["id"] if len(rows) == 1 else ""
    if not state["ready"]:
        state["notice"] = "No airports found. Try another city or airport code."


def _leg(screen, trip, legs, data, digest):
    i = LEGS.index(screen)
    if len(legs) != i or (i and trip != "Multi-city"):
        raise ValueError("Invalid step")
    if legs:
        _form("One-way" if i == 1 else "Multi-city", legs, DEFAULTS)
    plan = data.get("plan") or ""
    state = _itinerary(trip, legs, "", digest)
    state.update(plan=plan, departure=data.get("departure") or "", return_date=data.get("return_date") or "")
    routes = []
    if plan:
        from lambda_utils.flight_description import parse
        kind, routes, pax = parse(plan, flight.datetime.now(INDIA).date())
        if kind != trip:
            routes = []
        state.update(pax)
    here = {"screen": screen, "data": state}
    from lambda_utils.flight_description import normalise_city
    queries = [str(data.get(k) or "").strip() for k in ("q_from", "q_to")]
    queries = [q if normalise_city(q) == q.lower() else normalise_city(q).title() for q in queries]
    swapping = data.get("op") == "swap"
    if swapping:
        queries.reverse()
    state.update(origin=queries[0], destination=queries[1])
    if not all(2 <= len(q) <= 30 for q in queries):
        state["notice"] = "Enter at least two letters for each airport."
        return here
    selected = [data.get("src"), data.get("dst")]
    if swapping:
        selected.reverse()
    lookup = data.get("op") == "find" or swapping or not all(selected)
    if not lookup and not all(isinstance(x, str) and re.fullmatch("[A-Z]{3}", x) for x in selected):
        state["notice"] = "Choose both airports from the list."
        return here
    if lookup or not all(_matches(digest, q, code) for q, code in zip(queries, selected)):
        try:
            origins, destinations = airports(digest, *queries)
        except Exception:
            state["notice"] = "Airport search is unavailable. Try again shortly."
            return here
        _set_options(state, digest, origins, destinations)
        if swapping:
            for key, q, code in zip(("src", "dst"), queries, selected):
                if isinstance(code, str) and _matches(digest, q, code):
                    state[key] = code
        if lookup or not state["ready"]:
            return here
        if not all(_matches(digest, q, code) for q, code in zip(queries, selected)):
            state["notice"] = "Your route changed. Choose the matching airports again."
            return here
    src, dst, day = data["src"], data["dst"], data.get("departure")
    updated = legs + [[src, dst, day]]
    if trip == "Return":
        updated.append([dst, src, data.get("return_date")])
    try:
        _form("One-way" if len(updated) == 1 else trip, updated, DEFAULTS)
    except ValueError:
        for key, value in (("src", src), ("dst", dst)):
            state[key] = value
        state.update(ready=True, origins=[{"id": src, "title": src}], destinations=[{"id": dst, "title": dst}])
        state["notice"] = "Choose different airports and valid dates in travel order."
        return here
    if trip == "Multi-city" and i < 5 and (not i or i + 1 < len(routes) or data.get("op") == "add"):
        return {"screen": LEGS[i + 1], "data": _itinerary(trip, updated, plan, digest)}
    _, filters = intent.prepare(plan, flight.datetime.now(INDIA).date())
    history = dict(legs=updated, preferences=filters) if filters else updated
    notice = "Choose a lap or a seat for each infant. Count each infant once." if intent.baby_question(plan) else ""
    return {"screen": "TRAVELLERS", "data": dict(trip=trip, history=json.dumps(history), notice=notice,
                                                 **{k: state[k] for k in PAX})}


DEFAULTS = dict(adults="1", children="0", infants="0", infant_seats="0", cabin="Economy")


def _resolve_description(text, digest):
    today = flight.datetime.now(INDIA).date()
    try:
        return intent.resolve(text, today)
    except (ValueError, KeyError):
        if not re.fullmatch("[0-9a-f]{64}", digest) or not intent.safe_prompt(text, today):
            raise
    try:
        client = boto3.client("lambda", config=Config(connect_timeout=1, read_timeout=4,
                                                       retries={"total_max_attempts": 1}))
        event = {"f009SenderDigest": digest, "queryStringParameters": {"intent": text}}
        reply = client.invoke(FunctionName="wecare-travel-flights:live", InvocationType="RequestResponse",
                              Payload=json.dumps(event).encode())
        result = json.loads(json.load(reply["Payload"])["body"])
        if result.get("assisted") is not True:
            raise ValueError
        return result
    except Exception:
        raise ValueError("Check your trip details") from None


def _continue_trip(data, digest):

    selected = data.get("trip") or ""
    text = (data.get("query") or "").strip()

    def prompt(message):
        return {"screen": "TRIP", "data": {"notice": message}}

    if selected and selected not in flight.TRIPS:
        return prompt("Choose a trip type.")
    if not text and data.get("entry") == "itinerary":
        return {"screen": "ITINERARY", "data": _itinerary("One-way", [], "", digest)}
    if not selected and not text:
        return prompt("Choose a trip type or describe your trip.")
    kind = selected
    if text:
        try:
            resolved = _resolve_description(text, digest)
            kind, text = resolved["trip"], resolved["plan"]
        except (KeyError, TypeError, ValueError):
            if data.get("entry") == "itinerary":
                # Never replay an unparseable plan on subsequent airport lookups.
                state = _itinerary("One-way", [], "", digest)
                state["notice"] = "We couldn’t read your trip. Choose your trip type, airports and dates."
                return {"screen": "ITINERARY", "data": state}
            return prompt("Check the route and dates, or clear the description to enter details manually.")
        if selected and kind != selected:
            label = "Return trip" if kind == "Return" else kind
            return prompt(f"Your description matches {label}. Change the trip type or edit the description.")
    state = _itinerary(kind, [], text, digest)
    if text and not state.get("notice") and all(row[2] for row in resolved["legs"]):
        def label(day):
            return flight.datetime.fromisoformat(day).strftime("%d %b %Y") if day else "Choose date"
        summary = [f"{a.title() if len(a) > 3 else a.upper()} → {b.title() if len(b) > 3 else b.upper()} · {label(d)}"
                   for a, b, d in resolved["legs"]]
        state["summary"] = "Your trip · " + "\n".join(summary)
    return {"screen": "ITINERARY", "data": state}


def _single_review(result):
    # A terminal footer submits the validated request directly. Edits always stay on REVIEW.
    if result["screen"] != "CHECK":
        raise ValueError("Unexpected review action")
    fields = result["data"]
    outward, _, inward = fields["journey"].partition("\n\n")
    fields["outward"] = outward if fields["trip"] == "Return" else fields["journey"]
    fields["inward"] = inward if fields["trip"] == "Return" else ""
    fields["actions"][0]["title"] = "Next"
    return {"screen": "REVIEW", "data": fields}


def route(action, screen, data, token):
    start = {"screen": "TRIP", "data": {}}
    if action == "INIT":
        return start
    if not isinstance(data, dict) or "error" in data:
        return {"data": {"acknowledged": True}}
    if action != "data_exchange":
        return start
    try:
        digest = verify_launch(token, boto3.resource("dynamodb"))
        if screen == "PICK":
            result = _describe(data["description"], digest, data)
            if result["screen"] == "TRIP":
                # A nested picker cannot navigate backwards through the routing model.
                return {"screen": "PICK", "data": dict(description=data["description"],
                        place=data["place"], choices=data["choices"], matches=data["matches"],
                        prompt="Go back and check the route or try again.")}
            return result
        if screen == "PREFILL":
            return _edited(data, digest)
        if screen == "TRIP":
            if data.get("entry") in ("unified", "itinerary"):
                return _continue_trip(data, digest)
            if data.get("inline"):
                from lambda_utils.flight_description import parse
                try:
                    plan = data.get("query")
                    kind, _, _ = parse(plan, flight.datetime.now(INDIA).date())
                    return {"screen": "ITINERARY", "data": _itinerary(kind, [], plan, digest)}
                except (KeyError, TypeError, ValueError):
                    return {"screen": "TRIP", "data": {"notice": "Check cities, dates and travellers."}}
            return _describe(data.get("query"), digest)
        if screen == "CHECK":
            return _check(data, digest)
        if screen == "REVIEW":
            if data.get("mode") == "review" and data.get("next_step") in (None, "", "search"):
                form = unpack(data["request"])
                clean = flight.clean(form)
                return _single_review(_review(form, clean["trip"], clean["legs"], digest,
                                              memory=data.get("memory", "")))
            return _single_review(_check(data, digest))
        trip = data["trip"]
        legs = json.loads(data["history"])
        if screen == "TRAVELLERS" and isinstance(legs, dict):
            data = dict(data, preferences=intent.checked_filters(legs.get("preferences")))
            legs = legs.get("legs")
        if trip not in flight.TRIPS or not isinstance(legs, list):
            return start
        if screen in LEGS:
            return _leg(screen, trip, legs, data, digest)
        if screen == "TRAVELLERS":
            try:
                form = _form(trip, legs, data)
            except ValueError:
                return {"screen": screen, "data": dict(trip=trip, history=data["history"],
                        notice=_traveller_notice(data),
                        **{k: data.get(k) or DEFAULTS[k] for k in PAX})}
            result = _review(form, trip, legs, digest)
            # Existing draft sessions still have a CHECK screen until they close.
            return _single_review(result) if data.get("single_review") else result
    except (KeyError, ValueError, TypeError):
        return start
    return start


def _review(form, trip, legs, digest=None, mode="review", notice="", memory=""):
    labels = (("adult", "adults"), ("child", "children"),
              ("infant on lap", "infants on lap"), ("infant with seat", "infants with seats"))
    people = ", ".join(f"{form[k]} {pair[int(form[k]) != 1]}"
                       for k, pair in zip(PAX, labels) if int(form[k]))
    clean = flight.clean(form)
    prefs = clean.get("preferences") or _memory({"memory": memory}).get("preferences", {})
    if prefs:
        memory = json.dumps(dict(_memory({"memory": memory}), preferences=prefs))
        people += " · " + intent.filter_label(prefs)
    request = json.dumps(dict(trip=clean["trip"], legs=clean["legs"], **{k: form[k] for k in PAX},
                              **({"preferences": prefs} if prefs else {})))
    fields = _fields(trip, legs, {k: form[k] for k in PAX})
    heading = {"review": "Check your travel details", "journey": "Edit journey",
               "people": "Edit travellers & cabin", "describe": "Edit description",
               "pick": "Choose airport"}[mode]
    for i in range(2, 7):
        fields[f"show{i}"] = mode == "journey" and fields[f"show{i}"]
    fields.update(summary=mode == "review", warning=bool(notice), editing=mode == "journey",
                  returning=mode == "journey" and trip == "Return", passengers=mode == "people")
    actions = [{"id": "search", "title": "Search flights"}]
    for target, title in (("One-way", "Remove return" if trip == "Return" else "Change to one-way"),
                          ("Return", "Add return" if trip == "One-way" else "Change to round trip"),
                          ("Multi-city", "Change to multi-city")):
        if target != trip:
            actions.append({"id": target, "title": title})
    for i in range(int(fields["count"])):
        actions.append({"id": f"swap{i+1}", "title": f"Swap airports · {legs[i][0]}–{legs[i][1]}"})
    actions.append({"id": "describe", "title": "Edit description"})
    fields.update(memory=memory, actions=actions, describing=mode == "describe",
                  picking=mode == "pick", description="", matches=[], prompt="", place="", choices="{}")
    fields.update(request=request, people=people, mode=mode, heading=heading, notice=notice,
                  journey=_summary(clean["legs"], digest if mode == "review" else None),
                  button="Next" if mode == "review" else "Save changes")
    return {"screen": "CHECK", "data": fields}


def _fields(trip, legs, values):
    count = 1 if trip == "Return" else len(legs)
    fields = dict(trip=trip, count=str(count), notice="", **values)
    fields["back"] = legs[-1][2] if trip == "Return" else ""
    for i in range(1, 7):
        if i > 1:
            fields[f"show{i}"] = i <= count
        origin, dest, day = legs[i-1] if i <= count else ("", "", "")
        fields.update({f"from{i}": origin, f"to{i}": dest, f"date{i}": day})
    return fields


def _summary(legs, digest):
    missing = list(dict.fromkeys(code for a, b, _ in legs for code in (a, b)
                                if code not in _AIRPORT_NAMES))
    if missing and digest:
        # Only fill cold-cache labels. An unavailable label must never block review.
        try:
            client = boto3.client("lambda", config=Config(connect_timeout=1, read_timeout=2,
                                                           retries={"total_max_attempts": 1}))
            _airport_client("dynamodb")
            with ThreadPoolExecutor(max_workers=7) as pool:
                for code in missing[:7]:
                    pool.submit(_lookup, client, digest, code)
        except Exception:
            pass
    rows = []
    for a, b, day in legs:
        date = flight.date.fromisoformat(day)
        names = f"{_AIRPORT_NAMES.get(a, a)} → {_AIRPORT_NAMES.get(b, b)}"
        codes = f"{a} → {b}"
        rows.append("\n".join(dict.fromkeys([names, codes, f"{date:%A}, {date.day} {date:%B %Y}"])))
    return "\n\n".join(rows)


def _memory(data):
    # Only active legs go to confirmation. Park unused dates and legs in the open Flow.
    raw = data.get("memory") or "{}"
    if not isinstance(raw, str) or len(raw) > 2000:
        raise ValueError
    obj = json.loads(raw)
    if not isinstance(obj, dict):
        raise ValueError
    extra = obj.get("extra", [])
    if not isinstance(extra, list) or len(extra) > 5 or any(
            not isinstance(leg, list) or len(leg) != 3 or
            not all(isinstance(v, str) and len(v) <= 10 for v in leg) for leg in extra):
        raise ValueError
    if not all(isinstance(obj.get(k, ""), str) for k in ("description", "back", "target")):
        raise ValueError
    if "preferences" in obj:
        obj["preferences"] = intent.checked_filters(obj["preferences"])
    return {k: obj[k] for k in ("back", "extra", "description", "target", "preferences") if k in obj}


def _change(form, trip, legs, action, memory, digest):
    if action == "describe":
        result = _review(form, trip, legs, mode="describe", memory=json.dumps(memory))
        parts = [f"{a} to {b} {flight.date.fromisoformat(day):%d %b %Y}" for a, b, day in legs]
        if trip == "Return":
            parts[1] = f"back {flight.date.fromisoformat(legs[1][2]):%d %b %Y}"
        result["data"]["description"] = memory.get("description") or ", ".join(parts)
        return result
    if re.fullmatch(r"swap[1-6]", action):
        index = int(action[-1]) - 1
        if index >= len(legs) or (trip == "Return" and index):
            raise ValueError
        a, b, day = legs[index]
        legs[index] = [b, a, day]
        if trip == "Return":
            legs[1][:2] = [a, b]
        memory.pop("description", None)
        return _review(_form(trip, legs, form), trip, legs, digest, memory=json.dumps(memory))
    if action not in flight.TRIPS or action == trip:
        raise ValueError
    if trip == "Return":
        memory["back"] = legs[1][2]
    if trip == "Multi-city":
        memory["extra"] = legs[1:]
    memory.pop("description", None)
    a, b, day = legs[0]
    target = [legs[0]]
    if action == "Return":
        target.append([b, a, memory.get("back", legs[1][2] if len(legs) > 1 and legs[1][:2] == [b, a] else "")])
    if action == "Multi-city":
        target.extend(memory.get("extra") or legs[1:] or [[b, "", ""]])
    # Keep the previous validated snapshot until the new route has valid dates and airports.
    if action == "One-way":
        return _review(_form(action, target, form), action, target, digest, memory=json.dumps(memory))
    memory["target"] = action
    return _review(form, action, target, mode="journey", memory=json.dumps(memory))


def _check(data, digest):
    # The validated snapshot is authoritative for every field outside the edited section.
    form = unpack(data["request"])
    clean = flight.clean(form)
    trip, legs = clean["trip"], clean["legs"]
    memory = _memory(data)
    saved = json.dumps(memory)
    op = data.get("op", "save")
    if op in ("journey", "people"):
        return _review(form, trip, legs, mode=op, memory=saved)
    mode = data.get("mode")
    if op == "save" and mode in ("describe", "pick"):
        query = data.get("original" if mode == "pick" else "description", "")
        result = _describe(query, digest, data if mode == "pick" else None, form)
        if result["screen"] == "PICK":
            pick = _review(form, trip, legs, mode="pick", memory=saved)
            pick["data"].update(result["data"])
            return pick
        if result["screen"] == "PREFILL":
            memory["preferences"] = intent.prepare(query, flight.datetime.now(INDIA).date())[1]
            if trip == "Multi-city":
                memory["extra"] = legs[1:]
            if trip == "Return":
                memory["back"] = legs[1][2]
            return _edited(dict(result["data"], memory=json.dumps(memory)), digest)
        retry = _review(form, trip, legs, mode="describe", memory=saved, notice=result["data"]["notice"])
        retry["data"]["description"] = query
        return retry
    if op != "save" or mode not in ("journey", "people", "review"):
        raise ValueError("Invalid edit")
    if mode == "review":
        action = data.get("next_step") or "search"
        if action != "search":
            return _change(form, trip, legs, action, memory, digest)
        return {"screen": "CONFIRMATION", "data": {"request": data["request"]}}
    try:
        if mode == "people":
            updated = _form(trip, legs, data)
            memory.pop("description", None)
            return _review(updated, trip, legs, digest, memory=json.dumps(memory))
        count = 1 if trip == "Return" else len(legs)
        if memory.get("target"):
            trip = memory.pop("target")
            if trip not in ("Return", "Multi-city"):
                raise ValueError
            count = 1 if trip == "Return" else int(data["count"])
            if not 1 <= count <= 6:
                raise ValueError
            legs = [[data.get(f"from{i}") or "", data.get(f"to{i}") or "", data.get(f"date{i}") or ""]
                    for i in range(1, count + 1)]
            if trip == "Return":
                legs.append([legs[0][1], legs[0][0], data.get("back") or ""])
        memory.pop("description", None)
        edited = _edited({**data, "memory": json.dumps(memory), "trip": trip, "count": count,
                          **{k: form[k] for k in PAX}, "description": ""}, digest)
        if edited["screen"] == "CHECK":
            return edited
    except (KeyError, ValueError, TypeError):
        pass
    message = ("Check airport codes and dates in travel order." if mode == "journey"
               else _traveller_notice(data))
    retry = _review(form, trip, legs, mode=mode, notice=message, memory=saved)
    for key in retry["data"]:
        if (key in PAX if mode == "people" else re.fullmatch(r"(?:from|to|date)[1-6]|back", key)):
            if isinstance(data.get(key), str) and data[key]:
                retry["data"][key] = data[key][:30]
    return retry


def _describe(query, digest, selection=None, existing=None):
    from lambda_utils.flight_description import parse

    def retry(message):
        return {"screen": "TRIP", "data": {"notice": message}}

    try:
        resolved = _resolve_description(query, digest)
        trip, legs, pax = resolved["trip"], resolved["legs"], resolved["pax"]
        places = list(dict.fromkeys(p for leg in legs for p in leg[:2]))
        if len(places) > 7:
            return retry("Choose trip details for this route.")
        client = boto3.client("lambda", config=Config(connect_timeout=1, read_timeout=5,
                                                       retries={"total_max_attempts": 1}))
        choices = json.loads(selection["choices"]) if selection else {}
        if not isinstance(choices, dict) or len(choices) > len(places):
            raise ValueError
        selected = selection.get("airport") if selection else None
        codes = {}
        _airport_client("dynamodb")
        with ThreadPoolExecutor(max_workers=7) as pool:
            jobs = {p: pool.submit(_lookup, client, digest, p) for p in places}
            for p, job in jobs.items():
                found = job.result()
                exact = [x for x in found if x["id"] == p.upper()]
                rows = exact or found
                if not rows:
                    return retry("Check the city or enter a three-letter airport code.")
                if len(rows) > 1:
                    if p not in choices and selected and selection.get("place") == p:
                        choices[p], selected = selected, None
                    if choices.get(p) not in [row["id"] for row in rows]:
                        choices.pop(p, None)
                        return {"screen": "PICK", "data": dict(description=query, choices=json.dumps(choices),
                                place=p, prompt=f"Choose an airport for {p.title()}", matches=rows)}
                    codes[p] = choices[p]
                else:
                    codes[p] = rows[0]["id"]
                _remember(digest, codes[p], [{"id": codes[p]}])
        legs = [[codes[a], codes[b], day] for a, b, day in legs]
        values = {**{k: (existing or DEFAULTS)[k] for k in PAX}, **pax}
        _form(trip, legs, values)
        fields = _fields(trip, legs, values)
        fields["description"] = query
        fields["initial"] = json.dumps([legs, values], sort_keys=True)
        return {"screen": "PREFILL", "data": fields}
    except (ValueError, KeyError, TypeError):
        return retry("Check cities, dates and travellers. Follow the example or choose details.")
    except Exception:
        return retry("Airport lookup is unavailable. Please try again shortly.")


def _edited(data, digest=None):
    try:
        count = int(data["count"])
        trip = data["trip"]
        if not 1 <= count <= 6 or (trip != "Multi-city" and count != 1):
            raise ValueError
        legs = [[data[f"from{i}"].strip().upper(), data[f"to{i}"].strip().upper(), data[f"date{i}"]]
                for i in range(1, count + 1)]
        if trip == "Return":
            legs.append([legs[0][1], legs[0][0], data["back"]])
        form = _form(trip, legs, data)
        if digest:
            pending = list(dict.fromkeys(code for a, b, _ in legs for code in (a, b)
                                         if not _matches(digest, code, code)))
            if pending and not _verify_codes(pending, digest):
                fields = _fields(trip, legs, {k: data[k] for k in PAX})
                fields["description"] = data.get("description", "")
                fields["initial"] = data.get("initial", "")
                fields["notice"] = "Check each airport code or try again shortly."
                return {"screen": "PREFILL", "data": fields}
        memory = _memory(data)
        current = json.dumps([legs, {k: data[k] for k in PAX}], sort_keys=True)
        memory.pop("description", None)
        if data.get("description") and current == data.get("initial"):
            memory["description"] = data["description"][:200]
        return _review(form, trip, legs, digest, memory=json.dumps(memory))
    except (KeyError, ValueError, TypeError, AttributeError):
        return {"screen": "TRIP", "data": {"notice": "Check airport codes, dates and traveller counts."}}


def _verify_codes(codes, digest):
    try:
        client = boto3.client("lambda", config=Config(connect_timeout=1, read_timeout=3,
                                                       retries={"total_max_attempts": 1}))
        _airport_client("dynamodb")
        with ThreadPoolExecutor(max_workers=7) as pool:
            jobs = {code: pool.submit(_lookup, client, digest, code) for code in codes}
            for code, job in jobs.items():
                if not any(row["id"] == code for row in job.result()):
                    return False
                _remember(digest, code, [{"id": code}])
        return True
    except Exception:
        return False
