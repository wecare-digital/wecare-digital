"""Verified captured-payment conversion reporting: consent gate, hashing, deduplication, dry-run first.

Scope. Reads CAPTURED Razorpay payments (read-only, through ph_razorpay), joins each to its payment attempt
(the browser event id is `purchase:<paymentAttemptId>`, see src/lib/metaPixel.ts and openaiPixel.ts), reads the
visitor's ad-consent record and attribution ids from that attempt row, and builds normalised, SHA-256 hashed
payloads for OpenAI Conversions API, Meta CAPI, Google Ads (ClickConversion upload), GA4 Measurement Protocol
and Microsoft Advertising offline conversions. Nothing here touches a payment Lambda.

Hard rules encoded below.
  * Consent is read from the ATTEMPT ROW (`adConsent` = {v, status, ts}, the same shape src/lib/consent.ts keeps in
    localStorage). Missing, malformed, version-mismatched or `denied` means NO payload is built for any platform.
    As of 24 Dec 2026 no writer stores `adConsent` (nor click ids or fbp/fbc), so every payment is suppressed.
  * Dry-run is the default and the only path the READ tool has. Dry-run POSTs only to validate-only / debug
    endpoints (OpenAI `validate_only`, GA4 `/debug/mp/collect`, Meta `test_event_code`) and only when the caller asks.
    Meta has no validate-only flag: `test_event_code` is a sandbox ONLY while that code is an active Test Events session
    (observed 24 Dec 2026: an inactive code returned events_received=1 with a warning that it does not match a session).
    Open Test Events first and pass its code, or leave Meta remote validation off.
  * Real sends are `send` (WRITE, approval-gated by ph_core). They go through the durable ledger first.
  * Output carries hash prefixes and counts only. No email, phone, click id or raw payment id leaves this module.

Ledger design (nothing is created here). One item per (platform, event_id), conditional put:
    id          = "CONVLEDGER#<platform>#<sha256(event_id)[:32]>"      (partition key `id`, a string)
    paymentRef  = sha256(payment_id)[:32]      same event_id with another payment => `event_id_conflict`
    status      = claimed | sent | failed      `failed` may be re-claimed, `claimed`/`sent` may not
    idempotencyKey, httpStatus, updatedAt
Reuses the existing SystemEventTable (key `id`, TTL disabled). A dedicated table is the alternative (OWNER-ACTIONS).
"""
import hashlib
import re
import time
import urllib.parse
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Any, Callable, Dict, List, Optional, Tuple

import ph_core as core
import ph_openai_ads as oai
from ph_core import HubError, ToolSpec, object_schema

PLATFORMS = ("openai", "meta", "google_ads", "ga4", "microsoft")
CONSENT_VERSION = 1                      # src/lib/consent.ts CONSENT_VERSION
SOURCE_URL = "https://wecare.digital/checkout/status/"
EVENT_PREFIX = "purchase:"
MAX_WINDOW_SECONDS = 7 * 86400
MAX_PAYMENTS = 500
DEFAULT_COUNTRY_CODE = "91"
# Oldest event each platform accepts, in seconds (OpenAI documented; Meta 7 d for CAPI web events; GA4 72 h; others 90 d lookback).
MAX_AGE = {"openai": 7 * 86400, "meta": 7 * 86400, "ga4": 72 * 3600, "google_ads": 90 * 86400, "microsoft": 90 * 86400}
IST = timezone(timedelta(hours=5, minutes=30))

META_ENDPOINT = "https://graph.facebook.com/v21.0/%s/events"
GA4_COLLECT = "https://www.google-analytics.com/mp/collect"
GA4_DEBUG = "https://www.google-analytics.com/debug/mp/collect"

_SHA = re.compile(r"^[0-9a-f]{64}$")
_EMAIL_IN_TEXT = re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+")
_HEX64 = re.compile(r"\b[0-9a-f]{64}\b")


# ---- hashing and normalisation ------------------------------------------------------------------
def sha256_hex(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def ref(value: Any, n: int = 12) -> str:
    """Stable, non-reversible reference for output and ledger keys."""
    return sha256_hex(str(value))[:n]


def normalize_email(email: Any, platform: str = "meta") -> str:
    """Trim, lowercase. Google additionally drops dots in the local part of gmail.com/googlemail.com."""
    v = str(email or "").strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", v):
        return ""
    if platform == "google_ads":
        local, _, domain = v.partition("@")
        if domain.endswith(".com") and domain[:-4] in ("gmail", "googlemail"):
            v = local.replace(".", "") + "@" + domain
    return v


def normalize_phone_digits(phone: Any, default_cc: str = DEFAULT_COUNTRY_CODE) -> str:
    """Digits only, with country code, no leading zeros or '+'. A bare 10-digit number gets `default_cc`."""
    raw = str(phone or "").strip()
    digits = re.sub(r"\D", "", raw)
    if not digits:
        return ""
    if raw.startswith("+"):
        pass
    elif digits.startswith("00"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = default_cc + digits[1:]
    elif len(digits) == 10:
        digits = default_cc + digits
    digits = digits.lstrip("0")
    return digits if re.fullmatch(r"\d{8,15}", digits) else ""


def hash_email(email: Any, platform: str = "meta") -> str:
    v = normalize_email(email, platform)
    return sha256_hex(v) if v else ""


def hash_phone(phone: Any, platform: str = "meta") -> str:
    """Meta/OpenAI hash digits only; Google hashes E.164 including the leading '+'."""
    d = normalize_phone_digits(phone)
    if not d:
        return ""
    return sha256_hex("+" + d if platform == "google_ads" else d)


def money(minor: int) -> float:
    """Decimal value from integer minor units (never from a float division)."""
    return float(Decimal(int(minor)) / Decimal(100))


# ---- consent ------------------------------------------------------------------------------------
def consent_state(record: Any, now: Optional[int] = None) -> Tuple[str, str]:
    """Return (state, reason). Only an explicit, current-version `granted` with a past timestamp is `granted`."""
    now = int(time.time()) if now is None else now
    if not isinstance(record, dict) or not record:
        return "unknown", "consent_not_recorded_server_side"
    if record.get("v") != CONSENT_VERSION:
        return "unknown", "consent_version_mismatch"
    status = record.get("status")
    if status not in ("granted", "denied"):
        return "unknown", "consent_status_invalid"
    ts = record.get("ts")
    try:
        at = int(datetime.fromisoformat(str(ts).replace("Z", "+00:00")).timestamp())
    except (ValueError, TypeError):
        return "unknown", "consent_timestamp_invalid"
    if status == "denied":
        return "denied", "visitor_denied"
    if at > now + 300:
        return "unknown", "consent_timestamp_in_future"
    return "granted", "visitor_granted"


# ---- ledger -------------------------------------------------------------------------------------
class MemoryLedger:
    """Test double and in-process ledger with the same contract as DynamoLedger."""

    def __init__(self):
        self.items: Dict[str, Dict[str, Any]] = {}

    @staticmethod
    def key(platform: str, event_id: str) -> str:
        return "CONVLEDGER#%s#%s" % (platform, sha256_hex(event_id)[:32])

    def get(self, platform: str, event_id: str) -> Optional[Dict[str, Any]]:
        return self.items.get(self.key(platform, event_id))

    def claim(self, platform: str, event_id: str, payment_id: str, idem: str, now: int) -> bool:
        k = self.key(platform, event_id)
        cur = self.items.get(k)
        if cur is not None and cur.get("status") != "failed":
            return False
        self.items[k] = {"id": k, "platform": platform, "paymentRef": sha256_hex(payment_id)[:32], "status": "claimed",
                         "idempotencyKey": idem, "updatedAt": now}
        return True

    def finish(self, platform: str, event_id: str, status: str, http_status: Optional[int], now: int) -> None:
        k = self.key(platform, event_id)
        if k in self.items:
            self.items[k].update(status=status, httpStatus=http_status, updatedAt=now)


class DynamoLedger(MemoryLedger):
    """Conditional-put ledger on an existing table whose partition key is the string attribute `id`."""

    def __init__(self, table):
        self.table = table

    def get(self, platform, event_id):
        try:
            return self.table.get_item(Key={"id": self.key(platform, event_id)}, ConsistentRead=True).get("Item")
        except Exception:  # noqa: BLE001
            raise HubError("conversion ledger unavailable")

    def claim(self, platform, event_id, payment_id, idem, now):
        item = {"id": self.key(platform, event_id), "platform": platform, "paymentRef": sha256_hex(payment_id)[:32],
                "status": "claimed", "idempotencyKey": idem, "updatedAt": now}
        try:
            self.table.put_item(Item=item, ConditionExpression="attribute_not_exists(id) OR #s = :failed",
                                ExpressionAttributeNames={"#s": "status"}, ExpressionAttributeValues={":failed": "failed"})
            return True
        except Exception as e:  # noqa: BLE001
            if getattr(e, "response", {}).get("Error", {}).get("Code") == "ConditionalCheckFailedException":
                return False
            raise HubError("conversion ledger unavailable")

    def finish(self, platform, event_id, status, http_status, now):
        try:
            self.table.update_item(Key={"id": self.key(platform, event_id)},
                                   UpdateExpression="SET #s = :s, httpStatus = :h, updatedAt = :t",
                                   ExpressionAttributeNames={"#s": "status"},
                                   ExpressionAttributeValues={":s": status, ":h": http_status if http_status is not None else -1, ":t": now})
        except Exception:  # noqa: BLE001
            raise HubError("conversion ledger unavailable")


# ---- attempt store ------------------------------------------------------------------------------
class DynamoAttemptStore:
    """Joins a Razorpay `notes.referenceId` to the payment-attempt row (GSI referenceId-index). Read-only.
    Returns only the fields this module needs: nothing else from the row (address, phone, lines) is copied."""
    FIELDS = ("paymentAttemptId", "providerOrderId", "status", "adConsent", "attribution")

    def __init__(self, table):
        self.table = table

    def by_reference(self, reference_id: str) -> Optional[Dict[str, Any]]:
        from boto3.dynamodb.conditions import Key  # local import: the hub runs without boto3 in unit tests
        try:
            rows = self.table.query(IndexName="referenceId-index", KeyConditionExpression=Key("referenceId").eq(reference_id),
                                    Limit=2).get("Items", [])
        except Exception:  # noqa: BLE001
            raise HubError("payment attempt store unavailable")
        if len(rows) != 1:
            return None  # none, or ambiguous: refuse rather than guess
        return {k: rows[0].get(k) for k in self.FIELDS if k in rows[0]}


# ---- platform builders --------------------------------------------------------------------------
def _attr(attempt: Dict[str, Any]) -> Dict[str, Any]:
    a = attempt.get("attribution")
    return a if isinstance(a, dict) else {}


def _clean(v: Any, pattern: str = r"^[A-Za-z0-9_.\-]{3,300}$") -> str:
    return v if isinstance(v, str) and re.match(pattern, v) else ""


class Candidate:
    """One captured, joined payment with everything a builder may use. Never serialised to output."""

    def __init__(self, payment: Dict[str, Any], attempt: Dict[str, Any]):
        self.payment_id = str(payment["id"])
        self.attempt_id = str(attempt["paymentAttemptId"])
        self.event_id = EVENT_PREFIX + self.attempt_id
        self.amount = int(payment["amount"])
        self.currency = str(payment.get("currency") or "INR").upper()
        self.at = int(payment.get("created_at") or 0)
        self.email, self.phone = payment.get("email"), payment.get("contact")
        self.attr = _attr(attempt)


def build_openai(c: Candidate) -> Tuple[Optional[Dict[str, Any]], List[str]]:
    oppref, obref = _clean(c.attr.get("oppref")), _clean(c.attr.get("obref"))
    ev = oai.build_order_event(c.attempt_id, c.amount, c.currency, SOURCE_URL, email=c.email, phone=c.phone,
                               oppref=oppref or None, obref=obref or None, timestamp_ms=c.at * 1000)
    if not ev.get("user") and not oppref:
        return None, ["email_or_phone_or_oppref"]
    return ev, []


def build_meta(c: Candidate) -> Tuple[Optional[Dict[str, Any]], List[str]]:
    user: Dict[str, Any] = {}
    em, ph = hash_email(c.email, "meta"), hash_phone(c.phone, "meta")
    if em:
        user["em"] = [em]
    if ph:
        user["ph"] = [ph]
    fbp, fbc = _clean(c.attr.get("fbp")), _clean(c.attr.get("fbc"))
    if fbp:
        user["fbp"] = fbp
    if fbc:
        user["fbc"] = fbc
    ua = c.attr.get("client_user_agent")
    if isinstance(ua, str) and 0 < len(ua) <= 512:
        user["client_user_agent"] = ua
    if not user:
        return None, ["email_or_phone_or_fbp_or_fbc"]
    # `website` needs a user agent; without one the event is a server-generated record of a web purchase.
    ev = {"event_name": "Purchase", "event_time": c.at, "event_id": c.event_id,
          "action_source": "website" if "client_user_agent" in user else "system_generated",
          "user_data": user, "custom_data": {"currency": c.currency, "value": money(c.amount), "order_id": c.event_id}}
    if ev["action_source"] == "website":
        ev["event_source_url"] = SOURCE_URL
    return ev, []


def build_ga4(c: Candidate) -> Tuple[Optional[Dict[str, Any]], List[str]]:
    cid = _clean(c.attr.get("ga_client_id"), r"^\d{1,12}\.\d{1,12}$")
    if not cid:
        return None, ["ga_client_id"]
    params: Dict[str, Any] = {"transaction_id": c.event_id, "currency": c.currency, "value": money(c.amount)}
    sid = c.attr.get("ga_session_id")
    if isinstance(sid, str) and sid.isdigit():
        params["session_id"] = sid
    return {"client_id": cid, "timestamp_micros": c.at * 1_000_000,
            "events": [{"name": "purchase", "params": params}]}, []


def build_google_ads(c: Candidate, conversion_action: str = "") -> Tuple[Optional[Dict[str, Any]], List[str]]:
    conv: Dict[str, Any] = {"conversionAction": conversion_action, "orderId": c.event_id, "currencyCode": c.currency,
                            "conversionValue": money(c.amount),
                            "conversionDateTime": datetime.fromtimestamp(c.at, IST).strftime("%Y-%m-%d %H:%M:%S") + "+05:30",
                            "consent": {"adUserData": "GRANTED", "adPersonalization": "GRANTED"}}
    for k in ("gclid", "gbraid", "wbraid"):
        v = _clean(c.attr.get(k))
        if v:
            conv[k] = v
            break
    ids = []
    he, hp = hash_email(c.email, "google_ads"), hash_phone(c.phone, "google_ads")
    if he:
        ids.append({"hashedEmail": he})
    if hp:
        ids.append({"hashedPhoneNumber": hp})
    if ids:
        conv["userIdentifiers"] = ids
    if not any(k in conv for k in ("gclid", "gbraid", "wbraid", "userIdentifiers")):
        return None, ["gclid_or_gbraid_or_wbraid_or_email_or_phone"]
    return conv, []


def build_microsoft(c: Candidate, conversion_name: str = "") -> Tuple[Optional[Dict[str, Any]], List[str]]:
    msclkid = _clean(c.attr.get("msclkid"), r"^[A-Za-z0-9]{8,64}$")
    if not msclkid:
        return None, ["msclkid"]
    return {"MicrosoftClickId": msclkid, "ConversionName": conversion_name,
            "ConversionTime": datetime.fromtimestamp(c.at, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "ConversionValue": money(c.amount), "ConversionCurrencyCode": c.currency}, []


def validate_meta(ev: Dict[str, Any]) -> List[str]:
    p: List[str] = []
    if ev.get("event_name") != "Purchase" or not ev.get("event_id"):
        p.append("event_name and event_id are required")
    cd = ev.get("custom_data") or {}
    if not isinstance(cd.get("value"), (int, float)) or not re.fullmatch(r"[A-Z]{3}", str(cd.get("currency", ""))):
        p.append("custom_data.value and ISO currency are required for Purchase")
    ud = ev.get("user_data") or {}
    for k in ("em", "ph"):
        if any(not _SHA.match(x) for x in ud.get(k, [])):
            p.append("user_data.%s must be lowercase SHA-256 hex" % k)
    if ev.get("action_source") == "website" and not (ud.get("client_user_agent") and ev.get("event_source_url")):
        p.append("website events need client_user_agent and event_source_url")
    return p


def validate_ga4(body: Dict[str, Any]) -> List[str]:
    p: List[str] = []
    ev = (body.get("events") or [{}])[0]
    pr = ev.get("params") or {}
    if ev.get("name") != "purchase" or not pr.get("transaction_id"):
        p.append("purchase needs transaction_id")
    if not isinstance(pr.get("value"), (int, float)) or not re.fullmatch(r"[A-Z]{3}", str(pr.get("currency", ""))):
        p.append("purchase needs value and ISO currency")
    return p


def validate_google_ads(conv: Dict[str, Any]) -> List[str]:
    p: List[str] = []
    if not re.fullmatch(r"customers/\d+/conversionActions/\d+", conv.get("conversionAction", "")):
        p.append("conversionAction resource name is not configured")
    for i in conv.get("userIdentifiers", []):
        h = i.get("hashedEmail") or i.get("hashedPhoneNumber") or ""
        if not _SHA.match(h):
            p.append("user identifier must be SHA-256 hex")
    return p


def validate_microsoft(conv: Dict[str, Any]) -> List[str]:
    return [] if conv.get("ConversionName") else ["ConversionName (UET goal name) is not configured"]


# ---- reconciler ---------------------------------------------------------------------------------
class Reconciler:
    """All collaborators are injected, so tests never reach a network and the dry-run path cannot post by accident."""

    def __init__(self, razorpay, attempts, ledger=None, http: Optional[core.Http] = None,
                 openai_key_fn: Callable[[], str] = lambda: "",
                 meta_secret_fn: Callable[[], Dict[str, Any]] = lambda: {},
                 ga4_secret_fn: Callable[[], Dict[str, Any]] = lambda: {},
                 meta_dataset_id: str = "", openai_pixel_id: str = oai.DEFAULT_PIXELS[0],
                 google_ads_conversion_action: str = "", microsoft_conversion_name: str = "",
                 now_fn: Callable[[], int] = lambda: int(time.time())):
        self.razorpay, self.attempts, self.ledger = razorpay, attempts, ledger
        self.http = http or core.Http()
        self.openai_key_fn, self.meta_secret_fn, self.ga4_secret_fn = openai_key_fn, meta_secret_fn, ga4_secret_fn
        self.meta_dataset_id, self.openai_pixel_id = meta_dataset_id, openai_pixel_id
        self.ads_action, self.ms_name, self.now = google_ads_conversion_action, microsoft_conversion_name, now_fn
        self._last_plan: List[Tuple[str, Candidate, Any]] = []

    # -- inputs
    def captured_payments(self, from_ts: int, to_ts: int) -> List[Dict[str, Any]]:
        out: List[Dict[str, Any]] = []
        skip = 0
        while len(out) < MAX_PAYMENTS:
            body = self.razorpay._get("payments", {"from": from_ts, "to": to_ts, "count": 100, "skip": skip})
            items = body.get("items", [])
            out.extend(p for p in items if p.get("status") == "captured")
            if len(items) < 100:
                break
            skip += 100
            if skip > 100_000:
                break
        return out[:MAX_PAYMENTS]

    def _credentials(self) -> Dict[str, bool]:
        meta = self.meta_secret_fn() or {}
        ga4 = self.ga4_secret_fn() or {}
        return {"openai": bool(self.openai_key_fn()),
                "meta": bool(meta.get("access_token") and meta.get("app_secret") and self.meta_dataset_id),
                "ga4": bool(ga4.get("measurement_id") and ga4.get("api_secret")),
                "google_ads": False,   # needs the owner OAuth token that only the Google MCP holds; payload preview only
                "microsoft": False}    # no Microsoft Advertising credential exists

    # -- one payment
    def _evaluate(self, payment: Dict[str, Any], platforms: Tuple[str, ...], seen: Dict[str, str],
                  creds: Dict[str, bool], now: int, ledger_ok: bool) -> Tuple[Dict[str, Any], Optional[Candidate], Dict[str, Any]]:
        pid = str(payment.get("id"))
        row: Dict[str, Any] = {"paymentRef": ref(pid), "amountMinor": int(payment.get("amount") or 0),
                               "currency": str(payment.get("currency") or "INR").upper(),
                               "capturedAgeHours": round(max(0, now - int(payment.get("created_at") or now)) / 3600, 1)}
        notes = payment.get("notes") if isinstance(payment.get("notes"), dict) else {}
        reference = notes.get("referenceId")
        if not isinstance(reference, str) or not reference:
            row.update(join="no_reference_id", consent={"state": "unknown", "reason": "no_attempt"}, platforms={})
            return row, None, {}
        attempt = self.attempts.by_reference(reference)
        if not attempt or not attempt.get("paymentAttemptId"):
            row.update(join="attempt_not_found", consent={"state": "unknown", "reason": "no_attempt"}, platforms={})
            return row, None, {}
        if attempt.get("providerOrderId") and attempt["providerOrderId"] != payment.get("order_id"):
            row.update(join="order_mismatch", consent={"state": "unknown", "reason": "no_attempt"}, platforms={})
            return row, None, {}
        noted = notes.get("paymentAttemptId")
        if noted and noted != attempt["paymentAttemptId"]:
            row.update(join="attempt_mismatch", consent={"state": "unknown", "reason": "no_attempt"}, platforms={})
            return row, None, {}
        cand = Candidate(payment, attempt)
        state, why = consent_state(attempt.get("adConsent"), now)
        row.update(join="ok", eventIdRef=ref(cand.event_id), consent={"state": state, "reason": why},
                   identifiers={"emailHashPrefix": hash_email(cand.email)[:8], "phoneHashPrefix": hash_phone(cand.phone)[:8]},
                   attribution={k: bool(cand.attr.get(k)) for k in ("gclid", "gbraid", "wbraid", "msclkid", "fbp", "fbc",
                                                                     "oppref", "obref", "ga_client_id", "client_user_agent")})
        results: Dict[str, Any] = {}
        payloads: Dict[str, Any] = {}
        for plat in platforms:
            res: Dict[str, Any] = {"decision": "", "dedup": "new", "validation": None, "remote": None}
            results[plat] = res
            if state != "granted":
                res["decision"] = "suppressed_no_consent"   # no payload is even built
                res["dedup"] = "not_checked"
                continue
            builder = {"openai": build_openai, "meta": build_meta, "ga4": build_ga4,
                       "google_ads": lambda c: build_google_ads(c, self.ads_action),
                       "microsoft": lambda c: build_microsoft(c, self.ms_name)}[plat]
            payload, missing = builder(cand)
            if payload is None:
                res.update(decision="missing_required_identifier", missing=missing, dedup="not_checked")
                continue
            if now - cand.at > MAX_AGE[plat]:
                res.update(decision="too_old", dedup="not_checked")
                continue
            res["validation"] = self._validate(plat, payload, now)
            res["dedup"] = self._dedup(plat, cand, seen, ledger_ok)
            if not res["validation"]["valid"]:
                res["decision"] = "invalid_payload"
            elif res["dedup"] in ("already_sent", "duplicate_in_batch", "event_id_conflict", "in_flight"):
                res["decision"] = "skipped_duplicate"
            elif res["dedup"] == "ledger_unavailable":
                res["decision"] = "blocked_no_ledger"
            elif not creds[plat]:
                res["decision"] = "not_configured"
            else:
                res["decision"] = "would_send"
            payloads[plat] = payload
        row["platforms"] = results
        return row, cand, payloads

    def _validate(self, plat: str, payload: Dict[str, Any], now: int) -> Dict[str, Any]:
        if plat == "openai":
            errs = oai.validate_event(payload, now * 1000)
        elif plat == "meta":
            errs = validate_meta(payload)
        elif plat == "ga4":
            errs = validate_ga4(payload)
        elif plat == "google_ads":
            errs = validate_google_ads(payload)
        else:
            errs = validate_microsoft(payload)
        return {"valid": not errs, "problems": errs[:5]}

    def _dedup(self, plat: str, c: Candidate, seen: Dict[str, str], ledger_ok: bool) -> str:
        key = plat + "|" + c.event_id
        if key in seen:
            return "duplicate_in_batch" if seen[key] == c.payment_id else "event_id_conflict"
        seen[key] = c.payment_id
        if self.ledger is None or not ledger_ok:
            return "ledger_unavailable"
        rec = self.ledger.get(plat, c.event_id)
        if rec is None or rec.get("status") == "failed":
            return "new"
        if rec.get("paymentRef") != sha256_hex(c.payment_id)[:32]:
            return "event_id_conflict"
        return "already_sent" if rec.get("status") == "sent" else "in_flight"

    # -- public
    def reconcile(self, from_ts: Optional[int] = None, to_ts: Optional[int] = None,
                  platforms: Optional[List[str]] = None, remote_validate: bool = False,
                  meta_test_event_code: str = "") -> Dict[str, Any]:
        now = self.now()
        to_ts = now if to_ts is None else to_ts
        from_ts = to_ts - 86400 if from_ts is None else from_ts
        if from_ts >= to_ts or to_ts - from_ts > MAX_WINDOW_SECONDS:
            raise HubError("window must be positive and at most 7 days")
        plats = tuple(platforms or PLATFORMS)
        if any(p not in PLATFORMS for p in plats):
            raise HubError("platforms must be among " + ", ".join(PLATFORMS))
        creds = self._credentials()
        ledger_ok = self.ledger is not None
        payments = self.captured_payments(from_ts, to_ts)
        seen: Dict[str, str] = {}
        rows: List[Dict[str, Any]] = []
        send_plan: List[Tuple[str, Candidate, Any]] = []
        for p in payments:
            row, cand, payloads = self._evaluate(p, plats, seen, creds, now, ledger_ok)
            for plat, res in row.get("platforms", {}).items():
                if res["decision"] == "would_send":
                    send_plan.append((plat, cand, payloads[plat]))
                if remote_validate and res["validation"] and res["validation"]["valid"] and res["decision"] in ("would_send", "not_configured"):
                    res["remote"] = self._remote_validate(plat, payloads[plat], meta_test_event_code)
            rows.append(row)
        summary = self._summary(rows, plats)
        summary.update(capturedPayments=len(payments), windowFrom=from_ts, windowTo=to_ts, dryRun=True,
                       credentialsPresent=creds, ledger="configured" if ledger_ok else "not_configured")
        self._last_plan = send_plan
        return {"summary": summary, "payments": rows}

    @staticmethod
    def _summary(rows: List[Dict[str, Any]], plats: Tuple[str, ...]) -> Dict[str, Any]:
        consent: Dict[str, int] = {}
        joins: Dict[str, int] = {}
        decisions: Dict[str, Dict[str, int]] = {p: {} for p in plats}
        for r in rows:
            consent[r["consent"]["state"]] = consent.get(r["consent"]["state"], 0) + 1
            joins[r["join"]] = joins.get(r["join"], 0) + 1
            for p, res in r.get("platforms", {}).items():
                decisions[p][res["decision"]] = decisions[p].get(res["decision"], 0) + 1
        return {"consent": consent, "join": joins, "decisions": decisions}

    # -- remote validate-only calls (never store a conversion)
    def _remote_validate(self, plat: str, payload: Dict[str, Any], meta_test_event_code: str) -> Dict[str, Any]:
        try:
            if plat == "openai":
                key = self.openai_key_fn()
                if not key:
                    return {"status": "not_run", "reason": "openai_conversions_api_key_absent"}
                st, _ = self.http.request("POST", "%s?pid=%s" % (oai.ENDPOINT, self.openai_pixel_id), headers={"Authorization": "Bearer " + key},
                                          json_body={"validate_only": True, "integration_source": "wecare_platform_hub", "events": [payload]})
                return {"status": "ok" if 200 <= st < 300 else "rejected", "httpStatus": st, "validateOnly": True}
            if plat == "meta":
                return self._meta_test(payload, meta_test_event_code)
            if plat == "ga4":
                return self._ga4_debug(payload)
        except HubError as e:
            return {"status": "error", "reason": scrub(str(e))}
        return {"status": "not_run", "reason": "no_validate_only_endpoint_available_here"}

    def _meta_test(self, ev: Dict[str, Any], code: str) -> Dict[str, Any]:
        if not code or not re.fullmatch(r"TEST[A-Za-z0-9]{1,20}", code):
            return {"status": "not_run", "reason": "meta_test_event_code_required_(Events_Manager_Test_Events)"}
        s = self.meta_secret_fn() or {}
        if not (s.get("access_token") and s.get("app_secret") and self.meta_dataset_id):
            return {"status": "not_run", "reason": "meta_credentials_or_dataset_absent"}
        import hashlib as _h
        import hmac
        proof = hmac.new(s["app_secret"].encode(), s["access_token"].encode(), _h.sha256).hexdigest()
        st, body = self.http.request("POST", META_ENDPOINT % urllib.parse.quote(self.meta_dataset_id, safe="") + "?" +
                                     urllib.parse.urlencode({"appsecret_proof": proof}),
                                     headers={"Authorization": "Bearer " + s["access_token"]},
                                     json_body={"data": [ev], "test_event_code": code})
        out: Dict[str, Any] = {"status": "ok" if st == 200 else "rejected", "httpStatus": st, "testEventCode": True}
        if isinstance(body, dict):
            if "events_received" in body:
                out["eventsReceived"] = body.get("events_received")
            if "messages" in body:
                out["messages"] = [scrub(str(m)) for m in (body.get("messages") or [])[:3]]
            err = body.get("error")
            if isinstance(err, dict):
                out["error"] = {k: err.get(k) for k in ("type", "code", "error_subcode")}
                out["error"]["message"] = scrub(str(err.get("message", "")))
        return out

    def _ga4_debug(self, body: Dict[str, Any]) -> Dict[str, Any]:
        s = self.ga4_secret_fn() or {}
        if not (s.get("measurement_id") and s.get("api_secret")):
            return {"status": "not_run", "reason": "ga4_measurement_id_or_api_secret_absent"}
        q = urllib.parse.urlencode({"measurement_id": s["measurement_id"], "api_secret": s["api_secret"]})
        st, resp = self.http.request("POST", GA4_DEBUG + "?" + q, json_body=body)
        msgs = (resp or {}).get("validationMessages", []) if isinstance(resp, dict) else []
        return {"status": "ok" if st == 200 and not msgs else "rejected", "httpStatus": st, "validationMessages": len(msgs),
                "codes": sorted({str(m.get("validationCode")) for m in msgs if isinstance(m, dict)})[:5]}

    # -- real send (WRITE, approval-gated by the gateway)
    def send(self, from_ts: Optional[int], to_ts: Optional[int], platforms: Optional[List[str]],
             dry_run: bool, idempotency_key: str) -> Dict[str, Any]:
        result = self.reconcile(from_ts, to_ts, platforms)
        plan = getattr(self, "_last_plan", [])
        if dry_run:
            return {"dryRun": True, "wouldSend": {p: sum(1 for x in plan if x[0] == p) for p in (platforms or PLATFORMS)},
                    "summary": result["summary"]}
        if self.ledger is None:
            raise HubError("conversion ledger is not configured; refusing to send")
        sent: Dict[str, int] = {}
        failed: Dict[str, int] = {}
        for plat, cand, payload in plan:
            if plat not in ("openai", "meta", "ga4"):
                continue  # google_ads and microsoft stay payload-preview until their credentials exist
            now = self.now()
            if not self.ledger.claim(plat, cand.event_id, cand.payment_id, idempotency_key, now):
                continue
            try:
                st = self._post_live(plat, payload)
            except HubError:
                st = None
            ok = st is not None and 200 <= st < 300
            self.ledger.finish(plat, cand.event_id, "sent" if ok else "failed", st, self.now())
            bucket = sent if ok else failed
            bucket[plat] = bucket.get(plat, 0) + 1
        return {"dryRun": False, "sent": sent, "failed": failed, "summary": result["summary"]}

    def _post_live(self, plat: str, payload: Dict[str, Any]) -> int:
        if plat == "openai":
            st, _ = self.http.request("POST", "%s?pid=%s" % (oai.ENDPOINT, self.openai_pixel_id),
                                      headers={"Authorization": "Bearer " + self.openai_key_fn()},
                                      json_body={"integration_source": "wecare_platform_hub", "events": [payload]})
            return st
        if plat == "meta":
            s = self.meta_secret_fn()
            import hmac
            proof = hmac.new(s["app_secret"].encode(), s["access_token"].encode(), hashlib.sha256).hexdigest()
            st, _ = self.http.request("POST", META_ENDPOINT % urllib.parse.quote(self.meta_dataset_id, safe="") + "?" +
                                      urllib.parse.urlencode({"appsecret_proof": proof}),
                                      headers={"Authorization": "Bearer " + s["access_token"]}, json_body={"data": [payload]})
            return st
        s = self.ga4_secret_fn()
        st, _ = self.http.request("POST", GA4_COLLECT + "?" + urllib.parse.urlencode(
            {"measurement_id": s["measurement_id"], "api_secret": s["api_secret"]}), json_body=payload)
        return st

    # -- tools
    def tools(self) -> List[ToolSpec]:
        plats = {"type": "array", "items": {"type": "string", "enum": list(PLATFORMS)}, "maxItems": len(PLATFORMS)}
        win = {"from_ts": {"type": "integer", "minimum": 0}, "to_ts": {"type": "integer", "minimum": 0}, "platforms": plats}

        def dry(args):
            extra = set(args) - {"from_ts", "to_ts", "platforms", "remote_validate", "meta_test_event_code"}
            if extra:
                raise HubError("unexpected argument: " + sorted(extra)[0])
            return self.reconcile(args.get("from_ts"), args.get("to_ts"), args.get("platforms"),
                                  args.get("remote_validate") is True, str(args.get("meta_test_event_code") or ""))

        def send(args):
            extra = set(args) - {"from_ts", "to_ts", "platforms", "dry_run", "idempotency_key"}
            if extra:
                raise HubError("unexpected argument: " + sorted(extra)[0])
            dry_run = args.get("dry_run", True)
            if not isinstance(dry_run, bool):
                raise HubError("dry_run must be a boolean")
            idem = args.get("idempotency_key", "")
            if not dry_run and not (isinstance(idem, str) and re.fullmatch(r"[A-Za-z0-9._:-]{8,64}", idem)):
                raise HubError("idempotency_key (8-64 chars) is required for a real send")
            return self.send(args.get("from_ts"), args.get("to_ts"), args.get("platforms"), dry_run, idem)

        return [
            ToolSpec("conversions_reconcile_dry_run", "conversions",
                     "Dry-run reconciliation of captured Razorpay payments against ad platforms: consent state, eligible platforms, "
                     "dedup decision and payload validation. Hash prefixes only; never posts a conversion.",
                     core.READ, object_schema(dict(win, remote_validate={"type": "boolean"},
                                                   meta_test_event_code={
                         "type": "string", "maxLength": 24,
                         "description": "Active code from Events Manager > Test Events. An inactive code is NOT a sandbox: Meta receives the event normally."})), dry),
            ToolSpec("conversions_send", "conversions",
                     "Send consented, de-duplicated captured-payment conversions to OpenAI, Meta and GA4 (stores them; affects measurement). "
                     "Dry-run by default. Needs approval and an idempotency key.",
                     core.WRITE, object_schema(dict(win, dry_run={"type": "boolean"}, idempotency_key={"type": "string", "maxLength": 64})), send),
        ]


def scrub(text: str, limit: int = 500) -> str:
    return _HEX64.sub("[hash]", _EMAIL_IN_TEXT.sub("[email]", text))[:limit]
