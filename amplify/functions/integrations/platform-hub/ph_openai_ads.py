"""OpenAI Ads conversion tracking: Conversions API validation, send, and pixel audit.

Source of truth for field rules: https://developers.openai.com/ads/conversions-api
`validate_only` (same page, request table): "Validates events without saving them when `true`". It is a
server-side check only. It does not make an event a test event, so an `order_created` sent with it is still
a purchase payload. That is why probes use `page_viewed` with an id prefixed `probe:` and why
`server_validate` refuses `purchase:` ids.
Credentials: Secrets Manager `wecare/openai-conversions-api` {"api_key"}. The same secret the
existing server-side sender (lambda_utils.openai_capi) reads. This module adds no second credential.

* `validate_events` checks the payload locally, and optionally with the API's `validate_only` flag
  (nothing is stored). It is READ.
* `send_events` stores conversions, which changes ad measurement and optimisation. It is WRITE:
  dry-run by default and approval-gated.
"""
import hashlib
import re
import time
from typing import Any, Dict, List, Optional

import ph_core as core
from ph_core import HubError, ToolSpec, object_schema

ENDPOINT = "https://bzr.openai.com/v1/events"
EVENT_TYPES = ("appointment_scheduled", "checkout_started", "contents_viewed", "custom", "items_added",
               "lead_created", "order_created", "page_viewed", "registration_completed",
               "subscription_created", "trial_started", "app_installed", "app_opened")
ACTION_SOURCES = ("web", "mobile_app", "offline", "physical_store", "phone_call", "email", "other")
DATA_TYPES = ("contents", "customer_action", "plan_enrollment", "custom")
MAX_BATCH = 1000
MAX_PAST_MS = 7 * 86400 * 1000
MAX_FUTURE_MS = 10 * 60 * 1000
PRIMARY_PIXEL = "SeJnm9pfoyex1LyNkDzsbM"
UNVERIFIED_PIXELS = ("RQbAvk8osPsNoQvWJBtJWE",)  # seen in old config; never confirmed in Ads Manager
DEFAULT_PIXELS = (PRIMARY_PIXEL,)
_PURCHASE_ID = re.compile(r"purchase:[A-Za-z0-9_-]{1,64}", re.ASCII)  # always used with fullmatch ($ would accept a trailing newline)
# Custom events with these names are purchases in all but name and get the same captured-payment check.
_PURCHASE_LIKE_NAMES = frozenset(("purchase", "order", "order_created", "checkout_completed"))
# Markers that identify test, probe or synthetic traffic. Such events never go to the production pixel.
_TEST_MARKER = re.compile(r"hubprobe|(?<![a-z])(?:test|probe|synthetic|dummy|fake|sample|example|sandbox)(?![a-z])", re.I)
_CUSTOM_NAME = re.compile(r"^[A-Za-z0-9]([A-Za-z0-9_-]{0,62}[A-Za-z0-9])?$", re.ASCII)
_SHA256 = re.compile(r"^[0-9a-f]{64}$", re.ASCII)
_PIXEL = re.compile(r"^[A-Za-z0-9_-]{8,64}$", re.ASCII)
_HASH_LISTS = ("phone_numbers_sha256", "emails_sha256", "external_ids_sha256",
               "first_names_sha256", "last_names_sha256")
_RAW_LISTS = ("regions", "postal_codes", "cities", "countries")
_SOURCE_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$", re.ASCII)


def _is_purchase_like(e: Any) -> bool:
    """order_created, a custom event named like a purchase, or any custom event carrying an amount."""
    if not isinstance(e, dict):
        return False
    if e.get("type") == "order_created":
        return True
    if e.get("type") != "custom":
        return False
    name = e.get("custom_event_name")
    if isinstance(name, str) and name.strip().lower() in _PURCHASE_LIKE_NAMES:
        return True
    data = e.get("data")
    return (isinstance(data, dict) and "amount" in data) or "amount" in e
# ---- identifier normalisation (documented rules) ---------------------------

def _sha(v: str) -> str:
    return hashlib.sha256(v.encode("utf-8")).hexdigest()


def hash_email(email: Any) -> str:
    v = str(email or "").strip().lower()
    return _sha(v) if "@" in v else ""


def hash_phone(phone: Any) -> str:
    d = re.sub(r"[\s().\-]", "", str(phone or "")).lstrip("+").lstrip("0")
    return _sha(d) if re.fullmatch(r"\d{8,15}", d) else ""


def hash_external_id(value: Any) -> str:
    v = str(value or "").strip()
    return _sha(v) if v else ""


def hash_name(name: Any) -> str:
    v = re.sub(r"[\s!-/:-@\[-`{-~]", "", str(name or "").lower())  # whitespace + ASCII punctuation; keep non-ASCII
    return _sha(v) if v else ""


# ---- validation ------------------------------------------------------------

def validate_event(ev: Any, now_ms: Optional[int] = None) -> List[str]:
    """Return a list of problems (empty means the event satisfies the documented contract)."""
    now_ms = int(time.time() * 1000) if now_ms is None else now_ms
    errs: List[str] = []
    if not isinstance(ev, dict):
        return ["event must be an object"]
    if not isinstance(ev.get("id"), str) or not ev["id"].strip():
        errs.append("id must be a non-empty string")
    et = ev.get("type")
    if et not in EVENT_TYPES:
        errs.append("type must be one of the documented event types")
    ts = ev.get("timestamp_ms")
    if isinstance(ts, bool) or not isinstance(ts, int):
        errs.append("timestamp_ms must be an integer")
    elif ts < now_ms - MAX_PAST_MS or ts > now_ms + MAX_FUTURE_MS:
        errs.append("timestamp_ms must be within the last 7 days and at most 10 minutes ahead")
    if et == "custom":
        name = ev.get("custom_event_name")
        if not isinstance(name, str) or not _CUSTOM_NAME.fullmatch(name) or name.lower() in EVENT_TYPES:
            errs.append("custom_event_name must be 1-64 chars [A-Za-z0-9_-], start/end alphanumeric, not a standard name")
    src = ev.get("action_source")
    if src is not None and src not in ACTION_SOURCES:
        errs.append("action_source invalid")
    if et in ("app_installed", "app_opened") and src != "mobile_app":
        errs.append("app events require action_source mobile_app")
    if src == "web":
        url = ev.get("source_url")
        if not isinstance(url, str) or not re.match(r"^https?://[^/\s]+", url):
            errs.append("source_url with scheme and host is required for web events")
    data = ev.get("data")
    if not isinstance(data, dict) or data.get("type") not in DATA_TYPES:
        errs.append("data.type must be one of " + ", ".join(DATA_TYPES))
    elif isinstance(data, dict):
        amt = data.get("amount")
        if amt is not None:
            if isinstance(amt, bool) or not isinstance(amt, int) or amt < 0:
                errs.append("data.amount must be a non-negative integer in minor units")
            if not (isinstance(data.get("currency"), str) and re.fullmatch(r"[A-Za-z]{3}", data["currency"])):
                errs.append("data.currency (ISO 4217) is required with amount")
        if data.get("type") == "customer_action" and "contents" in data:
            errs.append("contents is not allowed for customer_action")
        for i, c in enumerate(data.get("contents", []) or []):
            if not isinstance(c, dict):
                errs.append("contents[%d] must be an object" % i)
            elif "quantity" in c and (isinstance(c["quantity"], bool) or not isinstance(c["quantity"], int)):
                errs.append("contents[%d].quantity must be an integer" % i)
    user = ev.get("user")
    if user is not None:
        if not isinstance(user, dict):
            errs.append("user must be an object")
        else:
            for k in _HASH_LISTS:
                vals = user.get(k)
                if vals is None:
                    continue
                if not isinstance(vals, list) or len(set(map(str, vals))) > 3:
                    errs.append("user.%s must be a list of at most 3 values" % k)
                elif any(not isinstance(v, str) or not _SHA256.fullmatch(v) for v in vals):
                    errs.append("user.%s must contain lowercase 64-char SHA-256 hex (never raw values)" % k)
            for k in _RAW_LISTS:
                vals = user.get(k)
                if vals is not None and (not isinstance(vals, list) or len(vals) > 3):
                    errs.append("user.%s must be a list of at most 3 values" % k)
            for k in ("emails", "phones", "email", "phone"):
                if k in user:
                    errs.append("user.%s: raw identifiers are not accepted; send *_sha256 fields" % k)
    return errs


def validate_batch(events: Any, now_ms: Optional[int] = None) -> Dict[str, Any]:
    if not isinstance(events, list) or not 1 <= len(events) <= MAX_BATCH:
        raise HubError("events must be a list of 1..%d" % MAX_BATCH)
    problems = {}
    ids = [e.get("id") for e in events if isinstance(e, dict)]
    for i, e in enumerate(events):
        errs = validate_event(e, now_ms)
        if errs:
            problems[i] = errs
    dupes = sorted({x for x in ids if ids.count(x) > 1 and isinstance(x, str)})
    return {"valid": not problems and not dupes, "count": len(events), "problems": problems, "duplicateIds": dupes}


def build_order_event(attempt_id: str, amount_minor: int, currency: str, source_url: str, *,
                      email: Any = None, phone: Any = None, external_id: Any = None,
                      oppref: Optional[str] = None, obref: Optional[str] = None,
                      timestamp_ms: Optional[int] = None) -> Dict[str, Any]:
    """`order_created` with the id convention `purchase:<attempt>` shared with the browser pixel for dedup."""
    user: Dict[str, Any] = {}
    for key, value in (("emails_sha256", hash_email(email)), ("phone_numbers_sha256", hash_phone(phone)),
                       ("external_ids_sha256", hash_external_id(external_id))):
        if value:
            user[key] = [value]
    if obref:
        user["obref"] = obref
    ev: Dict[str, Any] = {"id": "purchase:%s" % attempt_id, "type": "order_created",
                          "timestamp_ms": int(time.time() * 1000) if timestamp_ms is None else timestamp_ms,
                          "action_source": "web", "source_url": source_url,
                          "data": {"type": "contents", "amount": amount_minor, "currency": currency.upper()}}
    if oppref:
        ev["oppref"] = oppref
    if user:
        ev["user"] = user
    return ev


# ---- adapter ---------------------------------------------------------------

class OpenAiAdsAdapter:
    def __init__(self, api_key_fn, http: Optional[core.Http] = None, gtm=None,
                 pixel_ids=DEFAULT_PIXELS, integration_source: str = "wecare_platform_hub",
                 payment_checker=None):
        """payment_checker(attempt_id, event) -> bool must confirm a Razorpay payment in state `captured`
        for that attempt (amount and currency of the event). Without one, order_created is never sent."""
        self._api_key_fn, self.http, self.gtm = api_key_fn, http or core.Http(), gtm
        self.payment_checker = payment_checker
        self.pixel_ids = tuple(pixel_ids)
        if not _SOURCE_ID.fullmatch(integration_source):
            raise ValueError("invalid integration_source")
        self.integration_source = integration_source

    def _pixel(self, args) -> str:
        p = args.get("pixel_id")
        if p in UNVERIFIED_PIXELS:
            raise HubError("unverified pixel, confirm in Ads Manager")
        if not isinstance(p, str) or not _PIXEL.fullmatch(p) or p not in self.pixel_ids:
            raise HubError("pixel_id must be one of the registered WECARE pixels")
        return p

    def _post(self, pixel: str, events: List[Dict[str, Any]], validate_only: bool):
        key = self._api_key_fn()
        if not key:
            raise HubError("OpenAI Conversions API key is not configured (secret wecare/openai-conversions-api).")
        status, body = self.http.request(
            "POST", "%s?pid=%s" % (ENDPOINT, pixel), headers={"Authorization": "Bearer " + key},
            json_body={"validate_only": validate_only, "integration_source": self.integration_source, "events": events})
        if status in (401, 403):
            raise HubError("OpenAI rejected the Conversions API key (HTTP %s)." % status)
        if not 200 <= status < 300:
            raise HubError("OpenAI Conversions API request failed (HTTP %s)." % status)
        return {"httpStatus": status, "validateOnly": validate_only, "events": len(events)}

    def validate_events(self, args, *, from_purchase_path: bool = False):
        extra = set(args) - {"pixel_id", "events", "server_validate"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        pixel = self._pixel(args)
        report = validate_batch(args.get("events"))
        report["serverValidated"] = None
        if args.get("server_validate") is True and not from_purchase_path:
            # Probes and ad-hoc validation must never carry a purchase, even with validate_only.
            for e in args.get("events") or []:
                if isinstance(e, dict) and (_is_purchase_like(e) or str(e.get("id", "")).lower().startswith("purchase:")):
                    raise HubError("server_validate refuses purchase events outside the purchase path")
        if args.get("server_validate") is True and report["valid"]:
            report["serverValidated"] = self._post(pixel, args["events"], True)
        return report

    def send_events(self, args):
        extra = set(args) - {"pixel_id", "events", "dry_run"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        pixel = self._pixel(args)
        report = validate_batch(args.get("events"))
        if not report["valid"]:
            raise HubError("events failed validation; run openai_ads_validate_events")
        self._check_sendable(args["events"])
        dry = args.get("dry_run", True)
        if not isinstance(dry, bool):
            raise HubError("dry_run must be a boolean")
        if dry:
            return {"dryRun": True, "wouldSend": report["count"], "pixel": pixel}
        return self._post(pixel, args["events"], False)

    def _check_sendable(self, events: List[Dict[str, Any]]) -> None:
        """Production send rules: no test/synthetic markers; purchases need a confirmed captured payment."""
        for e in events:
            for field in ("id", "custom_event_name"):
                if isinstance(e.get(field), str) and _TEST_MARKER.search(e[field]):
                    raise HubError("event carries a test/synthetic marker in %s; not sent to the production pixel" % field)
            if e.get("test") or e.get("test_event_code") or e.get("validate_only"):
                raise HubError("test events are not sent to the production pixel")
            if not _is_purchase_like(e):
                continue
            if not isinstance(e.get("id"), str) or not _PURCHASE_ID.fullmatch(e["id"]):
                raise HubError("purchase events need an id matching purchase:[A-Za-z0-9_-]{1,64}")
            if self.payment_checker is None:
                raise HubError("purchase event is not sent: no Razorpay reconciliation is available")
            try:
                confirmed = self.payment_checker(e["id"][len("purchase:"):], e) is True
            except Exception:  # noqa: BLE001 - fail closed
                confirmed = False
            if not confirmed:
                raise HubError("purchase event is not sent: no captured Razorpay payment confirmed for this attempt")

    def audit_tracking(self, args):
        extra = set(args) - {"container_path", "site_url"}
        if extra:
            raise HubError("unexpected argument: " + sorted(extra)[0])
        if self.gtm is None:
            raise HubError("GTM adapter not configured")
        return self.gtm.audit_tracking({"container_path": args.get("container_path"),
                                        "site_url": args.get("site_url", "https://wecare.digital/")})

    def tools(self):
        events = {"type": "array", "items": {"type": "object"}, "minItems": 1, "maxItems": MAX_BATCH}
        pixel = {"type": "string", "description": "Registered WECARE pixel id"}
        return [
            ToolSpec("openai_ads_validate_events", "openai-ads", "Validate Conversions API events against the documented contract; optional server-side validate_only (nothing stored).",
                     core.READ, object_schema({"pixel_id": pixel, "events": events, "server_validate": {"type": "boolean"}},
                                              ("pixel_id", "events")), self.validate_events),
            ToolSpec("openai_ads_audit_tracking", "openai-ads", "Audit OpenAI pixel setup across the live site HTML and the published GTM container.",
                     core.READ, object_schema({"container_path": {"type": "string"}, "site_url": {"type": "string"}},
                                              ("container_path",)), self.audit_tracking),
            ToolSpec("openai_ads_send_events", "openai-ads", "Send conversion events to OpenAI (stores them; affects measurement).",
                     core.WRITE, object_schema({"pixel_id": pixel, "events": events, "dry_run": {"type": "boolean"}},
                                               ("pixel_id", "events")), self.send_events),
        ]
