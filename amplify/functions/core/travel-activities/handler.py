"""WECARE.DIGITAL public activities proxy for the Amadeus Travel Builder APIs.

Routes (API Gateway HTTP API, https://wecare.digital/api):
  GET  /travel/cities?keyword=&countryCode=      city-search with include=AIRPORTS
  GET  /travel/activities?cityName=|iataCode=|lat&lon&currency=   top-activities
  POST /travel/activities/recommend              recommendation/v1/products (customer sign-in)
  POST /travel/activities/search                 customer sign-in: search + owned ledger row + search id
  POST /travel/activities/request                customer sign-in: assistance request on an owned search
  GET  /travel/activities/{productId}            product detail

The Amadeus API key lives in Secrets Manager (wecare/amadeus-travel-builder, a plain
string) and is read at runtime. It never reaches the browser, a log line or an env var.
Every route requires an allowlisted Origin (or Sec-Fetch-Site: same-origin). That does not
authenticate anyone, so activity search and request also need a verified customer token; it stops casual hotlinking of a metered API. API Gateway per-route
throttles cap the rate and fail-closed daily counters cap spend.
Responses are projected to the fields the UI renders. Besides handler.py only the shared customer
verifier and ledger modules are packaged, so HTTP goes through urllib from the standard library.
"""
import base64
import datetime as dt
import json
import logging
import os
import re
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import OrderedDict
from typing import Any, Dict, List, Optional, Tuple

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
SECRET_NAME = os.environ.get("AMADEUS_SECRET", "wecare/amadeus-travel-builder")
GATEWAY = os.environ.get("AMADEUS_GATEWAY_URL", "https://api.amadeus.com").rstrip("/")
TIMEOUT_SECONDS = float(os.environ.get("AMADEUS_TIMEOUT", "25"))
ALLOWED_ORIGINS = {
    o.strip() for o in os.environ.get("TRAVEL_ALLOWED_ORIGINS", "https://wecare.digital").split(",") if o.strip()
}

secrets_client = boto3.client("secretsmanager", region_name=REGION)
_key_cache: Dict[str, Any] = {"key": ""}

CITY_KEYWORD_MIN, CITY_KEYWORD_MAX = 3, 50
CITY_RESULTS = 8
CITY_UPSTREAM_MAX = 200
CITY_TTL, ITEM_TTL = 24 * 3600, 3600
CACHE_MAX_ENTRIES = 300
MAX_BODY_BYTES = 8 * 1024

COUNTRY = re.compile(r"^[A-Za-z]{2}$")
IATA = re.compile(r"^[A-Za-z]{3}$")
CURRENCY = re.compile(r"^[A-Za-z]{3}$")
CITY_NAME = re.compile(r"^[A-Za-z][A-Za-z .'\-]{1,58}[A-Za-z.]$")
PRODUCT_ID = re.compile(r"^[0-9]{1,12}$")
LANG_TAG = re.compile(r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,2}$")
CATEGORY = re.compile(r"^activities-[a-z-]{2,80}$")
REQUEST_ID = re.compile(r"[^A-Za-z0-9._\-]")
TRAVELER_TYPES = {"solo", "family", "couple", "group"}
MAX_INTERESTS = 5


class BadRequest(ValueError):
    pass


# ---- request guards ------------------------------------------------------------------
def _headers(event: Dict[str, Any]) -> Dict[str, str]:
    return {str(k).lower(): str(v) for k, v in (event.get("headers") or {}).items()}


def _origin_allowed(event: Dict[str, Any]) -> bool:
    headers = _headers(event)
    origin = headers.get("origin", "")
    if origin:
        return origin in ALLOWED_ORIGINS
    # Browsers omit Origin on same-origin GETs (the page and /api share wecare.digital) but
    # always set Sec-Fetch-Site, which page scripts cannot override.
    return headers.get("sec-fetch-site", "").lower() == "same-origin"


def _cors_origin(event: Dict[str, Any]) -> str:
    candidate = _headers(event).get("origin", "")
    return candidate if candidate in ALLOWED_ORIGINS else "https://wecare.digital"


def _response(event: Dict[str, Any], status: int, body: Any, cache: str = "no-store") -> Dict[str, Any]:
    return {
        "statusCode": status,
        "headers": {
            "Content-Type": "application/json; charset=utf-8",
            "Access-Control-Allow-Origin": _cors_origin(event),
            "Access-Control-Allow-Headers": "Content-Type, Accept-Language, X-Wecare-Client, Authorization",
            "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
            "Vary": "Origin, Accept-Language",
            "Cache-Control": cache,
        },
        "body": json.dumps(body, ensure_ascii=False),
    }


def _accept_language(event: Dict[str, Any]) -> str:
    """First language of Accept-Language reduced to a short BCP-47 tag, or "" when unusable."""
    first = _headers(event).get("accept-language", "").split(",")[0].split(";")[0].strip()
    first = first[:20]
    return first if first and LANG_TAG.match(first) else ""


# ---- upstream ------------------------------------------------------------------------
def _api_key() -> str:
    if not _key_cache["key"]:
        _key_cache["key"] = secrets_client.get_secret_value(SecretId=SECRET_NAME)["SecretString"].strip()
    return _key_cache["key"]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Never follow a redirect: the X-API-Key header must only go to GATEWAY."""

    def redirect_request(self, *args, **kwargs):  # noqa: D401
        return None


_opener = urllib.request.build_opener(_NoRedirect)
_call = threading.local()  # per-invocation log context: upstream request id


def _request_id(headers: Any) -> str:
    for name in ("X-Request-Id", "X-Amzn-Requestid", "X-Correlation-Id", "Ama-Client-Ref"):
        value = headers.get(name) if headers is not None else None
        if value:
            return REQUEST_ID.sub("", str(value))[:64]
    return ""


def _upstream(method: str, path_and_query: str, body: Optional[Dict[str, Any]] = None,
              language: str = "") -> Tuple[int, Any]:
    if not GATEWAY.startswith("https://"):
        raise RuntimeError("AMADEUS_GATEWAY_URL must be https")
    headers = {"X-API-Key": _api_key(), "Accept": "application/json"}
    if language:
        headers["Accept-Language"] = language
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    request = urllib.request.Request(GATEWAY + path_and_query, data=data, headers=headers, method=method)
    try:
        with _opener.open(request, timeout=TIMEOUT_SECONDS) as reply:
            _call.upstream_id = _request_id(reply.headers)
            return reply.status, json.loads(reply.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        _call.upstream_id = _request_id(exc.headers)
        if exc.code in (401, 403):
            _key_cache["key"] = ""  # re-read the secret after a rotation
        try:
            return exc.code, json.loads(exc.read().decode("utf-8"))
        except Exception:
            return exc.code, {}
    except (urllib.error.URLError, TimeoutError, OSError, ValueError):
        return 502, {}


def _error_code(body: Any) -> str:
    """Amadeus errors are either {"errors":[{"code"}]} (gateway) or a bare {"code"}."""
    if not isinstance(body, dict):
        return ""
    if body.get("code") is not None:
        return str(body["code"])
    errors = body.get("errors")
    if isinstance(errors, list) and errors and isinstance(errors[0], dict) and errors[0].get("code") is not None:
        return str(errors[0]["code"])
    return ""


# ---- in-memory cache (never DynamoDB) -------------------------------------------------
_cache: "OrderedDict[str, Tuple[float, Any]]" = OrderedDict()


def _cache_get(key: str) -> Any:
    entry = _cache.get(key)
    if not entry:
        return None
    if entry[0] < time.time():
        _cache.pop(key, None)
        return None
    _cache.move_to_end(key)
    return entry[1]


def _cache_put(key: str, value: Any, ttl: int) -> None:
    _cache[key] = (time.time() + ttl, value)
    _cache.move_to_end(key)
    while len(_cache) > CACHE_MAX_ENTRIES:
        _cache.popitem(last=False)


# ---- daily request caps on upstream spend (fail closed) -------------------------------
# Modelled on amplify/functions/core/travel-flights/handler.py: atomic UpdateItem ADDs on
# rows in the shared RateLimit table (partition key `id`; TTL attribute `lastUpdatedAt`).
# Only cache misses count, because only they spend upstream quota.
DAILY_CAP_TABLE = os.environ.get("TRAVEL_DAILY_CAP_TABLE", "stack-wecare-digital-RateLimitTable")
COUNTER_PREFIX = "travel-activities"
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


class SpendCapUnavailable(Exception):
    pass


def _source_ip(event: Dict[str, Any]) -> str:
    http = (event.get("requestContext") or {}).get("http") or {}
    return str(http.get("sourceIp") or "unknown")[:64]


def _bump(counter_id: str, now: int) -> int:
    global _ddb_client
    if _ddb_client is None:
        _ddb_client = boto3.client("dynamodb", region_name=REGION)
    expires = str(now + COUNTER_TTL_SECONDS)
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
            ":ch": {"S": COUNTER_PREFIX},
            ":exp": {"N": expires},
        },
        ReturnValues="UPDATED_NEW",
    )
    return int(resp["Attributes"]["messageCount"]["N"])


def _enforce_daily_caps(event: Dict[str, Any]) -> None:
    """Count this upstream call against the per-IP and global per-UTC-day caps.

    Raises SpendCapExceeded past a cap and SpendCapUnavailable when the counter cannot be
    written (fail closed: no upstream spend without a count).
    """
    if not _cap_enforced():
        return
    ip_cap = _cap("TRAVEL_DAILY_IP_CAP", 100)
    global_cap = _cap("TRAVEL_DAILY_GLOBAL_CAP", 2000)
    now = int(time.time())
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    retry_after = 86400 - (now % 86400)
    try:
        # IP first: a caller already over its own cap must not drain the global budget.
        if _bump(f"{COUNTER_PREFIX}:ip:{_source_ip(event)}:{day}", now) > ip_cap:
            raise SpendCapExceeded(retry_after)
        if _bump(f"{COUNTER_PREFIX}:global:{day}", now) > global_cap:
            raise SpendCapExceeded(retry_after)
    except SpendCapExceeded:
        raise
    except Exception as exc:  # noqa: BLE001
        logger.error('{"event":"travel_activities_cap_unavailable","error_type":"%s"}', type(exc).__name__)
        raise SpendCapUnavailable() from None


# ---- input helpers ---------------------------------------------------------------------
def _query(event: Dict[str, Any]) -> Dict[str, str]:
    return {k: (v or "").strip() for k, v in (event.get("queryStringParameters") or {}).items()}


def _fold(text: str) -> str:
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")


def sanitize_keyword(raw: str) -> str:
    """ASCII letters and spaces only, 3-50 characters after trimming. Raises BadRequest."""
    # Keep only the text before the first comma, as a picker may hand over "Paris, France".
    cleaned = re.sub(r"[^A-Za-z ]", " ", _fold(str(raw).split(",")[0]))
    cleaned = re.sub(r" +", " ", cleaned).strip()[:CITY_KEYWORD_MAX].strip()
    if not CITY_KEYWORD_MIN <= len(cleaned) <= CITY_KEYWORD_MAX:
        raise BadRequest("keyword must be 3 to 50 letters")
    return cleaned


def _float(params: Dict[str, Any], name: str, low: float, high: float) -> Optional[float]:
    raw = params.get(name)
    if raw in (None, ""):
        return None
    try:
        value = float(raw)
    except (TypeError, ValueError):
        raise BadRequest(f"{name} must be a number")
    if isinstance(raw, bool) or not low <= value <= high or value != value:
        raise BadRequest(f"{name} must be between {low:g} and {high:g}")
    return value


def _currency(params: Dict[str, Any]) -> str:
    value = str(params.get("currency") or "").strip()
    if not value:
        return ""
    if not CURRENCY.match(value):
        raise BadRequest("invalid currency")
    return value.upper()


def _text(value: Any, limit: int) -> Optional[str]:
    if not isinstance(value, str):
        return None
    cleaned = "".join(ch for ch in value if ch >= " " or ch in "\n\t").strip()
    return cleaned[:limit] if cleaned else None


def _num(value: Any) -> Optional[float]:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
        return None
    return value


def _https(value: Any, limit: int = 2000) -> Optional[str]:
    """URLs pass through unmodified, but only https ones."""
    if isinstance(value, str) and value.startswith("https://") and len(value) <= limit and " " not in value:
        return value
    return None


# ---- /travel/cities -------------------------------------------------------------------
def _coords(item: Dict[str, Any]) -> Tuple[Optional[float], Optional[float]]:
    geo = item.get("geoCode") or {}
    lat, lon = _num(geo.get("latitude")), _num(geo.get("longitude"))
    return (lat, lon) if lat is not None and lon is not None else (None, None)


def _valid_iata(value: Any) -> Optional[str]:
    """A few records carry a malformed code (`GN)`); drop it instead of passing it on."""
    return value.upper() if isinstance(value, str) and IATA.match(value) else None


def _airports_of(item: Dict[str, Any], pool: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Resolve relationships[].id through included.airports (one shared pool per response)."""
    airports = []
    for rel in item.get("relationships") or []:
        if not isinstance(rel, dict):
            continue
        entry = pool.get(rel.get("id")) if isinstance(pool, dict) else None
        code = _valid_iata((entry or {}).get("iataCode") or rel.get("id"))
        name = _text((entry or {}).get("name"), 80)
        if not entry or not code or not name:
            continue
        lat, lon = _coords(entry)
        airport: Dict[str, Any] = {"iataCode": code, "name": name}
        if lat is not None:
            airport["lat"], airport["lon"] = lat, lon
        airports.append(airport)
    return airports


def _merge_airports(*groups: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    seen, merged = set(), []
    for group in groups:
        for airport in group:
            if airport["iataCode"] not in seen:
                seen.add(airport["iataCode"])
                merged.append(airport)
    return merged


def _city_key(name: str, country: str, lat: Optional[float], lon: Optional[float], iata: Optional[str]) -> str:
    where = f"{lat:.3f},{lon:.3f}" if lat is not None and lon is not None else f"nocoords,{iata or ''}"
    return f"{name.casefold()}|{country}|{where}"


def merge_cities(raw: List[Dict[str, Any]], pool: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Normalise city records and merge the complementary halves of one town.

    A coded record without coordinates (Antibes: XAT, no geoCode) merges into the single
    uncoded record with the same name and country that has coordinates. When the record
    with coordinates has its own code (Grenoble: GNO / `GN)`), the coordinate-less one is
    dropped. Records are keyed on name + countryCode + coordinates.
    """
    records: List[Dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        name = _text(item.get("name"), 80)
        country = str(((item.get("address") or {}).get("countryCode")) or "").upper()
        if not name or not COUNTRY.match(country):
            continue
        lat, lon = _coords(item)
        records.append({"name": name, "countryCode": country, "iataCode": _valid_iata(item.get("iataCode")),
                        "lat": lat, "lon": lon, "airports": _airports_of(item, pool)})
    groups: Dict[Tuple[str, str], List[Dict[str, Any]]] = {}
    for rec in records:
        groups.setdefault((rec["name"].casefold(), rec["countryCode"]), []).append(rec)
    kept: List[Dict[str, Any]] = []
    for group in groups.values():
        located = [r for r in group if r["lat"] is not None]
        unlocated = [r for r in group if r["lat"] is None]
        uncoded_located = [r for r in located if not r["iataCode"]]
        for rec in unlocated:
            if not located:
                kept.append(rec)  # nothing to merge into; keep so the town is not lost
            elif rec["iataCode"] and len(uncoded_located) == 1:
                target = uncoded_located[0]
                target["iataCode"] = rec["iataCode"]
                target["airports"] = _merge_airports(target["airports"], rec["airports"])
            # otherwise the located record has its own code (or the match is ambiguous): drop
        kept.extend(located)
    unique: Dict[str, Dict[str, Any]] = {}
    for rec in kept:
        key = _city_key(rec["name"], rec["countryCode"], rec["lat"], rec["lon"], rec["iataCode"])
        if key in unique:
            unique[key]["airports"] = _merge_airports(unique[key]["airports"], rec["airports"])
            unique[key]["iataCode"] = unique[key]["iataCode"] or rec["iataCode"]
        else:
            rec["key"] = key
            unique[key] = rec
    return list(unique.values())


def rank_cities(cities: List[Dict[str, Any]], keyword: str) -> List[Dict[str, Any]]:
    """Exact name first, then word-start, then substring; coded and airport-served first."""
    needle = _fold(keyword).casefold()

    def tier(city: Dict[str, Any]) -> int:
        name = _fold(city["name"]).casefold()
        if name == needle:
            return 0
        if re.search(r"(?:^|[^a-z0-9])" + re.escape(needle), name):
            return 1
        return 2

    return sorted(cities, key=lambda c: (tier(c), 0 if (c["iataCode"] or c["airports"]) else 1,
                                         len(c["name"]), c["name"].casefold(), c["countryCode"]))


def project_city(city: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {"key": city["key"], "name": city["name"], "countryCode": city["countryCode"]}
    if city["iataCode"]:
        out["iataCode"] = city["iataCode"]
    if city["lat"] is not None:
        out["lat"], out["lon"] = city["lat"], city["lon"]
    out["airports"] = city["airports"][:6]
    return out


def _cities(event: Dict[str, Any]) -> Dict[str, Any]:
    params = _query(event)
    keyword = sanitize_keyword(params.get("keyword", ""))
    country = params.get("countryCode", "")
    if country and not COUNTRY.match(country):
        raise BadRequest("countryCode must be 2 letters")
    country = country.upper()
    cache_key = f"cities:{keyword.casefold()}:{country}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return _response(event, 200, cached, cache="private, max-age=300")
    _enforce_daily_caps(event)
    query = f"keyword={urllib.parse.quote(keyword, safe='')}"
    if country:
        query += f"&countryCode={country}"
    query += f"&max={CITY_UPSTREAM_MAX}&include=AIRPORTS"
    status, body = _upstream("GET", "/v1/reference-data/locations/cities?" + query)
    if status == 429:
        return _busy(event)
    if status != 200 or not isinstance(body, dict):
        return _response(event, 502, {"error": "cities_unavailable"})
    pool = (body.get("included") or {}).get("airports") or {}
    cities = merge_cities(body.get("data") or [], pool)  # no match: no `data` key
    result = {"cities": [project_city(c) for c in rank_cities(cities, keyword)[:CITY_RESULTS]]}
    _cache_put(cache_key, result, CITY_TTL)
    return _response(event, 200, result, cache="private, max-age=300")


# ---- activity projection ---------------------------------------------------------------
LIST_FIELDS_TEXT = (("title", 200), ("pricingUnit", 40), ("priceCurrency", 8), ("duration", 60),
                    ("cityName", 80), ("countryName", 80))
DETAIL_TEXT = (("experienceHighlights", 4000), ("cancellationCutOff", 2000), ("modalitiesIncluded", 3000),
               ("modalitiesExcluded", 3000), ("modalitiesAdditionalInfo", 3000), ("address", 300),
               ("bookingEngineName", 60), ("displayedLanguage", 20))


def _images(product: Dict[str, Any], limit: int) -> List[Dict[str, Any]]:
    images = []
    for image in product.get("galleryImages") or []:
        url = _https((image or {}).get("url")) if isinstance(image, dict) else None
        if url:
            order = image.get("order")
            images.append({"url": url, "order": order if isinstance(order, int) and not isinstance(order, bool) else 9999})
    images.sort(key=lambda i: i["order"])
    return images[:limit]


def project_product(product: Any, detail: bool = False) -> Optional[Dict[str, Any]]:
    """Only fields the UI renders. Identity is productId; `id` (search context) is dropped.

    Products without an integer productId are omitted, never falling back to another field.
    """
    if not isinstance(product, dict):
        return None
    product_id = product.get("productId")
    if isinstance(product_id, bool) or not isinstance(product_id, int):
        return None
    out: Dict[str, Any] = {"productId": product_id}
    for name, limit in LIST_FIELDS_TEXT:
        value = _text(product.get(name), limit)
        if value:
            out[name] = value
    description = _text(product.get("description"), 12000)  # supplier HTML: sanitized client-side
    if description:
        out["description"] = description
    for name in ("minPrice", "maxPrice", "rating"):
        value = _num(product.get(name))
        if value is not None:
            out[name] = value
    count = product.get("numberOfRatings")
    if isinstance(count, int) and not isinstance(count, bool):
        out["numberOfRatings"] = count
    for name in ("bestseller", "instantConfirmation", "skipTheLine", "isCancellable"):
        if isinstance(product.get(name), bool):
            out[name] = product[name]
    booking = _https(product.get("bookingUrl"))
    if booking:
        out["bookingUrl"] = booking
    out["galleryImages"] = _images(product, 10 if detail else 3)
    if detail:
        for name, limit in DETAIL_TEXT:
            value = _text(product.get(name), limit)
            if value:
                out[name] = value
        hours = _num(product.get("durationHours"))
        if hours is not None:
            out["durationHours"] = hours
        info = product.get("additionalInformation")
        notes = _text(info.get("unstructured_data"), 3000) if isinstance(info, dict) else None
        if notes:
            out["additionalInformation"] = {"unstructured_data": notes}
        guides = (product.get("guideLanguages") or {}).get("live") if isinstance(product.get("guideLanguages"), dict) else None
        if isinstance(guides, list):
            out["guideLanguages"] = [g[:12] for g in guides if isinstance(g, str)][:12]
        itinerary = product.get("itinerary")
        text = _text(itinerary.get("text"), 3000) if isinstance(itinerary, dict) else None
        if text:
            out["itinerary"] = text
        geo = product.get("geoLocation")
        lat, lon = (_num(geo.get("latitude")), _num(geo.get("longitude"))) if isinstance(geo, dict) else (None, None)
        if lat is not None and lon is not None:
            out["lat"], out["lon"] = lat, lon
    return out


def project_products(products: Any, drop_product_id: Optional[int] = None) -> List[Dict[str, Any]]:
    seen, out = set(), []
    for product in products if isinstance(products, list) else []:
        item = project_product(product)
        if not item or item["productId"] in seen or item["productId"] == drop_product_id:
            continue
        seen.add(item["productId"])
        out.append(item)
    return out


def map_upstream_error(event: Dict[str, Any], status: int, body: Any, currency_sent: bool = False) -> Dict[str, Any]:
    """Friendly, non-retried mapping of documented activity errors."""
    code = _error_code(body)
    if status == 429:
        return _busy(event)
    if code == "6025":
        return _response(event, 404, {"error": "destination_not_found"})
    if code == "6056":
        return _response(event, 404, {"error": "destination_not_covered"})
    if code in ("6054", "6087"):
        return _response(event, 404, {"error": "destination_not_found"})
    if code == "6503" and currency_sent:
        return _response(event, 400, {"error": "unsupported_currency"})  # not transient: never retried
    if status == 400 and code == "6043":
        return _response(event, 400, {"error": "invalid_search"})
    return _response(event, 502, {"error": "activities_unavailable"})


def _busy(event: Dict[str, Any]) -> Dict[str, Any]:
    busy = _response(event, 429, {"error": "busy"})
    busy["headers"]["Retry-After"] = "5"
    return busy


# ---- GET /travel/activities -----------------------------------------------------------
def _activities(event: Dict[str, Any], params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    params = _query(event) if params is None else params
    currency = _currency(params)
    lat, lon = _float(params, "lat", -90, 90), _float(params, "lon", -180, 180)
    iata, city = str(params.get("iataCode") or ""), str(params.get("cityName") or "")
    radius = _float(params, "radius", 0.1, 100)
    if (lat is None) != (lon is None):
        raise BadRequest("lat and lon go together")
    if iata and not IATA.match(iata):
        raise BadRequest("iataCode must be 3 letters")
    if city and not CITY_NAME.match(_fold(city)):
        raise BadRequest("invalid cityName")
    # The API picks coordinates, then iataCode, then city name; send exactly one locator.
    if lat is not None:
        locator, label = f"lat={lat}&lon={lon}", f"geo:{lat:.3f},{lon:.3f}"
    elif iata:
        locator, label = f"iataCode={iata.upper()}", f"iata:{iata.upper()}"
    elif city:
        locator, label = f"cityName={urllib.parse.quote(_fold(city), safe='')}", f"city:{_fold(city).casefold()}"
    else:
        raise BadRequest("cityName, iataCode or lat and lon is required")
    query = f"{locator}&maxRecommendations=10"
    if radius is not None:
        query += f"&radius={radius:g}"
    if currency:
        query += f"&currency={currency}"
    language = _accept_language(event)
    cache_key = f"top:{label}:{radius}:{currency}:{language}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return _response(event, 200, cached, cache="private, max-age=300")
    _enforce_daily_caps(event)
    status, body = _upstream("GET", "/recommendation/v1/top-activities?" + query, language=language)
    if status != 200:
        return map_upstream_error(event, status, body, bool(currency))
    result = {"activities": project_products(body)}  # a 200 [] is an empty state, not an error
    _cache_put(cache_key, result, ITEM_TTL)
    return _response(event, 200, result, cache="private, max-age=300")


# ---- POST /travel/activities/recommend ------------------------------------------------
def _json_body(event: Dict[str, Any]) -> Dict[str, Any]:
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        try:
            raw = base64.b64decode(raw).decode("utf-8")
        except Exception:
            raise BadRequest("invalid body")
    if len(raw.encode("utf-8")) > MAX_BODY_BYTES:
        raise BadRequest("body too large")
    try:
        body = json.loads(raw)
    except ValueError:
        raise BadRequest("body must be JSON")
    if not isinstance(body, dict):
        raise BadRequest("body must be an object")
    return body


def build_recommend_body(params: Dict[str, Any]) -> Tuple[Dict[str, Any], str, Optional[int]]:
    """Validate the UI request and build the documented upstream body.

    Returns (body, currency, productId to drop). interests win over categories. In
    "similar to" mode the title is sent without interests and the seed productId is dropped.
    """
    filters: Dict[str, Any] = {}
    lat, lon = _float(params, "lat", -90, 90), _float(params, "lon", -180, 180)
    iata, city = str(params.get("iataCode") or "").strip(), str(params.get("cityName") or "").strip()
    if (lat is None) != (lon is None):
        raise BadRequest("lat and lon go together")
    if lat is not None:
        filters["geoLocation"] = {"latitude": lat, "longitude": lon}
    elif iata:
        if not IATA.match(iata):
            raise BadRequest("iataCode must be 3 letters")
        filters["iataCode"] = iata.upper()
    elif city:
        if not CITY_NAME.match(_fold(city)):
            raise BadRequest("invalid cityName")
        filters["city"] = _fold(city)
    else:
        raise BadRequest("cityName, iataCode or lat and lon is required")
    radius = _float(params, "radius", 0.1, 100)
    if radius is not None and lat is not None:
        filters["radius"] = radius
    currency = _currency(params)
    if currency:
        filters["currency"] = currency
    traveler = str(params.get("travelerType") or "").strip().lower()
    if traveler:
        if traveler not in TRAVELER_TYPES:
            raise BadRequest("invalid travelerType")
        filters["travelerType"] = traveler
    low, high = _float(params, "minPrice", 0, 1_000_000), _float(params, "maxPrice", 0, 1_000_000)
    if low is not None and high is not None and low > high:
        raise BadRequest("minPrice must not exceed maxPrice")
    if low is not None:
        filters["minPrice"] = low
    if high is not None:
        filters["maxPrice"] = high
    interests = []
    raw_interests = params.get("interests") or []
    if not isinstance(raw_interests, list):
        raise BadRequest("interests must be a list")
    for item in raw_interests[:MAX_INTERESTS]:
        text = re.sub(r"\s+", " ", re.sub(r"[^\w '&\-]", " ", str(item))).strip()[:40]
        if len(text) >= 2:
            interests.append(text)
    title = _text(params.get("title"), 200) if params.get("title") else None
    drop_id: Optional[int] = None
    seed = params.get("excludeProductId")
    if seed not in (None, ""):
        if not PRODUCT_ID.match(str(seed)):
            raise BadRequest("excludeProductId must be an integer")
        drop_id = int(seed)
    if title and not interests:
        filters["title"] = re.sub(r"\s+", " ", title)  # similar-to mode: title without interests
    elif interests:
        filters["interests"] = interests
        drop_id = None
        title = None
    categories = [c for c in (params.get("categories") or []) if isinstance(c, str)]
    if categories and not interests:  # interests are preferred over strict categories
        if len(categories) > 5 or any(not CATEGORY.match(c) for c in categories):
            raise BadRequest("invalid categories")
        filters["categories"] = categories
    count = params.get("maxRecommendations")
    max_results = 10
    if count not in (None, ""):
        if isinstance(count, bool) or not isinstance(count, int) or not 1 <= count <= 20:
            raise BadRequest("maxRecommendations must be 1 to 20")
        max_results = count
    if not title:
        drop_id = None
    return {"maxRecommendations": max_results, "recommendationFilters": filters}, currency, drop_id


def _recommend(event: Dict[str, Any], params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    body, currency, drop_id = build_recommend_body(_json_body(event) if params is None else params)
    language = _accept_language(event)
    cache_key = "rec:" + json.dumps(body, sort_keys=True) + f":{drop_id}:{language}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return _response(event, 200, cached, cache="no-store")
    _enforce_daily_caps(event)
    status, reply = _upstream("POST", "/recommendation/v1/products", body=body, language=language)
    if status != 200:
        return map_upstream_error(event, status, reply, bool(currency))
    result = {"activities": project_products(reply, drop_id)}
    _cache_put(cache_key, result, ITEM_TTL)
    return _response(event, 200, result, cache="no-store")


# ---- GET /travel/activities/{productId} -----------------------------------------------
def _product(event: Dict[str, Any], product_id: str) -> Dict[str, Any]:
    if not PRODUCT_ID.match(product_id):
        raise BadRequest("productId must be an integer")
    language = _accept_language(event)
    cache_key = f"product:{product_id}:{language}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return _response(event, 200, cached, cache="private, max-age=300")
    _enforce_daily_caps(event)
    status, body = _upstream("GET", f"/api/consumer/product/{int(product_id)}", language=language)
    if status == 404 and _error_code(body) == "6041":
        return _response(event, 404, {"error": "no_longer_available"})
    if status == 429:
        return _busy(event)
    if status != 200:
        return _response(event, 502, {"error": "activities_unavailable"})
    item = project_product(body, detail=True)  # a single object, not an array
    if not item:
        return _response(event, 502, {"error": "activities_unavailable"})
    result = {"activity": item}
    _cache_put(cache_key, result, ITEM_TTL)
    return _response(event, 200, result, cache="private, max-age=300")


# ---- customer-owned search and request ----------------------------------------------------
SEARCH_KEYS = {"mode", "iataCode", "cityName", "lat", "lon", "radius", "currency",
               "interests", "travelerType", "title", "excludeProductId"}
TOP_KEYS = {"mode", "iataCode", "cityName", "lat", "lon", "radius", "currency"}
def _customer(event: Dict[str, Any]) -> Optional[Any]:
    """The customer-pool verifier is the authority; the Origin check proves nothing about who calls."""
    from lambda_utils.customer_auth import authenticate, CustomerNotAuthenticated
    try:
        identity = authenticate(event)
    except CustomerNotAuthenticated:
        return None
    return identity if identity.customer_id else None
def _unauthenticated(event: Dict[str, Any]) -> Dict[str, Any]:
    return _response(event, 401, {"error": "VERIFICATION_REQUIRED"})
def _records_table() -> Any:
    from lambda_utils.ecommerce import travel_records
    return travel_records, boto3.resource("dynamodb", region_name=REGION).Table(travel_records.TABLE_NAME)
def _criteria(mode: str, params: Dict[str, Any], upstream: Dict[str, Any]) -> Dict[str, Any]:
    """The normalized, validated search shape only. The seed title and any free text are dropped."""
    if mode == "recommend" or mode == "similar":
        filters = upstream["recommendationFilters"]
        place = (f"iata:{filters['iataCode']}" if "iataCode" in filters else f"city:{filters['city'].casefold()}" if "city" in filters
                 else "geo:%.3f,%.3f" % (filters["geoLocation"]["latitude"], filters["geoLocation"]["longitude"]))
        out: Dict[str, Any] = {"mode": mode, "place": place}
        if filters.get("currency"):
            out["currency"] = filters["currency"]
        if filters.get("interests"):
            out["interest"] = filters["interests"][0]
        if filters.get("travelerType"):
            out["travelerType"] = filters["travelerType"]
        return out
    lat = _float(params, "lat", -90, 90)
    iata, city = str(params.get("iataCode") or ""), _fold(str(params.get("cityName") or ""))
    place = ("geo:%.3f,%.3f" % (lat, _float(params, "lon", -180, 180)) if lat is not None
             else f"iata:{iata.upper()}" if iata else f"city:{city.casefold()}")
    out = {"mode": "top", "place": place}
    if _currency(params):
        out["currency"] = _currency(params)
    return out
def _assistant(event: Dict[str, Any], identity: Any, body: Dict[str, Any]) -> Dict[str, Any]:
    """Ledger row for one free-text assistant answer. The body carries only a topic and up to three
    result titles; the typed prompt is never sent here, so it cannot be stored."""
    from lambda_utils.ecommerce.reference_ids import new_reference
    if set(body) != {"mode", "topic", "titles"}:
        raise BadRequest("invalid search")
    records, table = _records_table()
    answer_id = new_reference()
    try:
        records.save_assistant_answer(table, identity.customer_id, answer_id, body["topic"], body["titles"])
    except ValueError:
        raise BadRequest("invalid search")
    return _response(event, 200, {"activitySearchId": answer_id})
def _search(event: Dict[str, Any], identity: Any) -> Dict[str, Any]:
    from lambda_utils.ecommerce.reference_ids import new_reference
    body = _json_body(event)
    if body.get("mode") == "assistant":
        return _assistant(event, identity, body)
    mode = body.get("mode") if body.get("mode") in ("top", "recommend", "similar") else None
    if mode is None or set(body) - (TOP_KEYS if mode == "top" else SEARCH_KEYS):
        raise BadRequest("invalid search")
    params = {k: v for k, v in body.items() if k != "mode"}
    if mode == "top":
        reply = _activities(event, params)
        upstream = {}
    else:
        if mode == "similar" and not (params.get("title") and params.get("excludeProductId") not in (None, "")):
            raise BadRequest("invalid search")
        if mode == "recommend" and (params.get("title") or params.get("excludeProductId") not in (None, "")):
            raise BadRequest("invalid search")
        upstream, _currency_sent, _drop = build_recommend_body(params)
        reply = _recommend(event, params)
    if reply["statusCode"] != 200:
        return reply
    value = json.loads(reply["body"])
    criteria = _criteria(mode, params, upstream)
    if mode == "similar":
        criteria["seedProductId"] = int(params["excludeProductId"])
    search_id = new_reference()
    records, table = _records_table()
    records.save_activity_search(table, identity.customer_id, search_id, criteria, value["activities"])
    return _response(event, 200, {**value, "activitySearchId": search_id})
def _request(event: Dict[str, Any], identity: Any) -> Dict[str, Any]:
    body = _json_body(event)
    if set(body) != {"activitySearchId", "productId", "preference"}:
        raise BadRequest("invalid request")
    records, table = _records_table()
    try:
        row = records.request_activity(table, identity.customer_id, body["activitySearchId"], body["productId"], body["preference"])
    except PermissionError:
        return _response(event, 404, {"error": "search_unavailable"})
    except ValueError:
        raise BadRequest("invalid request")
    return _response(event, 200, {"requestId": row["referenceId"], "activitySearchId": row["activitySearchId"], "status": row["status"]})
# ---- dispatch -----------------------------------------------------------------------------
def _route(path: str, method: str) -> str:
    path = path.rstrip("/")
    if method == "GET" and path.endswith("/travel/cities"):
        return "cities"
    if method == "GET" and path.endswith("/travel/activities"):
        return "activities"
    if method == "POST" and path.endswith("/travel/activities/recommend"):
        return "recommend"
    if method == "POST" and path.endswith("/travel/activities/search"):
        return "search"
    if method == "POST" and path.endswith("/travel/activities/request"):
        return "request"
    match = re.search(r"/travel/activities/([^/]+)$", path)
    if method == "GET" and match and match.group(1) != "recommend":
        return "product"
    return ""


def _log(route: str, status: int, started: float, context: Any) -> None:
    """Structured line: never the key, IPs or query values."""
    logger.info(json.dumps({
        "event": "travel_activities", "route": route, "status": status,
        "latencyMs": int((time.time() - started) * 1000),
        "upstreamRequestId": getattr(_call, "upstream_id", "") or None,
        "requestId": str(getattr(context, "aws_request_id", "") or "")[:64] or None,
    }))


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:
    started = time.time()
    _call.upstream_id = ""
    path = event.get("rawPath") or event.get("path") or ""
    method = ((event.get("requestContext") or {}).get("http") or {}).get("method") or event.get("httpMethod") or ""
    if method == "OPTIONS":
        return _response(event, 200, {})
    route = _route(path, method)
    response: Dict[str, Any]
    try:
        if not route:
            response = _response(event, 404, {"error": "Not found"})
        elif not _origin_allowed(event):
            response = _response(event, 403, {"error": "Not allowed from this origin"})
        elif route == "cities":
            response = _cities(event)
        elif route in ("activities", "recommend", "search", "request"):
            identity = _customer(event)
            if identity is None:
                response = _unauthenticated(event)
            elif route == "activities":
                response = _activities(event)
            elif route == "recommend":
                response = _recommend(event)
            elif route == "search":
                response = _search(event, identity)
            else:
                response = _request(event, identity)
        else:
            response = _product(event, urllib.parse.unquote(path.rstrip("/").rsplit("/", 1)[-1]))
    except BadRequest as exc:
        response = _response(event, 400, {"error": str(exc)})
    except SpendCapExceeded as exc:
        response = _response(event, 429, {"error": "daily_cap_exceeded", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
    except SpendCapUnavailable:
        response = _response(event, 503, {"error": "cap_unavailable"})
    except Exception as exc:  # noqa: BLE001 - log the type only, never the message
        logger.error('{"event":"travel_activities_failure","error_type":"%s"}', type(exc).__name__)
        response = _response(event, 500, {"error": "Travel service unavailable"})
    _log(route or "unknown", response["statusCode"], started, context)
    return response
