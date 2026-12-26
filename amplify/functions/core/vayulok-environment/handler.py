"""Server-side Google Weather, Air Quality and Routes gateway for public Nano Climate.

The browser key used by Maps JavaScript is intentionally NOT accepted here. Weather, Air Quality and Routes are Google Maps Platform web-service APIs; their credential stays in
AWS Secrets Manager and is sent to Google in the x-goog-api-key header.

Public route:
  POST /vayulok/environment

The route exposes a fixed operation allowlist. A caller cannot supply an upstream URL,
host, HTTP method, API key, field mask, or arbitrary Google request body. Coordinates are
restricted to the same India bounds as the Nano Climate map. Browser Origin is checked before
any secret read or provider request; API Gateway adds a second per-route throttle.
"""

from __future__ import annotations

import base64
import concurrent.futures
import datetime as dt
import hashlib
import json
import logging
import math
import os
import re
import time
import threading
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Mapping, Optional

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
BEDROCK_REGION = os.environ.get("VAYULOK_BEDROCK_REGION", REGION).strip() or REGION
BEDROCK_MODEL_ID = (
    os.environ.get("VAYULOK_BEDROCK_MODEL_ID", "amazon.nova-micro-v1:0").strip()
    or "amazon.nova-micro-v1:0"
)
GOOGLE_SECRET_NAME = os.environ.get(
    "VAYULOK_GOOGLE_SECRET", "wecare/google/cloud"
)
GOOGLE_SECRET_FIELD = (
    os.environ.get("VAYULOK_GOOGLE_SECRET_FIELD", "api_key").strip() or "api_key"
)
GOOGLE_TIMEOUT_SECONDS = float(os.environ.get("VAYULOK_GOOGLE_TIMEOUT", "10"))
KEY_CACHE_TTL_SECONDS = max(
    0.0, float(os.environ.get("VAYULOK_KEY_CACHE_TTL", "300"))
)
RATE_LIMIT_TABLE = os.environ.get("VAYULOK_RATE_LIMIT_TABLE", "").strip()
RATE_LIMIT_MAX = int(os.environ.get("VAYULOK_RATE_LIMIT_MAX", "60"))
RATE_LIMIT_WINDOW = 3600
MAX_REQUEST_BYTES = int(os.environ.get("VAYULOK_MAX_REQUEST_BYTES", "8192"))
MAX_UPSTREAM_BYTES = int(
    os.environ.get("VAYULOK_MAX_UPSTREAM_BYTES", str(6 * 1024 * 1024))
)

WORLD_BOUNDS = {
    "north": 90.0,
    "south": -90.0,
    "west": -180.0,
    "east": 180.0,
}

# Google Weather public-alert coverage, maintained server-side so the browser does not
# need a deploy when provider coverage changes. India intentionally remains unsupported.
WEATHER_ALERT_REGION_CODES = frozenset(
    {
        "AT","AU","BA","BE","BG","BR","CH","CI","CO","CY","CZ","DE","DK","EC","EE","ES",
        "FI","FR","GB","GH","GR","HR","HU","IE","IS","IT","JM","JP","KR","LT","LU","LV",
        "MG","MK","MX","NL","NO","NZ","PH","PL","PT","RO","RS","SB","SE","SG","SI","SK",
        "TH","TW","US","VN",
    }
)

WEATHER_BASE = "https://weather.googleapis.com/v1"
AIR_BASE = "https://airquality.googleapis.com/v1"
POLLEN_BASE = "https://pollen.googleapis.com/v1"
ROUTES_BASE = "https://routes.googleapis.com/directions/v2"

OPERATIONS = frozenset(
    {
        "air_current",
        "air_grid",
        "weather_current",
        "weather_minutes",
        "weather_hourly",
        "weather_daily",
        "weather_history",
        "weather_alerts",
        "air_forecast",
        "air_history",
        "pollen_forecast",
        "route_drive",
        "snapshot",
        "place_autocomplete",
        "geocode",
        "climate_chat",
        "elevation",
        "nearby_places",
    }
)

SUPPORTED_LANGUAGES = frozenset(
    {"en", "hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "ur", "or", "as"}
)

_COMMON_FIELDS = frozenset({"operation", "latitude", "longitude", "regionCode", "languageCode"})
OPERATION_FIELDS = {
    "air_current": _COMMON_FIELDS,
    "air_grid": _COMMON_FIELDS | {"gridSize"},
    "weather_current": _COMMON_FIELDS,
    "weather_minutes": _COMMON_FIELDS | {"pageToken"},
    "weather_hourly": _COMMON_FIELDS | {"pageToken", "hours"},
    "weather_daily": _COMMON_FIELDS,
    "weather_history": _COMMON_FIELDS,
    "weather_alerts": _COMMON_FIELDS,
    "air_forecast": _COMMON_FIELDS,
    "air_history": _COMMON_FIELDS | {"hours", "pageToken"},
    "pollen_forecast": _COMMON_FIELDS,
    "snapshot": _COMMON_FIELDS,
    "place_autocomplete": frozenset({"operation", "query", "languageCode"}),
    "geocode": frozenset({"operation", "placeId", "address", "languageCode"}),
    "climate_chat": frozenset({"operation", "latitude", "longitude", "question", "context"}),
    "elevation": frozenset({"operation", "latitude", "longitude"}),
    "nearby_places": frozenset({"operation", "latitude", "longitude", "category"}),
    "route_drive": {
        "operation",
        "originLatitude",
        "originLongitude",
        "destinationLatitude",
        "destinationLongitude",
    },
}

_secret_client = None
_ddb_client = None
# Daily spend caps (fail closed). Counters live in the existing RateLimit table
# (single partition key `id`, TTL on `lastUpdatedAt`), the same row shape as
# lambda_utils.rate_limit. A cap of 0 or less is treated as "use the default",
# never as "unlimited".
DAILY_CAP_TABLE = os.environ.get("VAYULOK_DAILY_CAP_TABLE", "stack-wecare-digital-RateLimitTable")


def _cap(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


DAILY_IP_CAP = _cap("VAYULOK_DAILY_IP_CAP", 20)
DAILY_GLOBAL_CAP = _cap("VAYULOK_DAILY_GLOBAL_CAP", 500)
# Optional India Maps Platform monthly free-tier ceilings (counted only on upstream cache misses):
# India pricing: Air Quality free tier = 70,000/mo (cap 8,500); Weather Essentials = 70,000/mo
# (cap 60,000); Compute Routes Essentials = 70,000/mo (cap 8,500). Caps are deliberately
# conservative and unchanged.
MONTHLY_AIR_CAP = _cap("VAYULOK_MONTHLY_AIR_CAP", 8500)
MONTHLY_WEATHER_CAP = _cap("VAYULOK_MONTHLY_WEATHER_CAP", 60000)
MONTHLY_ROUTES_CAP = _cap("VAYULOK_MONTHLY_ROUTES_CAP", 8500)
MONTHLY_COUNTER_TTL_SECONDS = 45 * 24 * 60 * 60
COUNTER_TTL_SECONDS = 3 * 24 * 60 * 60
_key_cache: Dict[str, Any] = {"loaded": False, "key": "", "loaded_at": 0.0}
_response_cache: Dict[str, Dict[str, Any]] = {}
MAX_RESPONSE_CACHE_ENTRIES = 32
MAX_RESPONSE_CACHE_BYTES = 16 * 1024 * 1024
_negative_cache: Dict[str, tuple[float, int]] = {}
NEGATIVE_CACHE_TTL_SECONDS = 300
MAX_NEGATIVE_CACHE_ENTRIES = 128
_PAGE_TOKEN_RE = re.compile(r"^[A-Za-z0-9_+/=-]{1,2048}$")
# Process-local circuit breaker only; project quotas remain the hard boundary.
PROVIDER_COOLDOWN_SECONDS = 300
_provider_cooldowns: Dict[str, float] = {}
_provider_cooldown_lock = threading.Lock()

CACHE_TTLS = {
    "air_current": 20 * 60,
    "weather_current": 20 * 60,
    "weather_minutes": 15 * 60,
    "weather_hourly": 45 * 60,
    "weather_daily": 2 * 60 * 60,
    "weather_history": 6 * 60 * 60,
    "weather_alerts": 5 * 60,
    "air_forecast": 60 * 60,
    "air_history": 2 * 60 * 60,
    # Unused by the page; cached with a coarse key so repeat calls cannot fan out upstream.
    "air_grid": 30 * 60,
    # Pollen indexes change slowly; one lookup per place per few hours.
    "pollen_forecast": 3 * 60 * 60,
    # TRAFFIC_UNAWARE route results are stable enough to reuse for identical endpoints,
    # reducing repeated billable Compute Routes events.
    "route_drive": 6 * 60 * 60,
    "place_autocomplete": 10 * 60,
    "geocode": 24 * 60 * 60,
    "elevation": 30 * 24 * 60 * 60,
    "nearby_places": 24 * 60 * 60,
}
SHARED_CACHE_MAX_BYTES = 250_000
SHARED_CACHE_PREFIX = "vayulok-cache:"


class ProviderUnavailable(RuntimeError):
    pass


class ProviderFailure(RuntimeError):
    def __init__(self, status: int = 502) -> None:
        super().__init__("provider failure")
        self.status = status


class ProviderRateLimited(ProviderFailure):
    def __init__(self, retry_after: int) -> None:
        super().__init__(429)
        self.retry_after = retry_after


def _provider_method(url: str) -> str:
    # All upstream hosts and paths are server-owned. Never log the query string,
    # credentials, coordinates, page tokens, headers, or upstream error bodies.
    parts = urllib.parse.urlsplit(url)
    return f"{parts.hostname}{parts.path}"


def _provider_wait(provider_method: str) -> int:
    with _provider_cooldown_lock:
        until = _provider_cooldowns.get(provider_method, 0.0)
        remaining = max(0, math.ceil(until - time.monotonic()))
        if not remaining:
            _provider_cooldowns.pop(provider_method, None)
        return remaining


def _provider_pause(provider_method: str, retry_after: int) -> None:
    with _provider_cooldown_lock:
        _provider_cooldowns[provider_method] = max(
            _provider_cooldowns.get(provider_method, 0.0), time.monotonic() + retry_after
        )


def _secrets():
    global _secret_client
    if _secret_client is None:
        _secret_client = boto3.client("secretsmanager", region_name=REGION)
    return _secret_client


class SpendCapExceeded(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__("daily cap exceeded")
        self.retry_after = retry_after


class MonthlyCapExceeded(Exception):
    def __init__(self, retry_after: int) -> None:
        super().__init__("monthly cap exceeded")
        self.retry_after = retry_after
class SpendCapUnavailable(Exception):
    pass


def _ddb():
    global _ddb_client
    if _ddb_client is None:
        _ddb_client = boto3.client("dynamodb", region_name=REGION)
    return _ddb_client


def _source_ip(event: Mapping[str, Any]) -> str:
    http = (event.get("requestContext") or {}).get("http") or {}
    return str(http.get("sourceIp") or "unknown")[:64]


def _bump(counter_id: str, now: int, ttl_seconds: int = COUNTER_TTL_SECONDS) -> int:
    resp = _ddb().update_item(
        TableName=DAILY_CAP_TABLE,
        Key={"id": {"S": counter_id}},
        UpdateExpression=(
            "SET messageCount = if_not_exists(messageCount, :zero) + :one, "
            "channel = :ch, lastUpdatedAt = :exp"
        ),
        ExpressionAttributeValues={
            ":zero": {"N": "0"},
            ":one": {"N": "1"},
            ":ch": {"S": "vayulok-environment"},
            ":exp": {"N": str(now + ttl_seconds)},
        },
        ReturnValues="UPDATED_NEW",
    )
    return int(resp["Attributes"]["messageCount"]["N"])


def _hashed_ip(raw_ip: str) -> str:
    return hashlib.sha256(raw_ip.encode("utf-8")).hexdigest()[:24]


def _monthly_sku_enforced() -> bool:
    return os.environ.get("VAYULOK_ENFORCE_MONTHLY_SKU_CAPS", "").strip().lower() in {
        "1", "true", "yes", "on"
    }


def _sku_family_and_cost(operation: str, payload: Mapping[str, Any]) -> tuple[str, int, int]:
    if operation in ("air_current", "air_forecast", "air_history"):
        return "air", 1, MONTHLY_AIR_CAP
    if operation == "air_grid":
        g = _grid_size(payload)
        return "air", g * g, MONTHLY_AIR_CAP
    if operation in ("weather_current", "weather_minutes", "weather_hourly", "weather_daily", "weather_history", "weather_alerts"):
        return "weather", 1, MONTHLY_WEATHER_CAP
    if operation == "route_drive":
        return "routes", 1, MONTHLY_ROUTES_CAP
    return "", 0, 0


def _seconds_until_next_utc_month(now: int) -> int:
    dt_utc = dt.datetime.fromtimestamp(now, dt.timezone.utc)
    nxt = (dt_utc.replace(day=1, hour=0, minute=0, second=0, microsecond=0) + dt.timedelta(days=32)).replace(day=1)
    return max(1, min(86400, int((nxt - dt_utc).total_seconds())))
def _add_monthly_units(family: str, month_key: str, delta: int, now: int) -> int:
    resp = _ddb().update_item(
        TableName=DAILY_CAP_TABLE,
        Key={"id": {"S": f"vayulok-env:sku:{family}:{month_key}"}},
        UpdateExpression=(
            "SET messageCount = if_not_exists(messageCount, :zero) + :inc, "
            "channel = :ch, lastUpdatedAt = :exp"
        ),
        ExpressionAttributeValues={
            ":zero": {"N": "0"},
            ":inc": {"N": str(delta)},
            ":ch": {"S": "vayulok-sku-budget"},
            ":exp": {"N": str(now + MONTHLY_COUNTER_TTL_SECONDS)},
        },
        ReturnValues="UPDATED_NEW",
    )
    return int(resp["Attributes"]["messageCount"]["N"])
def _rollback_monthly_sku(reservation: Optional[tuple[str, str, int]]) -> None:
    """Give back reserved units when the upstream call did not happen or failed."""
    if not reservation:
        return
    family, month_key, units = reservation
    try:
        _add_monthly_units(family, month_key, -units, int(time.time()))
    except Exception as exc:  # noqa: BLE001
        logging.getLogger(__name__).error(
            '{"event":"vayulok_monthly_rollback_failed","error_type":"%s"}', type(exc).__name__
        )
def _enforce_monthly_sku_cap(
    operation: str, payload: Mapping[str, Any]
) -> Optional[tuple[str, str, int]]:
    """Count cache-miss upstream requests against Google Maps Platform India free-tier ceilings.

    Returns a (family, month, units) reservation to pass to _rollback_monthly_sku if the
    upstream call fails, or None when nothing was reserved.
    """
    if not _monthly_sku_enforced() or not DAILY_CAP_TABLE:
        return None
    family, units, limit = _sku_family_and_cost(operation, payload)
    if not family or units <= 0:
        return None
    now = int(time.time())
    dt_utc = dt.datetime.fromtimestamp(now, dt.timezone.utc)
    month_key = dt_utc.strftime("%Y%m")
    retry_after = _seconds_until_next_utc_month(now)
    try:
        current = _add_monthly_units(family, month_key, units, now)
    except Exception as exc:  # noqa: BLE001
        logging.getLogger(__name__).error(
            '{"event":"vayulok_monthly_cap_unavailable","error_type":"%s"}', type(exc).__name__
        )
        raise SpendCapUnavailable() from None
    if current > limit:
        _rollback_monthly_sku((family, month_key, units))
        raise MonthlyCapExceeded(retry_after)
    return (family, month_key, units)
def _enforce_daily_caps(event: Mapping[str, Any]) -> None:
    """Count this request against the per-IP (hashed) and global per-UTC-day caps.

    Raises SpendCapExceeded beyond a cap and SpendCapUnavailable if the counter
    cannot be read or written (fail closed: no provider spend without a count).
    """
    now = int(time.time())
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    retry_after = 86400 - (now % 86400)
    ip_hash = _hashed_ip(_source_ip(event))
    try:
        # Global first: a request refused by the global cap does not consume IP budget.
        if _bump(f"vayulok-env:global:{day}", now) > DAILY_GLOBAL_CAP:
            raise SpendCapExceeded(retry_after)
        if _bump(f"vayulok-env:ip:{ip_hash}:{day}", now) > DAILY_IP_CAP:
            raise SpendCapExceeded(retry_after)
    except SpendCapExceeded:
        raise
    except Exception as exc:  # noqa: BLE001
        logging.getLogger(__name__).error(
            '{"event":"vayulok_cap_unavailable","error_type":"%s"}', type(exc).__name__
        )
        raise SpendCapUnavailable() from None


def _request_origin(event: Mapping[str, Any]) -> str:
    headers = event.get("headers") or {}
    return str(headers.get("origin") or headers.get("Origin") or "").strip()


def _origin_allowed(event: Mapping[str, Any]) -> bool:
    origin = _request_origin(event)
    if not origin:
        return False
    try:
        parsed = urllib.parse.urlsplit(origin)
        port = parsed.port
    except ValueError:
        return False
    if parsed.scheme != "https" or parsed.username or parsed.password:
        return False
    if port not in (None, 443) or parsed.path or parsed.query or parsed.fragment:
        return False
    host = (parsed.hostname or "").lower().rstrip(".")
    return host == "wecare.digital" or host.endswith(".wecare.digital")


class ClientRateLimited(RuntimeError):
    def __init__(self, retry_after: int) -> None:
        super().__init__("client rate limit reached")
        self.retry_after = max(1, int(retry_after))


class RateLimitUnavailable(RuntimeError):
    pass


_ddb_client = None


def _client_ip(event: Mapping[str, Any]) -> str:
    rc = event.get("requestContext") or {}
    ip = (rc.get("http") or {}).get("sourceIp") or (rc.get("identity") or {}).get("sourceIp")
    return str(ip or "unknown")


def _consume_client_budget(event: Mapping[str, Any]) -> None:
    """Fail-closed fixed-window cap per client IP (hashed, never stored raw).

    One atomic conditional UpdateItem per request. Any store problem raises
    RateLimitUnavailable so the caller refuses instead of spending provider quota.
    """
    global _ddb_client
    if not RATE_LIMIT_TABLE:
        raise RateLimitUnavailable("VAYULOK_RATE_LIMIT_TABLE is not set")
    now = int(time.time())
    window_start = now - (now % RATE_LIMIT_WINDOW)
    window_end = window_start + RATE_LIMIT_WINDOW
    digest = hashlib.sha256(_client_ip(event).encode("utf-8")).hexdigest()
    try:
        if _ddb_client is None:
            _ddb_client = boto3.client("dynamodb", region_name=REGION)
        _ddb_client.update_item(
            TableName=RATE_LIMIT_TABLE,
            Key={"pk": {"S": f"{digest}#{window_start}"}},
            UpdateExpression="ADD hits :one SET expires_at = :exp",
            ConditionExpression="attribute_not_exists(hits) OR hits < :max",
            ExpressionAttributeValues={
                ":one": {"N": "1"},
                ":max": {"N": str(RATE_LIMIT_MAX)},
                ":exp": {"N": str(window_end + 3600)},
            },
        )
    except Exception as exc:  # noqa: BLE001
        code = getattr(exc, "response", {}).get("Error", {}).get("Code")
        if code == "ConditionalCheckFailedException":
            raise ClientRateLimited(window_end - now) from exc
        logger.error("vayulok rate-limit store failure: %s", type(exc).__name__)
        raise RateLimitUnavailable(type(exc).__name__) from exc


def _response(event: Mapping[str, Any], status: int, body: Any) -> Dict[str, Any]:
    headers = {
        "Content-Type": "application/json; charset=utf-8",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Allow-Methods": "POST,OPTIONS",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Vary": "Origin",
    }
    if _origin_allowed(event):
        headers["Access-Control-Allow-Origin"] = _request_origin(event)
    return {
        "statusCode": status,
        "headers": headers,
        "body": "" if status == 204 else json.dumps(body, ensure_ascii=False),
    }


def _method_path(event: Mapping[str, Any]) -> tuple[str, str]:
    rc = event.get("requestContext") or {}
    http = rc.get("http") or {}
    method = str(http.get("method") or event.get("httpMethod") or "GET").upper()
    path = str(http.get("path") or event.get("rawPath") or event.get("path") or "/")
    # HTTP API custom-domain rewrites may still surface the deployed stage prefix
    # (for example /prod/vayulok/environment) in requestContext.http.path. Normalize
    # only the exact requestContext stage prefix so routing stays strict.
    stage = str(rc.get("stage") or "").strip("/")
    if stage and path.startswith(f"/{stage}/"):
        path = path[len(stage) + 1 :]
    return method, path.rstrip("/") or "/"


def _body(event: Mapping[str, Any]) -> Dict[str, Any]:
    raw: Any = event.get("body") or "{}"
    if isinstance(raw, dict):
        # Direct synthetic/internal envelopes must obey the same body-size limit.
        try:
            size = len(json.dumps(raw, ensure_ascii=False, allow_nan=False).encode("utf-8"))
        except (TypeError, ValueError, UnicodeError) as exc:
            raise ValueError("invalid JSON body") from exc
        if size > MAX_REQUEST_BYTES:
            raise ValueError("request body too large")
        return raw
    if not isinstance(raw, str):
        raise ValueError("body must be JSON")
    encoded = raw.encode("utf-8")
    if len(encoded) > MAX_REQUEST_BYTES:
        raise ValueError("request body too large")
    if event.get("isBase64Encoded"):
        try:
            encoded = base64.b64decode(encoded, validate=True)
        except Exception as exc:
            raise ValueError("invalid base64 body") from exc
        if len(encoded) > MAX_REQUEST_BYTES:
            raise ValueError("request body too large")
    try:
        parsed = json.loads(encoded.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid JSON body") from exc
    if not isinstance(parsed, dict):
        raise ValueError("body must be an object")
    return parsed


def _number(value: Any, name: str) -> float:
    if isinstance(value, bool):
        raise ValueError(f"{name} must be a number")
    try:
        out = float(value)
    except (TypeError, ValueError, OverflowError) as exc:
        raise ValueError(f"{name} must be a number") from exc
    if not math.isfinite(out):
        raise ValueError(f"{name} must be finite")
    return out


def _location(payload: Mapping[str, Any]) -> tuple[float, float]:
    lat = _number(payload.get("latitude"), "latitude")
    lng = _number(payload.get("longitude"), "longitude")
    if not (WORLD_BOUNDS["south"] <= lat <= WORLD_BOUNDS["north"]):
        raise ValueError("latitude outside world bounds")
    if not (WORLD_BOUNDS["west"] <= lng <= WORLD_BOUNDS["east"]):
        raise ValueError("longitude outside world bounds")
    return lat, lng


def _route_locations(
    payload: Mapping[str, Any],
) -> tuple[tuple[float, float], tuple[float, float]]:
    origin = {
        "latitude": payload.get("originLatitude"),
        "longitude": payload.get("originLongitude"),
    }
    destination = {
        "latitude": payload.get("destinationLatitude"),
        "longitude": payload.get("destinationLongitude"),
    }
    return _location(origin), _location(destination)


def _region_code(payload: Mapping[str, Any]) -> str:
    value = payload.get("regionCode")
    if value in (None, ""):
        return ""
    if not isinstance(value, str):
        raise ValueError("regionCode must be a string")
    value = value.strip()
    if len(value) != 2 or not value.isascii() or not value.isalpha():
        raise ValueError("regionCode must be a 2-letter country code")
    return value.upper()


def _language_code(payload: Mapping[str, Any]) -> str:
    value = payload.get("languageCode")
    if value in (None, ""):
        return "en"
    if not isinstance(value, str):
        raise ValueError("languageCode must be a string")
    clean = value.strip().lower().split("-")[0]
    if clean not in SUPPORTED_LANGUAGES:
        raise ValueError("unsupported languageCode")
    return clean


def _local_aqi_override(region_code: str) -> Dict[str, Any]:
    return (
        {"customLocalAqis": [{"regionCode": "IN", "aqi": "ind_cpcb"}]}
        if region_code == "IN"
        else {}
    )


def _page_token(payload: Mapping[str, Any]) -> str:
    value = payload.get("pageToken")
    if value in (None, ""):
        return ""
    if not isinstance(value, str) or not _PAGE_TOKEN_RE.match(value):
        raise ValueError("invalid pageToken")
    return value


def _history_hours(payload: Mapping[str, Any]) -> int:
    value = payload.get("hours", 24)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("invalid history range")
    if value not in (24, 168, 720):
        raise ValueError("history range must be 24, 168 or 720 hours")
    return int(value)


def _weather_forecast_hours(payload: Mapping[str, Any]) -> int:
    value = payload.get("hours", 48)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("invalid forecast range")
    if value not in (24, 48, 72, 96, 240):
        raise ValueError("invalid forecast range")
    if _region_code(payload) in ("JP", "KR") and value > 72:
        raise ValueError("forecast range exceeds regional coverage")
    return int(value)


def _grid_size(payload: Mapping[str, Any]) -> int:
    value = payload.get("gridSize", 5)
    if value not in (3, 5):
        raise ValueError("gridSize must be 3 or 5")
    # Hard cap: 3x3 (9 upstream points) regardless of the requested size.
    return min(int(value), 3)


def _validate_payload_fields(operation: str, payload: Mapping[str, Any]) -> None:
    allowed = OPERATION_FIELDS[operation]
    unexpected = sorted(str(key) for key in payload.keys() if key not in allowed)
    if unexpected:
        raise ValueError(f"unexpected field(s): {', '.join(unexpected)}")


def _google_key() -> str:
    now = time.monotonic()
    if _key_cache["loaded"]:
        age = now - float(_key_cache.get("loaded_at") or 0.0)
        if age < KEY_CACHE_TTL_SECONDS:
            return _key_cache["key"]
        _key_cache.update({"loaded": False, "key": "", "loaded_at": 0.0})

    key = ""
    resolved_from = ""
    failure = ""
    try:
        raw = _secrets().get_secret_value(SecretId=GOOGLE_SECRET_NAME)
        data = json.loads(raw.get("SecretString") or "{}")
        if isinstance(data, dict):
            value = str(data.get(GOOGLE_SECRET_FIELD) or "").strip()
            if value:
                key = value
                resolved_from = GOOGLE_SECRET_FIELD
        if not key:
            failure = "missing_server_key_field"
    except Exception as exc:
        failure = type(exc).__name__

    if failure:
        logger.warning(
            json.dumps({"event": "vayulok_google_key_unavailable", "reason": failure})
        )
    elif resolved_from:
        logger.info(
            json.dumps(
                {"event": "vayulok_google_key_resolved", "field": resolved_from}
            )
        )

    # SUCCESS ONLY. Caching the failure path turned one transient GetSecretValue
    # throttle - or a single AccessDeniedException during the provisioning window,
    # before kms:Decrypt is in place - into a warm container that answers 503
    # provider_unavailable for the rest of its life, with no retry. Leaving the
    # cache untouched on failure costs one extra Secrets Manager read per request
    # while the fault lasts and recovers on its own when it clears.
    #
    # The read-side check above stays `_key_cache["loaded"]` rather than a
    # truthiness test on the key: test_missing_server_key_degrades_to_503_without_
    # exposing_detail seeds {"loaded": True, "key": ""} to pin the 503 without a
    # boto3 call, and a truthiness check would send that test to the network.
    if key:
        _key_cache.update({"loaded": True, "key": key, "loaded_at": now})
    return key


def _query(url: str, params: Mapping[str, Any]) -> str:
    clean = {key: value for key, value in params.items() if value not in (None, "")}
    return url + "?" + urllib.parse.urlencode(clean)


def _google_json(
    url: str,
    *,
    method: str = "GET",
    body: Optional[Mapping[str, Any]] = None,
    field_mask: str = "",
) -> Dict[str, Any]:
    provider_method = _provider_method(url)
    wait = _provider_wait(provider_method)
    if wait:
        raise ProviderRateLimited(wait)
    key = _google_key()
    if not key:
        raise ProviderUnavailable("server Google key unavailable")

    data = None if body is None else json.dumps(body).encode("utf-8")
    headers = {"Accept": "application/json"}
    if url.startswith("https://maps.googleapis.com/maps/api/"):
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}key={urllib.parse.quote(key, safe='')}"
    else:
        headers["X-Goog-Api-Key"] = key
    if field_mask:
        headers["X-Goog-FieldMask"] = field_mask
    if data is not None:
        headers["Content-Type"] = "application/json; charset=utf-8"

    request = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=GOOGLE_TIMEOUT_SECONDS) as response:
            raw = response.read(MAX_UPSTREAM_BYTES + 1)
    except urllib.error.HTTPError as exc:
        logger.warning(json.dumps({
            "event": "vayulok_google_http_error",
            "method": provider_method,
            "status": int(exc.code),
        }))
        if exc.code == 429:
            # A quota may be daily rather than a short throttle. Do not retry or
            # switch providers; suppress repeat attempts in this warm process.
            retry_after = PROVIDER_COOLDOWN_SECONDS
            raw_retry = (exc.headers or {}).get("Retry-After", "")
            if str(raw_retry).isdigit():
                retry_after = max(retry_after, min(86400, int(raw_retry)))
            _provider_pause(provider_method, retry_after)
            raise ProviderRateLimited(retry_after) from None
        raise ProviderFailure(502) from None
    except Exception as exc:
        logger.warning(
            json.dumps(
                {
                    "event": "vayulok_google_transport_error",
                    "method": provider_method,
                    "errorType": type(exc).__name__,
                }
            )
        )
        raise ProviderFailure(502) from None

    if len(raw) > MAX_UPSTREAM_BYTES:
        logger.warning(
            json.dumps(
                {"event": "vayulok_google_response_too_large", "bytes": len(raw)}
            )
        )
        raise ProviderFailure(502)

    try:
        parsed = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        raise ProviderFailure(502) from None
    if not isinstance(parsed, dict):
        raise ProviderFailure(502)
    return parsed


def _air_current(lat: float, lng: float, region_code: str = "", lang: str = "en") -> Dict[str, Any]:
    body: Dict[str, Any] = {
        "location": {"latitude": lat, "longitude": lng},
        # POLLUTANT_ADDITIONAL_INFO keeps the current pollutant Sources / Effects popovers.
        "extraComputations": [
            "POLLUTANT_CONCENTRATION",
            "LOCAL_AQI",
            "HEALTH_RECOMMENDATIONS",
            "DOMINANT_POLLUTANT_CONCENTRATION",
            "POLLUTANT_ADDITIONAL_INFO",
        ],
        "languageCode": lang,
        "universalAqi": True,
    }
    body.update(_local_aqi_override(region_code))
    return _google_json(f"{AIR_BASE}/currentConditions:lookup", method="POST", body=body)


def _air_grid(lat: float, lng: float, grid_size: int) -> Dict[str, Any]:
    # Resolve once before worker threads so the first grid request cannot race four
    # Secrets Manager reads on a cold container.
    if not _google_key():
        raise ProviderUnavailable("server Google key unavailable")

    # The client chooses only 3x3 vs 5x5. Span, cell coordinates, provider request
    # body and max 25 samples are server-owned, so one public call cannot be turned
    # into an arbitrary fan-out proxy.
    span = 0.04
    half = (grid_size - 1) / 2
    cells = [
        (
            lat + ((row - half) / max(1, half)) * span,
            lng + ((col - half) / max(1, half)) * span,
        )
        for row in range(grid_size)
        for col in range(grid_size)
    ][:25]

    def one(cell: tuple[float, float]) -> Dict[str, Any]:
        cell_lat, cell_lng = cell
        # Clamp edge cells to valid world coordinates.
        cell_lat = min(max(cell_lat, WORLD_BOUNDS["south"]), WORLD_BOUNDS["north"])
        cell_lng = min(max(cell_lng, WORLD_BOUNDS["west"]), WORLD_BOUNDS["east"])
        try:
            data = _air_current(cell_lat, cell_lng)
            return {"latitude": cell_lat, "longitude": cell_lng, "data": data}
        except ProviderFailure:
            return {"latitude": cell_lat, "longitude": cell_lng, "data": None}

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        samples = list(pool.map(one, cells))
    return {"samples": samples}


def _route_drive(payload: Mapping[str, Any]) -> Dict[str, Any]:
    (origin_lat, origin_lng), (destination_lat, destination_lng) = _route_locations(
        payload
    )
    request_body = {
        "origin": {
            "location": {
                "latLng": {"latitude": origin_lat, "longitude": origin_lng}
            }
        },
        "destination": {
            "location": {
                "latLng": {
                    "latitude": destination_lat,
                    "longitude": destination_lng,
                }
            }
        },
        "travelMode": "DRIVE",
        # Keep this on Compute Routes Essentials (India): no traffic-aware routing,
        # tolls, two-wheeler or other higher-SKU features.
        "routingPreference": "TRAFFIC_UNAWARE",
        "computeAlternativeRoutes": False,
        "units": "METRIC",
    }
    return _google_json(
        f"{ROUTES_BASE}:computeRoutes",
        method="POST",
        body=request_body,
        field_mask="routes.duration,routes.distanceMeters",
    )


def _cache_key(operation: str, payload: Mapping[str, Any]) -> str:
    if operation == "place_autocomplete":
        q = str(payload.get("query") or "").strip().lower()[:120]
        if len(q) < 2:
            raise ValueError("query too short")
        return json.dumps({"operation": operation, "q": q, "lang": _language_code(payload)}, sort_keys=True, separators=(",", ":"))
    if operation == "geocode":
        pid = str(payload.get("placeId") or "").strip()[:300]
        addr = str(payload.get("address") or "").strip().lower()[:200]
        if not pid and not addr:
            raise ValueError("placeId or address required")
        return json.dumps({"operation": operation, "placeId": pid, "address": addr}, sort_keys=True, separators=(",", ":"))
    if operation == "climate_chat":
        return json.dumps({"operation": operation, "nonce": time.monotonic_ns()}, separators=(",", ":"))
    if operation == "elevation":
        lat, lng = _location(payload)
        return json.dumps({"operation": operation, "lat": round(lat, 2), "lng": round(lng, 2)}, sort_keys=True, separators=(",", ":"))
    if operation == "nearby_places":
        lat, lng = _location(payload)
        cat = str(payload.get("category") or "park").strip().lower()
        if cat not in {"park", "hospital"}:
            raise ValueError("category must be park or hospital")
        return json.dumps({"operation": operation, "lat": round(lat, 2), "lng": round(lng, 2), "cat": cat}, sort_keys=True, separators=(",", ":"))
    if operation == "route_drive":
        (origin_lat, origin_lng), (destination_lat, destination_lng) = _route_locations(
            payload
        )
        material = {
            "operation": operation,
            "originLatitude": round(origin_lat, 5),
            "originLongitude": round(origin_lng, 5),
            "destinationLatitude": round(destination_lat, 5),
            "destinationLongitude": round(destination_lng, 5),
        }
    else:
        # Validate the unrounded values and every operation-specific field before
        # looking up a cache entry. A malformed request must never alias a valid
        # rounded key or bypass the regional forecast limit on a cache hit.
        lat, lng = _location(payload)
        region = _region_code(payload)
        lang = _language_code(payload)
        precision = 2 if operation == "air_grid" or os.environ.get("VAYULOK_COARSE_CACHE_GRID", "1").strip().lower() not in {"0", "false", "no", "off"} else 4
        hours = None
        page_token = ""
        if operation in ("weather_hourly", "weather_minutes"):
            hours = _weather_forecast_hours(payload) if operation == "weather_hourly" else None
            page_token = _page_token(payload)
        elif operation == "air_history":
            hours, page_token = _history_hours(payload), _page_token(payload)
        material = {
            "operation": operation,
            "latitude": round(lat, precision),
            "longitude": round(lng, precision),
            "regionCode": region,
            "hours": hours,
            "pageToken": page_token,
        }
        if operation == "air_forecast":
            # The upstream window starts at the next UTC hour; key on it so a cached
            # window is never served for a different one.
            material["window"] = int(time.time() // 3600) + 1
        if lang != "en" and operation != "weather_minutes":
            material["languageCode"] = lang
        if operation == "air_grid":
            material["gridSize"] = _grid_size(payload)
    return json.dumps(material, sort_keys=True, separators=(",", ":"))


def _shared_cache_id(cache_key: str) -> str:
    return SHARED_CACHE_PREFIX + hashlib.sha256(cache_key.encode("utf-8")).hexdigest()[:40]


def _ddb_cache_get(cache_key: str) -> Optional[Dict[str, Any]]:
    """Fail-open shared DynamoDB read-through cache across Lambda containers."""
    if not DAILY_CAP_TABLE:
        return None
    try:
        resp = _ddb().get_item(
            TableName=DAILY_CAP_TABLE,
            Key={"id": {"S": _shared_cache_id(cache_key)}},
            ProjectionExpression="payloadJson, lastUpdatedAt",
        )
        item = resp.get("Item") or {}
        exp = int((item.get("lastUpdatedAt") or {}).get("N", "0"))
        raw = (item.get("payloadJson") or {}).get("S")
        if not raw or exp <= int(time.time()):
            return None
        parsed = json.loads(raw)
        return parsed if isinstance(parsed, dict) else None
    except Exception:  # noqa: BLE001 - cache outage must never fail live readings
        return None


def _ddb_cache_put(cache_key: str, encoded: str, ttl_seconds: int) -> None:
    """Fail-open write to the shared DynamoDB cache; skips oversized items."""
    if not DAILY_CAP_TABLE or len(encoded.encode("utf-8")) > SHARED_CACHE_MAX_BYTES:
        return
    try:
        _ddb().put_item(
            TableName=DAILY_CAP_TABLE,
            Item={
                "id": {"S": _shared_cache_id(cache_key)},
                "payloadJson": {"S": encoded},
                "channel": {"S": "vayulok-cache"},
                "lastUpdatedAt": {"N": str(int(time.time()) + ttl_seconds)},
            },
        )
    except Exception:  # noqa: BLE001 - cache write failure must never fail live readings
        pass


def _local_cache_put(key: str, data: Any, size: int, ttl_seconds: float) -> None:
    """Bounded insert into the process-local cache (entry-count and total-byte limits)."""
    if size > MAX_RESPONSE_CACHE_BYTES // 4:
        return
    _response_cache.pop(key, None)
    while _response_cache and (
        len(_response_cache) >= MAX_RESPONSE_CACHE_ENTRIES
        or sum(entry["bytes"] for entry in _response_cache.values()) + size > MAX_RESPONSE_CACHE_BYTES
    ):
        _response_cache.pop(min(_response_cache, key=lambda k: _response_cache[k]["expires"]))
    _response_cache[key] = {"expires": time.monotonic() + ttl_seconds, "bytes": size, "data": data}
def _log_upstream(operation: str, payload: Mapping[str, Any], cache: str) -> None:
    family = _sku_family_and_cost(operation, payload)[0] or "none"
    logger.info(json.dumps({"metric": "vayulok_upstream", "op": operation, "cache": cache, "family": family}))
def _cached_dispatch(operation: str, payload: Mapping[str, Any]) -> Dict[str, Any]:
    if operation == "snapshot":
        return _snapshot(payload)
    ttl = CACHE_TTLS.get(operation, 0)
    key = _cache_key(operation, payload)
    now = time.monotonic()
    # Bound the process-local cache across arbitrary locations and pages.
    for expired in [k for k, entry in _response_cache.items() if entry["expires"] <= now]:
        _response_cache.pop(expired, None)
    cached = _response_cache.get(key)
    if ttl and cached:
        _log_upstream(operation, payload, "hit")
        return cached["data"]
    if ttl:
        shared = _ddb_cache_get(key)
        if shared is not None:
            encoded = json.dumps(shared, separators=(",", ":"), ensure_ascii=False)
            size = len(encoded.encode("utf-8"))
            _local_cache_put(key, shared, size, min(ttl, 300))
            _log_upstream(operation, payload, "hit")
            return shared
    if ttl:
        for expired in [k for k, entry in _negative_cache.items() if entry[0] <= now]:
            _negative_cache.pop(expired, None)
        neg = _negative_cache.get(key)
        if neg and neg[0] > now:
            _log_upstream(operation, payload, "neg_hit")
            raise ProviderFailure(neg[1])
    # Count against monthly India free-tier SKU budget only on cache misses.
    reservation = _enforce_monthly_sku_cap(operation, payload)
    _log_upstream(operation, payload, "miss")
    try:
        data = _dispatch(operation, payload)
    except ProviderFailure as exc:
        _rollback_monthly_sku(reservation)
        if ttl and exc.status in (400, 404):
            while len(_negative_cache) >= MAX_NEGATIVE_CACHE_ENTRIES:
                _negative_cache.pop(min(_negative_cache, key=lambda k: _negative_cache[k][0]))
            _negative_cache[key] = (time.monotonic() + NEGATIVE_CACHE_TTL_SECONDS, exc.status)
        raise
    except Exception:
        # The upstream call failed, so it should not use up monthly free-tier budget.
        _rollback_monthly_sku(reservation)
        raise
    if ttl:
        encoded = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
        size = len(encoded.encode("utf-8"))
        _local_cache_put(key, data, size, ttl)
        _ddb_cache_put(key, encoded, ttl)
    return data


def _snapshot(payload: Mapping[str, Any]) -> Dict[str, Any]:
    """Combined current air + current weather + 6-hour rain nowcast in one round-trip."""
    lat, lng = _location(payload)
    region = _region_code(payload)
    lang = _language_code(payload)
    # Warm key cache once before spawning worker threads.
    _google_key()
    base_req: Dict[str, Any] = {"latitude": lat, "longitude": lng}
    if region:
        base_req["regionCode"] = region
    if lang != "en":
        base_req["languageCode"] = lang
    out: Dict[str, Any] = {}
    errors: Dict[str, str] = {}

    def fetch_one(op: str) -> tuple[str, Optional[Dict[str, Any]], str]:
        try:
            return op, _cached_dispatch(op, {**base_req, "operation": op}), ""
        except ProviderRateLimited:
            return op, None, "rate_limited"
        except ProviderUnavailable:
            return op, None, "unavailable"
        except ProviderFailure:
            return op, None, "failed"

    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        for op, data, err in pool.map(fetch_one, ("air_current", "weather_current", "weather_minutes")):
            out[op] = data
            if err:
                errors[op] = err
    out["partial"] = bool(errors)
    if errors:
        out["errors"] = errors
    return out


def _dispatch(operation: str, payload: Mapping[str, Any]) -> Dict[str, Any]:
    if operation == "route_drive":
        return _route_drive(payload)
    if operation == "elevation":
        lat, lng = _location(payload)
        return _google_json(_query("https://maps.googleapis.com/maps/api/elevation/json", {"locations": f"{lat:.5f},{lng:.5f}"}))
    if operation == "nearby_places":
        lat, lng = _location(payload)
        cat = str(payload.get("category") or "park").strip().lower()
        if cat not in {"park", "hospital"}:
            raise ValueError("category must be park or hospital")
        included = ["park", "national_park"] if cat == "park" else ["hospital"]
        raw_places = _google_json(
            "https://places.googleapis.com/v1/places:searchNearby",
            method="POST",
            body={
                "includedTypes": included,
                "maxResultCount": 5,
                "rankPreference": "DISTANCE",
                "locationRestriction": {"circle": {"center": {"latitude": lat, "longitude": lng}, "radius": 5000.0}},
            },
            field_mask="places.displayName,places.location,places.primaryType,places.googleMapsUri",
        )
        items = []
        for row in raw_places.get("places") or []:
            loc = row.get("location") or {}
            items.append({
                "name": str(((row.get("displayName") or {}).get("text")) or "Place"),
                "primaryType": str(row.get("primaryType") or cat),
                "lat": loc.get("latitude"),
                "lng": loc.get("longitude"),
                "mapUrl": str(row.get("googleMapsUri") or ""),
            })
        return {"category": cat, "places": items}
    if operation == "place_autocomplete":
        q = str(payload.get("query") or "").strip()[:120]
        if len(q) < 2:
            raise ValueError("query too short")
        return _google_json(
            "https://places.googleapis.com/v1/places:autocomplete",
            method="POST",
            body={"input": q, "includedRegionCodes": ["in"], "languageCode": _language_code(payload)},
        )
    if operation == "geocode":
        pid = str(payload.get("placeId") or "").strip()[:300]
        addr = str(payload.get("address") or "").strip()[:200]
        if not pid and not addr:
            raise ValueError("placeId or address required")
        params = {"place_id": pid} if pid else {"address": addr, "region": "in"}
        return _google_json(_query("https://maps.googleapis.com/maps/api/geocode/json", params))

    lat, lng = _location(payload)
    region_code = _region_code(payload)
    lang = _language_code(payload)

    if operation == "air_current":
        return _air_current(lat, lng, region_code, lang)

    if operation == "air_grid":
        return _air_grid(lat, lng, _grid_size(payload))

    if operation == "weather_current":
        return _google_json(
            _query(
                f"{WEATHER_BASE}/currentConditions:lookup",
                {
                    "location.latitude": lat,
                    "location.longitude": lng,
                    "unitsSystem": "METRIC",
                    "languageCode": lang,
                },
            )
        )

    if operation == "weather_minutes":
        # forecast/minutes:lookup supports India (24 x 15-min segments, 6 hours) and
        # rejects languageCode with HTTP 400. Never send languageCode on this endpoint.
        token = _page_token(payload)
        params: Dict[str, Any] = {
            "location.latitude": lat,
            "location.longitude": lng,
            "unitsSystem": "METRIC",
        }
        if token:
            params["pageToken"] = token
        return _google_json(_query(f"{WEATHER_BASE}/forecast/minutes:lookup", params))

    if operation == "weather_hourly":
        token = _page_token(payload)
        data = _google_json(
            _query(
                f"{WEATHER_BASE}/forecast/hours:lookup",
                {
                    "location.latitude": lat,
                    "location.longitude": lng,
                    "hours": _weather_forecast_hours(payload),
                    "pageSize": 24,
                    "unitsSystem": "METRIC",
                    "languageCode": lang,
                    "pageToken": token,
                },
            )
        )
        # Gateway capability metadata, not a weather reading. Clients using the
        # old live alias retain the working 48-hour forecast until this is deployed.
        data["gatewayCapabilities"] = {
            "hourlyForecastHours": [24, 48, 72] if region_code in ("JP", "KR") else [24, 48, 96, 240]
        }
        return data

    if operation == "weather_daily":
        return _google_json(
            _query(
                f"{WEATHER_BASE}/forecast/days:lookup",
                {
                    "location.latitude": lat,
                    "location.longitude": lng,
                    "days": 10,
                    "pageSize": 10,
                    "unitsSystem": "METRIC",
                    "languageCode": lang,
                },
            )
        )

    if operation == "weather_history":
        return _google_json(
            _query(
                f"{WEATHER_BASE}/history/hours:lookup",
                {
                    "location.latitude": lat,
                    "location.longitude": lng,
                    "hours": 24,
                    "pageSize": 24,
                    "unitsSystem": "METRIC",
                    "languageCode": lang,
                },
            )
        )

    if operation == "weather_alerts":
        if region_code and region_code not in WEATHER_ALERT_REGION_CODES:
            return {
                "weatherAlerts": [],
                "regionCode": region_code,
                "alertStatus": "unsupported",
            }
        data = _google_json(
            _query(
                f"{WEATHER_BASE}/publicAlerts:lookup",
                {
                    "location.latitude": lat,
                    "location.longitude": lng,
                    "languageCode": "en",
                },
            )
        )
        rows = data.get("weatherAlerts")
        data["alertStatus"] = "active" if isinstance(rows, list) and rows else "none"
        return data

    if operation == "air_forecast":
        now = dt.datetime.now(dt.timezone.utc)
        start = now.replace(minute=0, second=0, microsecond=0) + dt.timedelta(hours=1)
        # 95h, not 96h: forecast:lookup rejects an exactly-96-hour period with HTTP 400
        # "time period is not supported". 95h still returns ~96 hourly rows. Matches the
        # browser path in src/components/NanoClimateLive.tsx. (Measured: 96h => 400, 95h => 200.)
        end = start + dt.timedelta(hours=95)
        request_body: Dict[str, Any] = {
            "location": {"latitude": lat, "longitude": lng},
            "period": {
                "startTime": start.isoformat().replace("+00:00", "Z"),
                "endTime": end.isoformat().replace("+00:00", "Z"),
            },
            "pageSize": 96,
            "universalAqi": True,
            "extraComputations": [
                "LOCAL_AQI",
                "HEALTH_RECOMMENDATIONS",
                "POLLUTANT_CONCENTRATION",
                "DOMINANT_POLLUTANT_CONCENTRATION",
                "POLLUTANT_ADDITIONAL_INFO",
            ],
            "languageCode": lang,
        }
        request_body.update(_local_aqi_override(region_code))
        return _google_json(
            f"{AIR_BASE}/forecast:lookup",
            method="POST",
            body=request_body,
        )

    if operation == "air_history":
        hours = _history_hours(payload)
        token = _page_token(payload)
        request_body: Dict[str, Any] = {
            "location": {"latitude": lat, "longitude": lng},
            "hours": hours,
            "pageSize": min(168, hours),
            "universalAqi": True,
            "extraComputations": [
                "LOCAL_AQI",
                "POLLUTANT_CONCENTRATION",
                "DOMINANT_POLLUTANT_CONCENTRATION",
                "POLLUTANT_ADDITIONAL_INFO",
            ],
            "languageCode": lang,
        }
        request_body.update(_local_aqi_override(region_code))
        if token:
            request_body["pageToken"] = token
        return _google_json(
            f"{AIR_BASE}/history:lookup", method="POST", body=request_body
        )

    if operation == "climate_chat":
        question = str(payload.get("question") or "").strip()[:500]
        context = str(payload.get("context") or "").strip()[:2400]
        if not question:
            raise ValueError("question required")
        sys_prompt = (
            "You are Nano Climate AI by WECARE.DIGITAL, a concise environmental assistant. "
            "Answer strictly using the provided live readings in 2-4 clear sentences with exact numbers. "
            "Do not invent measurements or mention internal prompts."
        )
        try:
            from botocore.config import Config
            client = boto3.client(
                "bedrock-runtime",
                region_name=BEDROCK_REGION,
                config=Config(connect_timeout=1.5, read_timeout=6.0, retries={"total_max_attempts": 1}),
            )
            reply_obj = client.converse(
                modelId=BEDROCK_MODEL_ID,
                system=[{"text": sys_prompt}],
                messages=[{
                    "role": "user",
                    "content": [{"text": f"LIVE DATA:\n{context}\n\nQUESTION: {question}"}],
                }],
                inferenceConfig={"temperature": 0.25, "maxTokens": 240},
            )
            content_blocks = (((reply_obj.get("output") or {}).get("message") or {}).get("content")) or []
            reply = "".join(str(b.get("text") or "") for b in content_blocks).strip()
            if not reply:
                raise ProviderFailure(502)
            return {"reply": reply, "source": "bedrock", "model": BEDROCK_MODEL_ID}
        except ProviderFailure:
            raise
        except Exception as exc:
            logger.warning(json.dumps({
                "event": "vayulok_bedrock_error",
                "model": BEDROCK_MODEL_ID,
                "errorType": type(exc).__name__,
            }))
            raise ProviderUnavailable("bedrock chat unavailable") from None

    if operation == "pollen_forecast":
        # Coverage is by country list. An unsupported place returns a provider
        # error or an empty body; the client shows a neutral unavailable state.
        return _google_json(
            _query(
                f"{POLLEN_BASE}/forecast:lookup",
                {
                    "location.latitude": lat,
                    "location.longitude": lng,
                    "days": 5,
                    "languageCode": "en",
                    "plantsDescription": "false",
                },
            )
        )

    raise ValueError("unsupported operation")


def handler(event: Dict[str, Any], context: Any) -> Dict[str, Any]:  # noqa: ARG001
    method, path = _method_path(event)
    if path not in ("/vayulok/environment", "/nano-climate/environment"):
        return _response(event, 404, {"error": "not_found"})

    if method == "OPTIONS":
        if not _origin_allowed(event):
            return _response(event, 403, {"error": "origin_not_allowed"})
        return _response(event, 204, {})

    if method != "POST":
        return _response(event, 405, {"error": "method_not_allowed"})

    # Before _body(), _google_key() and _dispatch(): an off-origin request cannot
    # make us read a secret or spend a provider request.
    if not _origin_allowed(event):
        return _response(event, 403, {"error": "origin_not_allowed"})

    try:
        payload = _body(event)
        operation = payload.get("operation")
        if not isinstance(operation, str) or operation not in OPERATIONS:
            raise ValueError("unsupported operation")
        _validate_payload_fields(operation, payload)
        # Hourly per-IP cap (fail closed), then the daily per-IP/global caps.
        _consume_client_budget(event)
        # After validation (malformed requests cost nothing) and before any
        # cache lookup, secret read or provider call.
        _enforce_daily_caps(event)
        return _response(event, 200, _cached_dispatch(operation, payload))
    except ValueError as exc:
        return _response(
            event, 400, {"error": "invalid_request", "detail": str(exc)}
        )
    except RateLimitUnavailable:
        return _response(event, 503, {"error": "provider_unavailable"})
    except ClientRateLimited as exc:
        response = _response(event, 429, {"error": "rate_limited", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except SpendCapExceeded as exc:
        response = _response(event, 429, {"error": "daily_cap_exceeded", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except MonthlyCapExceeded as exc:
        response = _response(event, 429, {"error": "monthly_cap_exceeded", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except SpendCapUnavailable:
        return _response(event, 503, {"error": "cap_unavailable"})
    except ProviderUnavailable:
        return _response(event, 503, {"error": "provider_unavailable"})
    except ProviderRateLimited as exc:
        response = _response(event, 429, {"error": "rate_limited", "retryAfterSeconds": exc.retry_after})
        response["headers"]["Retry-After"] = str(exc.retry_after)
        response["headers"]["Access-Control-Expose-Headers"] = "Retry-After"
        return response
    except ProviderFailure as exc:
        return _response(event, exc.status, {"error": "provider_failed"})
