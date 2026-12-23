"""Sinch India SMS (Push GET API) and RCS (Conversation API) for the hub.
Secret NAMES are the existing Lambdas' (values are never read into code or logs); the hub reads them from config so this
module holds no provider host or secret id (scripts/check_provider_allowlist.py scopes those to the RCS modules):
  SINCH_SMS_SECRET (wecare/sinch/sms)   {appid, userId, pass}                      fields as lambda_utils.notifications.sinch_sms
  SINCH_RCS_SECRET (wecare/sinch/rcs)   {username, password, project_id, app_id}   fields as lambda_utils.sinch_rcs / rcs-send
Endpoints come from config too, with the shapes the existing modules use (same values as their constants):
  SINCH_SMS_URL       the Push GET API TextListener URL on the India gateway   (DLT ids required)
  SINCH_RCS_AUTH_URL  the password-grant token URL (client_id ipmessaging-client)
  SINCH_RCS_API_BASE  .../v1/projects, then /{project_id}/messages:send (RCS only, no SMS fallback)
With any of them unset, the tool refuses with "not configured" and makes no request.
Tools
  READ   sinch_rcs_message_status  GET .../projects/{project_id}/messages/{message_id}
         CONTRACT NOTE: this path is the public Sinch Conversation API shape on the same host/prefix that `messages:send`
         proves. It has NOT been exercised live: the stored RCS credential gets HTTP 401 at the token endpoint (gap G-15).
  WRITE  sinch_sms_send, sinch_rcs_send_text  (ph_comms contract: dry-run default, consent, allow-list, signed approval)
Not offered, on purpose
  * SMS delivery report / batch status: the India Push GET API has no read endpoint. Delivery reports arrive by webhook.
  * RCS capability lookup: the Conversation API answers it asynchronously by webhook, so a synchronous tool cannot return it.
Webhook signatures for these providers are untrusted until the exposed secrets are rotated; nothing here verifies or trusts one.
"""
import re
import urllib.parse
from typing import Any, Callable, Dict, Optional
import ph_comms as comms
import ph_core as core
from ph_core import HubError, ToolSpec, object_schema
ENDPOINT_ENV = {"sms_url": "SINCH_SMS_URL", "rcs_auth_url": "SINCH_RCS_AUTH_URL", "rcs_api_base": "SINCH_RCS_API_BASE"}
GET_MAX_URL_LENGTH = 1024        # Push API v3.7 section 5.1.1
MAX_SMS_TEXT = 600
MAX_RCS_TEXT = 2000
_INDIA = re.compile(r"^\+91[6-9][0-9]{9}$")
_HEADER = re.compile(r"^[A-Za-z]{6}$")
_DLT = re.compile(r"^[0-9]{12,25}$")
_ACCOUNT = re.compile(r"^[A-Za-z0-9_.-]{1,64}$")
_SAFE_ID = re.compile(r"^[A-Za-z0-9_.-]{1,128}$")
_RESPID = re.compile(r"^[A-Za-z0-9_.]+(?:-[A-Za-z0-9_.]+){2,}$")
_CODE = re.compile(r"^-\d+$")
def classify_sms(status: int, body: str) -> Dict[str, Any]:
    """Bare response id = accepted by the gateway (not delivered); bare negative code = refused."""
    text = (body or "").strip()
    if 200 <= status < 300:
        if _CODE.match(text):
            return {"accepted": False, "providerCode": text}
        if _RESPID.match(text) and len(text) <= 120:
            return {"accepted": True, "providerMessageId": text}
        return {"accepted": False, "providerCode": "UNEXPECTED_RESPONSE"}
    return {"accepted": False, "providerCode": "HTTP_%d" % status}
class SinchAdapter:
    def __init__(self, sms_secret_fn: Callable[[], Dict[str, Any]], rcs_secret_fn: Callable[[], Dict[str, Any]],
                 http: Optional[core.Http] = None, allowlist_fn: Optional[Callable[[], str]] = None,
                 endpoints: Optional[Dict[str, str]] = None):
        self._sms, self._rcs = sms_secret_fn, rcs_secret_fn
        self._endpoints = endpoints or {}
        self.http = http or comms.TextHttp()
        self._allow = allowlist_fn or (lambda: "")
    def _endpoint(self, name: str) -> str:
        v = str(self._endpoints.get(name) or "").strip().rstrip("/")
        if not v.startswith("https://") or any(c in v for c in "\r\n ?#"):
            raise HubError("Sinch is not configured: %s is unset or not an https URL." % ENDPOINT_ENV[name])
        return v
    # ---- credentials -------------------------------------------------------
    def _sms_credentials(self) -> Dict[str, str]:
        d = self._sms() or {}
        app = str(d.get("appid") or d.get("app_id") or "").strip()
        user = str(d.get("userId") or d.get("user_id") or app).strip()
        pw = str(d.get("pass") or "")
        if not _ACCOUNT.match(app) or not _ACCOUNT.match(user) or not pw or any(c in pw for c in "\r\n\x00"):
            raise HubError("Sinch SMS is not configured (secret wecare/sinch/sms needs appid, userId, pass).")
        return {"appid": app, "userId": user, "pass": pw}
    def _rcs_credentials(self) -> Dict[str, str]:
        d = self._rcs() or {}
        out = {k: str(d.get(k) or "").strip() for k in ("username", "password", "project_id", "app_id")}
        missing = [k for k, v in out.items() if not v]
        if missing:
            raise HubError("Sinch RCS is not configured (secret wecare/sinch/rcs is missing: %s)." % ", ".join(missing))
        if not _SAFE_ID.match(out["project_id"]) or not _SAFE_ID.match(out["app_id"]):
            raise HubError("Sinch RCS project_id/app_id in the secret are malformed.")
        return out
    def _rcs_token(self, creds: Dict[str, str]) -> str:
        status, body = self.http.request("POST", self._endpoint("rcs_auth_url"), form={
            "grant_type": "password", "client_id": "ipmessaging-client",
            "username": creds["username"], "password": creds["password"]})
        token = body.get("access_token") if isinstance(body, dict) else None
        if status != 200 or not token:
            hint = " The stored credential type is unconfirmed (gap G-15)." if status in (400, 401, 403) else ""
            raise HubError("Sinch RCS authentication failed (HTTP %s).%s" % (status, hint))
        return token
    # ---- READ ----------------------------------------------------------------
    def rcs_message_status(self, args):
        comms.reject_unknown(args, {"message_id"})
        mid = args.get("message_id")
        if not isinstance(mid, str) or not _SAFE_ID.match(mid):
            raise HubError("message_id must be 1..128 of letters, digits, '.', '_' or '-'")
        creds = self._rcs_credentials()
        token = self._rcs_token(creds)
        status, body = self.http.request("GET", "%s/%s/messages/%s" % (self._endpoint("rcs_api_base"), creds["project_id"], urllib.parse.quote(mid, safe="")),
                                         headers={"Authorization": "Bearer " + token})
        if status == 404:
            return {"found": False}
        if status != 200 or not isinstance(body, dict):
            raise HubError("Sinch RCS status lookup failed (HTTP %s)." % status)
        keep = ("id", "direction", "channel_identity", "conversation_id", "accept_time", "delivery_status", "status", "reason", "metadata")
        out = {k: body[k] for k in keep if k in body}
        ci = out.get("channel_identity")
        if isinstance(ci, dict) and ci.get("identity"):
            out["channel_identity"] = dict(ci, identity=comms.mask(str(ci["identity"])))
        return {"found": True, "message": out}
    # ---- WRITE ---------------------------------------------------------------
    def sms_send(self, args):
        comms.reject_unknown(args, {"to", "sender_id", "entity_id", "template_id", "text", "consent", "dry_run"})
        to = comms.check_number(args.get("to"))
        if not _INDIA.match(to):
            raise HubError("Sinch India SMS serves +91 mobile numbers only")
        sender = args.get("sender_id")
        if not isinstance(sender, str) or not _HEADER.match(sender):
            raise HubError("sender_id must be the 6-letter DLT header")
        for f in ("entity_id", "template_id"):
            if not isinstance(args.get(f), str) or not _DLT.match(args[f]):
                raise HubError("%s must be the 12..25 digit DLT id" % f)
        text = comms.check_text(args.get("text"), MAX_SMS_TEXT)
        consent = comms.check_consent(args.get("consent"))
        if comms.check_dry_run(args):
            return comms.preview("Sinch", "sms", to, consent, text, senderId=sender)
        comms.require_allowed(to, comms.parse_allowlist(self._allow()))
        cred = self._sms_credentials()
        base = self._endpoint("sms_url")
        query = urllib.parse.urlencode({
            "appid": cred["appid"], "userId": cred["userId"], "pass": cred["pass"], "contenttype": "1", "from": sender,
            "to": to.lstrip("+"), "text": text, "alert": "1", "selfid": "true", "intflag": "false",
            "dpi": args["entity_id"], "dtm": args["template_id"], "tc": "3"})
        url = base + "?" + query          # carries the password: never logged, never returned
        if len(url) > GET_MAX_URL_LENGTH:
            raise HubError("SMS text is too long for the Sinch GET API (1024 character URL limit)")
        status, body = comms.text_request(self.http, "GET", url)
        res = classify_sms(status, body)
        res.update({"dryRun": False, "service": "Sinch", "kind": "sms", "to": comms.mask(to), "sent": res["accepted"]})
        return res
    def rcs_send_text(self, args):
        comms.reject_unknown(args, {"to", "text", "consent", "dry_run"})
        to = comms.check_number(args.get("to"))
        if not _INDIA.match(to):
            raise HubError("Sinch India RCS serves +91 mobile numbers only")
        text = comms.check_text(args.get("text"), MAX_RCS_TEXT)
        consent = comms.check_consent(args.get("consent"))
        if comms.check_dry_run(args):
            return comms.preview("Sinch", "rcs", to, consent, text)
        comms.require_allowed(to, comms.parse_allowlist(self._allow()))
        creds = self._rcs_credentials()
        token = self._rcs_token(creds)
        payload = {"app_id": creds["app_id"],
                   "recipient": {"identified_by": {"channel_identities": [{"channel": "RCS", "identity": to.lstrip("+")}]}},
                   "message": {"text_message": {"text": text}}}   # no channel_priority_order: never falls back to SMS
        status, body = self.http.request("POST", "%s/%s/messages:send" % (self._endpoint("rcs_api_base"), creds["project_id"]),
                                         headers={"Authorization": "Bearer " + token}, json_body=payload)
        ok = 200 <= status < 300 and isinstance(body, dict)
        return {"dryRun": False, "service": "Sinch", "kind": "rcs", "to": comms.mask(to), "sent": ok,
                "providerMessageId": (body or {}).get("message_id") if ok else None, "httpStatus": status}
    def tools(self):
        S = "sinch"
        consent = comms.consent_schema()
        dry = {"type": "boolean", "description": "Default true. Live sending also needs an allow-listed recipient."}
        return [
            ToolSpec("sinch_rcs_message_status", S, "Status of one Sinch RCS message by id (Conversation API; unverified live while gap G-15 is open).",
                     core.READ, object_schema({"message_id": {"type": "string", "maxLength": 128}}, ("message_id",)), self.rcs_message_status),
            ToolSpec("sinch_sms_send", S, "Send one DLT-registered India SMS through Sinch. Dry-run by default; live sends only to allow-listed test recipients.",
                     core.WRITE, object_schema({
                         "to": {"type": "string", "description": "E.164 +91 mobile"}, "sender_id": {"type": "string"},
                         "entity_id": {"type": "string"}, "template_id": {"type": "string"},
                         "text": {"type": "string", "maxLength": MAX_SMS_TEXT}, "consent": consent, "dry_run": dry},
                         ("to", "sender_id", "entity_id", "template_id", "text", "consent")), self.sms_send),
            ToolSpec("sinch_rcs_send_text", S, "Send one plain-text RCS message through Sinch (RCS only, never SMS fallback). Dry-run by default; live sends only to allow-listed test recipients.",
                     core.WRITE, object_schema({
                         "to": {"type": "string", "description": "E.164 +91 mobile"},
                         "text": {"type": "string", "maxLength": MAX_RCS_TEXT}, "consent": consent, "dry_run": dry},
                         ("to", "text", "consent")), self.rcs_send_text),
        ]
