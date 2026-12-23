"""Plivo voice/PSTN account reads and a gated SMS send.
Secret NAME reused from the existing Lambdas and probe: `wecare/plivo/api` {auth_id, auth_token} (values never logged).
Request shape is the public Plivo REST API, as the existing probe already uses it:
  https://api.plivo.com/v1/Account/{auth_id}/            account (cash_credits = balance)
  .../Number/   .../Message/   .../Call/                  owned numbers, message records, call detail records (GET, paged)
  POST .../Message/  {src, dst, text}                     send (WRITE)
READ tools mask every phone number in results. No call is ever placed and nothing is recorded or answered here.
Webhook signatures (X-Plivo-Signature-V3) are untrusted until the exposed auth token is rotated; this adapter never verifies one.
"""
import base64
import re
from typing import Any, Callable, Dict, Optional
import ph_comms as comms
import ph_core as core
from ph_core import HubError, ToolSpec, object_schema
BASE = "https://api.plivo.com/v1/Account/"
MAX_LIMIT = 20
MAX_OFFSET = 10000
MAX_SMS_TEXT = 1600
_AUTH_ID = re.compile(r"^[A-Za-z0-9]{3,40}$")
_SRC = re.compile(r"^(\+[1-9][0-9]{7,14}|[A-Za-z0-9]{3,11})$")
_STATE = re.compile(r"^[a-z_]{3,20}$")
_DIRECTION = ("inbound", "outbound")
_TIME = re.compile(r"^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}(:\d{2})?)?$")
_NUMBER_KEYS = ("from_number", "to_number", "src", "dst", "number", "caller_name")
def _mask_value(v: Any) -> Any:
    return comms.mask(v) if isinstance(v, str) and re.fullmatch(r"\+?[0-9]{6,15}", v) else v
def _project(rec: Dict[str, Any], keys) -> Dict[str, Any]:
    out = {}
    for k in keys:
        if k in rec:
            out[k] = _mask_value(rec[k]) if k in _NUMBER_KEYS else rec[k]
    return out
class PlivoAdapter:
    def __init__(self, secret_fn: Callable[[], Dict[str, Any]], http: Optional[core.Http] = None,
                 allowlist_fn: Optional[Callable[[], str]] = None):
        self._secret, self.http = secret_fn, http or core.Http()
        self._allow = allowlist_fn or (lambda: "")
    def _auth(self):
        d = self._secret() or {}
        auth_id, token = str(d.get("auth_id") or "").strip(), str(d.get("auth_token") or "")
        if not _AUTH_ID.match(auth_id) or not token:
            raise HubError("Plivo is not configured (secret wecare/plivo/api needs auth_id and auth_token).")
        basic = base64.b64encode(("%s:%s" % (auth_id, token)).encode()).decode()
        return auth_id, {"Authorization": "Basic " + basic}
    def _get(self, path: str, params: Optional[Dict[str, Any]] = None):
        import urllib.parse
        auth_id, headers = self._auth()
        url = BASE + auth_id + "/" + path
        if params:
            url += "?" + urllib.parse.urlencode(params)
        status, body = self.http.request("GET", url, headers=headers)
        if status in (401, 403):
            raise HubError("Plivo rejected the credentials (HTTP %s)." % status)
        if status != 200 or not isinstance(body, dict):
            raise HubError("Plivo request failed (HTTP %s)." % status)
        return body
    @staticmethod
    def _page(args) -> Dict[str, int]:
        limit, offset = args.get("limit", 10), args.get("offset", 0)
        if not isinstance(limit, int) or isinstance(limit, bool) or not 1 <= limit <= MAX_LIMIT:
            raise HubError("limit must be 1..%d" % MAX_LIMIT)
        if not isinstance(offset, int) or isinstance(offset, bool) or not 0 <= offset <= MAX_OFFSET:
            raise HubError("offset must be 0..%d" % MAX_OFFSET)
        return {"limit": limit, "offset": offset}
    @staticmethod
    def _filters(args, spec: Dict[str, Any]) -> Dict[str, str]:
        out = {}
        for name, rule in spec.items():
            if name not in args:
                continue
            v = args[name]
            ok = (v in rule) if isinstance(rule, tuple) else isinstance(v, str) and bool(rule.match(v))
            if not ok:
                raise HubError("invalid %s" % name)
            out[name] = v
        return out
    # ---- READ ----------------------------------------------------------------
    def account(self, args):
        comms.reject_unknown(args, set())
        d = self._get("")
        keep = ("account_type", "state", "name", "cash_credits", "auto_recharge", "timezone", "resource_uri")
        out = {k: d[k] for k in keep if k in d}
        out.pop("resource_uri", None)  # contains the auth id
        return out
    def numbers(self, args):
        comms.reject_unknown(args, {"limit", "offset"})
        d = self._get("Number/", self._page(args))
        return {"meta": d.get("meta"), "numbers": [
            _project(n, ("number", "alias", "type", "region", "country", "voice_enabled", "sms_enabled", "monthly_rental_rate", "application", "number_type"))
            for n in d.get("objects", []) if isinstance(n, dict)]}
    def messages(self, args):
        comms.reject_unknown(args, {"limit", "offset", "message_state", "message_direction", "message_time__gte", "message_time__lte"})
        q = self._page(args)
        q.update(self._filters(args, {"message_state": _STATE, "message_direction": _DIRECTION,
                                      "message_time__gte": _TIME, "message_time__lte": _TIME}))
        d = self._get("Message/", q)
        return {"meta": d.get("meta"), "messages": [
            _project(m, ("message_uuid", "message_direction", "message_state", "message_type", "message_time", "from_number", "to_number", "units", "total_amount", "error_code"))
            for m in d.get("objects", []) if isinstance(m, dict)]}
    def calls(self, args):
        comms.reject_unknown(args, {"limit", "offset", "call_direction", "end_time__gte", "end_time__lte"})
        q = self._page(args)
        q.update(self._filters(args, {"call_direction": _DIRECTION, "end_time__gte": _TIME, "end_time__lte": _TIME}))
        d = self._get("Call/", q)
        return {"meta": d.get("meta"), "calls": [
            _project(c, ("call_uuid", "call_direction", "call_state", "call_duration", "bill_duration", "from_number", "to_number", "end_time", "hangup_cause_name", "hangup_source", "total_amount"))
            for c in d.get("objects", []) if isinstance(c, dict)]}
    # ---- WRITE ---------------------------------------------------------------
    def send_sms(self, args):
        comms.reject_unknown(args, {"src", "dst", "text", "consent", "dry_run"})
        src = args.get("src")
        if not isinstance(src, str) or not _SRC.match(src):
            raise HubError("src must be an owned E.164 number or an approved sender id")
        dst = comms.check_number(args.get("dst"), "dst")
        text = comms.check_text(args.get("text"), MAX_SMS_TEXT)
        consent = comms.check_consent(args.get("consent"))
        if comms.check_dry_run(args):
            return comms.preview("Plivo", "sms", dst, consent, text, src=comms.mask(src) if src.startswith("+") else src)
        comms.require_allowed(dst, comms.parse_allowlist(self._allow()))
        auth_id, headers = self._auth()
        status, body = self.http.request("POST", BASE + auth_id + "/Message/", headers=headers,
                                         json_body={"src": src, "dst": dst, "text": text})
        ok = status in (200, 201, 202) and isinstance(body, dict)
        uuids = body.get("message_uuid") if ok else None
        return {"dryRun": False, "service": "Plivo", "kind": "sms", "to": comms.mask(dst), "sent": ok,
                "messageUuid": uuids, "httpStatus": status}
    def tools(self):
        S, R = "plivo", core.READ
        page = {"limit": {"type": "integer", "minimum": 1, "maximum": MAX_LIMIT}, "offset": {"type": "integer", "minimum": 0, "maximum": MAX_OFFSET}}
        when = {"type": "string", "description": "UTC 'YYYY-MM-DD HH:MM[:SS]'"}
        return [
            ToolSpec("plivo_account", S, "Plivo account state and balance (cash credits).", R, object_schema({}), self.account),
            ToolSpec("plivo_list_numbers", S, "Plivo numbers owned by the account (masked).", R, object_schema(page), self.numbers),
            ToolSpec("plivo_list_messages", S, "Plivo message records, newest first, numbers masked.", R, object_schema(dict(
                page, message_state={"type": "string"}, message_direction={"type": "string", "enum": list(_DIRECTION)},
                message_time__gte=when, message_time__lte=when)), self.messages),
            ToolSpec("plivo_list_calls", S, "Plivo call detail records, newest first, numbers masked.", R, object_schema(dict(
                page, call_direction={"type": "string", "enum": list(_DIRECTION)}, end_time__gte=when, end_time__lte=when)), self.calls),
            ToolSpec("plivo_send_sms", S, "Send one SMS through Plivo. Dry-run by default; live sends only to allow-listed test recipients.", core.WRITE,
                     object_schema({"src": {"type": "string"}, "dst": {"type": "string", "description": "E.164"},
                                    "text": {"type": "string", "maxLength": MAX_SMS_TEXT}, "consent": comms.consent_schema(),
                                    "dry_run": {"type": "boolean", "description": "Default true."}},
                                   ("src", "dst", "text", "consent")), self.send_sms),
        ]
