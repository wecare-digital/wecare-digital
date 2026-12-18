"""Fresh start: unpaid DownloadGrants must not block deletion; paid data stays protected."""
import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SRC = ROOT / "amplify/functions/shared/lambda_utils/fresh_start.py"
spec = importlib.util.spec_from_file_location("fresh_start_grants_fixture", SRC)
fs = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = fs
spec.loader.exec_module(fs)

KEYS = {"DownloadGrantsTable": ["id"], "OrderTable": ["orderId"], "ContactsTable": ["id"],
        "MessagesTable": ["id"], "SecureFilesTable": ["id"]}


class FakeStore:
    def __init__(self, data, objects=()):
        self.data, self.objects = data, list(objects)
        self.deleted, self.deleted_objects = [], []

    def key_attrs(self, table):
        return KEYS.get(table.replace(fs.TABLE_PREFIX, ""), ["id"])

    def scan(self, table):
        return list(self.data.get(table.replace(fs.TABLE_PREFIX, ""), []))

    def delete_item(self, table, key):
        self.deleted.append((table.replace(fs.TABLE_PREFIX, ""), key))

    def list_keys(self, prefix):
        return [k for k in self.objects if k.startswith(prefix)]

    def delete_object(self, key):
        self.deleted_objects.append(key)


def S(v):
    return {"S": v}


def _data(**extra):
    data = {
        "OrderTable": [{"orderId": S("order-paid-0001"), "paymentStatus": S("payment_paid"),
                        "fileId": S("file-paid-0001"), "contactId": S("contact-paid-1")}],
        "ContactsTable": [{"id": S("contact-paid-1")}, {"id": S("contact-free-9")}],
        "MessagesTable": [{"id": S("msg-free-0001"), "contactId": S("contact-free-9")}],
        "DownloadGrantsTable": [
            {"id": S("grant-unpaid-1"), "status": S("pending")},
            {"id": S("grant-unpaid-2"), "status": S("pending")},
            {"id": S("grant-paid-0001"), "orderId": S("order-paid-0001")},
            {"id": S("grant-vault-0001"), "fileId": S("file-paid-0001")},
        ],
    }
    data.update(extra)
    return data


def test_unpaid_grants_are_planned_for_deletion_and_do_not_block():
    store = FakeStore(_data())
    plan = fs.build_plan(store)
    ids = {r["id"]["S"] for r in plan.delete_rows["DownloadGrantsTable"]}
    assert ids == {"grant-unpaid-1", "grant-unpaid-2"}
    assert not fs.plan_touches_commerce(plan)
    result = fs.apply_plan(store, plan)
    assert result.complete
    deleted = {(t, k["id"]["S"]) for t, k in store.deleted}
    assert ("DownloadGrantsTable", "grant-unpaid-1") in deleted
    assert ("MessagesTable", "msg-free-0001") in deleted
    assert not [t for t, _ in store.deleted if t in ("OrderTable", "InvoicesTable", "PaymentsTable")]


def test_grants_behind_paid_order_or_vault_file_stay():
    store = FakeStore(_data())
    plan = fs.build_plan(store)
    deleted = {r["id"]["S"] for r in plan.delete_rows["DownloadGrantsTable"]}
    assert "grant-paid-0001" not in deleted
    assert "grant-vault-0001" not in deleted
    assert plan.keep_counts["DownloadGrantsTable"] == 2


def test_paid_order_never_deletable_and_other_commerce_still_blocks():
    store = FakeStore(_data())
    plan = fs.build_plan(store)
    plan.delete_items["OrderTable"] = [{"orderId": S("order-paid-0001")}]
    assert fs.plan_touches_commerce(plan)
    assert not fs.apply_plan(store, plan).complete
    assert store.deleted == []
    plan = fs.build_plan(store)
    plan.delete_items["SecureFilesTable"] = [{"id": S("x")}]
    assert fs.plan_touches_commerce(plan)


def test_grant_mentioning_protected_token_is_refused_even_if_planned():
    store = FakeStore(_data())
    plan = fs.build_plan(store)
    bad = {"id": S("grant-bad"), "orderId": S("order-paid-0001")}
    plan.delete_rows["DownloadGrantsTable"].append(bad)
    plan.delete_items["DownloadGrantsTable"].append({"id": S("grant-bad")})
    assert fs.plan_touches_commerce(plan)
    assert not fs.apply_plan(store, plan).complete
    assert store.deleted == []


def test_vault_files_still_block():
    store = FakeStore(_data(), objects=["secure/d/public/valut/other.pdf"])
    plan = fs.build_plan(store)
    assert fs.plan_touches_commerce(plan)


def test_handler_commerce_total_ignores_only_grants():
    src = (ROOT / "amplify/functions/operations/system-cleanup/handler.py").read_text()
    assert "if t not in fresh_start.DELETABLE_COMMERCE_TABLES" in src
