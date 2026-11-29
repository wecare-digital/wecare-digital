"""system-cleanup mode=fresh-start: every gate must hold before anything is deleted."""
import importlib.util
import itertools
import json
import os
from pathlib import Path

import pytest

HANDLER = (Path(__file__).resolve().parents[2]
           / "amplify/functions/operations/system-cleanup/handler.py")
_names = itertools.count()

from test_fresh_start import world  # noqa: E402  (same fake store and fixture data)


@pytest.fixture
def h(monkeypatch):
    os.environ.setdefault("AWS_REGION", "us-east-1")
    os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
    spec = importlib.util.spec_from_file_location(f"sc_fresh_{next(_names)}", HANDLER)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)

    import lambda_utils.middleware as mw

    def fake_auth(event, required_role=None):
        event["_auth"] = {"attributes": {"sub": "admin-1"}, "mfaEnrolled": event.pop("_mfa", True)}
        return None
    monkeypatch.setattr(mw, "require_auth", fake_auth)

    tokens = {}

    def mint(scope, selection, counts, actor, ttl_seconds=0):
        tokens["t"] = (scope, list(selection), dict(counts), actor)
        return "t"

    def consume(scope, token, selection, actor=None):
        saved = tokens.pop(token, None)
        if not saved or saved[0] != scope or saved[1] != selection or saved[3] != actor:
            return {"error": "bad token", "status": 409}
        return {"ok": True, "counts": saved[2], "actor": saved[3]}
    monkeypatch.setattr(mod.destructive_confirm, "mint", mint)
    monkeypatch.setattr(mod.destructive_confirm, "consume", consume)

    mod._audits = []

    def audit(**kw):
        mod._audits.append(kw)
        return "audit-1"
    monkeypatch.setattr(mod, "record_audit", audit)
    mod._store = world()
    monkeypatch.setattr(mod, "_fresh_start_store", lambda: mod._store)
    return mod


def get(h):
    r = h.handler({"httpMethod": "GET", "queryStringParameters": {"mode": "fresh-start"}, "headers": {}}, None)
    return r["statusCode"], json.loads(r["body"])


def post(h, body, mfa=True):
    r = h.handler({"httpMethod": "POST", "headers": {}, "_mfa": mfa,
                   "body": json.dumps({"mode": "fresh-start", **body})}, None)
    return r["statusCode"], json.loads(r["body"])


def test_preview_lists_protected_customers_and_mints_a_token(h):
    status, body = get(h)
    assert status == 200
    assert body["protectedCustomerCount"] == 1
    assert body["confirmationToken"] == "t" and body["confirmPhrase"] == "DELETE"
    assert body["deleteRowTotal"] == 8
    assert h._store.deleted_items == []


def test_apply_deletes_after_all_gates_and_audits_first(h):
    get(h)
    status, body = post(h, {"confirmationToken": "t", "confirmPhrase": "DELETE"})
    assert status == 200 and body["complete"] and body["deletedRowTotal"] == 8
    assert h._audits and h._audits[0]["action"] == "system.fresh_start"
    assert "restorePointEpoch" in h._audits[0]["details"]


@pytest.mark.parametrize("body,mfa,code", [
    ({"confirmationToken": "t", "confirmPhrase": "DELETE"}, False, 403),
    ({"confirmationToken": "t", "confirmPhrase": "delete"}, True, 400),
    ({"confirmPhrase": "DELETE"}, True, 400),
    ({"confirmationToken": "forged", "confirmPhrase": "DELETE"}, True, 409),
])
def test_apply_refused_without_every_gate(h, body, mfa, code):
    get(h)
    status, _ = post(h, body, mfa=mfa)
    assert status == code
    assert h._store.deleted_items == [] and h._audits == []


def test_token_is_single_use(h):
    get(h)
    assert post(h, {"confirmationToken": "t", "confirmPhrase": "DELETE"})[0] == 200
    assert post(h, {"confirmationToken": "t", "confirmPhrase": "DELETE"})[0] == 409


def test_refused_when_fewer_customers_are_protected_than_previewed(h):
    get(h)
    h._store.tables[h.fresh_start.TABLE_PREFIX + "OrderTable"] = []
    h._store.tables[h.fresh_start.TABLE_PREFIX + "InvoicesTable"] = []
    h._store.tables[h.fresh_start.TABLE_PREFIX + "CommerceKeys"] = []
    status, _ = post(h, {"confirmationToken": "t", "confirmPhrase": "DELETE"})
    assert status == 409 and h._store.deleted_items == []


def test_audit_unavailable_means_nothing_deleted(h, monkeypatch):
    get(h)
    monkeypatch.setattr(h, "record_audit", lambda **kw: None)
    status, _ = post(h, {"confirmationToken": "t", "confirmPhrase": "DELETE"})
    assert status == 503 and h._store.deleted_items == []


def test_plain_cleanup_path_unchanged_and_still_refuses_contacts(h):
    assert "ContactsTable" not in {r.get("table", "").replace("stack-wecare-digital-", "")
                                   for k, r in h._build_resources().items() if r.get("selectable")}
