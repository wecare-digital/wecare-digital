"""Dashboard endpoint authorization and response safety."""
import pathlib
import re

import pytest

from lambda_utils import ops_dashboard as d
from test_ops_metrics_calc import FakeTable, pay, msg

ROOT = pathlib.Path(__file__).resolve().parents[3]
NOW = 1_800_000_000


def tables():
    return {"payments": FakeTable([pay("a", amount=25000, at=NOW - 3600)]), "orders": FakeTable([]), "attempts": FakeTable([]),
            "webhooks": FakeTable([]), "messages": FakeTable([msg(1, status="read")])}


class Config:
    def __init__(self, item=None, fail=False):
        self.item, self.fail = item, fail

    def get_item(self, Key):
        if self.fail:
            raise RuntimeError("x")
        return {"Item": self.item} if self.item else {}


import json
LATEST = {"id": "ops.monitor.latest", "value": json.dumps({"at": NOW - 600, "since": {"credential.age": NOW - 5}, "results": [
    {"id": "aws.cost", "label": "AWS cost vs budget", "status": "ok", "summary": "AWS cost 6.00 of 200.00 USD", "metrics": {"spent": 6.0, "limit": 200, "usedPct": 3.0, "unit": "USD"}},
    {"id": "ai.spend", "label": "AI spend vs daily budget", "status": "ok", "summary": "AI 0.10 of 2.00", "metrics": {"spent": 0.1, "limit": 2.0, "usedPct": 5.0, "unit": "USD"}},
    {"id": "credential.age", "label": "Credential age", "status": "warn", "summary": "Credentials past 90 days: IAM key wecare-admin (97d)", "metrics": {}}]})}


@pytest.mark.parametrize("role", ["Admin", "Operator", "Viewer"])
def test_staff_roles_are_allowed(role):
    code, body = d.handle("GET", {"days": "7"}, {"role": role}, tables(), Config(LATEST), NOW)
    assert code == 200 and body["role"] == role
    assert body["revenue"]["capturedCount"] == 1 and body["revenue"]["grossPaise"] == 25000


@pytest.mark.parametrize("auth", [None, {}, {"role": None}, {"role": "Partner"}, {"role": "admin"}, {"role": ""},
                                  {"groups": ["Admin"]}, "Admin"])
def test_non_staff_and_missing_identity_are_refused(auth):
    code, body = d.handle("GET", {}, auth, tables(), Config(LATEST), NOW)
    assert code == 403 and "revenue" not in body


@pytest.mark.parametrize("method", ["POST", "PUT", "DELETE", "PATCH", ""])
def test_only_get_is_allowed(method):
    assert d.handle(method, {}, {"role": "Admin"}, tables(), Config(LATEST), NOW)[0] == 405


def test_unreadable_table_is_refused_nothing_is_called_for_partner():
    t = tables()
    code, _ = d.handle("GET", {}, {"role": "Partner"}, t, Config(LATEST), NOW)
    assert code == 403 and t["payments"].calls == 0, "refusal happens before any table read"


def test_viewer_does_not_see_resource_names_but_admin_does():
    _, viewer = d.handle("GET", {}, {"role": "Viewer"}, tables(), Config(LATEST), NOW)
    _, admin = d.handle("GET", {}, {"role": "Admin"}, tables(), Config(LATEST), NOW)
    cred = lambda b: next(c for c in b["providerHealth"]["checks"] if c["id"] == "credential.age")
    assert "wecare-admin" not in json.dumps(viewer) and cred(viewer)["status"] == "warn"
    assert "wecare-admin" in cred(admin)["summary"]


def test_spend_comes_from_monitor_and_missing_monitor_is_labelled():
    _, body = d.handle("GET", {}, {"role": "Viewer"}, tables(), Config(LATEST), NOW)
    assert body["spend"]["cloud"]["spent"] == 6.0 and body["spend"]["ai"]["limit"] == 2.0
    assert body["providerHealth"]["stale"] is False
    _, empty = d.handle("GET", {}, {"role": "Viewer"}, tables(), Config(None), NOW)
    assert empty["providerHealth"]["available"] is False and "monitor" in empty["coverage"]["missing"]
    assert empty["spend"] == {"ai": None, "cloud": None}
    _, broken = d.handle("GET", {}, {"role": "Viewer"}, tables(), Config(fail=True), NOW)
    assert "monitor" in broken["coverage"]["missing"]


def test_stale_monitor_is_flagged():
    old = {"id": "x", "value": json.dumps({"at": NOW - 20 * 3600, "results": []})}
    _, body = d.handle("GET", {}, {"role": "Admin"}, tables(), Config(old), NOW)
    assert body["providerHealth"]["stale"] is True


def test_days_parameter_is_whitelisted():
    _, body = d.handle("GET", {"days": "30"}, {"role": "Admin"}, tables(), Config(LATEST), NOW)
    assert body["range"]["days"] == 30
    _, body = d.handle("GET", {"days": "99999"}, {"role": "Admin"}, tables(), Config(LATEST), NOW)
    assert body["range"]["days"] == 7


def test_response_has_no_identifiers():
    t = tables()
    t["payments"] = FakeTable([pay("pay_ABC123", at=NOW - 60, contact="+919876543210", email="x@y.z")])
    _, body = d.handle("GET", {}, {"role": "Admin"}, t, Config(LATEST), NOW)
    text = json.dumps(body)
    for needle in ("pay_ABC123", "+919876543210", "x@y.z"):
        assert needle not in text


def test_route_is_wired_behind_staff_auth_and_internal_invoke_refusal():
    src = (ROOT / "amplify/functions/messaging/whatsapp-business-api/handler.py").read_text()
    block = src[src.index("'/wa-business/ops-dashboard'"):]
    block = block[:block.index("elif '/profile' in path")]
    assert "_is_internal_invoke(event)" in block and "event.get('_auth')" in block
    assert "Cache-Control" in block and "no-store" in block
    # the dispatcher authenticates every GET at Viewer or above before reaching any route arm
    assert re.search(r"floor_role = 'Viewer' if method == 'GET' else 'Operator'", src)
    assert src.index("require_auth(") < src.index("'/wa-business/ops-dashboard'")
