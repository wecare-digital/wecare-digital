#!/usr/bin/env python3
"""Offline catalogue GET alias contract; no AWS, real credentials, or real data."""
import ast
import json
from pathlib import Path
from typing import Any
source = Path(__file__).resolve().parents[1] / "amplify/functions/ecommerce/native-catalog-admin/handler.py"
node = next(n for n in ast.parse(source.read_text()).body
            if isinstance(n, ast.FunctionDef) and n.name == "handle_request")
auth_calls, reads = [], []
rows = [{"id": "fixture-b", "title": "B"}, {"id": "fixture-a", "title": "A"}]
def extract_origin(event):
    return ""
def _resp(status, body, origin):
    return {"statusCode": status, "body": body}
def require_auth(event, required_role):
    auth_calls.append(required_role)
    # Synthetic seam: not actual Cognito authentication.
    if event.get("fixtureRole") not in ("Viewer", "Admin"):
        return _resp(401, {"error": "UNAUTHORIZED"}, "")
    if required_role == "Admin" and event["fixtureRole"] != "Admin":
        return _resp(403, {"error": "FORBIDDEN"}, "")
    event["_auth"] = {"username": "fixture-staff"}
    return None
def _scan(table):
    reads.append(table)
    return [dict(row) for row in rows]
def _public_row(row):
    return dict(row)
def _catalogue_check(rows):
    return {"ok": True}
def _parse_body(event):
    raise AssertionError("read-only alias attempted to parse a write")
exec(compile(ast.Module(body=[node], type_ignores=[]), str(source), "exec"), globals())
def call(path, method="GET", role=None):
    return handle_request({"rawPath": path, "requestContext": {"http": {"method": method}},
                           "fixtureRole": role}, "fixture-table")
canonical = call("/native-catalog/products", role="Viewer")
assert canonical["statusCode"] == 200
assert [r["id"] for r in canonical["body"]["products"]] == ["fixture-a", "fixture-b"]
assert canonical["body"]["source"] == "AWS_PRODUCTS_TABLE"
for path in ("/catalog/products", "/catalog/products/", "/prod/catalog/products", "/api/catalog/products"):
    count = len(reads)
    assert call(path)["statusCode"] == 401
    assert len(reads) == count and auth_calls[-1] == "Viewer"
    assert call(path, role="Viewer") == canonical
    assert len(reads) == count + 1 and auth_calls[-1] == "Viewer"
    for method in ("POST", "PATCH", "DELETE"):
        count = len(reads)
        assert call(path, method, "Viewer")["statusCode"] == 403
        assert call(path, method, "Admin")["statusCode"] == 405
        assert len(reads) == count and auth_calls[-1] == "Admin"
    assert call(path, "PUT", "Admin")["statusCode"] == 405
    assert call(path, "OPTIONS")["statusCode"] == 200
assert call("/catalog/products/fixture-a", role="Viewer")["statusCode"] == 404
print("PASS: read-only native catalogue alias, staff authorization seam, and nonmatching suffix")
