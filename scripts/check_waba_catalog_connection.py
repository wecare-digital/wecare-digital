#!/usr/bin/env python3
"""Offline verification of WABA1-only catalogue connection, never calling Meta."""
import importlib.util
from pathlib import Path

root = Path(__file__).resolve().parents[1]
path = root / "amplify/functions/messaging/whatsapp-business-api/flows/catalog_lifecycle.py"
spec = importlib.util.spec_from_file_location("catalog_lifecycle", path)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
target = "1352302853646323"
event = {"internalAction": "catalogLifecycle", "action": "connect", "catalogId": target}
owned = [{"id": target, "name": m.FRESH_NAME, "vertical": "commerce"}]

class Graph:
    def __init__(self, owned_rows=None, linked=None, success=True, readback=True):
        self.owned = owned if owned_rows is None else owned_rows
        self.linked = [] if linked is None else linked
        self.success = success
        self.readback = readback
        self.writes = []
    def __call__(self, edge, method="GET", params=None, payload=None, waba_id=None):
        if edge == m.BUSINESS_ID + "/owned_product_catalogs" and method == "GET":
            return {"data": self.owned}
        assert edge == m.WABA_EDGE, edge
        if method == "GET":
            return {"data": self.linked}
        assert method == "POST" and payload == {"catalog_id": target} and waba_id == m.WABA_ID
        self.writes.append((edge, payload))
        if self.success and self.readback:
            self.linked = [{"id": target}]
        return {"success": self.success}

g = Graph()
assert m.handle(event, g) == {"catalogId": target, "wabaId": m.WABA_ID, "connected": True, "changed": True}
assert len(g.writes) == 1
assert m.handle(event, g)["changed"] is False and len(g.writes) == 1
for invalid in (dict(event, wabaId="other"), dict(event, catalogId="other"),
                dict(event, catalogId="999"), dict(event, requestContext={})):
    g = Graph()
    assert "error" in m.handle(invalid, g) and not g.writes
for g in (Graph(owned_rows=[]), Graph(owned_rows=owned + owned), Graph(linked=[{"id":"999"}])):
    assert "error" in m.handle(event, g) and not g.writes
g = Graph(success=False)
assert "error" in m.handle(event, g) and len(g.writes) == 1
g = Graph(readback=False)
r = m.handle(event, g)
assert not r["connected"] and r["verificationPending"] and len(g.writes) == 1
assert "error" in m.collection(lambda *a, **k: {}, "x", "id")
assert "error" in m.collection(lambda *a, **k: {"data": [{"id":"1"}], "paging": {"next":"yes", "cursors":{"after":"same"}}}, "x", "id")
print("WABA1 catalogue connection: owned identity, no replacement, idempotent readback, malformed inputs passed.")

# Verify each real dispatch arm refuses HTTP-shaped events before importing a flow.
# Extract only these branches: do not import the production handler or contact Meta.
import ast
source = (root / "amplify/functions/messaging/whatsapp-business-api/handler.py").read_text()
handler = next(node for node in ast.parse(source).body if isinstance(node, ast.FunctionDef) and node.name == "handler")
for action in ("catalogLifecycle", "customerCommand", "catalogService"):
    matches = [node for node in handler.body if isinstance(node, ast.If)
               and isinstance(node.test, ast.Compare) and len(node.test.comparators) == 1
               and isinstance(node.test.comparators[0], ast.Constant) and node.test.comparators[0].value == action]
    assert len(matches) == 1, action
    probe = ast.parse("def probe(event):\n    pass\n")
    probe.body[0].body = [matches[0]]
    namespace = {"_resp": lambda status, body: {"statusCode": status, "body": body}}
    exec(compile(ast.fix_missing_locations(probe), "<dispatch-guard>", "exec"), namespace)
    for field in ("requestContext", "rawPath", "path", "httpMethod"):
        for value in ({}, "fixture"):
            assert namespace["probe"]({"internalAction": action, field: value})["statusCode"] == 403, (action, field)
print("Three internal dispatch arms reject HTTP-shaped events (24 fixtures).")
