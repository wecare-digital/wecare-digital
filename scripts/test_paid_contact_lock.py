#!/usr/bin/env python3
"""Offline test: a durably recorded Razorpay capture locks the paying contact as a customer.

Asserts, with fake tables and no AWS: the lock is applied to the contact id stored on the
payment attempt (never the event body); a lock failure never raises or changes the handler's
result; replay is idempotent; an unknown contact is not created; and the call sits AFTER the
captured ledger write and BEFORE the post-payment work.
"""
import importlib.util
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FUNCS = ROOT / "amplify" / "functions"
sys.path.insert(0, str(FUNCS / "shared"))
os.environ.setdefault("AWS_REGION", "us-east-1")
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
HANDLER = FUNCS / "payments" / "razorpay-webhook" / "handler.py"
spec = importlib.util.spec_from_file_location("razorpay_webhook_handler_under_test", HANDLER)
handler = importlib.util.module_from_spec(spec)
spec.loader.exec_module(handler)


class FakeTable:
    def __init__(self, items=None, fail_update=False, fail_get=False):
        self.items = {k: dict(v) for k, v in (items or {}).items()}
        self.fail_update, self.fail_get = fail_update, fail_get
        self.updates = []

    def get_item(self, Key, **_):
        if self.fail_get:
            raise RuntimeError("boom")
        item = self.items.get(next(iter(Key.values())))
        return {"Item": dict(item)} if item else {}

    def query(self, **_):
        return {"Items": []}

    def update_item(self, Key, **kw):
        if self.fail_update:
            raise RuntimeError("throttled")
        self.updates.append(Key["id"])
        row = self.items.setdefault(Key["id"], {"id": Key["id"]})
        row.update(locked=True, lockedReason="paid")
        tags = row.setdefault("tags", [])
        if "customer" not in tags:
            tags.append("customer")


class FakeDynamo:
    def __init__(self, contacts, attempts):
        self.tables = {handler.PAYMENT_ATTEMPTS_TABLE: attempts}
        self.contacts = contacts

    def Table(self, name):
        if name in self.tables:
            return self.tables[name]
        if name == handler.INVOICES_TABLE:
            return FakeTable()
        return self.contacts


def run(contacts, attempt_contact="c-1", outcome=None):
    attempts = FakeTable({"a-1": {"paymentAttemptId": "a-1", "contactId": attempt_contact}})
    handler.dynamodb = FakeDynamo(contacts, attempts)
    return handler._lock_paid_contact("WDREF1", outcome or {"paymentAttemptId": "a-1"}, "req-1")


def main():
    # 1. lock called with the right contact id (from the stored attempt)
    contacts = FakeTable({"c-1": {"id": "c-1", "lockedReason": "created"}})
    assert run(contacts) is True
    assert contacts.updates == ["c-1"], contacts.updates
    assert contacts.items["c-1"]["lockedReason"] == "paid"
    assert contacts.items["c-1"]["tags"] == ["customer"]

    # 2. idempotent repeat: still success, no duplicate tag
    assert run(contacts) is True
    assert contacts.items["c-1"]["tags"] == ["customer"]

    # 3. failure of the lock never raises and returns False (handler result unchanged)
    for kwargs in ({"fail_update": True}, {"fail_get": True}):
        broken = FakeTable({"c-1": {"id": "c-1"}}, **kwargs)
        assert run(broken) is False

    # 4. a contact id with no ContactsTable row is not created
    empty = FakeTable()
    assert run(empty) is False and empty.items == {} and empty.updates == []

    # 5. no contact id known -> no write
    contacts = FakeTable({"c-1": {"id": "c-1"}})
    assert run(contacts, attempt_contact="") is False and contacts.updates == []

    # 6. ordering: after the captured ledger write, before the post-payment chain
    src = HANDLER.read_text()
    body = src[src.index("def _handle_payment_captured("):]
    call = body.index("_lock_paid_contact(reference_id, outcome or {}, request_id)")
    assert body.rindex("_store_payment_record(payment, 'captured', request_id)", 0, call) < call
    assert call < body.index("_materialize_paid_invoice_order(reference_id")
    assert call < body.index("_post_payment_handler(")
    print("test_paid_contact_lock: ok")


if __name__ == "__main__":
    main()
