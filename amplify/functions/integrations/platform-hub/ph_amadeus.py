"""Amadeus Travel Builder: reference data (airlines, airports, cities) and a bounded flight search. READ only, no booking.
Conventions copied from amplify/functions/core/travel-flights/handler.py:
  the secret named by AMADEUS_SECRET (wecare/amadeus-travel-builder) is a BARE key string (not JSON), sent as the `X-API-Key`
  header to the gateway URL in AMADEUS_GATEWAY_URL (the same two settings the travel-flights Lambda reads). Neither has a default
  here, so the hub holds no provider host or secret id; unset means "not configured" and no request
  /v1/reference-data/airlines?airlineCodes=..         /v1/reference-data/locations?subType=&keyword=&view=LIGHT&page[limit]=8
  /v1/reference-data/locations/airports?latitude=&longitude=&radius=100&sort=distance&page[limit]=5
  /api/v3/search/?origins=&destinations=&dates=&...&tfl_id=<uuid>      (billed upstream; the production Lambda has daily caps)
The flight search is bounded harder than the website: at most 3 legs, 9 seats, 10 offers returned, dates within 330 days, and
an in-process budget (default 20 searches per container per hour) because the hub has no DynamoDB counter. Redirects are never followed.
If the local Python fails TLS verification for api.amadeus.com, set SSL_CERT_FILE to certifi's bundle (operator machines only).
"""
import datetime as dt
import re
import time
import urllib.parse
import uuid
from typing import Any, Callable, Dict, Optional
import ph_comms as comms
import ph_core as core
from ph_core import HubError, ToolSpec, object_schema
_AIRLINE = re.compile(r"^[A-Z0-9]{2,3}$")
_LEG = re.compile(r"^[A-Za-z]{3}\+?$")
_DATE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
_CCY = re.compile(r"^[A-Z]{3}$")
_COUNTRY = re.compile(r"^[A-Za-z]{2}$")
_KEYWORD = re.compile(r"^[A-Za-z0-9 .'-]{1,30}$")
CLASSES = ("FIRST", "BUSINESS", "ECONOMY", "PREMIUM_ECONOMY")
MAX_LEGS, MAX_OFFERS, MAX_AIRLINES, MAX_DAYS_AHEAD = 3, 10, 20, 330
NEAREST_RADIUS_KM = 100  # never 0: radius=0 returns no airports
def _int(args, name, default, low, high):
    v = args.get(name, default)
    if not isinstance(v, int) or isinstance(v, bool) or not low <= v <= high:
        raise HubError("%s must be an integer %d..%d" % (name, low, high))
    return v
def _legs(args, name, pattern):
    v = args.get(name)
    if not isinstance(v, list) or not 1 <= len(v) <= MAX_LEGS or any(not isinstance(x, str) or not pattern.match(x) for x in v):
        raise HubError("%s must be a list of 1..%d valid items" % (name, MAX_LEGS))
    return v
class AmadeusAdapter:
    def __init__(self, key_fn: Callable[[], str], http: Optional[core.Http] = None, gateway: str = "",
                 clock: Callable[[], float] = time.time, today: Callable[[], dt.date] = dt.date.today, searches_per_hour: int = 20):
        self._key, self.http, self._clock, self._today = key_fn, http or core.Http(), clock, today
        self._gateway = (gateway or "").strip().rstrip("/")
        self._budget, self._stamps = searches_per_hour, []
    def _get(self, path_and_query: str) -> Any:
        if not self._gateway.startswith("https://") or any(c in self._gateway for c in "\r\n ?#"):
            raise HubError("Amadeus is not configured: AMADEUS_GATEWAY_URL is unset or not an https URL.")
        key = (self._key() or "").strip()
        if not key or any(c in key for c in "\r\n"):
            raise HubError("Amadeus is not configured (the Amadeus key secret is empty or AMADEUS_SECRET is unset).")
        status, body = self.http.request("GET", self._gateway + path_and_query, headers={"X-API-Key": key, "Accept": "application/json"})
        if status in (401, 403):
            raise HubError("Amadeus rejected the API key (HTTP %s)." % status)
        if status == 429:
            raise HubError("Amadeus is busy (HTTP 429); retry later.")
        if status != 200 or not isinstance(body, dict):
            raise HubError("Amadeus request failed (HTTP %s)." % status)
        return body
    # ---- reference data ------------------------------------------------------
    def airlines(self, args):
        comms.reject_unknown(args, {"codes"})
        codes = args.get("codes")
        if not isinstance(codes, list) or not 1 <= len(codes) <= MAX_AIRLINES or any(not isinstance(c, str) or not _AIRLINE.match(c) for c in codes):
            raise HubError("codes must be a list of 1..%d IATA/ICAO airline codes (upper case)" % MAX_AIRLINES)
        d = self._get("/v1/reference-data/airlines?airlineCodes=" + ",".join(codes))
        return {"airlines": [{k: a.get(k) for k in ("iataCode", "icaoCode", "businessName", "commonName") if k in a}
                             for a in d.get("data", []) if isinstance(a, dict)]}
    def locations(self, args):
        comms.reject_unknown(args, {"keyword", "sub_type", "country_code"})
        kw = args.get("keyword")
        if not isinstance(kw, str) or not _KEYWORD.match(kw.strip()):
            raise HubError("keyword must be 1..30 letters, digits, spaces, '.', ''' or '-'")
        sub = args.get("sub_type", "AIRPORT,CITY")
        if sub not in ("AIRPORT", "CITY", "AIRPORT,CITY", "CITY,AIRPORT"):
            raise HubError("sub_type must be AIRPORT, CITY or AIRPORT,CITY")
        q = "subType=%s&keyword=%s&view=LIGHT&page%%5Blimit%%5D=8" % (sub, urllib.parse.quote(kw.strip(), safe=""))
        if "country_code" in args:
            if not isinstance(args["country_code"], str) or not _COUNTRY.match(args["country_code"]):
                raise HubError("country_code must be 2 letters")
            q += "&countryCode=" + args["country_code"].upper()
        d = self._get("/v1/reference-data/locations?" + q)
        out = []
        for it in d.get("data", []):
            if not isinstance(it, dict):
                continue
            a = it.get("address") or {}
            out.append({"subType": it.get("subType"), "iataCode": it.get("iataCode"), "name": it.get("name"),
                        "detailedName": it.get("detailedName"), "cityName": a.get("cityName"), "countryName": a.get("countryName")})
        return {"locations": out}
    def nearest_airports(self, args):
        comms.reject_unknown(args, {"lat", "lon"})
        vals = []
        for name, lim in (("lat", 90), ("lon", 180)):
            v = args.get(name)
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not -lim <= v <= lim:
                raise HubError("%s must be a number within +/-%d" % (name, lim))
            vals.append(float(v))
        d = self._get("/v1/reference-data/locations/airports?latitude=%.6f&longitude=%.6f&radius=%d&sort=distance&page%%5Blimit%%5D=5"
                      % (vals[0], vals[1], NEAREST_RADIUS_KM))
        out = []
        for it in d.get("data", []) or []:
            if isinstance(it, dict):
                a, dist = it.get("address") or {}, it.get("distance") or {}
                out.append({"iataCode": it.get("iataCode"), "name": it.get("name"), "cityName": a.get("cityName"),
                            "countryName": a.get("countryName"), "distanceKm": dist.get("value") if dist.get("unit", "KM") == "KM" else None})
        return {"airports": out}
    # ---- flight search -------------------------------------------------------
    def flight_query(self, args) -> str:
        comms.reject_unknown(args, {"origins", "destinations", "dates", "adults", "children", "infants", "travel_class",
                                    "currency", "nonstop", "max_offers"})
        origins, dests, dates = _legs(args, "origins", _LEG), _legs(args, "destinations", _LEG), _legs(args, "dates", _DATE)
        if not len(origins) == len(dests) == len(dates):
            raise HubError("origins, destinations and dates must have the same length")
        today = self._today()
        prev = today
        for d in dates:
            try:
                day = dt.date.fromisoformat(d)
            except ValueError:
                raise HubError("dates must be YYYY-MM-DD")
            if day < prev:
                raise HubError("dates must be today or later and in order")
            if (day - today).days > MAX_DAYS_AHEAD:
                raise HubError("dates must be within %d days" % MAX_DAYS_AHEAD)
            prev = day
        for o, d in zip(origins, dests):
            if o.rstrip("+").upper() == d.rstrip("+").upper():
                raise HubError("origin and destination must differ")
        adults, children, infants = _int(args, "adults", 1, 1, 9), _int(args, "children", 0, 0, 8), _int(args, "infants", 0, 0, 9)
        if adults + children > 9:
            raise HubError("at most 9 travellers with seats")
        if infants > adults:
            raise HubError("each infant needs an adult")
        cls = args.get("travel_class", "ECONOMY")
        if cls not in CLASSES:
            raise HubError("travel_class must be one of " + ", ".join(CLASSES))
        ccy = args.get("currency", "INR")
        if not isinstance(ccy, str) or not _CCY.match(ccy):
            raise HubError("currency must be a 3-letter upper-case code")
        nonstop = args.get("nonstop", False)
        if not isinstance(nonstop, bool):
            raise HubError("nonstop must be a boolean")
        enc = lambda xs: urllib.parse.quote(",".join(xs), safe=",")  # noqa: E731 - '+' must reach the gateway as %2B
        parts = ["origins=" + enc([o.upper() for o in origins]), "destinations=" + enc([d.upper() for d in dests]),
                 "dates=" + ",".join(dates), "locale=en-IN", "flow=NETWORK", "adults=%d" % adults, "children=%d" % children,
                 "infants=%d" % infants, "infants_with_seat=0", "travel_class=" + cls, "currency=" + ccy,
                 "number_of_results=%d" % _int(args, "max_offers", 5, 1, MAX_OFFERS)]
        if nonstop:
            parts.append("nonstop=true")
        return "&".join(parts)
    def flight_search(self, args):
        query = self.flight_query(args)
        now = self._clock()
        self._stamps = [t for t in self._stamps if t > now - 3600]
        if len(self._stamps) >= self._budget:
            raise HubError("flight search budget reached (%d per hour per container)" % self._budget)
        self._stamps.append(now)
        d = self._get("/api/v3/search/?%s&tfl_id=%s" % (query, uuid.uuid4()))
        results = d.get("results") if isinstance(d.get("results"), list) else []
        cap = _int(args, "max_offers", 5, 1, MAX_OFFERS)
        return {"results": results[:cap], "shown": min(len(results), cap), "total": len(results),
                "errors": d.get("errors") if isinstance(d.get("errors"), (dict, list)) else None}
    def tools(self):
        S, R = "amadeus", core.READ
        legs = lambda pat, desc: {"type": "array", "items": {"type": "string", "pattern": pat}, "minItems": 1, "maxItems": MAX_LEGS, "description": desc}  # noqa: E731
        return [
            ToolSpec("amadeus_airlines", S, "Resolve IATA/ICAO airline codes to names (Amadeus reference data).", R,
                     object_schema({"codes": {"type": "array", "items": {"type": "string", "pattern": "^[A-Z0-9]{2,3}$"}, "minItems": 1, "maxItems": MAX_AIRLINES}}, ("codes",)), self.airlines),
            ToolSpec("amadeus_locations", S, "Search airports and cities by keyword (Amadeus reference data, 8 results).", R,
                     object_schema({"keyword": {"type": "string", "maxLength": 30}, "sub_type": {"type": "string", "enum": ["AIRPORT", "CITY", "AIRPORT,CITY"]},
                                    "country_code": {"type": "string", "minLength": 2, "maxLength": 2}}, ("keyword",)), self.locations),
            ToolSpec("amadeus_nearest_airports", S, "Airports within 100 km of a coordinate (Amadeus reference data).", R,
                     object_schema({"lat": {"type": "number", "minimum": -90, "maximum": 90}, "lon": {"type": "number", "minimum": -180, "maximum": 180}}, ("lat", "lon")), self.nearest_airports),
            ToolSpec("amadeus_flight_search", S, "Search priced flight offers (up to 3 legs, 10 offers, 330 days ahead; read only, no booking; billed upstream, budgeted per hour).", R,
                     object_schema({"origins": legs("^[A-Za-z]{3}\\+?$", "IATA codes"), "destinations": legs("^[A-Za-z]{3}\\+?$", "IATA codes"),
                                    "dates": legs("^[0-9]{4}-[0-9]{2}-[0-9]{2}$", "YYYY-MM-DD, in order"),
                                    "adults": {"type": "integer", "minimum": 1, "maximum": 9}, "children": {"type": "integer", "minimum": 0, "maximum": 8},
                                    "infants": {"type": "integer", "minimum": 0, "maximum": 9}, "travel_class": {"type": "string", "enum": list(CLASSES)},
                                    "currency": {"type": "string", "pattern": "^[A-Z]{3}$"}, "nonstop": {"type": "boolean"},
                                    "max_offers": {"type": "integer", "minimum": 1, "maximum": MAX_OFFERS}}, ("origins", "destinations", "dates")), self.flight_search),
        ]
