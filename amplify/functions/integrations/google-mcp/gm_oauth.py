"""OAuth authorization-server endpoints for the ChatGPT connector."""
import base64
import hashlib
import hmac
import json
import re
import secrets
from urllib.parse import urlencode

import gm_aws as aws
import gm_common as c

PKCE_CHALLENGE_RE = re.compile(r"[A-Za-z0-9_-]{43}\Z")
VERIFIER_RE = re.compile(r"[A-Za-z0-9._~-]{43,128}\Z")
ACCESS_TTL = 3600
REFRESH_TTL = 30 * 86400
CODE_TTL = 300
PENDING_TTL = 600
CLIENT_TTL = 30 * 86400          # DCR client record; refreshed whenever the client reaches /authorize
FAMILY_MAX_LIFETIME = 30 * 86400  # ABSOLUTE cap from first issuance; refresh never extends it
REFRESH_REUSE_GRACE = 30          # seconds: a just-rotated refresh token replayed inside this window is a retry


def _tok():
    return secrets.token_urlsafe(32)  # 256 bits


def _s256(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def _with_params(uri, **params):
    sep = "&" if "?" in uri else "?"
    return uri + sep + urlencode({k: v for k, v in params.items() if v is not None})


def protected_resource_metadata():
    return c.respond(200, {"resource": c.MCP_URL, "authorization_servers": [c.PUBLIC_BASE],
                           "bearer_methods_supported": ["header"]},
                     {"Cache-Control": "public, max-age=300"})


def authorization_server_metadata():
    """RFC 8414 OAuth 2.0 authorization server metadata.

    Also served at `.../.well-known/openid-configuration` as an ALIAS ONLY. This server is
    not an OpenID Provider (no id_token, no jwks_uri), so the document does not claim to be
    OIDC. MCP clients probe the OIDC well-known path when the RFC 8414 path-insertion URL
    (outside /api, not routed here) is unavailable; the alias lets those clients find the
    same OAuth endpoints.
    """
    return c.respond(200, {
        "issuer": c.PUBLIC_BASE,
        "authorization_endpoint": c.PUBLIC_BASE + "/oauth/authorize",
        "token_endpoint": c.PUBLIC_BASE + "/oauth/token",
        "registration_endpoint": c.PUBLIC_BASE + "/oauth/register",
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "code_challenge_methods_supported": ["S256"],
        "token_endpoint_auth_methods_supported": ["none"],
        "scopes_supported": c.GOOGLE_SCOPES.split(),
    }, {"Cache-Control": "public, max-age=300"})


def _reg_error(status, code, description, reason):
    c.log_event("client_register_rejected", reason=reason)
    return c.oauth_error(status, code, description)


def register(event):
    raw = c.raw_body(event)
    if raw is None or len(raw) > c.MAX_REGISTER_BYTES:
        return _reg_error(400, "invalid_client_metadata", "bad body", "bad_body")
    try:
        meta = json.loads(raw)
    except ValueError:
        return _reg_error(400, "invalid_client_metadata", "invalid JSON", "invalid_json")
    if not isinstance(meta, dict):
        return _reg_error(400, "invalid_client_metadata", "expected object", "not_object")
    uris = meta.get("redirect_uris")
    if not isinstance(uris, list) or not 1 <= len(uris) <= 5:
        return _reg_error(400, "invalid_redirect_uri", "redirect_uris required", "missing_redirect_uris")
    if not all(c.redirect_allowed(u) for u in uris):
        return _reg_error(400, "invalid_redirect_uri", "redirect_uri not allowed", "redirect_uri_not_allowed")
    if meta.get("token_endpoint_auth_method", "none") != "none":
        return _reg_error(400, "invalid_client_metadata", "only public clients (none)", "unsupported_auth_method")
    name = meta.get("client_name", "")
    if not isinstance(name, str) or len(name) > 100:
        return _reg_error(400, "invalid_client_metadata", "client_name invalid", "invalid_client_name")
    for key, allowed in (("grant_types", {"authorization_code", "refresh_token"}),
                         ("response_types", {"code"})):
        val = meta.get(key)
        if val is not None and (not isinstance(val, list) or not set(val) <= allowed):
            return _reg_error(400, "invalid_client_metadata", key + " unsupported", "unsupported_" + key)
    client_id = _tok()[:32]
    now = c.now()
    aws.put({"pk": "client#" + client_id, "redirectUris": uris, "clientName": name,
             "createdAt": now, "expiresAt": now + CLIENT_TTL})
    c.log_event("client_registered")
    return c.respond(201, {"client_id": client_id, "client_id_issued_at": now,
                           "redirect_uris": uris, "client_name": name,
                           "token_endpoint_auth_method": "none",
                           "grant_types": ["authorization_code", "refresh_token"],
                           "response_types": ["code"]})


def authorize(event):
    q = c.query(event)
    client = aws.get("client#" + q.get("client_id", "")) if q.get("client_id") else None
    redirect_uri = q.get("redirect_uri", "")
    if not client or redirect_uri not in (client.get("redirectUris") or []) \
            or not c.redirect_allowed(redirect_uri):
        return c.html_page(400, "Invalid request", "Unknown client or redirect URI.")
    # Keep a client that is in active use; unused DCR records expire after CLIENT_TTL.
    aws.put(dict(client, expiresAt=c.now() + CLIENT_TTL))
    state = q.get("state", "")

    def fail(code, desc):
        return c.redirect(_with_params(redirect_uri, error=code, error_description=desc,
                                       state=state or None))

    if q.get("response_type") != "code":
        return fail("unsupported_response_type", "response_type must be code")
    if q.get("code_challenge_method") != "S256" or not PKCE_CHALLENGE_RE.match(q.get("code_challenge", "")):
        return fail("invalid_request", "PKCE S256 code_challenge required")
    if not state or len(state) > 512:
        return fail("invalid_request", "state required")
    resource = q.get("resource")
    if resource is not None and resource != c.MCP_URL:
        return fail("invalid_target", "unknown resource")
    server_state = _tok()
    verifier = secrets.token_urlsafe(64)
    aws.put({"pk": "pending#" + c.sha256_hex(server_state), "clientId": q["client_id"],
             "redirectUri": redirect_uri, "codeChallenge": q["code_challenge"],
             "clientState": state, "resource": resource or c.MCP_URL,
             "googleVerifier": verifier, "expiresAt": c.now() + PENDING_TTL})
    return c.redirect(c.GOOGLE_AUTH_URL + "?" + urlencode({
        "client_id": c.env("GOOGLE_CLIENT_ID"),
        "redirect_uri": c.env("GOOGLE_REDIRECT_URI", c.PUBLIC_BASE + "/oauth/callback"),
        "response_type": "code", "scope": c.GOOGLE_SCOPES, "state": server_state,
        "code_challenge": _s256(verifier), "code_challenge_method": "S256",
        "access_type": "offline", "prompt": "consent"}))


def callback(event):
    q = c.query(event)
    state = q.get("state", "")
    pending = aws.take("pending#" + c.sha256_hex(state)) if state and len(state) <= 256 else None
    if not pending:
        return c.html_page(400, "Invalid request", "Sign-in session is invalid or expired.")
    redirect_uri = pending["redirectUri"]
    if q.get("error") or not q.get("code"):
        return c.redirect(_with_params(redirect_uri, error="access_denied",
                                       state=pending["clientState"]))
    status, tok = c.call_json("POST", c.GOOGLE_TOKEN_URL, form={
        "client_id": c.env("GOOGLE_CLIENT_ID"), "client_secret": aws.google_client_secret(),
        "code": q["code"], "code_verifier": pending["googleVerifier"],
        "grant_type": "authorization_code",
        "redirect_uri": c.env("GOOGLE_REDIRECT_URI", c.PUBLIC_BASE + "/oauth/callback")})
    if status != 200 or not isinstance(tok, dict) or not tok.get("access_token"):
        c.log_event("google_code_exchange_failed", status=status)
        return c.html_page(502, "Sign-in failed", "Google rejected the sign-in.")
    granted = set((tok.get("scope") or "").split())
    if not all(s in granted for s in c.REQUIRED_DATA_SCOPES):
        c.log_event("callback_missing_scope")
        return c.html_page(403, "Access denied", "Required Google permissions were not granted.")
    status, info = c.call_json("GET", c.GOOGLE_USERINFO_URL,
                               headers={"Authorization": "Bearer " + tok["access_token"]})
    email = (info or {}).get("email") if status == 200 and isinstance(info, dict) else None
    verified = (info or {}).get("email_verified") if isinstance(info, dict) else None
    if not isinstance(email, str) or verified is not True:
        return c.html_page(403, "Access denied", "Google account email is not verified.")
    email = email.lower()
    sub = info.get("sub")
    if email in c.owner_emails() and (not isinstance(sub, str) or not sub or len(sub) > 64):
        return c.html_page(403, "Access denied", "Google account identifier is missing.")
    if email not in c.owner_emails():
        c.log_event("callback_non_owner", owner=c.owner_hash(email))
        return c.html_page(403, "Access denied", "This account is not authorized.")
    refresh = tok.get("refresh_token")
    if not refresh:
        return c.html_page(400, "Sign-in failed", "Google did not return offline access. Try again.")
    now = c.now()
    existing = aws.get("owner#" + email)
    if existing and existing.get("googleSub") and existing["googleSub"] != sub:
        # Same email, different Google account (renamed or recycled address). Fail closed.
        c.log_event("callback_sub_mismatch", owner=c.owner_hash(email))
        return c.html_page(403, "Access denied", "This account is not authorized.")
    aws.put({"pk": "owner#" + email, "encryptedGoogleRefreshToken": aws.encrypt_refresh(refresh, email),
             "googleSub": sub, "scopes": sorted(granted), "updatedAt": now})
    code = _tok()
    aws.put({"pk": "code#" + c.sha256_hex(code), "clientId": pending["clientId"],
             "redirectUri": redirect_uri, "codeChallenge": pending["codeChallenge"],
             "owner": email, "expiresAt": now + CODE_TTL})
    c.log_event("owner_authorized", owner=c.owner_hash(email))
    return c.redirect(_with_params(redirect_uri, code=code, state=pending["clientState"]))


def _issue(owner, client_id, family, family_exp):
    """Mint an access/refresh pair. Nothing outlives `family_exp` (absolute grant lifetime)."""
    now = c.now()
    at, rt = _tok(), _tok()
    aws.put({"pk": "at#" + c.sha256_hex(at), "owner": owner, "clientId": client_id,
             "family": family, "familyExp": family_exp,
             "expiresAt": min(now + ACCESS_TTL, family_exp)})
    aws.put({"pk": "rt#" + c.sha256_hex(rt), "owner": owner, "clientId": client_id,
             "family": family, "familyExp": family_exp, "used": False,
             "expiresAt": min(now + REFRESH_TTL, family_exp)})
    return c.respond(200, {"access_token": at, "token_type": "Bearer",
                           "expires_in": min(ACCESS_TTL, max(family_exp - now, 1)),
                           "refresh_token": rt})


def owner_current(owner):
    """True only while `owner` is still in the OWNER_EMAILS allowlist (checked on every use)."""
    return isinstance(owner, str) and owner.lower() in c.owner_emails()


def token(event):
    f = c.form_body(event)
    if f is None:
        return c.oauth_error(400, "invalid_request")
    grant = f.get("grant_type")
    if grant == "authorization_code":
        return _grant_code(f)
    if grant == "refresh_token":
        return _grant_refresh(f)
    return c.oauth_error(400, "unsupported_grant_type")


def _grant_code(f):
    code, verifier = f.get("code", ""), f.get("code_verifier", "")
    if not code or len(code) > 256 or not VERIFIER_RE.match(verifier):
        return c.oauth_error(400, "invalid_request")
    rec = aws.take("code#" + c.sha256_hex(code))
    if not rec or rec["clientId"] != f.get("client_id") or rec["redirectUri"] != f.get("redirect_uri"):
        return c.oauth_error(400, "invalid_grant")
    if not hmac.compare_digest(_s256(verifier), rec["codeChallenge"]):
        return c.oauth_error(400, "invalid_grant", "PKCE verification failed")
    if not owner_current(rec["owner"]):
        return c.oauth_error(400, "invalid_grant")
    family = _tok()[:24]
    family_exp = c.now() + FAMILY_MAX_LIFETIME
    aws.put({"pk": "family#" + family, "revoked": False, "expiresAt": family_exp + 86400})
    return _issue(rec["owner"], rec["clientId"], family, family_exp)


def _grant_refresh(f):
    rt = f.get("refresh_token", "")
    if not rt or len(rt) > 256:
        return c.oauth_error(400, "invalid_request")
    pk = "rt#" + c.sha256_hex(rt)
    rec = aws.get(pk)
    if not rec or rec["clientId"] != f.get("client_id"):
        return c.oauth_error(400, "invalid_grant")
    if aws.family_revoked(rec["family"]) or not owner_current(rec["owner"]):
        return c.oauth_error(400, "invalid_grant")
    family_exp = int(rec.get("familyExp", 0))
    if family_exp <= c.now():
        return c.oauth_error(400, "invalid_grant")
    if rec.get("used"):
        return _reuse(rec)
    if not aws.mark_used(pk):
        # Lost a race with a concurrent refresh of the same token: re-read for its timestamp.
        return _reuse(aws.get(pk) or rec)
    return _issue(rec["owner"], rec["clientId"], rec["family"], family_exp)


def _reuse(rec):
    """A rotated refresh token was presented again.

    Within REFRESH_REUSE_GRACE seconds of its rotation this is a client retry (timeout, double
    submit): answer invalid_grant but keep the family alive. Later it indicates a leaked token,
    so the whole family is revoked.
    """
    used_at = rec.get("usedAt")
    if used_at is not None and c.now() - int(used_at) <= REFRESH_REUSE_GRACE:
        return c.oauth_error(400, "invalid_grant")
    aws.revoke_family(rec["family"])
    c.log_event("refresh_reuse_detected", owner=c.owner_hash(rec["owner"]))
    return c.oauth_error(400, "invalid_grant")


def authenticate(event):
    """Return the owner email for a valid Bearer token, else None."""
    auth = c.header(event, "authorization") or ""
    if not auth[:7].lower() == "bearer " or len(auth) > 300:
        return None
    rec = aws.get("at#" + c.sha256_hex(auth[7:].strip()))
    if not rec or aws.family_revoked(rec["family"]):
        return None
    # Re-checked on every call: removing an address from OWNER_EMAILS revokes its tokens at once.
    if int(rec.get("familyExp", 0)) <= c.now() or not owner_current(rec["owner"]):
        return None
    return rec["owner"]
