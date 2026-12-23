"""wecare-google-mcp: owner-only read-only Google MCP server (API Gateway HTTP API v2)."""
import gm_common as c
import gm_mcp as mcp
import gm_oauth as oauth
import gm_wif as wif

PREFIX = "/integrations/google"


def _strip_prefixes(path):
    """Drop API Gateway's `/prod` stage and CloudFront's `/api` prefixes if present.

    Same rule as lambda_utils.http_path.normalize_path (the custom domain delivers
    rawPath="/prod/<path>"), plus `/api`, accepted in either order.
    """
    for _ in range(2):
        for prefix in ("/prod", "/api"):
            if path == prefix:
                path = "/"
            elif path.startswith(prefix + "/"):
                path = path[len(prefix):]
    return path


def _route(event):
    """Return (METHOD, path) for dispatch.

    `routeKey` ("POST /integrations/google/mcp") is the source of truth because it is
    independent of the stage and of any prefix. A route key whose path is a template
    (`OPTIONS /integrations/google/{proxy+}`, `$default`) carries no concrete path, so for
    those the normalized rawPath is used.
    """
    http = (event.get("requestContext") or {}).get("http") or {}
    rk = event.get("routeKey") or ""
    method, path = "", ""
    if " " in rk:
        rk_method, rk_path = rk.split(" ", 1)
        method = rk_method.upper()
        if rk_path.startswith("/") and "{" not in rk_path:
            path = rk_path
    method = method or (http.get("method") or "").upper()
    if not path:
        path = _strip_prefixes(event.get("rawPath") or http.get("path") or "")
    if len(path) > 1:
        path = path.rstrip("/")
    return method, path


def lambda_handler(event, context):
    try:
        if wif.is_selftest_event(event):  # direct IAM invoke only; never an API Gateway event
            return wif.run()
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
