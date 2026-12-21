"""WECARE.DIGITAL flight price alerts: the scheduled runner (PR13, OFF by default).

Invoked once a day by an EventBridge rule (created DISABLED by scripts/deploy_travel_alerts.py).
For each distinct saved search it makes one Amadeus Travel Builder call with number_of_results=1,
compares the lowest price in the alert's own currency with each alert's threshold, and emails
"a fare is below your amount" with a link back to the search page. The fare is read into memory,
compared and dropped: it is never stored, logged, emailed or returned.

Budget (fail closed): the runner has its own daily counter (TRAVEL_ALERTS_DAILY_CAP, default 50 calls)
and stops when the shared flight-search counter plus its own reaches 80% of TRAVEL_DAILY_GLOBAL_CAP.
It calls sequentially, backs off on HTTP 429 and on errors 123/126, and gives up for the day after
repeated rate limits. Design: docs/design/travel-price-alerts.md.
Only handler.py is packaged: stdlib plus boto3.
"""
import datetime as dt
import hashlib
import hmac
import html
import json
import logging
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

import boto3

logger = logging.getLogger()
logger.setLevel(logging.INFO)

REGION = os.environ.get("AWS_REGION", "us-east-1")
ALERTS_TABLE = os.environ.get("TRAVEL_ALERTS_TABLE", "stack-wecare-digital-TravelAlerts")
RATE_TABLE = os.environ.get("TRAVEL_DAILY_CAP_TABLE", "stack-wecare-digital-RateLimitTable")
PEPPER_SECRET = os.environ.get("TRAVEL_ALERTS_PEPPER_SECRET", "wecare/travel-alerts-pepper")
AMADEUS_SECRET = os.environ.get("AMADEUS_SECRET", "wecare/amadeus-travel-builder")
GATEWAY = os.environ.get("AMADEUS_GATEWAY_URL", "https://api.amadeus.com").rstrip("/")
CONFIGURATION_SET = os.environ.get("SES_CONFIGURATION_SET", "wecare-digital")
SENDER = os.environ.get("TRAVEL_ALERTS_SENDER", "one@wecare.digital")
SITE = "https://wecare.digital"
API = SITE + "/api"
SEARCH_PAGE = SITE + "/elsewhere/flight/"
TIMEOUT_SECONDS = 25.0
BACKOFF_SECONDS = (2, 5, 12)  # waits between tries of one search
MAX_RATE_LIMITED_SEARCHES = 3  # then stop for the day
RENOTIFY_SECONDS = 7 * 24 * 3600
MAX_NOTIFICATIONS = 3
BUDGET_STOP_PERCENT = 80
TTL_GRACE_SECONDS = 7 * 24 * 3600
CODE = re.compile(r"^\s*(\d{1,4})\b")

_ddb = None
_ses = None
_secrets = None
_cache: Dict[str, Any] = {}


def _enabled() -> bool:
    return os.environ.get("TRAVEL_ALERTS_ENABLED", "").strip().lower() in {"1", "true", "yes", "on"}


def _cap(name: str, default: int) -> int:
    try:
        value = int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


def _client(kind: str):
    global _ddb, _ses, _secrets
    if kind == "ddb":
        _ddb = _ddb or boto3.client("dynamodb", region_name=REGION)
        return _ddb
    if kind == "ses":
        _ses = _ses or boto3.client("sesv2", region_name=REGION)
        return _ses
    _secrets = _secrets or boto3.client("secretsmanager", region_name=REGION)
    return _secrets


def _secret(name: str) -> str:
    if name not in _cache:
        _cache[name] = _client("secrets").get_secret_value(SecretId=name)["SecretString"].strip()
    return _cache[name]


def _mac(label: str, *parts: str) -> str:
    pepper = _secret(PEPPER_SECRET)
    if len(pepper) < 32:
        raise RuntimeError("alerts pepper too short")
    return hmac.new(pepper.encode("utf-8"), "|".join((label,) + parts).encode("utf-8"), hashlib.sha256).hexdigest()


def unsubscribe_token(key: str, alert_id: str) -> str:
    return f"{key}.{alert_id}.{_mac('unsub', key, alert_id)[:32]}"


def _log(event: str, **fields: Any) -> None:
    """Counts and outcomes only: never an address, fare, threshold or token."""
    logger.info(json.dumps({"event": event, **fields}))


def _emf(metric: str, value: float = 1, unit: str = "Count") -> None:
    print(json.dumps({"_aws": {"Timestamp": int(time.time() * 1000), "CloudWatchMetrics": [{
        "Namespace": "WECARE/TravelAlerts", "Dimensions": [[]], "Metrics": [{"Name": metric, "Unit": unit}]}]},
        metric: value}), flush=True)


# ---- budget ----
class BudgetStop(Exception):
    """The own cap or the shared 80% line was reached, or a counter was unreadable."""


def _own_used(day: str) -> int:
    resp = _client("ddb").update_item(
        TableName=RATE_TABLE, Key={"id": {"S": f"travel-alerts:run:{day}"}},
        UpdateExpression="SET messageCount = if_not_exists(messageCount, :z) + :one, channel = :ch, "
                         "lastUpdatedAt = :exp, expiresAt = :exp",
        ExpressionAttributeValues={":z": {"N": "0"}, ":one": {"N": "1"}, ":ch": {"S": "travel-alerts"},
                                   ":exp": {"N": str(int(time.time()) + 3 * 86400)}},
        ReturnValues="UPDATED_NEW")
    return int(resp["Attributes"]["messageCount"]["N"])


def _shared_used(day: str) -> int:
    item = _client("ddb").get_item(TableName=RATE_TABLE, Key={"id": {"S": f"travel-flights:global:{day}"}}).get("Item")
    return int(item["messageCount"]["N"]) if item else 0


def reserve_call(day: str) -> None:
    """Reserve one upstream call or raise BudgetStop. The shared counter is read first so a stopped run spends nothing."""
    shared_cap = _cap("TRAVEL_DAILY_GLOBAL_CAP", 3000)
    try:
        shared = _shared_used(day)
        own = _own_used(day)
    except Exception as exc:  # noqa: BLE001
        _log("travel_alerts_budget_unavailable", error_type=type(exc).__name__)
        raise BudgetStop("unavailable") from None
    if own > _cap("TRAVEL_ALERTS_DAILY_CAP", 50):
        raise BudgetStop("own_cap")
    if (shared + own) * 100 >= BUDGET_STOP_PERCENT * shared_cap:
        raise BudgetStop("shared_80")


# ---- upstream ----
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: D401
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _get(path_and_query: str) -> Tuple[int, Any, Optional[str]]:
    if not GATEWAY.startswith("https://"):
        raise RuntimeError("AMADEUS_GATEWAY_URL must be https")
    request = urllib.request.Request(GATEWAY + path_and_query, headers={
        "X-API-Key": _secret(AMADEUS_SECRET), "Accept": "application/json"})
    try:
        with _opener.open(request, timeout=TIMEOUT_SECONDS) as reply:
            return reply.status, json.loads(reply.read().decode("utf-8")), reply.headers.get("Retry-After")
    except urllib.error.HTTPError as exc:
        retry = exc.headers.get("Retry-After") if exc.headers else None
        try:
            return exc.code, json.loads(exc.read().decode("utf-8")), retry
        except Exception:
            return exc.code, {}, retry
    except (urllib.error.URLError, TimeoutError, OSError):
        return 502, {}, None


def search_query(a: Dict[str, Any]) -> str:
    """Upstream query for one saved search. Explicit currency, so a price is always in the alert's currency."""
    return "/api/v3/search/?" + "&".join([
        # "+" (one airport) must reach the gateway as %2B, never as a space.
        "origins=" + urllib.parse.quote(a["origins"], safe=","), "destinations=" + urllib.parse.quote(a["destinations"], safe=","),
        "dates=" + a["dates"],
        "locale=en-IN", "flow=NETWORK", f"adults={a['adults']}", f"children={a['children']}",
        f"infants={a['infants']}", f"infants_with_seat={a.get('infantSeats', 0)}", f"travel_class={a['cabin']}",
        f"currency={urllib.parse.quote(a['currency'], safe='')}", "number_of_results=1",
        "disable_deep_links=TRUE"])


def _rate_limited(status: int, body: Any) -> bool:
    if status == 429:
        return True
    errors = body.get("errors") if isinstance(body, dict) else None
    if not isinstance(errors, dict):
        return False
    wholesale = CODE.match(str(errors.get("*", "")))
    if wholesale and wholesale.group(1) == "126":
        return True
    # 123 is per merchant: only worth a retry when it left us with no offers at all.
    any_123 = any((CODE.match(str(v)) or [None, ""])[1] == "123" for v in errors.values())
    return any_123 and not (body.get("results") or [])


def lowest_fare(body: Any, currency: str) -> Optional[float]:
    """Cheapest total in `currency`, in memory only. Other currencies and malformed rows are ignored."""
    best: Optional[float] = None
    for offer in (body.get("results") if isinstance(body, dict) else None) or []:
        fare = (offer or {}).get("fare") or {}
        total = (fare.get("itinerary_price") or {}).get("total_fare")
        if fare.get("currency") != currency or isinstance(total, bool) or not isinstance(total, (int, float)):
            continue
        if total > 0 and (best is None or total < best):
            best = float(total)
    return best


def check_search(a: Dict[str, Any], day: str, sleep=time.sleep) -> Tuple[str, Optional[float]]:
    """('ok', price) | ('none', None) | ('limited', None) | ('error', None). One budget unit per try."""
    for attempt in range(len(BACKOFF_SECONDS) + 1):
        reserve_call(day)
        status, body, retry = _get(search_query(a))
        if not _rate_limited(status, body):
            if status != 200:
                return "error", None
            price = lowest_fare(body, a["currency"])
            return ("ok", price) if price is not None else ("none", None)
        if attempt == len(BACKOFF_SECONDS):
            break
        try:
            wait = min(30.0, float(retry)) if retry else float(BACKOFF_SECONDS[attempt])
        except ValueError:
            wait = float(BACKOFF_SECONDS[attempt])
        sleep(max(wait, float(BACKOFF_SECONDS[attempt])))
    return "limited", None


# ---- mail ----
def route_text(origins: List[str], destinations: List[str]) -> str:
    origins, destinations = [o.rstrip("+") for o in origins], [d.rstrip("+") for d in destinations]
    if len(origins) == 2 and origins[0] == destinations[1] and destinations[0] == origins[1]:
        return f"{origins[0]} to {destinations[0]} and back"
    return " then ".join(f"{o} to {d}" for o, d in zip(origins, destinations))


_CABIN_CODES = {"ECONOMY": "E", "PREMIUM_ECONOMY": "P", "BUSINESS": "B", "FIRST": "F"}


def search_link(a: Dict[str, Any]) -> str:
    """The flight page with this search prefilled (?s=, same token as the WhatsApp share).

    Returns the bare page when the saved search can't be written as a token. No fare, no address.
    """
    try:
        origins, destinations, dates = a["origins"].split(","), a["destinations"].split(","), a["dates"].split(",")
        if not 1 <= len(origins) == len(destinations) == len(dates) <= 6:
            return SEARCH_PAGE
        bare = lambda c: c.rstrip("+")
        if len(origins) == 1:
            trip = "o"
        elif len(origins) == 2 and bare(origins[0]) == bare(destinations[1]) and bare(destinations[0]) == bare(origins[1]):
            trip = "r"
        else:
            trip = "m"
        code = lambda c: c[:3].lower() if c.endswith("+") else c[:3]
        legs = "_".join(f"{code(o)}-{code(d)}-{day.replace('-', '')}" for o, d, day in zip(origins, destinations, dates))
        pax = f"{int(a['adults'])}.{int(a['children'])}.{int(a['infants'])}.0"
        token = "~".join([trip, legs, pax, _CABIN_CODES.get(str(a.get("cabin", "")), "E")])
        if not re.fullmatch(r"[A-Za-z0-9~_.\-]{1,200}", token):
            return SEARCH_PAGE
        return SEARCH_PAGE + "?s=" + token
    except (KeyError, ValueError, TypeError, AttributeError):
        return SEARCH_PAGE


def alert_message(a: Dict[str, Any], unsub_url: str) -> Dict[str, Any]:
    """No fare in the mail (owner default). Says only that a fare is below the amount the visitor chose."""
    route, dates = route_text(a["origins"].split(","), a["destinations"].split(",")), a["dates"].replace(",", ", ")
    text = (f"A fare for {route} on {dates} is now below the amount you set.\n\n"
            f"See current fares: {search_link(a)}\n\n"
            "Fares change often and may not last. Booking happens on the airline's site.\n"
            f"Unsubscribe: {unsub_url}\n")
    body = (f"<p>A fare for <b>{html.escape(route)}</b> on {html.escape(dates)} is now below the amount you set.</p>"
            f"<p><a href=\"{html.escape(search_link(a))}\">See current fares</a></p>"
            "<p>Fares change often and may not last. Booking happens on the airline's site.</p>"
            f"<p><a href=\"{html.escape(unsub_url)}\">Unsubscribe</a></p>")
    return {"Simple": {
        "Subject": {"Data": "A fare you are watching is below your amount", "Charset": "UTF-8"},
        "Body": {"Text": {"Data": text, "Charset": "UTF-8"}, "Html": {"Data": body, "Charset": "UTF-8"}},
        "Headers": [{"Name": "List-Unsubscribe", "Value": f"<{unsub_url}>"},
                    {"Name": "List-Unsubscribe-Post", "Value": "List-Unsubscribe=One-Click"}]}}


def send_alert(address: str, a: Dict[str, Any], unsub_url: str) -> None:
    _client("ses").send_email(FromEmailAddress=f"WECARE.DIGITAL <{SENDER}>", Destination={"ToAddresses": [address]},
                              Content=alert_message(a, unsub_url), ConfigurationSetName=CONFIGURATION_SET)


# ---- store ----
def _plain(item: Dict[str, Any]) -> Dict[str, Any]:
    out: Dict[str, Any] = {}
    for name, value in item.items():
        out[name] = value["S"] if "S" in value else int(value["N"]) if "N" in value else None
    return out


def load_alerts() -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    start: Optional[Dict[str, Any]] = None
    while True:
        args: Dict[str, Any] = {
            "TableName": ALERTS_TABLE, "FilterExpression": "#s IN (:p, :a)",
            "ExpressionAttributeNames": {"#s": "status"},
            "ExpressionAttributeValues": {":p": {"S": "PENDING"}, ":a": {"S": "ACTIVE"}}}
        if start:
            args["ExclusiveStartKey"] = start
        page = _client("ddb").scan(**args)
        items += [_plain(i) for i in page.get("Items", [])]
        start = page.get("LastEvaluatedKey")
        if not start:
            return items


def _retire(a: Dict[str, Any], status: str, now: int) -> None:
    """Expire an alert: drop the address and search now, keep the consent record until TTL."""
    _client("ddb").update_item(
        TableName=ALERTS_TABLE, Key={"emailKey": {"S": a["emailKey"]}, "alertId": {"S": a["alertId"]}},
        UpdateExpression="SET #s = :s, expiresAt = :ttl REMOVE email, origins, destinations, dates, adults, children, "
                         "infants, cabin, currency, threshold, searchHash, confirmHash, consentText",
        ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={":s": {"S": status}, ":ttl": {"N": str(now + TTL_GRACE_SECONDS)}})


def _mark_notified(a: Dict[str, Any], now: int) -> None:
    _client("ddb").update_item(
        TableName=ALERTS_TABLE, Key={"emailKey": {"S": a["emailKey"]}, "alertId": {"S": a["alertId"]}},
        UpdateExpression="SET nextNotifyAfter = :n, lastNotifiedAt = :now ADD notifyCount :one",
        ExpressionAttributeValues={":n": {"N": str(now + RENOTIFY_SECONDS)}, ":now": {"N": str(now)},
                                   ":one": {"N": "1"}})


def _wa_allowed(sender):
    # A missing pilot setting cannot accidentally open delivery to the public.
    audience = os.environ.get("TRAVEL_ALERTS_WA_AUDIENCE", "")
    return audience == "public" or (bool(sender) and audience == sender)


def _notify_whatsapp(a):
    """Claim once before calling the sender. A cancelled or replaced watch must never send."""
    from botocore.config import Config
    now = int(time.time())
    if (not _wa_allowed(a.get("phone")) or a.get("consentVersion") != "TRAVEL-ALERT-WA-30D-v1"
            or not re.fullmatch("[1-9][0-9]{6,14}", a.get("phone", ""))
            or not 0 <= now - a["consentAt"] < 30 * 86400 or now >= a["alertExpiresAt"]):
        return False
    _client("ddb").update_item(
        TableName=ALERTS_TABLE, Key={"emailKey": {"S": a["emailKey"]}, "alertId": {"S": a["alertId"]}},
        ConditionExpression="#s = :active AND revision = :revision AND alertExpiresAt > :now AND notifyCount = :zero",
        UpdateExpression="SET #s = :claimed, notifyCount = :one REMOVE phone, origins, destinations, dates, "
                         "adults, children, infants, infantSeats, cabin, currency, threshold, searchHash",
        ExpressionAttributeNames={"#s": "status"},
        ExpressionAttributeValues={":active": {"S": "ACTIVE"}, ":claimed": {"S": "CLAIMED"},
                                   ":revision": {"S": a["revision"]}, ":now": {"N": str(now)},
                                   ":zero": {"N": "0"}, ":one": {"N": "1"}})
    event = {"httpMethod": "POST", "path": "/wa-business/messages/send/template",
             "body": json.dumps({"to": a["phone"], "phoneId": "1016149501586345",
                                 "templateName": "wecare_flight_fare_alert_v1", "language": "en"})}
    client = boto3.client("lambda", region_name=REGION, config=Config(
        connect_timeout=2, read_timeout=10, retries={"total_max_attempts": 1}))
    if time.time() >= a["alertExpiresAt"]:
        return False
    reply = client.invoke(FunctionName="wecare-whatsapp-business-api:live", InvocationType="RequestResponse",
                          Payload=json.dumps(event).encode())
    if reply.get("FunctionError") or not 200 <= json.load(reply["Payload"])["statusCode"] < 300:
        raise RuntimeError("Fare alert not acknowledged")
    return True


def run(now: Optional[int] = None, sleep=time.sleep, deadline_ok=lambda: True) -> Dict[str, Any]:
    """One pass. Returns counts only."""
    now = int(time.time()) if now is None else now
    day = dt.datetime.fromtimestamp(now, dt.timezone.utc).strftime("%Y%m%d")
    stats = {"loaded": 0, "retired": 0, "searches": 0, "notified": 0, "stopped": ""}
    due: Dict[str, List[Dict[str, Any]]] = {}
    for a in load_alerts():
        stats["loaded"] += 1
        if a.get("channel") == "whatsapp_fare":
            if (os.environ.get("TRAVEL_ALERTS_CHANNEL") != "whatsapp_fare" or
                    not _wa_allowed(a.get("phone")) or a.get("consentVersion") != "TRAVEL-ALERT-WA-30D-v1" or
                    not 0 <= now - a.get("consentAt", 0) < 30 * 86400 or
                    a["status"] != "ACTIVE" or a.get("alertExpiresAt", 0) <= now or a.get("notifyCount", 0)):
                continue  # TTL removes the item. Do not retire a replacement from a stale scan.
        elif a.get("channel", "email") != "email":
            continue
        if a.get("alertExpiresAt", 0) <= now or a.get("notifyCount", 0) >= MAX_NOTIFICATIONS:
            _retire(a, "EXPIRED", now)
            stats["retired"] += 1
        elif a["status"] == "ACTIVE" and a.get("nextNotifyAfter", 0) <= now:
            due.setdefault(a["searchHash"], []).append(a)
    limited = 0
    for group in due.values():
        if not deadline_ok():
            stats["stopped"] = "time"
            break
        try:
            outcome, price = check_search(group[0], day, sleep)
        except BudgetStop as stop:
            stats["stopped"] = str(stop)
            _emf("AlertsBudgetStop")
            break
        stats["searches"] += 1
        if outcome == "limited":
            limited += 1
            if limited >= MAX_RATE_LIMITED_SEARCHES:
                stats["stopped"] = "rate_limited"
                break
            continue
        if outcome != "ok" or price is None:
            continue
        for a in group:
            if price < a["threshold"]:
                try:
                    if a.get("channel") == "whatsapp_fare":
                        if _notify_whatsapp(a):
                            stats["notified"] += 1
                        continue
                    send_alert(a["email"], a, f"{API}/travel/alerts/unsubscribe?t={unsubscribe_token(a['emailKey'], a['alertId'])}")
                    _mark_notified(a, now)
                    stats["notified"] += 1
                except Exception as exc:  # noqa: BLE001
                    _log("travel_alerts_send_failed", error_type=type(exc).__name__)
    _log("travel_alerts_run", **stats)
    return stats


def handler(event: Any, context: Any) -> Dict[str, Any]:
    if not _enabled():
        return {"status": "disabled"}
    left = getattr(context, "get_remaining_time_in_millis", None)
    try:
        return {"status": "ok", **run(deadline_ok=(lambda: left() > 90_000) if left else (lambda: True))}
    except Exception as exc:  # noqa: BLE001
        _log("travel_alerts_error", error_type=type(exc).__name__)
    # Keep Lambda failure and retry semantics without exposing the original exception.
    raise RuntimeError("Travel alert run failed")
