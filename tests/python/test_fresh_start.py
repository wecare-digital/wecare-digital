"""Fresh start keeps every paid customer and their records, and deletes everything else."""
import pytest

from lambda_utils import fresh_start as fs

P = fs.TABLE_PREFIX


def S(v):
    return {"S": v}


class FakeStore:
    def __init__(self, tables, objects=(), fail_table=None, fail_prefix=False):
        self.tables = {P + k: [dict(r) for r in v] for k, v in tables.items()}
        self.objects = list(objects)
        self.fail_table, self.fail_prefix = fail_table, fail_prefix
        self.deleted_items, self.deleted_objects = [], []

    def key_attrs(self, table):
        if table == P + "CommerceKeys":
            return ["orderId"]
        if table == P + "IdentityClaimsTable":
            return ["claimKey"]
        return ["id"]

    def scan(self, table):
        if self.fail_table and table == P + self.fail_table:
            raise RuntimeError("throttled")
        if table not in self.tables:
            raise type("ResourceNotFoundException", (Exception,), {})("missing")
        return self.tables[table]

    def delete_item(self, table, key):
        self.deleted_items.append((table.replace(P, ""), key))

    def list_keys(self, prefix):
        if self.fail_prefix:
            raise RuntimeError("denied")
        return [k for k in self.objects if k.startswith(prefix)]

    def delete_object(self, key):
        self.deleted_objects.append(key)


def world(**extra):
    base = {
        "OrderTable": [
            {"id": S("o-paid"), "paymentStatus": S("PAYMENT_PAID"), "referenceId": S("WD-PAY-PAID0001"),
             "customerPhone": S("+918777428606"), "paymentAttemptId": S("att-paid-0001")},
            {"id": S("o-test"), "paymentStatus": S("PAYMENT_REQUEST_SENT"), "referenceId": S("WD-PAY-UNPAID01"),
             "customerPhone": S("+918100640044")},
        ],
        "InvoicesTable": [
            {"id": S("inv-paid-00001"), "status": S("paid"), "referenceId": S("WD-PAY-PAID0001"),
             "invoiceNumber": S("WD/2627/A/00001")},
            {"id": S("inv-pending-01"), "status": S("pending_payment"), "referenceId": S("WD-PAY-UNPAID01")},
        ],
        "PaymentsTable": [
            {"id": S("SETTLEMENT#setl_1"), "amountPaise": {"N": "100"}},
            {"id": S("pay_failed_x"), "status": S("failed"), "referenceId": S("WD-PAY-UNPAID01")},
        ],
        "CommerceKeys": [
            {"orderId": S("PAYREF#WD-PAY-PAID0001"), "referenceId": S("WD-PAY-PAID0001")},
            {"orderId": S("PAYREF#WD-PAY-UNPAID01"), "referenceId": S("WD-PAY-UNPAID01")},
            {"orderId": S("INVOICENO#WD/2627/A/00002"), "kind": S("INVOICE_NUMBER_RESERVATION")},
            {"orderId": S("CAPTUREQUARANTINE#pay_orphan"), "providerPaymentId": S("pay_orphan_123")},
        ],
        "ContactsTable": [
            {"id": S("c-suvendu-0001"), "phone": S("+918777428606"), "name": S("Suvendu"),
             "checkoutCustomerId": S("sub-suvendu-01")},
            {"id": S("wa918100640044"), "phone": S("+918100640044"), "name": S("Test")},
        ],
        "MessagesTable": [
            {"id": S("m1"), "contactId": S("c-suvendu-0001"),
             "s3Key": S("secure/d/public/whatsapp/incoming/keep-me.jpeg")},
            {"id": S("m2"), "contactId": S("wa918100640044")},
        ],
        "IdentityClaimsTable": [
            {"claimKey": S("PHONE#+918777428606"), "contactId": S("c-suvendu-0001")},
            {"claimKey": S("PHONE#+918100640044"), "contactId": S("wa918100640044")},
        ],
        "RazorpayWebhookLogTable": [
            {"id": S("w1"), "eventType": S("settlement.processed")},
            {"id": S("w2"), "eventType": S("payment.failed"), "referenceId": S("WD-PAY-UNPAID01")},
        ],
    }
    base.update(extra)
    tables = {t: base.get(t, []) for t in fs.TARGET_TABLES}
    objects = [
        "secure/d/public/whatsapp/incoming/keep-me.jpeg",
        "secure/d/public/whatsapp/incoming/junk.jpeg",
        "secure/d/public/Invoice/customer_invoice/wecare-digital-WD-PAY-PAID0001-x.png",
        "secure/d/public/Invoice/customer_invoice/wecare-digital-WD-PAY-UNPAID01-x.png",
        "secure/d/public/valut/",
    ]
    return FakeStore(tables, objects)


def deleted_ids(store):
    out = set()
    for table, key in store.deleted_items:
        out.add((table, next(iter(key.values()))["S"]))
    return out


def test_paid_customer_and_records_kept_everything_else_deleted():
    store = world()
    plan = fs.build_plan(store)
    result = fs.apply_plan(store, plan)
    assert result.complete
    gone = deleted_ids(store)
    assert gone == {
        ("OrderTable", "o-test"), ("InvoicesTable", "inv-pending-01"),
        ("PaymentsTable", "pay_failed_x"), ("CommerceKeys", "PAYREF#WD-PAY-UNPAID01"),
        ("ContactsTable", "wa918100640044"), ("MessagesTable", "m2"),
        ("IdentityClaimsTable", "PHONE#+918100640044"), ("RazorpayWebhookLogTable", "w2"),
    }
    assert sorted(store.deleted_objects) == [
        "secure/d/public/Invoice/customer_invoice/wecare-digital-WD-PAY-UNPAID01-x.png",
        "secure/d/public/whatsapp/incoming/junk.jpeg",
    ]
    summary = plan.summary()
    assert summary["protectedCustomerCount"] == 1
    assert summary["protectedCustomers"][0]["phone"] == "•••• 8606"
    assert summary["paidReferences"] == ["WD-PAY-PAID0001"]


def test_settlements_reservations_and_quarantined_captures_are_never_deleted():
    store = world()
    fs.apply_plan(store, fs.build_plan(store))
    gone = deleted_ids(store)
    assert ("PaymentsTable", "SETTLEMENT#setl_1") not in gone
    assert ("CommerceKeys", "INVOICENO#WD/2627/A/00002") not in gone
    assert ("CommerceKeys", "CAPTUREQUARANTINE#pay_orphan") not in gone
    assert ("RazorpayWebhookLogTable", "w1") not in gone


def test_keep_phone_protects_an_unpaid_customer():
    store = world()
    fs.apply_plan(store, fs.build_plan(store, extra_keep_phones=["+91 81006 40044"]))
    gone = deleted_ids(store)
    assert ("ContactsTable", "wa918100640044") not in gone
    assert ("MessagesTable", "m2") not in gone


def test_unreadable_table_refuses_the_whole_plan():
    store = world()
    store.fail_table = "OrderTable"
    with pytest.raises(fs.PlanIncomplete):
        fs.build_plan(store)
    assert store.deleted_items == []


def test_unlistable_prefix_refuses_the_whole_plan():
    store = world()
    store.fail_prefix = True
    with pytest.raises(fs.PlanIncomplete):
        fs.build_plan(store)


def test_missing_table_is_skipped_not_fatal():
    store = world()
    del store.tables[P + "CartTable"]
    plan = fs.build_plan(store)
    assert "CartTable" in plan.summary()["absentTables"]


def test_apply_stops_early_when_time_runs_out_and_is_resumable():
    store = world()
    plan = fs.build_plan(store)
    result = fs.apply_plan(store, plan, time_left=lambda: 0)
    assert not result.complete and store.deleted_items == []
    result = fs.apply_plan(store, fs.build_plan(store))
    assert result.complete and store.deleted_items


def test_no_paid_customers_means_everything_in_scope_is_deleted_but_config_untouched():
    store = world(OrderTable=[], InvoicesTable=[], CommerceKeys=[])
    plan = fs.build_plan(store)
    assert plan.summary()["protectedCustomerCount"] == 0
    assert "ProductsTable" not in fs.TARGET_TABLES
    assert "InvoiceSequenceTable" not in fs.TARGET_TABLES
    assert "SystemConfigTable" not in fs.TARGET_TABLES
