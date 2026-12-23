"""WECARE.DIGITAL public flight search proxy for the Amadeus Travel Builder APIs.

Routes (API Gateway HTTP API, https://wecare.digital/api):
  GET /travel/places?keyword=Paris             airport + city typeahead
  GET /travel/flights?origins=..&dates=..      priced offers, one-way / return / multi-city
  OPTIONS /travel/{proxy+}

The Amadeus API key lives in Secrets Manager (wecare/amadeus-travel-builder, a plain
string) and is read at runtime. It never reaches the browser, a log line or an env var.
Both data routes require an allowlisted Origin: that does not authenticate anyone, but it
stops casual hotlinking of a metered API. The per-route API Gateway throttle is a global backstop; per-IP limits live here (TRAVEL_IP_PER_MINUTE) and in
the WAF rule from scripts/provision_travel_waf.py.

Only handler.py is packaged, so HTTP goes through urllib from the standard library.
"""
import hashlib
import json
import logging
from collections import OrderedDict
import os
import re
import time
import math
import datetime as dt
import ipaddress
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
SECRET_NAME = os.environ.get("AMADEUS_SECRET", "wecare/amadeus-travel-builder")
GATEWAY = os.environ.get("AMADEUS_GATEWAY_URL", "https://api.amadeus.com").rstrip("/")
TIMEOUT_SECONDS = float(os.environ.get("AMADEUS_TIMEOUT", "25"))
MAX_RESULTS_PER_MERCHANT = int(os.environ.get("AMADEUS_MAX_RESULTS_PER_MERCHANT", "20"))
# Most offers returned to the browser, cheapest first. Keeps the reply far below the 6 MB
# Lambda response limit even for a multi-city search across many airlines.
MAX_OFFERS = max(1, int(os.environ.get("TRAVEL_MAX_OFFERS", "150") or "150"))
ALLOWED_ORIGINS = {
    o.strip() for o in os.environ.get("TRAVEL_ALLOWED_ORIGINS", "https://wecare.digital").split(",") if o.strip()
}

secrets_client = boto3.client("secretsmanager", region_name=REGION)
_key_cache: Dict[str, Any] = {"key": ""}

IATA_LEG = re.compile(r"^[A-Za-z]{3}\+?$")
DATE = re.compile(r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
CURRENCY = re.compile(r"^[A-Za-z]{3}$")
LOCALE = re.compile(r"^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8}){0,3}$")
MERCHANT = re.compile(r"^[A-Z0-9]{2,3}$")
TFL_ID = re.compile(r"^[A-Za-z0-9-]{8,64}$")
LANDING_PAGES = {"passenger_details", "search_results", "home_page"}
CLICK_MAX_BODY_BYTES = 1024
CLASSES = {"FIRST", "BUSINESS", "ECONOMY", "PREMIUM_ECONOMY"}
KEYWORD_ALLOWED = re.compile(r"[^A-Za-z0-9 '\"()/:.\-]")


class BadRequest(ValueError):
    pass


def _origin_allowed(event: Dict[str, Any]) -> bool:
    headers = event.get("headers") or {}
    origin = headers.get("origin") or headers.get("Origin") or ""
    if origin:
        return origin in ALLOWED_ORIGINS
    # Browsers omit Origin on same-origin GETs (the page and /api share wecare.digital) but
    # always set Sec-Fetch-Site, which page scripts cannot override.
    return (headers.get("sec-fetch-site") or "").lower() == "same-origin"


def _cors_origin(event: Dict[str, Any]) -> str:
    headers = event.get("headers") or {}
    candidate = headers.get("origin") or headers.get("Origin") or ""
    return candidate if candidate in ALLOWED_ORIGINS else "https://wecare.digital"


def _response(event: Dict[str, Any], status: int, body: Any, cache: str = "no-store") -> Dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": _cors_origin(event),
            "Access-Control-Allow-Headers": "Content-Type, X-Wecare-Client, Authorization",
            "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
            "Vary": "Origin",
            "Cache-Control": cache,
        },
        "body": json.dumps(body, ensure_ascii=False),
    }


def _api_key() -> str:
    if not _key_cache["key"]:
        _key_cache["key"] = secrets_client.get_secret_value(SecretId=SECRET_NAME)["SecretString"].strip()
    return _key_cache["key"]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect: the X-API-Key header must only go to GATEWAY."""
    def redirect_request(self, *args, **kwargs):  # noqa: D401
        return None
_opener = urllib.request.build_opener(_NoRedirect)
def _emf(metric: str, value: float = 1, unit: str = "Count") -> None:
    """One CloudWatch embedded-metric line on stdout (namespace WECARE/Travel, no dimensions)."""
    print(json.dumps({
        "_aws": {"Timestamp": int(time.time() * 1000), "CloudWatchMetrics": [{
            "Namespace": "WECARE/Travel", "Dimensions": [[]], "Metrics": [{"Name": metric, "Unit": unit}]}]},
        metric: value,
    }), flush=True)
_route: Dict[str, str] = {"name": ""}  # the travel route being served, for upstream log lines
def _log_upstream(path_and_query: str, status: int, started: float, body: Any) -> None:
    """One structured line per upstream call. Path name only: no query values, key or IP."""
    line: Dict[str, Any] = {
        "event": "travel_upstream", "route": _route["name"], "upstream": path_and_query.split("?", 1)[0],
        "status": status, "latency_ms": int((time.monotonic() - started) * 1000),
    }
    request_id = body.get("request_id") if isinstance(body, dict) else None
    if isinstance(request_id, str) and re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", request_id):
        line["request_id"] = request_id
    logger.info(json.dumps(line))
    _emf("UpstreamCalls")
    if 400 <= status < 500:
        _emf("Upstream4xx")
    elif status >= 500:
        _emf("Upstream5xx")
def _get(path_and_query: str, timeout: Optional[float] = None) -> Tuple[int, Any]:
    started = time.monotonic()
    status, body = _get_raw(path_and_query, timeout)
    _log_upstream(path_and_query, status, started, body)
    return status, body
def _get_raw(path_and_query: str, timeout: Optional[float] = None) -> Tuple[int, Any]:
    if not GATEWAY.startswith("https://"):
        raise RuntimeError("AMADEUS_GATEWAY_URL must be https")
    request = urllib.request.Request(
        GATEWAY + path_and_query, headers={"X-API-Key": _api_key(), "Accept": "application/json"}
    )
    try:
        with _opener.open(request, timeout=timeout or TIMEOUT_SECONDS) as reply:
            return reply.status, json.loads(reply.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        if exc.code in (401, 403):
            _key_cache["key"] = ""  # re-read the secret after a rotation
        try:
            return exc.code, json.loads(exc.read().decode("utf-8"))
        except Exception:
            return exc.code, {}
    except (urllib.error.URLError, TimeoutError, OSError):
        return 502, {}


def _query(event: Dict[str, Any]) -> Dict[str, str]:
    return {k: (v or "").strip() for k, v in (event.get("queryStringParameters") or {}).items()}


def _ascii(text: str) -> str:
    import unicodedata
    folded = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    return re.sub(r"\s+", " ", KEYWORD_ALLOWED.sub(" ", folded)).strip()


def _int(params: Dict[str, str], name: str, default: int, low: int, high: int) -> int:
    raw = params.get(name)
    if raw in (None, ""):
        return default
    if not re.fullmatch(r"[0-9]{1,3}", raw) or not low <= int(raw) <= high:
        raise BadRequest(f"{name} must be between {low} and {high}")
    return int(raw)


# ---- short in-memory caches (per container, never persisted) ---------------------------
# Owner rule: prices are not written to DynamoDB or anywhere persistent. These dicts live only
# in one warm Lambda container and vanish with it.
class _TTLCache:
    """Small LRU with a fixed TTL. Not thread-safe; a Lambda container runs one request at a time."""
    def __init__(self, ttl_seconds: float, max_entries: int) -> None:
        self.ttl = ttl_seconds
        self.max_entries = max_entries
        self._items: "OrderedDict[str, Tuple[float, Any]]" = OrderedDict()
    def get(self, key: str) -> Any:
        item = self._items.get(key)
        if item is None:
            return None
        stored_at, value = item
        if time.time() - stored_at >= self.ttl:
            del self._items[key]
            return None
        self._items.move_to_end(key)
        return value
    def put(self, key: str, value: Any) -> None:
        self._items[key] = (time.time(), value)
        self._items.move_to_end(key)
        while len(self._items) > self.max_entries:
            self._items.popitem(last=False)
    def __len__(self) -> int:
        return len(self._items)
FLIGHTS_CACHE = _TTLCache(60, 200)
PLACES_CACHE = _TTLCache(24 * 60 * 60, 2000)
def _cache_key(query: str) -> str:
    """The upstream query, parameters sorted, without tfl_id (a per-search id, not a filter)."""
    parts = [p for p in query.split("&") if p and not p.startswith("tfl_id=")]
    return "&".join(sorted(parts))
# ---- /travel/places -------------------------------------------------------------------

def _places(event: Dict[str, Any]) -> Dict[str, Any]:
    params = _query(event)
    # Keep only the text before the first comma, as the picker may hand over "Paris, France".
    keyword = _ascii(params.get("keyword", "").split(",")[0])[:30].strip()
    if not keyword:
        return _response(event, 200, {"places": []})
    sub_type = params.get("subType", "AIRPORT,CITY")
    if sub_type not in ("AIRPORT", "CITY", "AIRPORT,CITY", "CITY,AIRPORT"):
        raise BadRequest("subType must be AIRPORT, CITY or both")
    query = f"subType={sub_type}&keyword={urllib.parse.quote(keyword, safe='')}&view=LIGHT&page%5Blimit%5D=8"
    country = params.get("countryCode", "")
    if country:
        if not re.fullmatch(r"[A-Za-z]{2}", country):
            raise BadRequest("countryCode must be 2 letters")
        query += f"&countryCode={country}"
    key = _cache_key(query)
    cached = PLACES_CACHE.get(key)
    if cached is not None:
        _emf("CacheHits")
        return _response(event, 200, {"places": cached}, cache="public, max-age=300")
    status, body = _get("/v1/reference-data/locations?" + query)
    if status != 200:
        logger.warning("places upstream status=%s", status)
        return _response(event, 502, {"error": "places_unavailable"})
    places = []
    for item in body.get("data", []):
        address = item.get("address") or {}
        places.append({
            "id": item.get("id"),
            "subType": item.get("subType"),
            "iataCode": item.get("iataCode"),
            "name": item.get("name"),
            "detailedName": item.get("detailedName"),
            "cityName": address.get("cityName"),
            "countryName": address.get("countryName"),
        })
    PLACES_CACHE.put(key, places)
    return _response(event, 200, {"places": places}, cache="public, max-age=300")


# ---- /travel/flights ------------------------------------------------------------------

def _csv(params: Dict[str, str], name: str, pattern: "re.Pattern[str]") -> List[str]:
    items = [part.strip() for part in params.get(name, "").split(",") if part.strip()]
    if not 1 <= len(items) <= 6:
        raise BadRequest(f"{name} needs 1 to 6 items")
    if any(not pattern.match(item) for item in items):
        raise BadRequest(f"{name} has an invalid item")
    return items


def _flight_query(params: Dict[str, str]) -> str:
    origins = _csv(params, "origins", IATA_LEG)
    destinations = _csv(params, "destinations", IATA_LEG)
    dates = _csv(params, "dates", DATE)
    if not len(origins) == len(destinations) == len(dates):
        raise BadRequest("origins, destinations and dates must have the same length")
    today = dt.date.today() - dt.timedelta(days=1)  # tolerate timezones west of UTC
    previous = today
    for value in dates:
        try:
            day = dt.date.fromisoformat(value)
        except ValueError:
            raise BadRequest("dates must be YYYY-MM-DD")
        if day < previous:
            raise BadRequest("dates must be today or later and in order")
        previous = day
    for origin, destination in zip(origins, destinations):
        if origin.rstrip("+").upper() == destination.rstrip("+").upper():
            raise BadRequest("origin and destination must differ")

    adults = _int(params, "adults", 1, 0, 9)
    children = _int(params, "children", 0, 0, 9)
    infants = _int(params, "infants", 0, 0, 9)
    infants_seat = _int(params, "infants_with_seat", 0, 0, 9)
    if adults + children < 1:
        raise BadRequest("at least one adult or child is required")
    if adults + children + infants_seat > 9:
        raise BadRequest("at most 9 travellers with seats")
    if infants + infants_seat > adults:
        raise BadRequest("each infant needs an adult")

    travel_class = params.get("travel_class", "ECONOMY").upper()
    if travel_class not in CLASSES:
        raise BadRequest("invalid travel_class")
    currency = params.get("currency", "AUTO").upper()
    if not (CURRENCY.match(currency) or currency == "AUTO"):
        raise BadRequest("invalid currency")
    locale = params.get("locale", "en-IN")
    if not LOCALE.match(locale):
        raise BadRequest("invalid locale")

    # The "+" must reach the gateway as %2B; quote() with safe="" does that.
    enc = lambda items: urllib.parse.quote(",".join(items), safe=",")
    parts = [
        f"origins={enc([o.upper() for o in origins])}",
        f"destinations={enc([d.upper() for d in destinations])}",
        f"dates={','.join(dates)}",
        f"locale={urllib.parse.quote(locale, safe='-_')}",
        "flow=NETWORK",
        f"adults={adults}", f"children={children}", f"infants={infants}",
        f"infants_with_seat={infants_seat}",
        f"travel_class={travel_class}",
        f"currency={currency}",
        f"number_of_results={_int(params, 'number_of_results', MAX_RESULTS_PER_MERCHANT, 1, MAX_RESULTS_PER_MERCHANT)}",
    ]
    if params.get("nonstop", "").lower() == "true":
        parts.append("nonstop=true")
    ages = params.get("pax_ages", "")
    if ages:
        values = ages.split(",")
        if len(values) > adults + children or any(not re.fullmatch(r"[0-9]{1,3}", a) or int(a) < 2 for a in values):
            raise BadRequest("invalid pax_ages")
        parts.append("pax_ages=" + ",".join(str(int(a)) for a in values))
    for name in ("include_merchants", "exclude_merchants"):
        if params.get(name):
            codes = [c for c in params[name].split(",") if c]
            if len(codes) > 40 or any(not MERCHANT.match(c) for c in codes):
                raise BadRequest(f"invalid {name}")
            parts.append(f"{name}={','.join(codes)}")
    if params.get("platform") in ("mobile", "web"):
        parts.append(f"platform={params['platform']}")
    landing = os.environ.get("TRAVEL_LANDING_PAGE", "search_results").strip()
    parts.append(f"preferred_landing_page={landing if landing in LANDING_PAGES else 'search_results'}")
    return "&".join(parts)
def _tfl_id(params: Dict[str, str]) -> str:
    """The caller's search id (a canonical UUID), or a fresh one minted by reference_ids."""
    from lambda_utils.ecommerce.reference_ids import new_reference, valid_uuid
    value = params.get("tfl_id", "")
    if not value:
        return new_reference()
    if not valid_uuid(value):
        raise BadRequest("invalid tfl_id")
    return value


# Airline brands written as acronyms. Plain .title() turns ITA into "Ita" and TAP into "Tap".
_AIRLINE_ACRONYMS = {"ITA", "TAP", "KLM", "LOT", "SAS", "ANA", "EVA", "JAL", "TAAG", "LATAM", "LAM", "SATA",
                     "TAROM", "TUI", "AJET", "US", "UPS", "DHL", "PIA", "MIAT", "STARLUX"}


def _display_airline(name: str) -> str:
    """Title case for an upper-case reference-data name, keeping known acronyms and words with digits."""
    words = []
    for word in str(name).split():
        core = word.strip("().,-/")
        if core.upper() in _AIRLINE_ACRONYMS or any(ch.isdigit() for ch in core):
            words.append(word.upper())
        else:
            words.append(word.capitalize() if "-" not in word else "-".join(w.capitalize() for w in word.split("-")))
    return " ".join(words)


def _airline_names(results: List[Dict[str, Any]], errors: Optional[Dict[str, Any]] = None) -> Dict[str, str]:
    codes = set()
    # Merchants that only appear in `errors` (or lost their offers to the cap) still get a name.
    if isinstance(errors, dict):
        codes.update(str(k or "").upper() for k in errors)
    for result in results:
        codes.add(str(result.get("merchant") or "").upper())
        for bound in result.get("bounds", []):
            for flight in bound.get("flights", []):
                codes.add(str(flight.get("marketing_airline") or "").upper())
                if flight.get("operating_airline_type") == "IATA":
                    codes.add(str(flight.get("operating_airline") or "").upper())
    codes = {c for c in codes if re.fullmatch(r"[A-Z0-9]{2}", c)}
    if not codes:
        return {}
    ordered = sorted(codes)
    names = {}
    # Batches keep the query string under the 2048-byte limit; a short timeout means a slow
    # lookup degrades to raw codes instead of timing out a search that already spent its cap.
    for start in range(0, len(ordered), 150):
        status, body = _get(
            "/v1/reference-data/airlines?airlineCodes=" + ",".join(ordered[start:start + 150]), timeout=5
        )
        if status != 200:
            continue
        for item in body.get("data", []):
            name = item.get("businessName")
            if item.get("iataCode") and name and name != "UNDEFINED":
                names[item["iataCode"]] = _display_airline(name)
    return names


# ---- response projection --------------------------------------------------------------
# Only the fields FlightSearch renders and filters on leave the Lambda. Everything else in an
# Amadeus offer (fare families, itemised taxes, debug info) stays upstream.

def _project_flight(flight: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for key in ("marketing_airline", "operating_airline", "operating_airline_type",
                "flight_number", "departs_at", "arrives_at", "duration"):
        if flight.get(key) is not None:
            out[key] = flight[key]
    for key in ("origin", "destination"):
        place = flight.get(key) or {}
        out[key] = {k: place[k] for k in ("airport", "terminal") if place.get(k) is not None}
    infos = [{"travel_class": i["travel_class"]} for i in (flight.get("booking_infos") or [])
             if isinstance(i, dict) and i.get("travel_class")]
    if infos:
        out["booking_infos"] = infos
    return out


def _checked_bags(bound):
    """Use a single allowance only when it covers every connecting flight."""
    count = len(bound.get("flights") or [])
    legs = {}
    for bag in bound.get("included_checked_bags") or []:
        if not isinstance(bag, dict) or not isinstance(bag.get("applicable_legs"), list):
            return None
        if bag.get("type") == "piece":
            value = bag.get("quantity")
            unit = "bag" if value == 1 else "bags"
        elif bag.get("type") == "weight" and bag.get("weight_unit") in ("KG", "LB"):
            value, unit = bag.get("weight_amount"), bag["weight_unit"].lower()
        else:
            return None
        if type(value) is not int or not 0 <= value <= 999:
            return None
        text = f"Checked baggage: {value} {unit}" if value else "No checked baggage included"
        for leg in bag["applicable_legs"]:
            if type(leg) is not int or not 1 <= leg <= count or legs.get(leg, text) != text:
                return None
            legs[leg] = text
    if count and len(legs) == count and len(set(legs.values())) == 1:
        return legs[1]
    return None


def _refund(conditions, index):
    labels = set()
    for rule in conditions:
        if not isinstance(rule, dict) or rule.get("type") != "refund":
            continue
        applies = rule.get("applicable_bounds")
        if not isinstance(applies, list) or any(type(i) is not int for i in applies):
            return None
        if index not in applies:
            continue
        if rule.get("is_data_available") is False or rule.get("information_guaranteed") is False:
            return None
        penalties = rule.get("penalties")
        if not isinstance(penalties, list) or not penalties:
            return None
        for penalty in penalties:
            allowed = penalty.get("allowed_before_departure") if isinstance(penalty, dict) else None
            if type(allowed) is not bool:
                return None
            label = "No refund before departure"
            if allowed:
                label = "Refundable before departure"
                amount, currency = penalty.get("amount_per_passenger"), penalty.get("currency")
                if (type(amount) in (float, int) and 0 < amount <= 1e9
                        and isinstance(currency, str) and re.fullmatch("[A-Z]{3}", currency)):
                    label += f" · Fee up to {currency} {amount:,} per person"
                elif type(amount) not in (float, int) or amount != 0:
                    label += " · Fees may apply"
            labels.add(label)
    return labels.pop() if len(labels) == 1 else None


def _project_offer(offer: Dict[str, Any], *, whatsapp=False) -> Dict[str, Any]:
    fare = offer.get("fare") or {}
    price = fare.get("itinerary_price") or {}
    out: Dict[str, Any] = {
        "bounds": [
            {"duration": bound.get("duration"), "flights": [_project_flight(f) for f in bound.get("flights", [])]}
            for bound in offer.get("bounds", [])
        ],
        "merchant": offer.get("merchant"),
        "fare": {
            "currency": fare.get("currency"),
            "itinerary_price": {k: price[k] for k in ("total_fare", "tax") if price.get(k) is not None},
        },
    }
    restrictions = fare.get("restrictions")
    rules = restrictions.get("conditions") if isinstance(restrictions, dict) else None
    for index, (raw, bound) in enumerate(zip(offer.get("bounds", []), out["bounds"]), 1):
        bags = _checked_bags(raw)
        refund = _refund(rules, index) if isinstance(rules, list) else None
        if bags or refund:
            bound["terms"] = " · ".join(x for x in (bags, refund) if x)
    if whatsapp:
        # Only pass numeric per-person totals, never raw provider fare objects.
        ptc = fare.get("price_per_ptc")
        seated = ptc.get("INS") if isinstance(ptc, dict) else None
        prices = {}
        for key, part in (("adults", fare.get("price_per_adult")),
                          ("children", fare.get("price_per_child")),
                          ("infants", fare.get("price_per_infant")),
                          ("infant_seats", seated)):
            amount = part.get("total_fare") if isinstance(part, dict) else None
            if type(amount) in (int, float) and 0 <= amount <= 1e12:
                prices[key] = amount
        if prices:
            out["fare"]["per_person"] = prices
    if offer.get("deep_link"):
        out["deep_link"] = offer["deep_link"]
    return out


def _price_of(offer: Dict[str, Any]) -> float:
    value = ((offer.get("fare") or {}).get("itinerary_price") or {}).get("total_fare")
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else float("inf")


def _trim_results(results: List[Dict[str, Any]], limit: int = MAX_OFFERS, *, whatsapp=False) -> Tuple[List[Dict[str, Any]], int]:
    """Project every offer, keep the cheapest `limit`, return them with the total found."""
    offers = [_project_offer(r, whatsapp=whatsapp) for r in results if isinstance(r, dict)]
    offers.sort(key=_price_of)  # stable: offers without a price sort last
    # One lowest quote per visible itinerary and terms. Keep distinct sellers,
    # connecting flights, cabin classes, currencies and direction-specific benefits.
    unique = []
    seen = set()
    for offer in offers:
        bounds = offer["bounds"]
        currency = offer["fare"].get("currency")
        if (bounds and currency and 0 < _price_of(offer) < math.inf
                and all(b["flights"] and all(f.get("flight_number") and f.get("marketing_airline")
                        and f.get("departs_at") and f.get("arrives_at") and f["origin"].get("airport")
                        and f["destination"].get("airport") for f in b["flights"]) for b in bounds)):
            key = json.dumps([offer["merchant"], currency, bounds], sort_keys=True)
            if key in seen:
                continue
            seen.add(key)
        unique.append(offer)
    return unique[:limit], len(unique)


# ---- daily request cap on the billed /travel/flights route (fail closed) -------------
# Modelled on amplify/functions/core/site-language/handler.py. Atomic UpdateItem ADDs on
# rows in the shared RateLimit table (partition key `id`; TTL attribute `lastUpdatedAt`).
DAILY_CAP_TABLE = os.environ.get("TRAVEL_DAILY_CAP_TABLE", "stack-wecare-digital-RateLimitTable")
COUNTER_TTL_SECONDS = 3 * 24 * 60 * 60
_ddb_client = None
def _cap(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default  # 0 or less means default, never unlimited
def _cap_enforced() -> bool:
    return os.environ.get("TRAVEL_DAILY_CAP_ENFORCE", "").strip().lower() in {"1", "true", "yes", "on"}
class SpendCapExceeded(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__("daily cap exceeded")
        self.retry_after = retry_after
class RateLimited(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__("rate limited")
        self.retry_after = retry_after


class SpendCapUnavailable(Exception):
    pass
# ---- client IP behind the Amplify /api proxy -------------------------------------------
# Inlined from lambda_utils/client_ip.py (only handler.py is packaged, so it cannot be imported).
# Requests through wecare.digital/api arrive from a few AWS proxy peers, so sourceIp alone puts
# every visitor in one bucket. TRAVEL_TRUSTED_PROXY_CIDRS lists those peers; only for a listed
# peer is X-Forwarded-For read, and only its right-most untrusted entry: the entries to the left
# are written by the client. Unknown peer: the peer itself, as before. (Replaces the
# hop-count TRAVEL_TRUST_FORWARDED_FOR switch, which trusted any caller's right-most entry.)
_trusted_cache: Dict[str, Tuple[Any, ...]] = {}
# Heuristic for the unknown-peer warning only (never used to trust anything): the leading
# octets AWS public ranges commonly start with.
_AWS_FIRST_OCTETS = {3, 13, 15, 16, 18, 23, 34, 35, 44, 50, 52, 54, 64, 98, 99}
def _trusted_proxies() -> Tuple[Any, ...]:
    """Exact /32 (IPv4) and /128 (IPv6) entries. Anything wider is refused, never widened."""
    raw = os.environ.get("TRAVEL_TRUSTED_PROXY_CIDRS", "")
    if raw not in _trusted_cache:
        nets: List[Any] = []
        refused = 0
        for part in re.split(r"[\s,]+", raw.strip()):
            if not part:
                continue
            try:
                net = ipaddress.ip_network(part, strict=True)
            except ValueError:
                refused += 1
                continue
            if net.prefixlen != net.max_prefixlen:  # also covers anything wider than /24 or /48
                refused += 1
                continue
            nets.append(net)
        if refused:
            logger.warning('{"event":"travel_trusted_proxy_refused","count":%d}', refused)
        _trusted_cache[raw] = tuple(nets)
    return _trusted_cache[raw]
def _parse_ip(value: Any) -> Optional[Any]:
    text = str(value or "").strip()
    if not text or len(text) > 64:
        return None
    port = ""
    if text.startswith("["):
        host, sep, rest = text[1:].partition("]")
        if not sep or (rest and not rest.startswith(":")):
            return None
        port = rest[1:] if rest else ""
        if rest and not port:
            return None
    elif text.count(":") == 1:
        host, port = text.split(":")
        if not port:
            return None
    else:
        host = text
    if port and not (len(port) <= 5 and port.isdigit()):
        return None
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        return None
    if address.version == 6 and address.ipv4_mapped:
        return address.ipv4_mapped
    return address
def _is_trusted(address: Any, networks: Tuple[Any, ...]) -> bool:
    return any(address.version == net.version and address in net for net in networks)
def _forwarded_for(event: Dict[str, Any]) -> List[str]:
    values = [str(v) for k, v in (event.get("headers") or {}).items()
              if str(k).lower() == "x-forwarded-for" and v is not None]
    return [entry.strip() for value in values for entry in value.split(",")]
def _peer_ip(event: Dict[str, Any]) -> str:
    http = (event.get("requestContext") or {}).get("http") or {}
    return str(http.get("sourceIp") or "").strip()[:64]
def _looks_like_aws(address: Any) -> bool:
    return address.version == 4 and int(str(address).split(".")[0]) in _AWS_FIRST_OCTETS
def _client_ip(event: Dict[str, Any]) -> str:
    peer = _peer_ip(event)
    address = _parse_ip(peer)
    if address is None:
        return peer or "unknown"
    networks = _trusted_proxies()
    forwarded = _forwarded_for(event)
    if not _is_trusted(address, networks):
        if forwarded and _looks_like_aws(address):
            # The peer is logged so the trusted list can be extended. X-Forwarded-For values
            # never are; only how many entries it holds, to tell whether the proxy appends.
            logger.warning('{"event":"travel_unknown_proxy_peer","peer":"%s","xff_entries":%d}',
                           address, len(forwarded))
        return peer
    for entry in reversed(forwarded):
        hop = _parse_ip(entry)
        if hop is None:
            return peer
        if not _is_trusted(hop, networks):
            if _looks_like_aws(hop):
                # The resolved client is itself proxy-like (for example a CloudFront edge that
                # the Amplify proxy appended), so the bucket is per edge, not per visitor. No
                # address is logged, only the header's length.
                logger.warning('{"event":"travel_client_proxy_like","xff_entries":%d}', len(forwarded))
            return str(hop)
    return peer
def _ip_bucket(raw_ip: str) -> str:
    """IPv4 per address, IPv6 per /64 (privacy extensions rotate addresses inside a /64)."""
    address = _parse_ip(raw_ip)
    if address is None:
        return "unknown"
    if address.version == 6:
        return str(ipaddress.ip_network(f"{address}/64", strict=False).network_address) + "/64"
    return str(address)
def _source_ip(event: Dict[str, Any]) -> str:
    return _ip_bucket(_client_ip(event))

def _whatsapp_search(event: Dict[str, Any]) -> bool:
    # Direct IAM-authorized invocation only. HTTP events always have a request
    # envelope. Never accept a visitor override from a header, body or query.
    return (set(event) in ({"f009SenderDigest", "queryStringParameters"},
                           {"f009SenderDigest", "queryStringParameters", "f009CheckoutOwner"})
            and isinstance(event["f009SenderDigest"], str)
            and bool(re.fullmatch("[0-9a-f]{64}", event["f009SenderDigest"]))
            and isinstance(event["queryStringParameters"], dict)
            and ("f009CheckoutOwner" not in event or (
                isinstance(event["f009CheckoutOwner"], str)
                and bool(re.fullmatch(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}", event["f009CheckoutOwner"])))))


def _search_visitor(event: Dict[str, Any]) -> str:
    if _whatsapp_search(event):
        return "wa-" + event["f009SenderDigest"]
    return _source_ip(event)


def _bump(counter_id: str, now: int, ttl: int = COUNTER_TTL_SECONDS) -> int:
    global _ddb_client
    if _ddb_client is None:
        _ddb_client = boto3.client("dynamodb", region_name=REGION)
    expires = str(now + ttl)
    resp = _ddb_client.update_item(
        TableName=DAILY_CAP_TABLE,
        Key={"id": {"S": counter_id}},
        UpdateExpression=(
            "SET messageCount = if_not_exists(messageCount, :zero) + :one, "
            "channel = :ch, lastUpdatedAt = :exp, expiresAt = :exp"
        ),
        ExpressionAttributeValues={
            ":zero": {"N": "0"},
            ":one": {"N": "1"},
            ":ch": {"S": "travel-flights"},
            ":exp": {"N": expires},
        },
        ReturnValues="UPDATED_NEW",
    )
    return int(resp["Attributes"]["messageCount"]["N"])
def _enforce_ip_rate_limit(event: Dict[str, Any], scope: str = "travel-flights",
                           limit_env: str = "TRAVEL_IP_PER_MINUTE", default_limit: int = 10) -> None:
    """Per-IP fixed one-minute window on the billed route, so one client cannot use up the API Gateway
    throttle (a global backstop) for everyone. Fail closed like the daily caps. A fixed window allows up
    to twice the limit across a minute boundary; that is accepted for a counter this cheap.
    """
    if not _cap_enforced():
        return
    limit = _cap(limit_env, default_limit)
    now = int(time.time())
    # Key is hashed so the table holds no addresses; the window index is part of the key and
    # the row expires on its own, so only UpdateItem is needed (pattern of otp_throttle.py).
    digest = hashlib.sha256(_search_visitor(event).encode("utf-8")).hexdigest()[:32]
    try:
        count = _bump(f"{scope}:ipmin:{digest}:{now // 60}", now, 600)
    except Exception as exc:  # noqa: BLE001
        logger.error('{"event":"travel_flights_rate_unavailable","error_type":"%s"}', type(exc).__name__)
        raise SpendCapUnavailable() from None
    if count > limit:
        raise RateLimited(60 - (now % 60))


def _enforce_daily_caps(event: Dict[str, Any]) -> None:
    """Count this request against the global and per-IP per-UTC-day caps.
    Raises SpendCapExceeded past a cap and SpendCapUnavailable when the counter
    cannot be written (fail closed: no upstream spend without a count).
    """
    if not _cap_enforced():
        return
    ip_cap = _cap("TRAVEL_DAILY_IP_CAP", 100)
    global_cap = _cap("TRAVEL_DAILY_GLOBAL_CAP", 3000)
    now = int(time.time())
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    retry_after = 86400 - (now % 86400)
    try:
        # IP first: a caller already over its own cap must not drain the global budget.
        if _bump(f"travel-flights:ip:{_search_visitor(event)}:{day}", now) > ip_cap:
            raise SpendCapExceeded(retry_after)
        used = _bump(f"travel-flights:global:{day}", now)
        _emf("GlobalCapUsed", round(100.0 * used / global_cap, 1), "Percent")
        if used > global_cap:
            raise SpendCapExceeded(retry_after)
    except SpendCapExceeded:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.error('{"event":"travel_flights_cap_unavailable","error_type":"%s"}', type(exc).__name__)
        raise SpendCapUnavailable() from None
# ---- /travel/nearest-airports ---------------------------------------------------------
COORD = re.compile(r"^-?[0-9]{1,3}(\.[0-9]{1,10})?$")
NEAREST_RADIUS_KM = 100  # never 0: radius=0 returns no airports
def _coordinate(params: Dict[str, str], name: str, limit: float) -> float:
    raw = params.get(name, "")
    if not COORD.match(raw):
        raise BadRequest(f"{name} must be a decimal number")
    value = float(raw)
    if not math.isfinite(value) or not -limit <= value <= limit:
        raise BadRequest(f"{name} must be between {-limit:g} and {limit:g}")
    return value
def _enforce_nearest_cap(event: Dict[str, Any]) -> None:
    """Daily per-IP cap on the nearest-airports lookup (fail closed), separate from flights."""
    if not _cap_enforced():
        return
    cap = _cap("TRAVEL_NEAREST_DAILY_IP_CAP", 50)
    now = int(time.time())
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    try:
        count = _bump(f"travel-nearest:ip:{_source_ip(event)}:{day}", now)
    except Exception as exc:  # noqa: BLE001
        logger.error('{"event":"travel_nearest_cap_unavailable","error_type":"%s"}', type(exc).__name__)
        raise SpendCapUnavailable() from None
    if count > cap:
        raise SpendCapExceeded(86400 - (now % 86400))
def _nearest_airports(event: Dict[str, Any]) -> Dict[str, Any]:
    params = _query(event)
    lat = _coordinate(params, "lat", 90)
    lon = _coordinate(params, "lon", 180)
    _enforce_ip_rate_limit(event, "travel-nearest")
    _enforce_nearest_cap(event)
    # Parameters exactly as the nearest-airports skill documents. Coordinates are never logged.
    query = (f"latitude={lat:.6f}&longitude={lon:.6f}&radius={NEAREST_RADIUS_KM}"
             "&sort=distance&page%5Blimit%5D=5")
    status, body = _get("/v1/reference-data/locations/airports?" + query)
    if status == 429:
        busy = _response(event, 429, {"error": "busy"})
        busy["headers"]["Retry-After"] = "5"
        busy["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return busy
    if status != 200:
        logger.warning("nearest upstream status=%s", status)
        return _response(event, 502, {"error": "nearest_unavailable"})
    airports = []
    for item in body.get("data") or []:
        if not isinstance(item, dict):
            continue
        address = item.get("address") or {}
        distance = item.get("distance") or {}
        airports.append({
            # The airports endpoint documents no `id`; the IATA code identifies the airport.
            "id": item.get("iataCode"),
            "iataCode": item.get("iataCode"),
            "name": item.get("name"),
            "cityName": address.get("cityName"),
            "countryName": address.get("countryName"),
            "distanceKm": distance.get("value") if distance.get("unit", "KM") == "KM" else None,
        })
    return _response(event, 200, {"airports": airports})
def _flights(event: Dict[str, Any]) -> Dict[str, Any]:
    params = _query(event)
    query = _flight_query(params)
    tfl_id = _tfl_id(params)
    _emf("Searches")
    _enforce_ip_rate_limit(event)  # before the daily caps: a throttled call must not spend daily budget
    # A hit still counted against the burst window above, so the cache cannot be used to
    # search without limit; it skips only the daily-cap bump and the billed upstream call.
    whatsapp = _whatsapp_search(event)
    key = ("wa:" if whatsapp else "") + _cache_key(query)
    cached = FLIGHTS_CACHE.get(key)
    if cached is not None:
        _emf("CacheHits")
        return _response(event, 200, {**cached, "tflId": tfl_id})
    _enforce_daily_caps(event)
    status, body = _get("/api/v3/search/?" + query + "&tfl_id=" + tfl_id)
    fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if status == 429:
        busy = _response(event, 429, {"error": "busy"})
        busy["headers"]["Retry-After"] = "5"
        busy["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return busy
    if status != 200:
        logger.warning("flights upstream status=%s", status)
        detail = ""
        try:
            detail = json.loads(body.get("message", "{}"))
            detail = "; ".join(f"{k}: {v}" for k, v in detail.items()) if isinstance(detail, dict) else ""
        except Exception:
            detail = ""
        if status == 400 and detail:
            return _response(event, 400, {"error": detail})
        return _response(event, 502, {"error": "search_unavailable"})
    results, found = _trim_results(body.get("results", []), whatsapp=whatsapp)
    errors = body.get("errors", {})
    reply = {
        "results": results,
        "counts": {"shown": len(results), "total": found},  # kept: FlightSearch reads this
        "shown": len(results),
        "total": found,
        "airlines": _airline_names(results, errors),
        "errors": errors,
        "fetchedAt": fetched_at,
    }
    FLIGHTS_CACHE.put(key, reply)
    return _response(event, 200, {**reply, "tflId": tfl_id})
# ---- /travel/click (deep-link click beacon) --------------------------------------------
def _click(event: Dict[str, Any]) -> Dict[str, Any]:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        import base64
        try:
            raw = base64.b64decode(raw, validate=True).decode("utf-8")
        except Exception:
            raise BadRequest("invalid body")
    if len(raw.encode("utf-8")) > CLICK_MAX_BODY_BYTES:
        return _response(event, 413, {"error": "body_too_large"})
    try:
        data = json.loads(raw)
    except ValueError:
        raise BadRequest("body must be JSON")
    if not isinstance(data, dict):
        raise BadRequest("body must be a JSON object")
    tfl_id, merchant, price, currency = (data.get(k) for k in ("tflId", "merchant", "price", "currency"))
    if not isinstance(tfl_id, str) or not TFL_ID.match(tfl_id):
        raise BadRequest("invalid tflId")
    if not isinstance(merchant, str) or not MERCHANT.match(merchant):
        raise BadRequest("invalid merchant")
    if isinstance(price, bool) or not isinstance(price, (int, float)) or not math.isfinite(price) or price < 0:
        raise BadRequest("invalid price")
    if not isinstance(currency, str) or not re.fullmatch(r"[A-Z]{3}", currency):
        raise BadRequest("invalid currency")
    _enforce_ip_rate_limit(event, "travel-click", "TRAVEL_CLICKS_PER_MINUTE", 60)
    # No IP, user agent or other personal data: only the search id and the offer clicked.
    logger.info(json.dumps({"event": "travel_deeplink_click", "tflId": tfl_id, "merchant": merchant,
                            "price": price, "currency": currency}))
    _emf("DeepLinkClicks")
    response = _response(event, 204, {})
    response["body"] = ""
    return response


def _nova_direction(event, prompt):
    # Independent, hashed, expiring AI budgets. Never replace the fare search counters.
    now = int(time.time())
    day = now // 86400
    visitor = hashlib.sha256(_search_visitor(event).encode()).hexdigest()[:32]
    try:
        if (_bump(f"flight-intent:visitor:{visitor}:{day}", now) > 100
                or _bump(f"flight-intent:global:{day}", now) > 3000):
            raise SpendCapExceeded(86400 - now % 86400)
    except SpendCapExceeded:
        raise
    except Exception:
        raise SpendCapUnavailable() from None
    from botocore.config import Config
    try:
        client = boto3.client("bedrock-runtime", region_name="us-east-1", config=Config(
            connect_timeout=0.6, read_timeout=2.2, retries={"total_max_attempts": 1}))
        reply = client.converse(
            modelId="amazon.nova-lite-v1:0",
            system=[{"text": "Identify only the direction of a flight request after controlled normalization of English, Indian-script and Romanized Indian-language or mixed-English wording. A and B are anonymous place placeholders, never airport guesses. "
                     "_ is an omitted word. Reply with only AB for A to B, BA for B to A, "
                     "or UNKNOWN if unclear or direction is not explicit. Never guess dates, people, prices, airports or missing details. Example: to A from B means BA."}],
            messages=[{"role": "user", "content": [{"text": prompt}]}],
            inferenceConfig={"temperature": 0, "maxTokens": 8})
        return reply["output"]["message"]["content"][0]["text"].strip()
    except Exception:
        logger.warning("flight_intent_model_unavailable")
        return "UNKNOWN"


def _intent(event, text):
    import flight_description
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 200:
        raise BadRequest("Check the trip description")
    if not _cap_enforced():
        raise SpendCapUnavailable()
    _enforce_ip_rate_limit(event, "flight-intent")
    today = dt.datetime.now(dt.timezone(dt.timedelta(minutes=330))).date()
    try:
        result = flight_description.resolve(text, today, lambda prompt: _nova_direction(event, prompt))
    except (ValueError, KeyError):
        return _response(event, 200, {"clarify": True})
    if not _whatsapp_search(event):
        result.pop("plan")
    return _response(event, 200, result)


def _customer_search_authenticated(event: Dict[str, Any]) -> bool:
    """The existing customer-pool verifier is the authority, never the Origin."""
    from lambda_utils.customer_auth import authenticate, CustomerNotAuthenticated
    try:
        return bool(authenticate(event).customer_id)
    except CustomerNotAuthenticated:
        return False


def _json_body(event):
    raw = event.get("body")
    if not isinstance(raw, str) or event.get("isBase64Encoded") or len(raw) > 4000:
        raise BadRequest("Invalid request body")
    try:
        body = json.loads(raw)
    except (ValueError, RecursionError):
        raise BadRequest("Invalid request body") from None
    if not isinstance(body, dict):
        raise BadRequest("Invalid request body")
    return body
def _record_route(event, path, method):
    """Dedicated authenticated POST search/request and read-only records routes."""
    from lambda_utils.customer_auth import authenticate, CustomerNotAuthenticated
    from lambda_utils.ecommerce import travel_records as records
    from lambda_utils.ecommerce.reference_ids import new_reference
    table = boto3.resource("dynamodb", region_name=REGION).Table(records.TABLE_NAME)
    try:
        if path.endswith("/travel/staff-records/status"):
            from lambda_utils.middleware import require_auth
            denied = require_auth(event, required_role="Operator")
            if denied is not None:
                return denied
            role = (event.get("_auth") or {}).get("role")
            if role not in ("Admin", "Operator"):
                return _response(event, 403, {"error": "Forbidden"})
            body = _json_body(event)
            if not {"referenceId", "status"} <= set(body) <= {"referenceId", "status", "note", "bookingReference"}:
                raise BadRequest("Invalid status fields")
            try:
                row = records.update_status(table, body["referenceId"], body["status"], actor_role=role,
                                            note=body.get("note"), booking_reference=body.get("bookingReference"))
            except records.RecordNotFound:
                return _response(event, 404, {"error": "Request not found"})
            except records.StatusConflict:
                return _response(event, 409, {"error": "status_conflict"})
            # Audit trail without PII: ids, states and role only, never the note or provider reference.
            logger.info("travel_status_change %s", json.dumps({"referenceId": row["referenceId"], "kind": row["kind"],
                        "status": row["status"], "actor": role, "hasNote": "staffNote" in row}))
            return _response(event, 200, row)
        if path.endswith("/travel/staff-records"):
            from lambda_utils.middleware import require_auth
            denied = require_auth(event, required_role="Operator")
            if denied is not None:
                return denied
            if (event.get("_auth") or {}).get("role") not in ("Admin", "Operator"):
                return _response(event, 403, {"error": "Forbidden"})
            params = _query(event)
            return _response(event, 200, records.list_records(table, customer_id=params.get("customerId"),
                                                              kind=params.get("kind"), before=params.get("before"),
                                                              product=params.get("product")))
        try:
            identity = authenticate(event)
        except CustomerNotAuthenticated:
            return _response(event, 401, {"error": "VERIFICATION_REQUIRED"})
        if path.endswith("/travel/my-records"):
            _enforce_ip_rate_limit(event, "travel-records", "TRAVEL_RECORDS_PER_MINUTE", 30)
            return _response(event, 200, records.list_records(table, customer_id=identity.customer_id,
                                                              before=_query(event).get("before"),
                                                              product=_query(event).get("product")))
        body = _json_body(event)
        if path.endswith("/travel/search"):
            if set(body) - {"origins", "destinations", "dates", "adults", "children", "infants",
                           "infants_with_seat", "travel_class", "currency", "locale", "platform"} or not all(isinstance(v, str) for v in body.values()):
                raise BadRequest("Invalid search fields")
            query = _flight_query(body)
            event = {**event, "queryStringParameters": {**body, "tfl_id": new_reference()}}
            reply = _flights(event)
            if reply["statusCode"] != 200:
                return reply
            value = json.loads(reply["body"])
            records.save_search(table, identity.customer_id, query, value)
            # Every search reply carries the UUID search id under both names.
            return _response(event, 200, {**value, "flightSearchId": value["tflId"]})
        if set(body) != {"flightSearchId", "offerIndex", "preference"}:
            raise BadRequest("Invalid booking fields")
        _enforce_ip_rate_limit(event, "travel-bookings", "TRAVEL_BOOKING_PER_MINUTE", 6)
        row = records.request_booking(table, identity.customer_id, body["flightSearchId"],
                                      body["offerIndex"], body["preference"])
        return _response(event, 200, {"requestId": row["referenceId"], "flightSearchId": row["flightSearchId"], "status": row["status"]})
    except PermissionError:
        return _response(event, 404, {"error": "Search unavailable"})
    except (ValueError, TypeError, KeyError):
        return _response(event, 400, {"error": "Invalid travel request"})
    except Exception as error:
        if isinstance(error, (RateLimited, SpendCapExceeded, SpendCapUnavailable)):
            raise
        logger.error("travel record unavailable: %s", type(error).__name__)
        return _response(event, 503, {"error": "record_unavailable"})


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    path = event.get("rawPath") or event.get("path") or ""
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method") or event.get("httpMethod") or ""
    if method == "OPTIONS":
        return _response(event, 200, {})
    _route["name"] = path.rsplit("/travel/", 1)[-1][:40] if "/travel/" in path else ""
    try:
        if _whatsapp_search(event):
            _route["name"] = "flights"
            if not _cap_enforced():
                return _response(event, 503, {"error": "cap_unavailable"})
            params = event["queryStringParameters"]
            if set(params) == {"intent"}:
                return _intent(event, params["intent"])
            if set(params) == {"keyword", "subType"} and params["subType"] == "AIRPORT":
                _route["name"] = "places"
                _enforce_ip_rate_limit(event, "wa-places", "TRAVEL_WA_PLACES_PER_MINUTE", 24)
                return _places(event)
            reply = _flights(event)
            owner = event.get("f009CheckoutOwner")
            if owner and reply["statusCode"] == 200:
                from lambda_utils.ecommerce import travel_records as records
                if not records.valid_uuid(params.get("tfl_id")):
                    raise BadRequest("Invalid search ID")
                value = json.loads(reply["body"])
                if value.get("tflId") != params["tfl_id"]:
                    raise BadRequest("Search ID mismatch")
                table = boto3.resource("dynamodb", region_name=REGION).Table(records.TABLE_NAME)
                records.save_search(table, owner, _flight_query(params), value, channel="whatsapp")
            return reply
        if ((method == "POST" and path.endswith(("/travel/search", "/travel/booking-request", "/travel/staff-records/status")))
                or (method == "GET" and path.endswith(("/travel/my-records", "/travel/staff-records")))):
            if not _origin_allowed(event):
                return _response(event, 403, {"error": "Not allowed from this origin"})
            return _record_route(event, path, method)
        if method == "POST" and path.endswith("/travel/intent"):
            if not _origin_allowed(event):
                return _response(event, 403, {"error": "Not allowed from this origin"})
            body = event.get("body")
            if event.get("isBase64Encoded") or not isinstance(body, str) or len(body) > 1600:
                raise BadRequest("Invalid description")
            try:
                obj = json.loads(body)
            except (ValueError, RecursionError):
                raise BadRequest("Invalid description") from None
            if not isinstance(obj, dict) or set(obj) != {"text"}:
                raise BadRequest("Invalid description")
            return _intent(event, obj["text"])
        if method == "POST" and path.endswith("/travel/click"):
            if not _origin_allowed(event):
                logger.warning("travel refused: origin not allowed")
                return _response(event, 403, {"error": "Not allowed from this origin"})
            return _click(event)
        if method != "GET":
            return _response(event, 404, {"error": "Not found"})
        if path.endswith("/travel/places") or path.endswith("/travel/flights"):
            if not _origin_allowed(event):
                logger.warning("travel refused: origin not allowed")
                return _response(event, 403, {"error": "Not allowed from this origin"})
            if path.endswith("/places"):
                return _places(event)
            if not _customer_search_authenticated(event):
                return _response(event, 401, {"error": "VERIFICATION_REQUIRED"})
            return _flights(event)
        if path.endswith("/travel/nearest-airports"):
            if not _origin_allowed(event):
                logger.warning("travel refused: origin not allowed")
                return _response(event, 403, {"error": "Not allowed from this origin"})
            return _nearest_airports(event)
        return _response(event, 404, {"error": "Not found"})
    except BadRequest as exc:
        return _response(event, 400, {"error": str(exc)})
    except SpendCapExceeded as exc:
        _emf("CapHits")
        response = _response(event, 429, {"error": "daily_cap_exceeded", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except RateLimited as exc:
        _emf("RateLimited")
        response = _response(event, 429, {"error": "rate_limited", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except SpendCapUnavailable:
        return _response(event, 503, {"error": "cap_unavailable"})
    except Exception:
        logger.exception("travel failure")
        return _response(event, 500, {"error": "Travel service unavailable"})
