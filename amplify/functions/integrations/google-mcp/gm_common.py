"""Config, logging, HTTP transport and response helpers for wecare-google-mcp."""
import base64
import hashlib
import json
import logging
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from urllib.parse import parse_qs

PUBLIC_BASE = "https://wecare.digital/api/integrations/google"
MCP_URL = PUBLIC_BASE + "/mcp"
RESOURCE_METADATA_URL = PUBLIC_BASE + "/.well-known/oauth-protected-resource"
GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
GOOGLE_SCOPES = (
    "openid email https://www.googleapis.com/auth/analytics.readonly "
    "https://www.googleapis.com/auth/webmasters.readonly "
    "https://www.googleapis.com/auth/adwords "
    "https://www.googleapis.com/auth/tagmanager.readonly"
)
REQUIRED_DATA_SCOPES = (
    "https://www.googleapis.com/auth/analytics.readonly",
    "https://www.googleapis.com/auth/webmasters.readonly",
    "https://www.googleapis.com/auth/adwords",
)
# Requested at consent but NOT required: sign-in succeeds without it and only the GTM tools ask to reconnect.
TAGMANAGER_READ_SCOPE = "https://www.googleapis.com/auth/tagmanager.readonly"
# Entries are EXACT strings, except an entry ending in `{id}`, which matches that prefix plus
# exactly one path segment of [A-Za-z0-9_-]{1,128} (full match, never a prefix match).
ID_PLACEHOLDER = "{id}"
ID_SEGMENT = "[A-Za-z0-9_-]{1,128}"
DEFAULT_REDIRECTS = (
    "https://chatgpt.com/connector_platform_oauth_redirect,"
    "https://chatgpt.com/connector/oauth/{id}"
)
ALLOWED_ORIGINS = ("https://chatgpt.com", "https://wecare.digital")
MAX_BODY_BYTES = 64 * 1024
MAX_REGISTER_BYTES = 8 * 1024
MAX_HTTP_RESPONSE = 5 * 1024 * 1024

LOGGER = logging.getLogger("wecare-google-mcp")
LOGGER.setLevel(logging.INFO)


def env(name, default=""):
    return os.environ.get(name, default)


def now():
    return int(time.time())


def sha256_hex(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def csv_env(name, default=""):
    return [p.strip() for p in env(name, default).split(",") if p.strip()]


def owner_emails():
    return {e.lower() for e in csv_env("OWNER_EMAILS")}


_FORBIDDEN_URI_CHARS = ("..", "?", "#", "\\", "%", "@")


# RFC 8252 section 7.3 loopback redirect for native/CLI MCP clients (Claude Code, MCP Inspector,
# VS Code, SDK scripts). Literal loopback hosts only, explicit port, plain path. Off unless the
# allowlist contains the token below, so the ChatGPT-only default is unchanged.
LOOPBACK_TOKEN = "loopback"
LOOPBACK_RE = re.compile(r"http://(?:127\.0\.0\.1|localhost|\[::1\]):(?P<port>[1-9][0-9]{0,4})(?:/[A-Za-z0-9._~-]*)*", re.ASCII)
def _loopback_ok(uri):
    m = LOOPBACK_RE.fullmatch(uri)
    return bool(m) and 1024 <= int(m.group("port")) <= 65535
def redirect_allowed(uri):
    """Exact match against the allowlist; `{id}` entries must fully match one path segment.
    The `loopback` entry admits RFC 8252 loopback redirects (see LOOPBACK_RE)."""
    if not isinstance(uri, str) or len(uri) > 512:
        return False
    if any(ch in uri for ch in _FORBIDDEN_URI_CHARS):
        return False
    if any(ord(ch) <= 32 or ord(ch) == 127 for ch in uri):
        return False
    entries = csv_env("ALLOWED_CLIENT_REDIRECTS", DEFAULT_REDIRECTS)
    if uri.startswith("http://"):
        return LOOPBACK_TOKEN in entries and _loopback_ok(uri)
    if not uri.startswith("https://"):
        return False
    for entry in entries:
        if entry.endswith(ID_PLACEHOLDER):
            pattern = re.escape(entry[:-len(ID_PLACEHOLDER)]) + ID_SEGMENT
            if re.fullmatch(pattern, uri, re.ASCII):
                return True
        elif uri == entry:
            return True
    return False


def log_event(event, **fields):
    """Structured JSON log. Callers must never pass tokens, codes or secrets."""
    rec = {"event": event}
    rec.update(fields)
    LOGGER.info(json.dumps(rec, default=str, sort_keys=True))


def owner_hash(email):
    return sha256_hex((email or "").lower())[:12]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Refuse every redirect. Google API calls never need one, and following one could carry the
    request (and its Authorization header) to a host nobody chose. A 3xx surfaces as its status."""
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None
_OPENER = urllib.request.build_opener(_NoRedirect)
def http_request(method, url, headers=None, body=None, timeout=10):
    """Single outbound HTTP function (stubbed in tests). Returns (status, bytes). HTTPS only, no redirects."""
    if urllib.parse.urlparse(url).scheme != "https":
        raise ValueError("https required")
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with _OPENER.open(req, timeout=timeout) as r:  # noqa: S310 - https enforced above
            return r.status, r.read(MAX_HTTP_RESPONSE)
    except urllib.error.HTTPError as e:
        return e.code, e.read(MAX_HTTP_RESPONSE)
def call_json(method, url, headers=None, payload=None, form=None, timeout=10):
    """Outbound call via module-level http_request; returns (status, parsed|None)."""
    from urllib.parse import urlencode
    hdrs = dict(headers or {})
    data = None
    if payload is not None:
        data = json.dumps(payload).encode()
        hdrs["Content-Type"] = "application/json"
    elif form is not None:
        data = urlencode(form).encode()
        hdrs["Content-Type"] = "application/x-www-form-urlencoded"
    status, raw = http_request(method, url, hdrs, data, timeout)
    try:
        parsed = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        parsed = None
    return status, parsed


# ---- request/response helpers -------------------------------------------

def header(event, name):
    for k, v in (event.get("headers") or {}).items():
        if k.lower() == name.lower():
            return v
    return None


def raw_body(event):
    body = event.get("body") or ""
    if event.get("isBase64Encoded"):
        try:
            body = base64.b64decode(body).decode("utf-8")
        except (ValueError, UnicodeDecodeError):
            return None
    return body


def form_body(event):
    body = raw_body(event)
    if body is None or len(body) > MAX_BODY_BYTES:
        return None
    return {k: v[0] for k, v in parse_qs(body, keep_blank_values=True).items()}


def query(event):
    return dict(event.get("queryStringParameters") or {})


def cors_headers(event):
    origin = header(event, "origin")
    if origin in ALLOWED_ORIGINS:
        return {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
            "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id",
            "Access-Control-Expose-Headers": "WWW-Authenticate",
            "Access-Control-Max-Age": "600",
            "Vary": "Origin",
        }
    return {}


def respond(status, body=None, headers=None, content_type="application/json"):
    h = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
    if body is not None:
        h["Content-Type"] = content_type
    h.update(headers or {})
    out = {"statusCode": status, "headers": h}
    if body is not None:
        out["body"] = body if isinstance(body, str) else json.dumps(body)
    else:
        out["body"] = ""
    return out


def oauth_error(status, code, description=None):
    body = {"error": code}
    if description:
        body["error_description"] = description
    return respond(status, body)


def redirect(url):
    return respond(302, None, {"Location": url})


def html_page(status, title, message):
    from html import escape
    page = ("<!doctype html><meta charset=utf-8><title>%s</title><h1>%s</h1><p>%s</p>"
            % (escape(title), escape(title), escape(message)))
    return respond(status, page, {"Content-Security-Policy": "default-src 'none'"}, "text/html; charset=utf-8")
