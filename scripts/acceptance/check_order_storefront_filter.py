#!/usr/bin/env python3
"""Offline staff order channel regression. No AWS access, customer data or payments."""
import ast
from pathlib import Path
from types import SimpleNamespace
from typing import Dict, Any

ROOT = Path(__file__).resolve().parents[2]
handler = ROOT / "amplify/functions/core/service-api/handler.py"
channel_source = ROOT / "amplify/functions/shared/lambda_utils/ecommerce/order_channel.py"
def load_fn(path, name, env):
    tree = ast.parse(path.read_text())
    fn = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == name)
    exec(compile(ast.Module(body=[fn], type_ignores=[]), str(path), "exec"), env)
    return env[name]

canonical = load_fn(channel_source, "canonical", {"CHANNEL_WHATSAPP": "whatsapp", "CHANNEL_WEBSITE": "website"})
rows = [
    {"orderId": "W-new", "channel": "website", "checkoutMode": "WHATSAPP_NATIVE", "createdAt": 5, "source": "catalog"},
    {"orderId": "W-old", "createdAt": 4, "source": "manual"},
    {"orderId": "A-new", "channel": "WhatsApp", "checkoutMode": "WEBSITE_RAZORPAY_STANDARD", "createdAt": 3, "source": "catalog"},
    {"orderId": "A-old", "channel": "whatsapp", "createdAt": 2, "source": "manual"},
]
def view(row):
    return dict(row, channel=canonical(row.get("channel")))
class Table:
    def query(self, **kwargs):
        return {"Count": 0}
class Key:
    def __init__(self, field):
        self.field = field
    def eq(self, value):
        return self.field, value
def drain(table, kwargs):
    if not kwargs:
        return rows.copy()
    field, value = kwargs["KeyConditionExpression"]
    return [row for row in rows if row.get(field) == value]
env = {
    "Dict": Dict, "Any": Any, "dynamodb": SimpleNamespace(Table=lambda _: Table()),
    "ORDERS_TABLE": "synthetic-orders", "FLOW_SUBMISSIONS_TABLE": "synthetic-submissions",
    "order_record": SimpleNamespace(view=view), "_drain_orders": drain, "Key": Key,
    "_resp": lambda status, body: (status, body),
}
list_orders = load_fn(handler, "_list_orders", env)
def ids(params):
    status, data = list_orders(params)
    assert status == 200, (status, data)
    return [row["orderId"] for row in data["orders"]]
assert ids({}) == ["W-new", "W-old", "A-new", "A-old"]
assert ids({"channel": "whatsapp", "limit": "1"}) == ["A-new"]
assert ids({"channel": "website"}) == ["W-new", "W-old"]
assert ids({"channel": "whatsapp", "source": "manual"}) == ["A-old"]
assert ids({"channel": "website", "search": "W-old"}) == ["W-old"]
assert list_orders({"channel": "bad"})[0] == 400
print("Storefront order filter regression passed: canonical attribution, limit, source, search, invalid channel.")
