"""Shared helpers for the Google read adapters (BigQuery, Merchant, Business Profile, Vertex, Maps, Indexing).

Rules kept in one place:
  * argument validation is strict: unknown keys are rejected, types are checked, nothing is coerced;
  * Google error bodies are never echoed (they can name principals); only the HTTP status and Google's
    machine status code (for example RESOURCE_EXHAUSTED) reach the caller;
  * all outbound calls go through core.Http (HTTPS only, no redirects).
"""
import re
from typing import Any, Dict, Iterable, Optional

import ph_core as core
from ph_core import HubError

GCP_PROJECT = "wecaredigitalbw"  # the only Google Cloud project these adapters touch
_STATUS = re.compile(r"[A-Z][A-Z_]{2,39}")
_HINTS = {
    401: "credential rejected",
    403: "permission denied for the service account",
    404: "not found",
    429: "quota exhausted or rate limited",
}


def google_status(body: Any) -> str:
    err = body.get("error") if isinstance(body, dict) else None
    status = err.get("status") if isinstance(err, dict) else None
    return status if isinstance(status, str) and _STATUS.fullmatch(status) else ""


def fail(what: str, status: int, body: Any, hints: Optional[Dict[int, str]] = None) -> HubError:
    code = google_status(body)
    hint = (hints or {}).get(status) or _HINTS.get(status, "request failed")
    return HubError("%s (HTTP %s%s): %s" % (what, status, ", " + code if code else "", hint))


def reject_unknown(args: Dict[str, Any], allowed: Iterable[str]) -> None:
    extra = set(args) - set(allowed)
    if extra:
        raise HubError("unexpected argument: " + sorted(extra)[0])


def need_str(args, name: str, pattern: "re.Pattern", what: Optional[str] = None, required: bool = True) -> Optional[str]:
    v = args.get(name)
    if v is None and not required:
        return None
    if not isinstance(v, str) or not pattern.fullmatch(v):
        raise HubError("%s is missing or invalid" % (what or name))
    return v


def need_int(args, name: str, lo: int, hi: int, default: int) -> int:
    v = args.get(name, default)
    if not isinstance(v, int) or isinstance(v, bool) or not lo <= v <= hi:
        raise HubError("%s must be an integer from %d to %d" % (name, lo, hi))
    return v


def need_num(args, name: str, lo: float, hi: float) -> float:
    v = args.get(name)
    if not isinstance(v, (int, float)) or isinstance(v, bool) or not lo <= v <= hi:
        raise HubError("%s must be a number from %s to %s" % (name, lo, hi))
    return float(v)


PAGE_TOKEN = re.compile(r"[A-Za-z0-9_\-=+/.%]{1,2048}")
PAGING = {"page_size": {"type": "integer", "minimum": 1, "maximum": 100},
          "page_token": {"type": "string", "maxLength": 2048}}


def paging(args, max_size: int = 100):
    size = need_int(args, "page_size", 1, max_size, 25)
    token = need_str(args, "page_token", PAGE_TOKEN, required=False)
    return size, token


class GoogleCaller:
    """Token + HTTP wrapper. `scopes` are requested per call so each tool asks for the narrowest scope it needs."""

    def __init__(self, tokens, http: Optional[core.Http] = None):
        self.tokens, self.http = tokens, http or core.Http()

    def call(self, what: str, method: str, url: str, scopes, body: Any = None, hints: Optional[Dict[int, str]] = None,
             allow: Iterable[int] = ()) -> Any:
        if self.tokens is None:
            raise HubError("%s: no Google workload identity token provider is configured" % what)
        headers = {"Authorization": "Bearer " + self.tokens.token(scopes)}
        status, data = self.http.request(method, url, headers=headers, json_body=body)
        if status in tuple(allow):
            return {"_status": status}
        if status != 200 or data is None:
            raise fail(what, status, data, hints)
        return data
