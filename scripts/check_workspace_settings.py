"""Offline checks of the actual settings allowlist and validation code."""
import importlib.util
import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
UTILS = ROOT / "amplify/functions/shared/lambda_utils"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


ws = load("workspace_settings", UTILS / "workspace_settings.py")
items = load("item_processes", UTILS / "ecommerce/item_processes.py")


class Table:
    def __init__(self):
        self.rows = {}
        self.calls = []
        self.readback_fails = False
        self.raise_error = False

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead
        self.calls.append(("read", Key["id"]))
        if self.raise_error:
            raise RuntimeError("sensitive diagnostic")
        return {"Item": self.rows.get(Key["id"])} if not self.readback_fails else {}

    def update_item(self, *, Key, UpdateExpression, ExpressionAttributeValues):
        assert UpdateExpression == "SET configValue = :value, updatedAt = :now"
        self.calls.append(("write", Key["id"]))
        row = self.rows.setdefault(Key["id"], {"id": Key["id"]})
        row["configValue"] = ExpressionAttributeValues[":value"]
        row["updatedAt"] = ExpressionAttributeValues[":now"]


class SettingsTests(unittest.TestCase):
    def setUp(self):
        self.table = Table()
        self.timer = "vault_delivery_timing_v1"

    def call(self, method, key, config=None, role="Operator", auth=True):
        identity = {"role": role, "username": "staff-fixture"} if auth else {}
        return ws.handle(method, {"key": key} if method == "GET" else {},
                         {"key": key, "config": config} if method == "PUT" else {},
                         identity, self.table, items)

    def test_auth_and_roles(self):
        for method in ("GET", "PUT"):
            self.assertEqual(self.call(method, self.timer, auth=False)[0], 401)
            self.assertEqual(self.call(method, self.timer, role="Customer")[0], 401)
        self.assertEqual(self.call("PUT", self.timer, {"postReceiptAccessGapSeconds": 1}, role="Viewer")[0], 403)
        self.assertEqual(self.table.calls, [])
        self.assertEqual(self.call("GET", self.timer, role="Viewer"), (200, {"configKey": self.timer, "config": None}))

    def test_allowlist(self):
        for key in ("paid", "system", "stripe_secret", ["not-a-string"]):
            self.assertEqual(self.call("GET", key)[0], 404)
            self.assertEqual(self.call("PUT", key, {})[0], 404)
        self.assertEqual(self.table.calls, [])

    def test_read_only(self):
        for key in ws.READ_ONLY:
            self.table.rows[key] = {"configValue": '{"enabled":true}'}
            self.assertEqual(self.call("GET", key)[1]["config"], {"enabled": True})
            self.assertEqual(self.call("PUT", key, {"enabled": True})[0], 403)
        self.assertFalse(any(c[0] == "write" for c in self.table.calls))

    def test_timer_boundaries_and_preservation(self):
        self.table.rows[self.timer] = {"id": self.timer, "owner": "preserved"}
        for value in (0, 5):
            self.assertEqual(self.call("PUT", self.timer, {"postReceiptAccessGapSeconds": value})[0], 200)
            self.assertEqual(self.call("GET", self.timer)[1]["config"], {"postReceiptAccessGapSeconds": value})
        self.assertEqual(self.table.rows[self.timer]["owner"], "preserved")
        for value in (-1, 6, True, 1.5, "4", None):
            self.assertEqual(self.call("PUT", self.timer, {"postReceiptAccessGapSeconds": value})[0], 400)
        self.assertEqual(self.call("PUT", self.timer, {"postReceiptAccessGapSeconds": 1, "enabled": True})[0], 400)

    def test_subscribe_copy_only(self):
        key = "subscribe_messages_config"
        config = {s: {"body": "Hello", "flowCta": "Open", "confirmation": "Saved"}
                  for s in ("newCustomer", "returningCustomer")}
        self.assertEqual(self.call("PUT", key, config)[0], 200)
        self.assertEqual(self.call("GET", key)[1]["config"], config)
        for bad in ({**config, "enabled": True}, {"newCustomer": config["newCustomer"]},
                    {**config, "newCustomer": {**config["newCustomer"], "flowCta": "x" * 21}},
                    {**config, "newCustomer": {**config["newCustomer"], "body": " "}}):
            self.assertEqual(self.call("PUT", key, bad)[0], 400)

    def test_payment_draft_cannot_activate(self):
        key = "payment_item_process_fixed_01"
        draft = dict(schemaVersion=1, itemId="fixed-01", processId="payment-item-fixed-01",
                     trigger="payment.captured", enabled=False, processDescription="Draft",
                     templateName="", templateId="", flowId="", startScreen="")
        self.assertEqual(self.call("PUT", key, draft)[0], 200)
        self.assertEqual(self.call("PUT", key, {**draft, "enabled": True})[0], 400)
        self.assertEqual(self.call("PUT", "payment_item_process_fixed_02", draft)[0], 400)

    def test_unconfirmed_or_corrupt_settings(self):
        self.table.rows[self.timer] = {"configValue": "[1]"}
        self.assertEqual(self.call("GET", self.timer)[0], 503)
        self.table.readback_fails = True
        self.assertEqual(self.call("PUT", self.timer, {"postReceiptAccessGapSeconds": 2})[0], 409)
        self.table.raise_error = True
        status, body = self.call("GET", self.timer)
        self.assertEqual(status, 503)
        self.assertNotIn("sensitive", json.dumps(body))

    def test_request_shapes_and_method(self):
        auth = {"role": "Admin", "username": "fixture"}
        self.assertEqual(ws.handle("GET", {}, {}, auth, self.table, items)[0], 400)
        self.assertEqual(ws.handle("PUT", {}, [], auth, self.table, items)[0], 400)
        self.assertEqual(ws.handle("PUT", {"key": self.timer}, {"key": self.timer, "config": {}}, auth, self.table, items)[0], 400)
        self.assertEqual(self.call("POST", self.timer)[0], 405)
        self.assertEqual(self.table.calls, [])

    def test_route_and_editor_wiring(self):
        handler = (ROOT / "amplify/functions/messaging/whatsapp-business-api/handler.py").read_text()
        route = handler.index("if path in ('/wa-business/workspace-settings'")
        self.assertLess(handler.rindex("auth_result = require_auth(", 0, route), route)
        self.assertIn("_is_internal_invoke(event)", handler[route:route+1000])
        self.assertIn("workspace_settings.handle(", handler[route:route+1000])
        client = (ROOT / "src/api/domains/whatsapp.ts").read_text()
        self.assertIn("WA_BIZ_BASE}/workspace-settings", client)
        self.assertNotIn("SETTINGS_API_REMOVED", client)
        for name in ("auto-response", "subscribe-settings"):
            editor = (ROOT / f"src/components/workspace/whatsapp/{name}.tsx").read_text()
            self.assertNotIn("updateSystemConfig( TRIGGER_CONFIG_KEY", editor)
            self.assertNotIn("updateSystemConfig('flow_triggers_config'", editor)


if __name__ == "__main__":
    unittest.main(verbosity=2)
