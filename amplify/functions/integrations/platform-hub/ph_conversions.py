"""Conversion core: one event envelope, consent gate, dedupe, PII hashing, destination formatters,
click-id attribution and captured-only revenue reconciliation.

Pure and dependency-injected. Nothing here reads the environment, a secret store or the network on
its own: HTTP, secrets, the idempotency store, the clock and the Razorpay reader are all passed in.
Contract: docs/platform-hub/EVENT-REGISTRY.md (names, dedup keys, paise), CONSENT-GOVERNANCE.md
(unknown consent is denied), TRACKING-OWNERSHIP.md.

Live sending is implemented for OpenAI CAPI, GA4 Measurement Protocol and Meta CAPI. Google Ads and
Microsoft Advertising are FORMAT ONLY: their payloads are built and validated here, but no auth is
wired (Google Ads needs a developer token and OAuth, Microsoft needs OAuth, see SETUP-MICROSOFT.md).
"""
import hashlib
import re
import time
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

import ph_core as core
import ph_openai_ads as oai
import ph_razorpay as rz
from ph_core import HubError, ToolSpec, object_schema

REGISTRY_VERSION = "1.0.0"
EVENT_VERSION = 1
EVENTS = ("page_view", "view_item", "search", "generate_lead", "contact_whatsapp", "qualified_lead", "add_to_cart",
          "begin_checkout", "payment_captured", "purchase", "refund", "subscription_started",
          "subscription_renewed", "service_completed")
SOURCES = ("browser", "server", "webhook", "whatsapp", "workspace")
COMMERCE = ("purchase", "refund", "payment_captured", "subscription_started")
DESTINATIONS = ("openai", "google_ads", "ga4", "meta", "microsoft")
LIVE_DESTINATIONS = ("openai", "ga4", "meta")  # the rest are format-only (auth is an owner blocker)
FORMAT_ONLY_REASON = "format_only_auth_not_wired"

# ---- destination event mapping (EVENT-REGISTRY.md table; absent = not mapped) ---------------------
MAPPING: Dict[str, Dict[str, str]] = {
    "openai": {"page_view": "page_viewed", "view_item": "contents_viewed", "generate_lead": "lead_created",
               "add_to_cart": "items_added", "begin_checkout": "checkout_started", "purchase": "order_created",
               "subscription_started": "subscription_created"},
    "ga4": {"page_view": "page_view", "view_item": "view_item", "search": "search", "generate_lead": "generate_lead",
            "contact_whatsapp": "contact_whatsapp", "qualified_lead": "qualify_lead", "add_to_cart": "add_to_cart",
            "begin_checkout": "begin_checkout", "purchase": "purchase", "refund": "refund"},
    "meta": {"page_view": "PageView", "view_item": "ViewContent", "generate_lead": "Lead", "contact_whatsapp": "Contact",
             "add_to_cart": "AddToCart", "begin_checkout": "InitiateCheckout", "purchase": "Purchase",
             "subscription_started": "Subscribe"},
    "google_ads": {"generate_lead": "lead", "qualified_lead": "offline_import", "purchase": "purchase",
                   "refund": "adjustment_retraction"},
    "microsoft": {"generate_lead": "goal", "qualified_lead": "offline_import", "purchase": "revenue_goal"},
}

# ---- consent -------------------------------------------------------------------------------------
CONSENT_KEYS = ("ad_storage", "ad_user_data", "ad_personalization", "analytics_storage")
REQUIRED_CONSENT = {"ga4": ("analytics_storage",), "openai": ("ad_storage", "ad_user_data"),
                    "meta": ("ad_storage", "ad_user_data"), "google_ads": ("ad_storage", "ad_user_data"),
                    "microsoft": ("ad_storage", "ad_user_data")}
_STATES = ("granted", "denied")


def normalise_consent(consent: Any) -> Dict[str, str]:
    """Return a state (granted|denied|unknown) for each Consent Mode v2 key.
    Accepts the four keys directly, and the shorthand `advertising` / `analytics`. Anything that is not
    exactly the string "granted" or "denied" is unknown, and unknown is treated as denied."""
    c = consent if isinstance(consent, dict) else {}
    out = {}
    for k in CONSENT_KEYS:
        v = c.get(k)
        if v is None:
            v = c.get("advertising") if k.startswith("ad_") else c.get("analytics")
        out[k] = v if v in _STATES else "unknown"
    return out


def consent_decision(consent: Any, destination: str) -> Dict[str, Any]:
    states = normalise_consent(consent)
    reasons = []
    for k in REQUIRED_CONSENT[destination]:
        if states[k] == "denied":
            reasons.append("consent_denied:" + k)
        elif states[k] == "unknown":
            reasons.append("consent_unknown:" + k)
    return {"allowed": not reasons, "reasons": reasons, "required": list(REQUIRED_CONSENT[destination])}


# ---- identifiers: normalisation and hashing -------------------------------------------------------
def sha256_hex(v: str) -> str:
    return hashlib.sha256(v.encode("utf-8")).hexdigest()


_HEX64 = re.compile(r"^[0-9a-f]{64}$")


def _email_base(email: Any) -> str:
    v = str(email or "").strip().lower()
    return v if re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", v) else ""


def hash_email(email: Any, destination: str) -> str:
    """Trim and lowercase for every destination. Google Ads additionally drops dots in the local part of
    gmail.com / googlemail.com addresses (Google's documented rule). Others hash the trimmed lowercase value."""
    v = _email_base(email)
    if not v:
        return ""
    if destination == "google_ads":
        local, _, domain = v.partition("@")
        if domain.split(".") in (["gmail", "com"], ["googlemail", "com"]):
            v = local.replace(".", "") + "@" + domain
    return sha256_hex(v)


def phone_digits(phone: Any, default_cc: str = "91") -> str:
    """Digits only with country code and no leading zeros. A bare 10-digit national number gets default_cc;
    a national number with a trunk 0 (11 digits starting 0) loses the 0 first. Empty string if not plausible."""
    raw = str(phone or "").strip()
    d = re.sub(r"\D", "", raw)
    if raw.startswith("+"):
        pass
    elif raw.startswith("00"):
        d = d[2:]
    else:
        if len(d) == 11 and d.startswith("0"):
            d = d[1:]
        d = (default_cc + d) if len(d) == 10 else d.lstrip("0")
    return d if re.fullmatch(r"\d{8,15}", d) else ""


def hash_phone(phone: Any, destination: str, default_cc: str = "91") -> str:
    """Google Ads hashes E.164 including the leading '+'. Meta and OpenAI hash digits only (country code, no '+')."""
    d = phone_digits(phone, default_cc)
    if not d:
        return ""
    return sha256_hex("+" + d) if destination in ("google_ads", "microsoft") else sha256_hex(d)


def hash_external_id(v: Any) -> str:
    s = str(v or "").strip()
    return sha256_hex(s) if s else ""


def user_hashes(user: Any, destination: str, default_cc: str = "91") -> Dict[str, str]:
    """{em, ph, external_id} hashes for one destination from raw or pre-hashed (`email_sha256`...) input.
    Pre-hashed values are passed through only when they are 64 lowercase hex characters. GA4 gets nothing."""
    if destination == "ga4" or not isinstance(user, dict):
        return {}
    out = {}
    for field, raw_key, fn in (("em", "email", lambda x: hash_email(x, destination)),
                               ("ph", "phone", lambda x: hash_phone(x, destination, default_cc)),
                               ("external_id", "external_id", hash_external_id)):
        pre = user.get(raw_key + "_sha256")
        if isinstance(pre, str) and _HEX64.match(pre):
            out[field] = pre
            continue
        h = fn(user.get(raw_key))
        if h:
            out[field] = h
    return out


# ---- envelope and deterministic event id ------------------------------------------------------------
_KEY = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")


def make_event_id(event_name: str, business_key: str) -> str:
    """Deterministic id shared by the browser pixel and the server event. Purchase keeps the live key
    `purchase:<paymentAttemptId>`; refund is `refund:<refundId>`; every other event is `<name>:<key>`.
    Same inputs give the same id in every runtime."""
    if event_name not in EVENTS:
        raise HubError("unknown event name")
    if not isinstance(business_key, str) or not _KEY.match(business_key):
        raise HubError("business key must be 1-128 chars [A-Za-z0-9._-], starting alphanumeric")
    return "%s:%s" % (event_name, business_key)


def to_ms(v: Any) -> Optional[int]:
    """Epoch ms (or seconds when < 1e11) or ISO-8601 -> epoch ms. None if not parseable."""
    if isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return int(v * 1000) if v < 1e11 else int(v)
    if isinstance(v, str):
        try:
            dt = datetime.fromisoformat(v.strip().replace("Z", "+00:00"))
        except ValueError:
            return None
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return int(dt.timestamp() * 1000)
    return None


def validate_envelope(ev: Any) -> List[str]:
    if not isinstance(ev, dict):
        return ["event must be an object"]
    errs: List[str] = []
    name = ev.get("eventName")
    if name not in EVENTS:
        errs.append("eventName must be one of the registry events")
    eid = ev.get("eventId")
    if not isinstance(eid, str) or not re.fullmatch(r"[a-z_]+:[A-Za-z0-9][A-Za-z0-9._-]{0,127}", eid or ""):
        errs.append("eventId must be <eventName>:<businessKey>")
    elif name in EVENTS and not eid.startswith(name + ":"):
        errs.append("eventId must start with the eventName")
    if ev.get("dedupKey") != eid:
        errs.append("dedupKey must equal eventId (one key reused by browser and server)")
    if ev.get("source") not in SOURCES:
        errs.append("source must be one of " + ", ".join(SOURCES))
    if to_ms(ev.get("occurredAt")) is None:
        errs.append("occurredAt must be an ISO-8601 time or epoch time")
    if not isinstance(ev.get("tenant"), str) or not ev.get("tenant"):
        errs.append("tenant is required")
    if not isinstance(ev.get("consent"), dict):
        errs.append("consent object is required (missing consent is treated as unknown, which is denied)")
    if name in COMMERCE:
        v, cur = ev.get("value"), ev.get("currency")
        if isinstance(v, bool) or not isinstance(v, int) or v < 0:
            errs.append("value must be a non-negative integer in minor units (paise)")
        if not (isinstance(cur, str) and re.fullmatch(r"[A-Za-z]{3}", cur)):
            errs.append("currency (ISO 4217) is required")
        if name in ("purchase", "refund", "payment_captured"):
            for k in ("orderId", "paymentId"):
                if not isinstance(ev.get(k), str) or not ev.get(k):
                    errs.append(k + " is required")
        if name == "refund" and (not ev.get("refundId") or eid != "refund:%s" % ev.get("refundId")):
            errs.append("refund needs refundId and eventId refund:<refundId>")
        if name == "purchase" and isinstance(ev.get("paymentId"), str) and ev.get("source") == "browser":
            errs.append("a browser purchase may not claim a paymentId (only a verified server/webhook event does)")
    for k in ("email", "phone", "name"):
        if k in ev:
            errs.append("top-level %s is not allowed; use user.%s" % (k, k))
    return errs


def public_event(ev: Dict[str, Any]) -> Dict[str, Any]:
    """The envelope without raw identifiers, safe to return and to log."""
    return {k: v for k, v in ev.items() if k != "user"}


# ---- attribution -------------------------------------------------------------------------------------
CLICK_IDS = ("gclid", "gbraid", "wbraid", "msclkid", "ctwa_clid", "fbclid", "oppref")
BROWSER_IDS = ("fbc", "fbp", "obref")
# Which click id decides the platform when several are present. Paid-click ids that identify one platform
# beat browser-cookie ids. Google ids first because they are mutually exclusive in an upload.
CLICK_PRIORITY = ("gclid", "gbraid", "wbraid", "msclkid", "ctwa_clid", "fbclid", "oppref")
CLICK_PLATFORM = {"gclid": "google_ads", "gbraid": "google_ads", "wbraid": "google_ads", "msclkid": "microsoft",
                  "ctwa_clid": "meta", "fbclid": "meta", "fbc": "meta", "fbp": "meta", "oppref": "openai",
                  "obref": "openai"}
_ID_VALUE = re.compile(r"^[A-Za-z0-9._~:%=+/-]{1,512}$")


def capture_click_ids(params: Any) -> Dict[str, str]:
    """Pick known click and browser ids from a query-string dict (or a URL query). Case-insensitive names
    (the ids themselves are case-sensitive and never altered). Unsafe values are dropped."""
    if isinstance(params, str):
        from urllib.parse import parse_qsl, urlparse
        params = dict(parse_qsl(urlparse(params).query if "?" in params else params, keep_blank_values=False))
    if not isinstance(params, dict):
        return {}
    lower = {str(k).lower(): v for k, v in params.items()}
    out = {}
    for k in CLICK_IDS + BROWSER_IDS:
        v = lower.get(k)
        if isinstance(v, str) and _ID_VALUE.match(v):
            out[k] = v
    return out


def primary_click(ids: Dict[str, str]) -> Optional[Tuple[str, str]]:
    for k in CLICK_PRIORITY:
        if ids.get(k):
            return k, ids[k]
    return None


def platform_for(ids: Dict[str, str]) -> Optional[str]:
    p = primary_click(ids or {})
    if p:
        return CLICK_PLATFORM[p[0]]
    for k in ("fbc", "fbp", "obref"):
        if (ids or {}).get(k):
            return CLICK_PLATFORM[k]
    return None


def google_click_field(ids: Dict[str, str]) -> Optional[Tuple[str, str]]:
    """Google Ads accepts exactly one of gclid, gbraid, wbraid per conversion. gclid > gbraid > wbraid."""
    for k in ("gclid", "gbraid", "wbraid"):
        if ids.get(k):
            return k, ids[k]
    return None


def fbc_from(ids: Dict[str, str], click_ts_ms: int) -> Optional[str]:
    if ids.get("fbc"):
        return ids["fbc"]
    if ids.get("fbclid"):
        return "fb.1.%d.%s" % (click_ts_ms, ids["fbclid"])
    return None


# ---- formatters --------------------------------------------------------------------------------------
def decimal_value(minor: int) -> float:
    """Decimal amount derived from integer paise without float arithmetic (EVENT-REGISTRY rule 4)."""
    return float(Decimal(int(minor)) / Decimal(100))


def _ids_of(ev: Dict[str, Any]) -> Dict[str, str]:
    return capture_click_ids(ev.get("attribution") or {})


def format_openai(ev: Dict[str, Any], source_url: str = "") -> Dict[str, Any]:
    name = MAPPING["openai"][ev["eventName"]]
    ids = _ids_of(ev)
    ms = to_ms(ev["occurredAt"])
    out: Dict[str, Any] = {"id": ev["eventId"], "type": name, "timestamp_ms": ms, "action_source": "web",
                           "source_url": source_url or (ev.get("attribution") or {}).get("landing_url") or "https://wecare.digital/",
                           "data": {"type": "customer_action"}}
    if ev["eventName"] in ("purchase", "subscription_started"):
        out["data"] = {"type": "contents", "amount": ev["value"], "currency": ev["currency"].upper()}
        if ev["eventName"] == "subscription_started":
            out["data"] = {"type": "plan_enrollment", "amount": ev["value"], "currency": ev["currency"].upper()}
    elif ev["eventName"] in ("view_item", "add_to_cart"):
        out["data"] = {"type": "contents"}
    if ids.get("oppref"):
        out["oppref"] = ids["oppref"]
    user: Dict[str, Any] = {}
    h = user_hashes(ev.get("user"), "openai")
    for src, key in (("em", "emails_sha256"), ("ph", "phone_numbers_sha256"), ("external_id", "external_ids_sha256")):
        if h.get(src):
            user[key] = [h[src]]
    if ids.get("obref"):
        user["obref"] = ids["obref"]
    if user:
        out["user"] = user
    return out


def validate_openai(payload: Dict[str, Any], now_ms: Optional[int] = None) -> List[str]:
    return oai.validate_event(payload, now_ms)


def format_ga4(ev: Dict[str, Any]) -> Dict[str, Any]:
    """GA4 Measurement Protocol body. No PII at all. client_id is the GA client id captured with the lead/visit."""
    attr = ev.get("attribution") or {}
    params: Dict[str, Any] = {"engagement_time_msec": 1}
    if ev["eventName"] in ("purchase", "refund"):
        # purchase: the shared dedup key. refund: the purchase it reverses (purchaseEventId, else orderId).
        params.update({"transaction_id": ev["eventId"] if ev["eventName"] == "purchase" else (ev.get("purchaseEventId") or ev["orderId"]),
                       "currency": ev["currency"].upper(), "value": decimal_value(ev["value"])})
    if attr.get("ga_session_id") is not None:
        params["session_id"] = str(attr["ga_session_id"])
    body: Dict[str, Any] = {"client_id": str(attr.get("ga_client_id") or ""), "timestamp_micros": to_ms(ev["occurredAt"]) * 1000,
                            "events": [{"name": MAPPING["ga4"][ev["eventName"]], "params": params}]}
    return body


def validate_ga4(body: Dict[str, Any], now_ms: Optional[int] = None) -> List[str]:
    now_ms = int(time.time() * 1000) if now_ms is None else now_ms
    errs = []
    if not body.get("client_id"):
        errs.append("ga4 needs attribution.ga_client_id")
    ts = body.get("timestamp_micros", 0) // 1000
    if ts < now_ms - 72 * 3600 * 1000 or ts > now_ms + 10 * 60 * 1000:
        errs.append("ga4 timestamp must be within the last 72 hours")
    return errs


def format_meta(ev: Dict[str, Any], source_url: str = "") -> Dict[str, Any]:
    ids = _ids_of(ev)
    ms = to_ms(ev["occurredAt"])
    ud: Dict[str, Any] = {}
    h = user_hashes(ev.get("user"), "meta")
    if h.get("em"):
        ud["em"] = [h["em"]]
    if h.get("ph"):
        ud["ph"] = [h["ph"]]
    if h.get("external_id"):
        ud["external_id"] = [h["external_id"]]
    fbc = fbc_from(ids, int((to_ms((ev.get("attribution") or {}).get("click_at")) or ms)))
    if fbc:
        ud["fbc"] = fbc
    if ids.get("fbp"):
        ud["fbp"] = ids["fbp"]
    out: Dict[str, Any] = {"event_name": MAPPING["meta"][ev["eventName"]], "event_time": ms // 1000,
                           "event_id": ev["eventId"], "action_source": "website", "user_data": ud,
                           "event_source_url": source_url or (ev.get("attribution") or {}).get("landing_url") or "https://wecare.digital/"}
    if ids.get("ctwa_clid"):  # Click-to-WhatsApp: Meta business messaging; needs the WABA id at send time
        out["action_source"] = "business_messaging"
        out["messaging_channel"] = "whatsapp"
        out["user_data"]["ctwa_clid"] = ids["ctwa_clid"]
        out.pop("event_source_url")
    if ev["eventName"] in ("purchase", "subscription_started"):
        out["custom_data"] = {"currency": ev["currency"].upper(), "value": decimal_value(ev["value"])}
    return out


def validate_meta(item: Dict[str, Any], now_ms: Optional[int] = None) -> List[str]:
    now_ms = int(time.time() * 1000) if now_ms is None else now_ms
    errs = []
    if item["event_time"] * 1000 < now_ms - 7 * 86400 * 1000:
        errs.append("meta event_time is older than 7 days")
    if not item["user_data"]:
        errs.append("meta needs at least one user_data match key (hashed identifier, fbc/fbp or ctwa_clid)")
    return errs


def _google_datetime(ms: int) -> str:
    ist = timezone(timedelta(hours=5, minutes=30))
    return datetime.fromtimestamp(ms / 1000, ist).strftime("%Y-%m-%d %H:%M:%S%z").replace("+0530", "+05:30")


def format_google_ads(ev: Dict[str, Any], customer_id: str = "", conversion_action_id: str = "",
                      validate_only: bool = True) -> Dict[str, Any]:
    """uploadClickConversions request body (enhanced conversions for leads/web: userIdentifiers carry hashes)."""
    ids = _ids_of(ev)
    conv: Dict[str, Any] = {"conversionDateTime": _google_datetime(to_ms(ev["occurredAt"])),
                            "conversionAction": "customers/%s/conversionActions/%s" % (customer_id or "{customerId}",
                                                                                      conversion_action_id or "{conversionActionId}")}
    click = google_click_field(ids)
    if click:
        conv[click[0]] = click[1]
    h = user_hashes(ev.get("user"), "google_ads")
    uid = []
    if h.get("em"):
        uid.append({"hashedEmail": h["em"]})
    if h.get("ph"):
        uid.append({"hashedPhoneNumber": h["ph"]})
    if uid:
        conv["userIdentifiers"] = uid
    if ev["eventName"] in ("purchase", "refund", "generate_lead", "qualified_lead") and ev.get("value") is not None:
        conv["conversionValue"] = decimal_value(ev["value"])
        conv["currencyCode"] = str(ev.get("currency") or "INR").upper()
    if ev.get("orderId"):
        conv["orderId"] = ev["orderId"]  # dedup key within the conversion action
    conv["consent"] = {"adUserData": "GRANTED", "adPersonalization": "GRANTED"
                       if normalise_consent(ev.get("consent"))["ad_personalization"] == "granted" else "DENIED"}
    return {"conversions": [conv], "partialFailure": True, "validateOnly": bool(validate_only)}


def validate_google_ads(body: Dict[str, Any]) -> List[str]:
    errs = []
    c = body["conversions"][0]
    if not any(k in c for k in ("gclid", "gbraid", "wbraid", "userIdentifiers")):
        errs.append("google ads needs a click id (gclid/gbraid/wbraid) or hashed user identifiers")
    if sum(k in c for k in ("gclid", "gbraid", "wbraid")) > 1:
        errs.append("only one of gclid, gbraid, wbraid is allowed")
    return errs


def format_microsoft(ev: Dict[str, Any], conversion_name: str = "") -> Dict[str, Any]:
    """Offline conversion row for Microsoft Advertising (ApplyOfflineConversions shape). Format only."""
    ids = _ids_of(ev)
    row = {"MicrosoftClickId": ids.get("msclkid", ""), "ConversionName": conversion_name or "{conversionName}",
           "ConversionTime": datetime.fromtimestamp(to_ms(ev["occurredAt"]) / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    if ev.get("value") is not None:
        row["ConversionValue"] = decimal_value(ev["value"])
        row["ConversionCurrency"] = str(ev.get("currency") or "INR").upper()
    return {"OfflineConversions": [row]}


def validate_microsoft(body: Dict[str, Any]) -> List[str]:
    return [] if body["OfflineConversions"][0]["MicrosoftClickId"] else ["microsoft offline conversion needs msclkid"]


# ---- idempotency --------------------------------------------------------------------------------------
CLAIM_TTL = 900                 # in-flight lock, seconds
SENT_TTL = 8 * 86400            # longer than OpenAI's 7-day acceptance window


class IdempotencyStore:
    """claim() is an atomic test-and-set. commit() records a finished send; release() frees a failed one."""
    def claim(self, key: str, ttl: int = CLAIM_TTL) -> bool:
        raise NotImplementedError

    def commit(self, key: str, ttl: int = SENT_TTL) -> None:
        raise NotImplementedError

    def release(self, key: str) -> None:
        raise NotImplementedError

    def seen(self, key: str) -> bool:
        raise NotImplementedError


class InMemoryIdempotencyStore(IdempotencyStore):
    def __init__(self, clock: Callable[[], float] = time.time):
        self._d: Dict[str, float] = {}
        self._clock = clock

    def _live(self, key):
        return key in self._d and self._d[key] > self._clock()

    def claim(self, key, ttl=CLAIM_TTL):
        if self._live(key):
            return False
        self._d[key] = self._clock() + ttl
        return True

    def commit(self, key, ttl=SENT_TTL):
        self._d[key] = self._clock() + ttl

    def release(self, key):
        self._d.pop(key, None)

    def seen(self, key):
        return self._live(key)


class DynamoIdempotencyStore(IdempotencyStore):
    """Conditional put on pk = conv#<key>. Uses the hub's existing nonce table shape (pk, expiresAt TTL).
    Fails closed: any store error other than a failed condition raises HubError and nothing is sent."""
    def __init__(self, table, clock: Callable[[], float] = time.time):
        self.table, self._clock = table, clock

    @staticmethod
    def _failed_condition(e) -> bool:
        return getattr(e, "response", {}).get("Error", {}).get("Code") == "ConditionalCheckFailedException"

    def claim(self, key, ttl=CLAIM_TTL):
        now = int(self._clock())
        try:
            self.table.put_item(Item={"pk": "conv#" + key, "expiresAt": now + ttl, "state": "claimed"},
                                ConditionExpression="attribute_not_exists(pk) OR expiresAt < :now",
                                ExpressionAttributeValues={":now": now})
            return True
        except Exception as e:  # noqa: BLE001
            if self._failed_condition(e):
                return False
            raise HubError("idempotency store unavailable")

    def commit(self, key, ttl=SENT_TTL):
        try:
            self.table.put_item(Item={"pk": "conv#" + key, "expiresAt": int(self._clock()) + ttl, "state": "sent"})
        except Exception:  # noqa: BLE001
            raise HubError("idempotency store unavailable")

    def release(self, key):
        try:
            self.table.delete_item(Key={"pk": "conv#" + key})
        except Exception:  # noqa: BLE001
            raise HubError("idempotency store unavailable")

    def seen(self, key):
        try:
            item = self.table.get_item(Key={"pk": "conv#" + key}, ConsistentRead=True).get("Item")
        except Exception:  # noqa: BLE001
            raise HubError("idempotency store unavailable")
        return bool(item) and int(item.get("expiresAt", 0)) > int(self._clock())


def idem_key(destination: str, event_id: str) -> str:
    return "%s#%s" % (destination, event_id)


# ---- captured-only payment verification and reports ------------------------------------------------------
PaymentsFn = Callable[[Dict[str, Any]], Dict[str, Any]]  # same contract as RazorpayAdapter.list_payments
MAX_PAGES = 10


def fetch_payments(payments_fn: PaymentsFn, from_ts: Optional[int], to_ts: Optional[int],
                   max_pages: int = MAX_PAGES) -> Tuple[List[Dict[str, Any]], bool]:
    """Page through the injected Razorpay reader. Returns (payments, truncated)."""
    out: List[Dict[str, Any]] = []
    for page in range(max_pages):
        args = {"count": rz.MAX_PAGE, "skip": page * rz.MAX_PAGE}
        if from_ts is not None:
            args["from_ts"] = from_ts
        if to_ts is not None:
            args["to_ts"] = to_ts
        items = (payments_fn(args) or {}).get("items", [])
        out.extend(items)
        if len(items) < rz.MAX_PAGE:
            return out, False
    return out, True


def classify(p: Dict[str, Any]) -> str:
    """captured | refunded | partially_refunded | authorized | failed | other. Only the first and third count as revenue."""
    st = p.get("status")
    if st == "captured":
        refunded = int(p.get("amount_refunded") or 0)
        if refunded >= int(p.get("amount", 0)) > 0:
            return "refunded"
        return "partially_refunded" if refunded else "captured"
    if st == "refunded":
        return "refunded"
    return st if st in ("authorized", "failed", "created") else "other"


def verify_payment_for_event(ev: Dict[str, Any], payments: List[Dict[str, Any]]) -> Dict[str, Any]:
    """purchase: payment must be captured, not fully refunded, and value must equal the net captured amount.
    refund: payment must be captured and amount_refunded must cover the claimed refund value."""
    p = next((x for x in payments if x.get("id") == ev.get("paymentId")), None)
    if p is None:
        return {"ok": False, "reason": "payment_not_found_in_window"}
    c = classify(p)
    if ev["eventName"] == "purchase":
        if c not in ("captured", "partially_refunded"):
            return {"ok": False, "reason": "payment_not_captured:" + c}
        if str(p.get("currency", "INR")).upper() != ev["currency"].upper() or int(p["amount"]) != ev["value"]:
            return {"ok": False, "reason": "value_or_currency_mismatch"}
        return {"ok": True, "reason": ""}
    if ev["eventName"] == "refund":
        if p.get("status") != "captured" and c != "refunded":
            return {"ok": False, "reason": "payment_not_captured:" + c}
        if int(p.get("amount_refunded") or 0) < ev["value"]:
            return {"ok": False, "reason": "refund_not_recorded_by_razorpay"}
        return {"ok": True, "reason": ""}
    return {"ok": True, "reason": ""}


def captured_report(payments: List[Dict[str, Any]], touchpoints: Optional[List[Dict[str, Any]]] = None,
                    join_key: str = "attemptId") -> Dict[str, Any]:
    """Verified revenue and attribution. ONLY status captured counts, net of refunds. Everything else is listed
    as excluded with its reason so the number can be audited."""
    excluded: Dict[str, Dict[str, Any]] = {}
    for p in payments:
        c = classify(p)
        if c in ("captured", "partially_refunded"):
            continue
        row = excluded.setdefault(c, {"payments": 0, "amount": {}})
        row["payments"] += 1
        cur = str(p.get("currency", "INR")).upper()
        row["amount"][cur] = row["amount"].get(cur, 0) + int(p.get("amount", 0))
    tps = []
    for t in touchpoints or []:
        plat = t.get("platform") or platform_for(t.get("click_ids") or {})
        if plat and t.get("key") is not None:
            tps.append({"key": t["key"], "platform": plat, "at": t.get("at", 0), "campaign": t.get("campaign")})
    attr = rz.attribute_payments(payments, tps, join_key)
    return {"verifiedRevenue": rz.verified_revenue(payments),
            "capturedPayments": sum(1 for p in payments if classify(p) in ("captured", "partially_refunded")),
            "excluded": excluded, "attribution": attr}


def reconcile_captured(payments: List[Dict[str, Any]], claims: List[Dict[str, Any]],
                       join_key: str = "attemptId") -> Dict[str, Any]:
    """Compare what platforms claim (claims: [{platform, eventId, value, currency}]) with captured payments.
    A claim must resolve `purchase:<attemptId>` to a captured payment with the same net amount."""
    by_attempt = {str((p.get("notes") or {}).get(join_key)): p for p in payments if (p.get("notes") or {}).get(join_key)}
    gaps: List[Dict[str, Any]] = []
    claimed: Dict[str, Dict[str, int]] = {}
    seen_pairs = set()
    claimed_ids: Dict[str, set] = {}
    for c in claims:
        plat, eid = str(c.get("platform")), str(c.get("eventId", ""))
        cur = str(c.get("currency", "INR")).upper()
        val = int(c.get("value", 0))
        claimed.setdefault(plat, {})
        claimed[plat][cur] = claimed[plat].get(cur, 0) + val
        claimed_ids.setdefault(plat, set()).add(eid)
        if (plat, eid) in seen_pairs:
            gaps.append({"type": "duplicate_claim", "platform": plat, "eventId": eid})
            continue
        seen_pairs.add((plat, eid))
        p = by_attempt.get(eid[len("purchase:"):]) if eid.startswith("purchase:") else None
        if p is None:
            gaps.append({"type": "claim_without_payment", "platform": plat, "eventId": eid, "value": val})
            continue
        k = classify(p)
        if k in ("captured", "partially_refunded"):
            net = int(p["amount"]) - int(p.get("amount_refunded") or 0)
            if net != val and int(p["amount"]) != val:
                gaps.append({"type": "amount_mismatch", "platform": plat, "eventId": eid, "claimed": val, "captured": net})
            elif int(p.get("amount_refunded") or 0) and int(p["amount"]) == val:
                gaps.append({"type": "claim_includes_refunded_amount", "platform": plat, "eventId": eid,
                             "claimed": val, "netCaptured": net})
        else:
            gaps.append({"type": "claim_on_non_captured_payment", "platform": plat, "eventId": eid, "paymentStatus": k})
    for plat, ids in claimed_ids.items():
        for aid, p in sorted(by_attempt.items()):
            if classify(p) in ("captured", "partially_refunded") and "purchase:" + aid not in ids:
                gaps.append({"type": "captured_not_claimed", "platform": plat, "eventId": "purchase:" + aid,
                             "paymentId": p.get("id")})
    captured = rz.verified_revenue(payments)
    return {"capturedRevenue": captured, "claimedRevenue": claimed, "gaps": gaps, "gapCount": len(gaps),
            "reconciled": not gaps, "note": "claimed values are what each platform was told; captured is net of refunds"}


# ---- the sender ----------------------------------------------------------------------------------------------
SecretFn = Callable[[], Dict[str, Any]]
GA4_MP = "https://www.google-analytics.com/mp/collect"
GA4_DEBUG = "https://www.google-analytics.com/debug/mp/collect"
META_GRAPH = "https://graph.facebook.com/v21.0/"
OPENAI_WINDOW_MS = oai.MAX_PAST_MS


class ConversionService:
    """Injected: http (request()), secret readers, idempotency store, payments reader, clock."""

    def __init__(self, http: Optional[core.Http] = None, idempotency: Optional[IdempotencyStore] = None,
                 payments_fn: Optional[PaymentsFn] = None, openai_key_fn: Optional[Callable[[], str]] = None,
                 ga4_fn: Optional[SecretFn] = None, meta_fn: Optional[SecretFn] = None,
                 clock_ms: Callable[[], int] = lambda: int(time.time() * 1000),
                 openai_pixels: Iterable[str] = oai.DEFAULT_PIXELS):
        self.http = http or core.Http()
        self.idem = idempotency or InMemoryIdempotencyStore()
        self.payments_fn, self.clock_ms = payments_fn, clock_ms
        self._openai_key, self._ga4, self._meta = openai_key_fn, ga4_fn, meta_fn
        self.openai_pixels = tuple(openai_pixels)

    # -- build + validate (no network) --
    def prepare(self, ev: Dict[str, Any], destination: str, opts: Dict[str, Any]) -> Dict[str, Any]:
        """One destination: mapping, consent, duplicate, payload and its local validation errors."""
        res: Dict[str, Any] = {"destination": destination, "status": "ready", "reasons": [], "payload": None,
                               "errors": [], "formatOnly": destination not in LIVE_DESTINATIONS}
        if ev["eventName"] not in MAPPING[destination]:
            res.update(status="not_mapped", reasons=["event_not_mapped"])
            return res
        cd = consent_decision(ev.get("consent"), destination)
        if not cd["allowed"]:
            res.update(status="suppressed_no_consent", reasons=cd["reasons"])
            return res
        if self.idem.seen(idem_key(destination, ev["eventId"])):
            res.update(status="duplicate", reasons=["already_sent_or_in_flight"])
            return res
        now = self.clock_ms()
        if destination == "openai":
            res["payload"] = format_openai(ev, opts.get("source_url", ""))
            res["errors"] = validate_openai(res["payload"], now)
        elif destination == "ga4":
            res["payload"] = format_ga4(ev)
            res["errors"] = validate_ga4(res["payload"], now)
        elif destination == "meta":
            res["payload"] = format_meta(ev, opts.get("source_url", ""))
            res["errors"] = validate_meta(res["payload"], now)
        elif destination == "google_ads":
            res["payload"] = format_google_ads(ev, opts.get("google_customer_id", ""), opts.get("google_conversion_action_id", ""))
            res["errors"] = validate_google_ads(res["payload"])
        else:
            res["payload"] = format_microsoft(ev, opts.get("microsoft_conversion_name", ""))
            res["errors"] = validate_microsoft(res["payload"])
        if res["errors"]:
            res["status"] = "invalid"
        return res

    def verify_payment(self, ev: Dict[str, Any]) -> Dict[str, Any]:
        if ev["eventName"] not in ("purchase", "refund"):
            return {"ok": True, "reason": ""}
        if self.payments_fn is None:
            return {"ok": False, "reason": "razorpay_reader_not_configured"}
        at = (to_ms(ev["occurredAt"]) or 0) // 1000
        pays, _ = fetch_payments(self.payments_fn, at - 7 * 86400, at + 86400, 3)
        return verify_payment_for_event(ev, pays)

    # -- network --
    def _call(self, destination: str, res: Dict[str, Any], ev: Dict[str, Any], opts: Dict[str, Any], test: bool) -> Dict[str, Any]:
        if destination == "openai":
            pixel = opts.get("openai_pixel_id")
            if pixel not in self.openai_pixels:
                raise HubError("openai_pixel_id must be one of the registered WECARE pixels")
            key = self._openai_key() if self._openai_key else ""
            if not key:
                raise HubError("OpenAI Conversions API key is not configured (secret wecare/openai-conversions-api is absent: owner action).")
            st, _ = self.http.request("POST", "%s?pid=%s" % (oai.ENDPOINT, pixel), headers={"Authorization": "Bearer " + key},
                                      json_body={"validate_only": test, "integration_source": "wecare_platform_hub",
                                                 "events": [res["payload"]]})
        elif destination == "ga4":
            cfg = (self._ga4() if self._ga4 else {}) or {}
            if not cfg.get("measurement_id") or not cfg.get("api_secret"):
                raise HubError("GA4 Measurement Protocol credentials are not configured.")
            url = "%s?measurement_id=%s&api_secret=%s" % (GA4_DEBUG if test else GA4_MP, cfg["measurement_id"], cfg["api_secret"])
            st, body = self.http.request("POST", url, json_body=res["payload"])
            if test and st == 200 and isinstance(body, dict) and body.get("validationMessages"):
                return {"httpStatus": st, "accepted": False, "validationMessages": body["validationMessages"]}
        elif destination == "meta":
            cfg = (self._meta() if self._meta else {}) or {}
            token, pixel = cfg.get("access_token") or cfg.get("token"), opts.get("meta_pixel_id") or cfg.get("pixel_id")
            if not token or not pixel or not re.fullmatch(r"\d{5,20}", str(pixel)):
                raise HubError("Meta CAPI token and numeric pixel id are required.")
            body = {"data": [res["payload"]], "access_token": token}
            if test:
                code = opts.get("meta_test_event_code")
                if not isinstance(code, str) or not re.fullmatch(r"TEST[A-Za-z0-9]{1,20}", code):
                    raise HubError("meta test mode needs meta_test_event_code (from Events Manager > Test events)")
                body["test_event_code"] = code
            st, _ = self.http.request("POST", "%s%s/events" % (META_GRAPH, pixel), json_body=body)
        else:
            raise HubError("destination is format-only")
        if st in (401, 403):
            raise HubError("%s rejected the credentials (HTTP %s)." % (destination, st))
        if not 200 <= st < 300:
            raise HubError("%s request failed (HTTP %s)." % (destination, st))
        return {"httpStatus": st, "accepted": True, "testMode": test}

    def send(self, ev: Dict[str, Any], destinations: List[str], opts: Dict[str, Any], dry_run: bool = True,
             test: bool = False) -> Dict[str, Any]:
        errs = validate_envelope(ev)
        if errs:
            return {"valid": False, "errors": errs, "results": []}
        verified = self.verify_payment(ev)
        results = []
        for d in destinations:
            res = self.prepare(ev, d, opts)
            if res["status"] == "ready" and not verified["ok"]:
                res.update(status="payment_not_verified", reasons=[verified["reason"]])
            out = {"destination": d, "status": res["status"], "reasons": res["reasons"], "errors": res["errors"],
                   "formatOnly": res["formatOnly"], "payload": res["payload"]}
            if res["status"] == "ready":
                if res["formatOnly"]:
                    out.update(status="format_only", reasons=[FORMAT_ONLY_REASON])
                elif dry_run:
                    out.update(status="dry_run")
                else:
                    key = idem_key(d, ev["eventId"])
                    if not self.idem.claim(key):
                        out.update(status="duplicate", reasons=["already_sent_or_in_flight"])
                    else:
                        try:
                            out["response"] = self._call(d, res, ev, opts, test)
                            if test:
                                self.idem.release(key)  # a test/validate call must not burn the real send
                                out["status"] = "test_ok"
                            else:
                                self.idem.commit(key)
                                out["status"] = "sent"
                        except Exception:
                            self.idem.release(key)
                            raise
            results.append(out)
        return {"valid": True, "eventId": ev["eventId"], "dryRun": dry_run, "results": results}

    # -- tools --
    def _args(self, args, allowed):
        extra = set(args) - allowed
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        ev = args.get("event")
        if not isinstance(ev, dict):
            raise HubError("event must be an object")
        dests = args.get("destinations") or list(DESTINATIONS)
        if not isinstance(dests, list) or not dests or any(d not in DESTINATIONS for d in dests) or len(set(dests)) != len(dests):
            raise HubError("destinations must be a non-empty list from: " + ", ".join(DESTINATIONS))
        opts = {k: args[k] for k in ("source_url", "openai_pixel_id", "meta_pixel_id", "meta_test_event_code",
                                      "google_customer_id", "google_conversion_action_id", "microsoft_conversion_name") if k in args}
        for k, v in opts.items():
            if not isinstance(v, str) or len(v) > 300:
                raise HubError("%s must be a short string" % k)
        return ev, dests, opts

    _OPT = {"source_url", "openai_pixel_id", "meta_pixel_id", "meta_test_event_code", "google_customer_id",
            "google_conversion_action_id", "microsoft_conversion_name"}

    def validate_event_tool(self, args):
        ev, dests, opts = self._args(args, {"event", "destinations", "server_validate"} | self._OPT)
        errs = validate_envelope(ev)
        if errs:
            return {"valid": False, "errors": errs, "event": public_event(ev), "results": []}
        out = []
        for d in dests:
            r = self.prepare(ev, d, opts)
            row = {k: r[k] for k in ("destination", "status", "reasons", "errors", "formatOnly", "payload")}
            if args.get("server_validate") is True and r["status"] == "ready" and d in ("openai", "ga4"):
                row["serverValidation"] = self._call(d, r, ev, opts, True)  # validate_only / debug endpoint: stores nothing
            out.append(row)
        return {"valid": True, "eventId": ev["eventId"], "event": public_event(ev), "results": out}

    def send_tool(self, args):
        ev, dests, opts = self._args(args, {"event", "destinations", "dry_run", "test_mode"} | self._OPT)
        dry = args.get("dry_run", True)
        test = args.get("test_mode", False)
        if not isinstance(dry, bool) or not isinstance(test, bool):
            raise HubError("dry_run and test_mode must be booleans")
        r = self.send(ev, dests, opts, dry, test)
        r.pop("event", None)
        return r

    def attribution_tool(self, args):
        extra = set(args) - {"from_ts", "to_ts", "touchpoints", "join_key"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        if self.payments_fn is None:
            raise HubError("Razorpay reader is not configured")
        tps = args.get("touchpoints") or []
        if not isinstance(tps, list) or len(tps) > 5000:
            raise HubError("touchpoints must be a list of at most 5000")
        pays, trunc = fetch_payments(self.payments_fn, args.get("from_ts"), args.get("to_ts"))
        rep = captured_report(pays, tps, str(args.get("join_key") or "attemptId"))
        rep["truncated"] = trunc
        rep["paymentsRead"] = len(pays)
        return rep

    def reconcile_tool(self, args):
        extra = set(args) - {"from_ts", "to_ts", "claims", "join_key"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        if self.payments_fn is None:
            raise HubError("Razorpay reader is not configured")
        claims = args.get("claims")
        if not isinstance(claims, list) or len(claims) > 5000 or any(not isinstance(c, dict) for c in claims):
            raise HubError("claims must be a list of objects {platform, eventId, value, currency}")
        pays, trunc = fetch_payments(self.payments_fn, args.get("from_ts"), args.get("to_ts"))
        rep = reconcile_captured(pays, claims, str(args.get("join_key") or "attemptId"))
        rep["truncated"] = trunc
        rep["paymentsRead"] = len(pays)
        return rep

    def tools(self) -> List[ToolSpec]:
        ev = {"type": "object", "description": "Canonical envelope (EVENT-REGISTRY.md): eventId, eventName, source, occurredAt, tenant, consent, dedupKey, value/currency/orderId/paymentId, attribution, user."}
        dests = {"type": "array", "items": {"type": "string", "enum": list(DESTINATIONS)}}
        opt = {k: {"type": "string"} for k in sorted(self._OPT)}
        win = {"from_ts": {"type": "integer", "minimum": 0}, "to_ts": {"type": "integer", "minimum": 0},
               "join_key": {"type": "string"}}
        return [
            ToolSpec("conversion_validate_event", "conversions",
                     "Validate a canonical event, evaluate consent and duplicate state, and preview each destination payload (hashes only). Optional server_validate uses OpenAI validate_only and the GA4 debug endpoint; nothing is stored.",
                     core.READ, object_schema(dict({"event": ev, "destinations": dests, "server_validate": {"type": "boolean"}}, **opt),
                                              ("event",)), self.validate_event_tool),
            ToolSpec("conversion_attribution_report", "conversions",
                     "Revenue and last-touch attribution from Razorpay payments with status captured only (net of refunds), with excluded failed/authorized/refunded payments listed.",
                     core.READ, object_schema(dict({"touchpoints": {"type": "array", "items": {"type": "object"}}}, **win)),
                     self.attribution_tool),
            ToolSpec("conversion_reconcile_captured", "conversions",
                     "Compare conversions platforms claim with captured Razorpay payments and list reconciliation gaps.",
                     core.READ, object_schema(dict({"claims": {"type": "array", "items": {"type": "object"}}}, **win), ("claims",)),
                     self.reconcile_tool),
            ToolSpec("conversion_send", "conversions",
                     "Send one conversion to OpenAI, GA4 or Meta. Dry-run by default; consent per destination is required; purchases need a verified captured Razorpay payment; Google Ads and Microsoft are format-only. test_mode uses validate/debug/test_event_code.",
                     core.WRITE, object_schema(dict({"event": ev, "destinations": dests, "dry_run": {"type": "boolean"},
                                                     "test_mode": {"type": "boolean"}}, **opt), ("event",)), self.send_tool),
        ]
