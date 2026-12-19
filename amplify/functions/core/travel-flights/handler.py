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
import json
import logging
import os
import re
import time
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
            "Access-Control-Allow-Headers": "Content-Type, X-Wecare-Client",
            "Access-Control-Allow-Methods": "GET,OPTIONS",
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
def _get(path_and_query: str, timeout: Optional[float] = None) -> Tuple[int, Any]:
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
    return "&".join(parts)


def _airline_names(results: List[Dict[str, Any]]) -> Dict[str, str]:
    codes = set()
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
                names[item["iataCode"]] = name.title()
    return names


# ---- response projection --------------------------------------------------------------
# Only the fields FlightSearch renders and filters on leave the Lambda. Everything else in an
# Amadeus offer (fare families, itemised taxes, baggage, debug info) stays upstream.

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


def _project_offer(offer: Dict[str, Any]) -> Dict[str, Any]:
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
    if offer.get("deep_link"):
        out["deep_link"] = offer["deep_link"]
    return out


def _price_of(offer: Dict[str, Any]) -> float:
    value = ((offer.get("fare") or {}).get("itinerary_price") or {}).get("total_fare")
    return float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else float("inf")


def _trim_results(results: List[Dict[str, Any]], limit: int = MAX_OFFERS) -> Tuple[List[Dict[str, Any]], int]:
    """Project every offer, keep the cheapest `limit`, return them with the total found."""
    offers = [_project_offer(r) for r in results if isinstance(r, dict)]
    offers.sort(key=_price_of)  # stable: offers without a price sort last
    return offers[:limit], len(offers)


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
def _trust_forwarded() -> bool:
    return os.environ.get("TRAVEL_TRUST_FORWARDED_FOR", "").strip().lower() in {"1", "true", "yes", "on"}


def _valid_ip(value: str) -> str:
    try:
        return str(ipaddress.ip_address(value.strip()))
    except ValueError:
        return ""


def _source_ip(event: Dict[str, Any]) -> str:
    """The client address used for every per-IP counter.

    Default: API Gateway's requestContext.http.sourceIp (the TCP peer). That is correct when
    API Gateway is called directly. If requests reach it through CloudFront/Amplify (wecare.digital/api
    is believed to, UNVERIFIED), the peer is a CloudFront edge and every visitor would share a bucket.

    TRAVEL_TRUST_FORWARDED_FOR=true switches to X-Forwarded-For. Each trusted proxy APPENDS the address
    it received the request from, so the left side of the header is client-controlled and spoofable;
    only entries added by our own proxies can be trusted. TRAVEL_TRUSTED_PROXY_HOPS (default 1) is the
    number of trusted proxies that append to the header (CloudFront alone = 1). The client is the
    hops-th entry from the RIGHT. A missing, too-short or non-IP header falls back to sourceIp, never
    to a client-supplied value. Do not enable this unless API Gateway is reachable ONLY through the
    trusted proxy; otherwise a caller who hits it directly can set the header and pick its own bucket.
    """
    http = (event.get("requestContext") or {}).get("http") or {}
    peer = str(http.get("sourceIp") or "unknown")[:64]
    if not _trust_forwarded():
        return peer
    try:
        hops = int(os.environ.get("TRAVEL_TRUSTED_PROXY_HOPS", "1"))
    except (TypeError, ValueError):
        hops = 1
    hops = hops if hops > 0 else 1
    headers = {str(k).lower(): v for k, v in (event.get("headers") or {}).items()}
    parts = [p for p in str(headers.get("x-forwarded-for") or "").split(",") if p.strip()]
    if len(parts) < hops:
        return peer
    return _valid_ip(parts[-hops]) or peer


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
def _enforce_ip_rate_limit(event: Dict[str, Any]) -> None:
    """Per-IP fixed one-minute window on the billed route, so one client cannot use up the API Gateway
    throttle (a global backstop) for everyone. Fail closed like the daily caps. A fixed window allows up
    to twice the limit across a minute boundary; that is accepted for a counter this cheap.
    """
    if not _cap_enforced():
        return
    limit = _cap("TRAVEL_IP_PER_MINUTE", 20)
    now = int(time.time())
    try:
        count = _bump(f"travel-flights:ipmin:{_source_ip(event)}:{now // 60}", now, 600)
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
        if _bump(f"travel-flights:ip:{_source_ip(event)}:{day}", now) > ip_cap:
            raise SpendCapExceeded(retry_after)
        if _bump(f"travel-flights:global:{day}", now) > global_cap:
            raise SpendCapExceeded(retry_after)
    except SpendCapExceeded:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.error('{"event":"travel_flights_cap_unavailable","error_type":"%s"}', type(exc).__name__)
        raise SpendCapUnavailable() from None
def _flights(event: Dict[str, Any]) -> Dict[str, Any]:
    query = _flight_query(_query(event))
    _enforce_ip_rate_limit(event)  # before the daily caps: a throttled call must not spend daily budget
    _enforce_daily_caps(event)
    status, body = _get("/api/v3/search/?" + query)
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
    results, found = _trim_results(body.get("results", []))
    return _response(event, 200, {
        "results": results,
        "counts": {"shown": len(results), "total": found},  # kept: FlightSearch reads this
        "shown": len(results),
        "total": found,
        "airlines": _airline_names(results),
        "errors": body.get("errors", {}),
    })


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    path = event.get("rawPath") or event.get("path") or ""
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method") or event.get("httpMethod") or ""
    if method == "OPTIONS":
        return _response(event, 200, {})
    try:
        if method != "GET":
            return _response(event, 404, {"error": "Not found"})
        if path.endswith("/travel/places") or path.endswith("/travel/flights"):
            if not _origin_allowed(event):
                logger.warning("travel refused: origin not allowed")
                return _response(event, 403, {"error": "Not allowed from this origin"})
            return _places(event) if path.endswith("/places") else _flights(event)
        return _response(event, 404, {"error": "Not found"})
    except BadRequest as exc:
        return _response(event, 400, {"error": str(exc)})
    except SpendCapExceeded as exc:
        response = _response(event, 429, {"error": "daily_cap_exceeded", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except RateLimited as exc:
        response = _response(event, 429, {"error": "rate_limited", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except SpendCapUnavailable:
        return _response(event, 503, {"error": "cap_unavailable"})
    except Exception:
        logger.exception("travel failure")
        return _response(event, 500, {"error": "Travel service unavailable"})
