"""Shared guard rails for the hub's outbound-communication tools (Sinch SMS/RCS, Plivo SMS).
Every send tool in the hub follows the same contract, enforced here so each adapter cannot drift:
  * risk class WRITE, so the gateway already demands writes enabled + a signed one-use approval bound to the exact
    arguments (ph_core.Gateway). This module adds the checks that are specific to messaging.
  * `dry_run` defaults to true. A dry run validates every argument and returns a masked preview. It reads no secret and
    makes no network call.
  * `consent` is required on every call, dry or live: {"basis": <enum>, "reference": <record id or note>}.
  * a live send (`dry_run` false) is only allowed to a recipient on the allow-list (config
    `PLATFORM_HUB_SEND_ALLOWLIST`, comma separated E.164). With no allow-list configured every live send is refused.
    This is the test-recipient guard: widening it is a deliberate owner configuration change, never a tool argument.
Phone numbers are masked in every result and error. Message bodies are never returned or logged.
"""
import re
import urllib.parse
from typing import Any, Callable, Dict, Optional, Tuple
import ph_core as core
from ph_core import HubError
E164 = re.compile(r"^\+[1-9][0-9]{7,14}$")
CONSENT_BASES = ("opt_in", "transactional", "service_request", "inbound_reply", "internal_test")
_CTRL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
def consent_schema() -> Dict[str, Any]:
    return {"type": "object", "properties": {
        "basis": {"type": "string", "enum": list(CONSENT_BASES)},
        "reference": {"type": "string", "minLength": 3, "maxLength": 120,
                      "description": "Where the consent or request is recorded (contact id, ticket, note). Not a phone number."}},
        "required": ["basis", "reference"], "additionalProperties": False}
def mask(number: str) -> str:
    digits = re.sub(r"\D", "", number or "")
    return ("*" * max(len(digits) - 4, 0)) + digits[-4:] if digits else "****"
def check_consent(value: Any) -> Dict[str, str]:
    if not isinstance(value, dict) or set(value) - {"basis", "reference"}:
        raise HubError("consent is required: {basis, reference}")
    basis, ref = value.get("basis"), value.get("reference")
    if basis not in CONSENT_BASES:
        raise HubError("consent.basis must be one of: " + ", ".join(CONSENT_BASES))
    if not isinstance(ref, str) or not 3 <= len(ref.strip()) <= 120 or _CTRL.search(ref):
        raise HubError("consent.reference must be 3..120 printable characters")
    if E164.match(ref.strip()):
        raise HubError("consent.reference must not be a phone number")
    return {"basis": basis, "reference": ref.strip()}
def check_number(value: Any, field: str = "to") -> str:
    if not isinstance(value, str) or not E164.match(value):
        raise HubError("%s must be an E.164 number such as +919876543210" % field)
    return value
def check_text(value: Any, limit: int, field: str = "text") -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit or _CTRL.search(value):
        raise HubError("%s must be 1..%d printable characters" % (field, limit))
    return value
def check_dry_run(args: Dict[str, Any]) -> bool:
    dry = args.get("dry_run", True)
    if not isinstance(dry, bool):
        raise HubError("dry_run must be a boolean")
    return dry
def reject_unknown(args: Dict[str, Any], allowed) -> None:
    extra = set(args) - set(allowed)
    if extra:
        raise HubError("unexpected argument: " + sorted(extra)[0])
def parse_allowlist(raw: Any) -> frozenset:
    return frozenset(x.strip() for x in str(raw or "").split(",") if E164.match(x.strip()))
def require_allowed(number: str, allow: frozenset) -> None:
    """Live sends only: refuse unless the recipient is a configured test recipient."""
    if not allow:
        raise HubError("live sending is refused: no recipient allow-list is configured (PLATFORM_HUB_SEND_ALLOWLIST).")
    if number not in allow:
        raise HubError("live sending is refused: recipient %s is not on the allow-list." % mask(number))
def preview(provider: str, kind: str, to: str, consent: Dict[str, str], text: str, **extra) -> Dict[str, Any]:
    out = {"dryRun": True, "service": provider, "kind": kind, "to": mask(to), "textLength": len(text),
           "consentBasis": consent["basis"], "sent": False}
    out.update(extra)
    return out
class TextHttp(core.Http):
    """core.Http plus a raw-text GET for providers whose success body is not JSON (Sinch India SMS). HTTPS only, no redirects."""
    def request_text(self, method: str, url: str, headers: Optional[Dict[str, str]] = None, timeout: int = 20) -> Tuple[int, str]:
        import urllib.error
        import urllib.request
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme != "https":
            raise HubError("https required")
        req = urllib.request.Request(url, headers=dict(headers or {}), method=method)
        try:
            with core._OPENER.open(req, timeout=timeout) as resp:  # noqa: S310 - https enforced above
                return resp.status, resp.read(4096).decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            return e.code, e.read(4096).decode("utf-8", "replace")
        except (urllib.error.URLError, TimeoutError) as e:
            raise HubError("network error contacting %s (%s)" % (parsed.hostname, type(e).__name__))
def text_request(http: Any, method: str, url: str, headers=None) -> Tuple[int, str]:
    """Use the transport's raw-text call when it has one, else fall back to a fresh TextHttp."""
    fn = getattr(http, "request_text", None)
    return fn(method, url, headers) if fn else TextHttp().request_text(method, url, headers)
