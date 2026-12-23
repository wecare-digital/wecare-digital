"""wecare-google-mcp: owner-only read-only Google MCP server (API Gateway HTTP API v2)."""
import gm_common as c
import gm_mcp as mcp
import gm_oauth as oauth

PREFIX = "/integrations/google"


def _route(event):
    http = (event.get("requestContext") or {}).get("http") or {}
    method = (http.get("method") or "").upper()
    path = event.get("rawPath")
    rk = event.get("routeKey") or ""
    if (not method or not path) and " " in rk:
        m, p = rk.split(" ", 1)
        method, path = method or m.upper(), path or p
    if not method and rk:
        method = rk.split(" ")[0].upper()
    path = path or ""
    if path.startswith("/api/"):
        path = path[4:]
    if len(path) > 1:
        path = path.rstrip("/")
    return method, path


def lambda_handler(event, context):
    try:
        return _dispatch(event)
    except Exception as e:  # noqa: BLE001
        c.log_event("unhandled_error", error=type(e).__name__)
        return c.respond(500, {"error": "server_error"})


def _dispatch(event):
    method, path = _route(event)
    if method == "OPTIONS":
        origin = c.header(event, "origin")
        if origin is not None and origin not in c.ALLOWED_ORIGINS:
            return c.respond(403, {"error": "forbidden_origin"})
        return c.respond(204, None, c.cors_headers(event))
    if path == PREFIX + "/mcp":
        if method == "POST":
            return mcp.handle_post(event)
        if method == "GET":
            return c.respond(405, {"error": "method_not_allowed"}, {"Allow": "POST"})
    elif method == "GET" and path == PREFIX + "/.well-known/oauth-protected-resource":
        return oauth.protected_resource_metadata()
    elif method == "GET" and path in (PREFIX + "/.well-known/oauth-authorization-server",
                                      PREFIX + "/.well-known/openid-configuration"):
        return oauth.authorization_server_metadata()
    elif method == "POST" and path == PREFIX + "/oauth/register":
        return oauth.register(event)
    elif method == "GET" and path == PREFIX + "/oauth/authorize":
        return oauth.authorize(event)
    elif method == "GET" and path == PREFIX + "/oauth/callback":
        return oauth.callback(event)
    elif method == "POST" and path == PREFIX + "/oauth/token":
        return oauth.token(event)
    return c.respond(404, {"error": "not_found"})
