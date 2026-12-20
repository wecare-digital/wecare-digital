#!/usr/bin/env python3
"""Exercise the real quote/prepare entry-point gates without importing AWS clients."""
import ast
import re
from pathlib import Path
import runpy
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
HANDLER = ROOT / "amplify/functions/ecommerce/checkout/handler.py"
SHORT = ROOT / "amplify/functions/shared/lambda_utils/ecommerce/short_purchase.py"

class ReachedPreflight(Exception):
    pass

def preflight(*args, **kwargs):
    raise ReachedPreflight()

def response(status, body, origin):
    return status, body

def main():
    policy = SimpleNamespace(one_unit_lines=runpy.run_path(str(SHORT))["one_unit_lines"])
    tree = ast.parse(HANDLER.read_text(encoding="utf-8"))
    nodes = [n for n in tree.body if isinstance(n, ast.FunctionDef)
             and n.name in ("_website_quote", "_website_prepare", "_visa_cart_purpose")]
    assert len(nodes) == 3
    isolated = ast.Module(body=[ast.ImportFrom(module="__future__", names=[
        ast.alias(name="annotations")], level=0), *nodes], type_ignores=[])
    ns = {"re": re, "short_purchase": policy, "cors_response": response,
          "_hardened": lambda value: value,
          "service_requests": SimpleNamespace(checkout_preflight=preflight)}
    exec(compile(ast.fix_missing_locations(isolated), str(HANDLER), "exec"), ns)
    valid = {"catalogReference": {"catalogItemId": "synthetic",
                                  "options": {"variantId": "synthetic"}}, "quantity": 1}
    visa = {"catalogReference": {"catalogItemId": "synthetic",
                                 "options": {"variantId": "EVABCDEF"}}, "quantity": 1}
    status, body = ns["_website_prepare"](None, {"lineItems": [visa], "requestKey": "synthetic"}, "")
    assert status == 409 and body["error"] == "VISA_TYPE_REQUIRED"
    for name in ("_website_quote", "_website_prepare"):
        fn = ns[name]
        for lines in ([dict(valid, quantity=2)], [valid, valid], [dict(valid, quantity=True)],
                      [dict(valid, quantity="1")], [dict(valid, quantity=1.0)],
                      [dict(valid, quantity=0)], [{}]):
            status, body = fn(None, {"lineItems": lines, "requestKey": "synthetic"}, "")
            assert status == 409 and body["error"] == "SHORT_CHECKOUT_ONE_ITEM", (name, lines)
        status, body = fn(None, {"lineItems": [], "requestKey": "synthetic"}, "")
        assert status == 400 and body["error"] == "LINE_ITEMS_REQUIRED"
        try:
            fn(None, {"lineItems": [valid], "requestKey": "synthetic"}, "")
        except ReachedPreflight:
            pass
        else:
            raise AssertionError(name + " did not reach existing service preflight")
    for purpose in (None, "Business", "Tourist", "Work"):
        options = {"variantId": "EV000001"}
        if purpose is not None:
            options["visaType"] = purpose
        line = {"catalogReference": {"catalogItemId": "synthetic", "options": options}, "quantity": 1}
        try:
            status, body = ns["_website_prepare"](None, {"lineItems": [line], "requestKey": "synthetic"}, "")
        except ReachedPreflight:
            assert purpose in ("Tourist", "Work"), purpose
        else:
            assert purpose in (None, "Business"), purpose
            assert status == 409 and body["error"] == "VISA_TYPE_REQUIRED", (purpose, status, body)
    print("PASS: website quote and prepare reject invalid basket shapes before existing preflight")

if __name__ == "__main__":
    main()
