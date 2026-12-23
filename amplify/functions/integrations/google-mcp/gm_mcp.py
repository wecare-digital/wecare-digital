"""MCP Streamable HTTP (stateless JSON) handling."""
import json

import gm_common as c
import gm_hub as hub
import ph_core
import gm_oauth as oauth
import gm_tools as tools

SUPPORTED = ("2025-06-18", "2025-03-26")


def _unauthorized(event):
    h = {"WWW-Authenticate": 'Bearer resource_metadata="%s"' % c.RESOURCE_METADATA_URL}
    h.update(c.cors_headers(event))
    return c.respond(401, {"error": "unauthorized"}, h)


def _rpc_error(rid, code, msg, extra):
    return c.respond(200, {"jsonrpc": "2.0", "id": rid, "error": {"code": code, "message": msg}}, extra)


def _hub_definitions():
    """Hub tools, or none when the hub cannot be built (secret outage, misconfig): the base tools keep working."""
    try:
        return hub.tool_definitions()
    except Exception as e:  # noqa: BLE001 - any build/list failure must not take the base tools down
        c.log_event("hub_unavailable", stage="tools_list", error_type=type(e).__name__)
        return []
def _hub_has(owner, name):
    try:
        return name in hub.tool_names(owner)
    except Exception as e:  # noqa: BLE001
        c.log_event("hub_unavailable", stage="tool_names", error_type=type(e).__name__)
        return False
def handle_post(event):
    origin = c.header(event, "origin")
    if origin is not None and origin not in c.ALLOWED_ORIGINS:
        return c.respond(403, {"error": "forbidden_origin"})
    owner = oauth.authenticate(event)
    if not owner:
        return _unauthorized(event)
    cors = c.cors_headers(event)
    raw = c.raw_body(event)
    if raw is None or len(raw) > c.MAX_BODY_BYTES:
        return _rpc_error(None, -32600, "Invalid request", cors)
    try:
        msg = json.loads(raw)
    except ValueError:
        return _rpc_error(None, -32700, "Parse error", cors)
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0" or not isinstance(msg.get("method"), str):
        return _rpc_error(None, -32600, "Invalid request", cors)
    method, rid, params = msg["method"], msg.get("id"), msg.get("params")
    if "id" not in msg:  # notification
        return c.respond(202, None, cors)
    if params is not None and not isinstance(params, dict):
        return _rpc_error(rid, -32602, "Invalid params", cors)
    params = params or {}

    def ok(result):
        return c.respond(200, {"jsonrpc": "2.0", "id": rid, "result": result}, cors)

    if method == "initialize":
        req = params.get("protocolVersion")
        return ok({"protocolVersion": req if req in SUPPORTED else SUPPORTED[0],
                   "capabilities": {"tools": {"listChanged": False}},
                   "serverInfo": {"name": "wecare-google-mcp", "version": "1.0.0"}})
    if method == "ping":
        return ok({})
    if method == "tools/list":
        return ok({"tools": tools.TOOLS + _hub_definitions()})
    if method == "tools/call":
        name = params.get("name")
        if not isinstance(name, str):
            return _rpc_error(rid, -32602, "Invalid params", cors)
        result = tools.call_tool(owner, name, params.get("arguments"))
        if result is None and _hub_has(owner, name):
            try:
                result = hub.call(owner, name, params.get("arguments"))
            except ph_core.HubError as e:  # gateway could not be built
                result = {"content": [{"type": "text", "text": str(e)}], "isError": True}
            except Exception as e:  # noqa: BLE001
                c.log_event("hub_unavailable", stage="call", error_type=type(e).__name__)
                result = {"content": [{"type": "text", "text": "Platform hub is unavailable."}], "isError": True}
        if result is None:
            return _rpc_error(rid, -32602, "Unknown tool", cors)
        c.log_event("tool_call", tool=name, owner=c.owner_hash(owner), is_error=result["isError"])
        return ok(result)
    return _rpc_error(rid, -32601, "Method not found", cors)
