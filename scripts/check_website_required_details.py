"""Isolated website-only details gate checks. No AWS or payment calls."""
import ast
import re
from pathlib import Path
from typing import Any, Dict, Optional
source = (Path(__file__).resolve().parents[1] / "amplify/functions/ecommerce/checkout/handler.py").read_text()
module = ast.parse(source)
names = {"_website_profile_complete", "_website_address_complete"}
functions = [node for node in module.body if isinstance(node, ast.FunctionDef) and node.name in names]
assert len(functions) == 2
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "amplify/functions/shared"))
from lambda_utils import profile_lock
scope = {"profile_lock": profile_lock, "re": re, "Any": Any, "Dict": Dict, "Optional": Optional}
exec(compile(ast.Module(body=functions, type_ignores=[]), "<website-required-details>", "exec"), scope)
profile = dict(firstName="Synthetic", lastName="Customer", companyName="QA", designation="Tester")
address = dict(addressLine1="Synthetic street", addressLine2="Not applicable", locality="Synthetic area", city="Kolkata", state="West Bengal", postalCode="700001", country="India", countryCode="IN")
assert scope["_website_profile_complete"](profile)
assert scope["_website_address_complete"](address)
for field in profile:
    assert not scope["_website_profile_complete"]({**profile, field: " "}), field
for field in address:
    assert not scope["_website_address_complete"]({**address, field: ""}), field
assert not scope["_website_address_complete"]({**address, "postalCode": "123"})
assert scope["_website_address_complete"]({**address, "country": "United Kingdom", "countryCode": "GB", "postalCode": "SW1A 1AA"})
assert not scope["_website_profile_complete"](None)
assert not scope["_website_address_complete"](None)
for name in ("_website_quote", "_website_prepare"):
    node = next(node for node in module.body if isinstance(node, ast.FunctionDef) and node.name == name)
    calls = {call.func.id for call in ast.walk(node) if isinstance(call, ast.Call) and isinstance(call.func, ast.Name)}
    assert names <= calls, name
print("Website required customer details gate passed.")
