#!/usr/bin/env python3
"""Offline Meta catalogue pagination regression. No provider calls or production writes."""
import ast
import json
from pathlib import Path
from typing import Dict

ROOT = Path(__file__).resolve().parents[1]
path = ROOT / "amplify/functions/messaging/whatsapp-business-api/handler.py"
tree = ast.parse(path.read_text())
fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == "_list_catalog_products")
calls = []
response = {}
def graph(endpoint, params):
    calls.append((endpoint, params.copy()))
    return response
env = {"Dict": Dict, "json": json, "_graph_api": graph,
       "_resp": lambda status, body: (status, body)}
exec(compile(ast.Module(body=[fn], type_ignores=[]), str(path), "exec"), env)
read = env["_list_catalog_products"]

response.update({"data": [{"id": "meta1", "retailer_id": "sku1", "price": "INR 25.00"}],
                 "paging": {"next": "https://example.invalid/DO_NOT_RETURN_TOKEN", "cursors": {"after": "page-2"}}})
status, page = read("catalog", {"limit": "100", "search": "A"})
assert status == 200 and page["count"] == 1 and page["nextCursor"] == "page-2" and page["paginationVersion"] == 1
assert "DO_NOT_RETURN_TOKEN" not in json.dumps(page)
assert calls[-1][1]["limit"] == "100"
assert json.loads(calls[-1][1]["filter"]) == {"name": {"i_contains": "A"}}
response.clear()
response.update({"data": [{"id": "meta2", "retailer_id": "sku2"}],
                 "paging": {"cursors": {"after": "last-cursor"}}})
status, page = read("catalog", {"after": "page-2"})
assert status == 200 and page["nextCursor"] is None and page["products"][0]["id"] == "meta2"
assert calls[-1][1]["after"] == "page-2"
for payload in (
    {"error": {"message": "provider failure"}},
    {},
    {"data": {}},
    {"data": [{"retailer_id": "missing-provider-id"}]},
    {"data": [{"id": "1"}], "paging": {"next": "unused"}},
    {"data": [{"id": "1"}], "paging": {"next": "unused", "cursors": {"after": "page-2"}}},
    {"data": [], "paging": {"next": "unused", "cursors": {"after": "page-3"}}},
):
    response.clear()
    response.update(payload)
    assert read("catalog", {"after": "page-2"})[0] == 502, payload
for params in ({"limit": "0"}, {"limit": "101"}, {"limit": "x"}, {"after": ""}, {"after": "x" * 2049}):
    before = len(calls)
    assert read("catalog", params)[0] == 400 and len(calls) == before
response.clear()
response.update({"data": []})
assert read("catalog", {}) == (200, {"products": [], "count": 0, "paginationVersion": 1, "nextCursor": None})
print("Meta catalogue paging: complete pages, terminal page, safe cursor, malformed provider results, invalid inputs passed.")
