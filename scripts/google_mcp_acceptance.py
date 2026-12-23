#!/usr/bin/env python3
"""Acceptance checks for the deployed wecare-google-mcp OAuth/MCP surface.

  google_mcp_acceptance.py [--base https://wecare.digital] [--register]

Automated part (no login, read-only unless --register): the exact sequence a ChatGPT connector follows.
  1. POST /mcp without a token -> 401 + WWW-Authenticate resource_metadata
  2. protected-resource metadata (the URL from the challenge AND the RFC 9728 path-inserted URL)
  3. authorization-server metadata via every discovery URL a client may try (RFC 8414 path insertion,
     OIDC path insertion, OIDC path append) and consistency of the documents
  4. DCR rejects a foreign redirect_uri; (--register) accepts the ChatGPT one
  5. /authorize sends the owner to accounts.google.com with PKCE S256, offline access and every required scope
  6. GET /mcp is 405, unknown routes 404, OPTIONS from a foreign origin refused
The authenticated part cannot be automated (it needs the owner's Google login). Follow ACCEPTANCE.md.
Exit code 1 if any check fails. Prints no tokens.
"""
import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

CHATGPT_REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect"
REQUIRED_SCOPES = {
    "https://www.googleapis.com/auth/analytics.readonly", "https://www.googleapis.com/auth/webmasters.readonly",
    "https://www.googleapis.com/auth/adwords", "https://www.googleapis.com/auth/tagmanager.readonly"}
FORBIDDEN_SCOPE_SUFFIXES = ("edit.containers", "edit.containerversions", "publish", "manage.accounts", "manage.users", "delete.containers")


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def http_fetch(method, url, headers=None, body=None):
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.build_opener(_NoRedirect).open(req, timeout=20) as r:
            return r.status, {k.lower(): v for k, v in r.headers.items()}, r.read(1_000_000)
    except urllib.error.HTTPError as e:
        return e.code, {k.lower(): v for k, v in e.headers.items()}, e.read(1_000_000)


def _json(raw):
    try:
        return json.loads(raw.decode())
    except (ValueError, UnicodeDecodeError, AttributeError):
        return None


TEST_CLIENT_PREFIX = "ACCEPTANCE-TEST-DELETE-ME"
TEST_CLIENT_TTL = 900  # seconds; the registered record is shortened to this right after creation
def run_checks(fetch, base, register=False, client_hooks=None):
    """client_hooks = (shorten(client_id, ttl_seconds), delete(client_id)); required by main() with --register.
    The test client is always removed in a finally block, and a failed removal is reported as a failed check."""
    out = []
    def check(name, ok, detail=""):
        out.append((name, bool(ok), detail))
        return bool(ok)
    u = urllib.parse.urlparse(base)
    origin, path = "%s://%s" % (u.scheme, u.netloc), u.path.rstrip("/")  # /api/integrations/google
    mcp = base + "/mcp"
    st, h, _ = fetch("POST", mcp, {"Content-Type": "application/json"}, b'{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
    chal = h.get("www-authenticate", "")
    check("401 without token", st == 401, "status %s" % st)
    check("challenge carries resource_metadata", 'resource_metadata="' in chal, chal[:120])
    rm_url = chal.split('resource_metadata="', 1)[1].split('"', 1)[0] if 'resource_metadata="' in chal else ""
    docs = {}
    for label, url in (("protected-resource (from challenge)", rm_url),
                       ("protected-resource (RFC 9728 path-inserted)", origin + "/.well-known/oauth-protected-resource" + path + "/mcp")):
        st, h, b = fetch("GET", url) if url else (0, {}, b"")
        d = _json(b)
        good = st == 200 and "json" in h.get("content-type", "") and isinstance(d, dict) and d.get("resource") == mcp
        check(label, good, "status %s" % st)
        docs[label] = d
    pr = docs.get("protected-resource (from challenge)") or {}
    issuer = (pr.get("authorization_servers") or [""])[0]
    check("authorization_servers names the issuer", issuer == base, issuer)
    metas = []
    for label, url in (("AS metadata (RFC 8414 path insertion)", origin + "/.well-known/oauth-authorization-server" + path),
                       ("AS metadata (OIDC path insertion)", origin + "/.well-known/openid-configuration" + path),
                       ("AS metadata (OIDC path append)", base + "/.well-known/openid-configuration"),
                       ("AS metadata (RFC 8414 path append)", base + "/.well-known/oauth-authorization-server")):
        st, h, b = fetch("GET", url)
        d = _json(b)
        good = st == 200 and "json" in h.get("content-type", "") and isinstance(d, dict) and d.get("issuer") == base
        check(label, good, "status %s %s" % (st, h.get("content-type", "")))
        if good:
            metas.append(d)
    if metas:
        m = metas[0]
        check("all discovery documents identical", all(x == m for x in metas), "")
        check("endpoints live under the issuer", all(str(m.get(k, "")).startswith(base + "/") for k in ("authorization_endpoint", "token_endpoint", "registration_endpoint")))
        check("PKCE S256 only, public clients, code grant", m.get("code_challenge_methods_supported") == ["S256"] and m.get("token_endpoint_auth_methods_supported") == ["none"]
              and "code" in m.get("response_types_supported", []) and "authorization_code" in m.get("grant_types_supported", []))
        scopes = set(m.get("scopes_supported", []))
        check("scopes include tagmanager.readonly and nothing write-capable", REQUIRED_SCOPES <= scopes and not [s for s in scopes if s.endswith(FORBIDDEN_SCOPE_SUFFIXES)], "")
        reg, authz = m["registration_endpoint"], m["authorization_endpoint"]
        st, _, b = fetch("POST", reg, {"Content-Type": "application/json"}, json.dumps({"redirect_uris": ["https://evil.example/cb"]}).encode())
        check("DCR rejects a foreign redirect_uri", st == 400 and (_json(b) or {}).get("error") == "invalid_redirect_uri", "status %s" % st)
        if register:
            name = "%s %s" % (TEST_CLIENT_PREFIX, time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()))
            st, _, b = fetch("POST", reg, {"Content-Type": "application/json"}, json.dumps({"redirect_uris": [CHATGPT_REDIRECT], "client_name": name, "token_endpoint_auth_method": "none"}).encode())
            d = _json(b) or {}
            cid = d.get("client_id")
            try:
                if client_hooks and cid:
                    try:
                        client_hooks[0](cid, TEST_CLIENT_TTL)
                    except Exception as e:  # noqa: BLE001
                        check("test client TTL shortened to %ds" % TEST_CLIENT_TTL, False, type(e).__name__)
                if check("DCR accepts the ChatGPT redirect_uri", st == 201 and cid, "status %s" % st):
                    q = urllib.parse.urlencode({"client_id": cid, "redirect_uri": CHATGPT_REDIRECT, "response_type": "code", "state": "acceptance",
                                                "code_challenge": "A" * 43, "code_challenge_method": "S256", "resource": mcp})
                    st, h, _ = fetch("GET", authz + "?" + q)
                    loc = urllib.parse.urlparse(h.get("location", ""))
                    gq = {k: v[0] for k, v in urllib.parse.parse_qs(loc.query).items()}
                    check("/authorize redirects to Google", st == 302 and loc.netloc == "accounts.google.com", "status %s host %s" % (st, loc.netloc))
                    check("Google request: PKCE S256, offline, consent", gq.get("code_challenge_method") == "S256" and gq.get("access_type") == "offline" and gq.get("prompt") == "consent" and gq.get("response_type") == "code")
                    check("Google request: every required scope, none extra write scope", REQUIRED_SCOPES <= set(gq.get("scope", "").split()) and not [s for s in gq.get("scope", "").split() if s.endswith(FORBIDDEN_SCOPE_SUFFIXES)])
                    check("Google redirect_uri is the registered callback", gq.get("redirect_uri") == base + "/oauth/callback", gq.get("redirect_uri", ""))
                    st, h, _ = fetch("GET", authz + "?" + q.replace("redirect_uri=" + urllib.parse.quote(CHATGPT_REDIRECT, safe=""), "redirect_uri=https%3A%2F%2Fevil.example%2Fcb"))
                    check("/authorize refuses an unregistered redirect_uri (no redirect)", st == 400 and "location" not in h, "status %s" % st)
            finally:
                if cid:
                    try:
                        if client_hooks is None:
                            check("test client %s removed" % cid, False, "no cleanup hook: delete it manually")
                        else:
                            client_hooks[1](cid)
                    except Exception as e:  # noqa: BLE001
                        check("test client %s removed" % cid, False, type(e).__name__ + ": delete it manually")
    st, _, _ = fetch("GET", mcp)
    check("GET /mcp is 405", st == 405, "status %s" % st)
    st, _, _ = fetch("GET", base + "/nope")
    check("unknown route is 404", st == 404, "status %s" % st)
    st, h, _ = fetch("OPTIONS", mcp, {"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    check("CORS refused for foreign origin", st == 403 and "access-control-allow-origin" not in h, "status %s" % st)
    return out


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--base", default="https://wecare.digital/api/integrations/google")
    p.add_argument("--register", action="store_true", help="also register a clearly-labelled test DCR client (%s ...), cap its TTL at %ds and delete it at the end; needs operator AWS credentials" % (TEST_CLIENT_PREFIX, TEST_CLIENT_TTL))
    p.add_argument("--profile", default=None, help="AWS profile with dynamodb:UpdateItem/DeleteItem on the table (--register only)")
    p.add_argument("--table", default="wecare-google-mcp")
    a = p.parse_args(argv)
    hooks = None
    if a.register:
        import boto3
        tbl = boto3.Session(profile_name=a.profile, region_name="us-east-1").resource("dynamodb").Table(a.table)
        def shorten(cid, ttl):
            tbl.update_item(Key={"pk": "client#" + cid}, UpdateExpression="SET expiresAt = :e",
                            ConditionExpression="begins_with(clientName, :p)",
                            ExpressionAttributeValues={":e": int(time.time()) + ttl, ":p": TEST_CLIENT_PREFIX})
        def delete(cid):
            tbl.delete_item(Key={"pk": "client#" + cid}, ConditionExpression="begins_with(clientName, :p)",
                            ExpressionAttributeValues={":p": TEST_CLIENT_PREFIX})
        hooks = (shorten, delete)
    results = run_checks(http_fetch, a.base.rstrip("/"), a.register, hooks)
    for name, ok, detail in results:
        print("%-4s %s%s" % ("ok" if ok else "FAIL", name, " (%s)" % detail if detail and not ok else ""))
    failed = [r for r in results if not r[1]]
    print("\n%d/%d checks passed" % (len(results) - len(failed), len(results)))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
