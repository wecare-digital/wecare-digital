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
            matches[code] = {"id": code, "title": f"{code} · {name}"[:30]}
    return list(matches.values())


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
    if data.get("op") == "find" or not data.get("src") or not data.get("dst"):
        try:
            origins, destinations = airports(digest, *queries)
        except Exception:
            state["notice"] = "Airport search is unavailable. Try again shortly."
            return here
        state.update(origin=queries[0], origins=origins, destinations=destinations,
                     ready=bool(origins and destinations))
        if not state["ready"]:
            state["notice"] = "No airports found. Try another city or airport code."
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
            return _edited(data)
        if screen == "TRIP":
            return _describe(data.get("query"), digest)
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
            return _review(form, trip, legs)
    except (KeyError, ValueError, TypeError):
        return start
    return start


def _review(form, trip, legs):
    labels = (("adult", "adults"), ("child", "children"),
              ("infant on lap", "infants on lap"), ("infant with seat", "infants with seats"))
    people = ", ".join(f"{form[k]} {pair[int(form[k]) != 1]}"
                       for k, pair in zip(PAX, labels) if int(form[k]))
    request = json.dumps(dict(trip=trip, legs=legs, **{k: form[k] for k in PAX}))
    return {"screen": "REVIEW", "data": dict(request=request, cabin=form["cabin"],
            journey=flight.clean(form)["itinerary"], people=people)}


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
        legs = [[codes[a], codes[b], day] for a, b, day in legs]
        values = {**DEFAULTS, **pax}
        _form(trip, legs, values)
        count = 1 if trip == "Return" else len(legs)
        fields = dict(trip=trip, count=str(count), notice="", **values)
        fields["back"] = legs[-1][2] if trip == "Return" else ""
        for i in range(1, 7):
            if i > 1:
                fields[f"show{i}"] = i <= count
            origin, dest, day = legs[i-1] if i <= count else ("", "", "")
            fields.update({f"from{i}": origin, f"to{i}": dest, f"date{i}": day})
        return {"screen": "PREFILL", "data": fields}
    except (ValueError, KeyError, TypeError):
        return retry("Check cities, dates and travellers. Follow the example or choose details.")
    except Exception:
        return retry("Airport lookup is unavailable. Please try again shortly.")


def _edited(data):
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
        return _review(form, trip, legs)
    except (KeyError, ValueError, TypeError, AttributeError):
        return {"screen": "TRIP", "data": {"notice": "Check airport codes, dates and traveller counts."}}
