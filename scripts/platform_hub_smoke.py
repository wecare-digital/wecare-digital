#!/usr/bin/env python3
"""Post-publish smoke test for wecare-google-mcp, run against a NEW Lambda version before the live alias moves.
  platform_hub_smoke.py event health|challenge   print a synthetic API Gateway HTTP API v2 event
  platform_hub_smoke.py check health|challenge FILE   assert the invoke response saved in FILE
Exit code 0 = pass. Pure stdlib; no AWS calls here (the workflow does the `aws lambda invoke`).
"""
import json
import sys
PREFIX = "/integrations/google"
EVENTS = {
    # Discovery document: proves the package imports and the handler routes. Needs no credentials.
    "health": ("GET", PREFIX + "/.well-known/oauth-protected-resource"),
    # No bearer token: the MCP endpoint must challenge, never serve.
    "challenge": ("POST", PREFIX + "/mcp"),
}
def event(name):
    method, path = EVENTS[name]
    return {"version": "2.0", "routeKey": "%s %s" % (method, path), "rawPath": path, "rawQueryString": "",
            "headers": {"host": "wecare.digital", "content-type": "application/json"},
            "requestContext": {"http": {"method": method, "path": path, "sourceIp": "127.0.0.1"}},
            "body": json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/list"}) if method == "POST" else None,
            "isBase64Encoded": False}
def check(name, resp):
    """Return a list of problems (empty = pass)."""
    if not isinstance(resp, dict) or "FunctionError" in resp or "errorMessage" in resp:
        return ["function error or malformed invoke response"]
    status = resp.get("statusCode")
    headers = {str(k).lower(): str(v) for k, v in (resp.get("headers") or {}).items()}
    if name == "health":
        try:
            body = json.loads(resp.get("body") or "")
        except ValueError:
            return ["health body is not JSON"]
        out = [] if status == 200 else ["health expected 200, got %s" % status]
        if not isinstance(body, dict) or "authorization_servers" not in body:
            out.append("health body lacks authorization_servers")
        return out
    out = [] if status == 401 else ["challenge expected 401, got %s" % status]
    if not headers.get("www-authenticate", "").startswith("Bearer resource_metadata="):
        out.append("challenge lacks WWW-Authenticate Bearer resource_metadata")
    return out
def main(argv):
    if len(argv) >= 3 and argv[1] == "event" and argv[2] in EVENTS:
        print(json.dumps(event(argv[2])))
        return 0
    if len(argv) == 4 and argv[1] == "check" and argv[2] in EVENTS:
        try:
            with open(argv[3]) as f:
                resp = json.load(f)
        except (OSError, ValueError):
            print("FAIL %s: unreadable invoke response" % argv[2])
            return 1
        problems = check(argv[2], resp)
        print(("FAIL %s: " % argv[2] + "; ".join(problems)) if problems else "ok %s" % argv[2])
        return 1 if problems else 0
    print(__doc__)
    return 2
if __name__ == "__main__":
    sys.exit(main(sys.argv))
