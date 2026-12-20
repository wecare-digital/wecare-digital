"""F009a data exchange. Only the inbound completion can trigger a fare request."""
import hashlib
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor

import boto3
from botocore.config import Config

from lambda_utils import flight_search_response as flight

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


def _places(client, digest, query):
    event = {"f009SenderDigest": digest, "queryStringParameters": {"keyword": query, "subType": "AIRPORT"}}
    result = client.invoke(FunctionName="wecare-travel-flights:live", InvocationType="RequestResponse",
                           Payload=json.dumps(event).encode())
    response = json.load(result["Payload"])
    if response.get("statusCode") != 200:
        raise ValueError("Airport lookup unavailable")
    matches = {}
    for place in json.loads(response["body"])["places"][:8]:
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
    client = boto3.client("lambda", config=Config(connect_timeout=1, read_timeout=5,
                                                   retries={"total_max_attempts": 1}))
    with ThreadPoolExecutor(max_workers=2) as pool:
        jobs = [pool.submit(_places, client, digest, q) for q in (origin, destination)]
        return [job.result() for job in jobs]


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


def _leg(screen, trip, legs, data, digest):
    i = LEGS.index(screen)
    if len(legs) != i or (i and trip != "Multi-city"):
        raise ValueError("Invalid step")
    if legs:
        _form("One-way" if i == 1 else "Multi-city", legs, DEFAULTS)
    state = _route_data(trip, legs)
    here = {"screen": screen, "data": state}
    queries = [str(data.get(k) or "").strip() for k in ("q_from", "q_to")]
    if not all(2 <= len(q) <= 30 for q in queries):
        state["notice"] = "Enter at least two letters for each airport."
        return here
    selected = [data.get("src"), data.get("dst")]
    lookup = data.get("op") == "find" or not all(selected)
    if not lookup and not all(isinstance(x, str) and re.fullmatch("[A-Z]{3}", x) for x in selected):
        state["notice"] = "Choose both airports from the list."
        return here
    if lookup or not all(_matches(digest, q, code) for q, code in zip(queries, selected)):
        try:
            origins, destinations = airports(digest, *queries)
        except Exception:
            state["notice"] = "Airport search is unavailable. Try again shortly."
            return here
        state.update(origin=queries[0], origins=origins, destinations=destinations,
                     ready=bool(origins and destinations))
        for q, rows in zip(queries, (origins, destinations)):
            _remember(digest, q, rows)
        if not state["ready"]:
            state["notice"] = "No airports found. Try another city or airport code."
            return here
        if lookup:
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
        state["notice"] = "Choose different airports and valid dates in travel order."
        return here
    if trip == "Multi-city" and i < 5 and (not i or data.get("op") == "add"):
        return {"screen": LEGS[i + 1], "data": _route_data(trip, updated)}
    return {"screen": "TRAVELLERS", "data": dict(trip=trip, history=json.dumps(updated), notice="")}


DEFAULTS = dict(adults="1", children="0", infants="0", infant_seats="0", cabin="Economy")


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
        if screen == "PREFILL":
            return _edited(data, digest)
        if screen == "TRIP":
            return _describe(data.get("query"), digest)
        if screen == "CHECK":
            return _check(data, digest)
        if screen == "REVIEW":
            unpack(data["request"])
            return {"screen": "CONFIRMATION", "data": dict(request=data["request"])}
        trip = data["trip"]
        legs = json.loads(data["history"])
        if trip not in flight.TRIPS or not isinstance(legs, list):
            return start
        if screen in LEGS:
            return _leg(screen, trip, legs, data, digest)
        if screen == "TRAVELLERS":
            try:
                form = _form(trip, legs, data)
            except ValueError:
                return {"screen": screen, "data": dict(trip=trip, history=data["history"],
                        notice="Choose up to 9 seats and at most one infant per adult.")}
            return _review(form, trip, legs, digest)
    except (KeyError, ValueError, TypeError):
        return start
    return start


def _review(form, trip, legs, digest=None, mode="review", notice=""):
    labels = (("adult", "adults"), ("child", "children"),
              ("infant on lap", "infants on lap"), ("infant with seat", "infants with seats"))
    people = ", ".join(f"{form[k]} {pair[int(form[k]) != 1]}"
                       for k, pair in zip(PAX, labels) if int(form[k]))
    request = json.dumps(dict(trip=trip, legs=legs, **{k: form[k] for k in PAX}))
    fields = _fields(trip, legs, {k: form[k] for k in PAX})
    clean = flight.clean(form)
    heading = {"review": "Check your travel details", "journey": "Edit journey",
               "people": "Edit travellers & cabin"}[mode]
    for i in range(2, 7):
        fields[f"show{i}"] = mode == "journey" and fields[f"show{i}"]
    fields.update(summary=mode == "review", warning=bool(notice), editing=mode == "journey",
                  returning=mode == "journey" and trip == "Return", passengers=mode == "people")
    fields.update(request=request, people=people, mode=mode, heading=heading, notice=notice,
                  journey=_summary(clean["legs"], digest if mode == "review" else None),
                  button="Search flights" if mode == "review" else "Save changes")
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
            with ThreadPoolExecutor(max_workers=7) as pool:
                for code in missing[:7]:
                    pool.submit(_places, client, digest, code)
        except Exception:
            pass
    rows = []
    for a, b, day in legs:
        date = flight.date.fromisoformat(day)
        names = f"{_AIRPORT_NAMES.get(a, a)} → {_AIRPORT_NAMES.get(b, b)}"
        codes = f"{a} → {b}"
        rows.append("\n".join(dict.fromkeys([names, codes, f"{date:%A}, {date.day} {date:%B %Y}"])))
    return "\n\n".join(rows)


def _check(data, digest):
    # The validated snapshot is authoritative for every field outside the edited section.
    form = unpack(data["request"])
    clean = flight.clean(form)
    trip, legs = clean["trip"], clean["legs"]
    op = data.get("op", "save")
    if op in ("journey", "people"):
        return _review(form, trip, legs, mode=op)
    mode = data.get("mode")
    if op != "save" or mode not in ("journey", "people", "review"):
        raise ValueError("Invalid edit")
    if mode == "review":
        return {"screen": "CONFIRMATION", "data": {"request": data["request"]}}
    try:
        if mode == "people":
            updated = _form(trip, legs, data)
            return _review(updated, trip, legs, digest)
        count = 1 if trip == "Return" else len(legs)
        edited = _edited({**data, "trip": trip, "count": count, **{k: form[k] for k in PAX}}, digest)
        if edited["screen"] == "CHECK":
            return edited
    except (KeyError, ValueError, TypeError):
        pass
    message = ("Check airport codes and dates in travel order." if mode == "journey"
               else "Choose up to 9 seats and at most one infant per adult.")
    retry = _review(form, trip, legs, mode=mode, notice=message)
    for key in retry["data"]:
        if (key in PAX if mode == "people" else re.fullmatch(r"(?:from|to|date)[1-6]|back", key)):
            if isinstance(data.get(key), str) and data[key]:
                retry["data"][key] = data[key][:30]
    return retry


def _describe(query, digest):
    from lambda_utils.flight_description import parse

    def retry(message):
        return {"screen": "TRIP", "data": {"notice": message}}

    try:
        trip, legs, pax = parse(query, flight.datetime.now(flight.timezone.utc).date())
        places = list(dict.fromkeys(p for leg in legs for p in leg[:2]))
        if len(places) > 7:
            return retry("Choose trip details for this route.")
        client = boto3.client("lambda", config=Config(connect_timeout=1, read_timeout=5,
                                                       retries={"total_max_attempts": 1}))
        codes = {}
        with ThreadPoolExecutor(max_workers=7) as pool:
            jobs = {p: pool.submit(_places, client, digest, p) for p in places}
            for p, job in jobs.items():
                found = job.result()
                exact = [x for x in found if x["id"] == p.upper()]
                if len(exact or found) != 1:
                    return retry("Use a three-letter airport code for each city or choose airports.")
                codes[p] = (exact or found)[0]["id"]
                _remember(digest, codes[p], [{"id": codes[p]}])
        legs = [[codes[a], codes[b], day] for a, b, day in legs]
        values = {**DEFAULTS, **pax}
        _form(trip, legs, values)
        fields = _fields(trip, legs, values)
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
                fields["notice"] = "Check each airport code or try again shortly."
                return {"screen": "PREFILL", "data": fields}
        return _review(form, trip, legs, digest)
    except (KeyError, ValueError, TypeError, AttributeError):
        return {"screen": "TRIP", "data": {"notice": "Check airport codes, dates and traveller counts."}}


def _verify_codes(codes, digest):
    try:
        client = boto3.client("lambda", config=Config(connect_timeout=1, read_timeout=3,
                                                       retries={"total_max_attempts": 1}))
        with ThreadPoolExecutor(max_workers=7) as pool:
            jobs = {code: pool.submit(_places, client, digest, code) for code in codes}
            for code, job in jobs.items():
                if not any(row["id"] == code for row in job.result()):
                    return False
                _remember(digest, code, [{"id": code}])
        return True
    except Exception:
        return False
