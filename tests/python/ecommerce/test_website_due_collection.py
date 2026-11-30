"""Offline transaction-plan regression tests; no provider or AWS requests."""
from copy import deepcopy
from decimal import Decimal
import re
from types import SimpleNamespace

from boto3.dynamodb.types import TypeDeserializer
from botocore.exceptions import ClientError
import pytest

from lambda_utils.ecommerce import customer_checkout_slot as slot
from lambda_utils.ecommerce import customer_dues, order_keys, website_due_collection as due

TABLES = due.Tables("invoices", "keys", "attempts", "contacts")
CONTACT = {"id": "contact-a", "contactId": "contact-a", "checkoutCustomerId": "customer-a",
           "customerUuid": "fbb54cf6-9a7b-4a40-bb90-dc0b9ebd3b13", "phone": "+919876543210"}
OWNER = customer_dues.owner_from_contact(CONTACT, SimpleNamespace(
    customer_id="customer-a", phone="+919876543210"))
INVOICE = {"invoiceId": "inv-a", "invoiceNumber": "INV-001",
           "contactId": "contact-a", "customerUuid": CONTACT["customerUuid"],
           "customerPhone": "919876543210", "entryPoint": "manual", "status": "created",
           "paymentStatus": "pending", "currency": "INR", "referenceId": "WD-PAY-FIXTURE",
           "total": Decimal("123.45"), "subtotal": Decimal("100"), "tax": Decimal("23.45")}
KEY_ID = "rzp_" + "test_" + "fixture"
DES = TypeDeserializer()


def decode(row):
    return {k: DES.deserialize(v) for k, v in row.items()}


class Conflict(Exception):
    pass


class ReadTable:
    def __init__(self, store, name):
        self.store, self.name = store, name

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead is True
        row = self.store.rows[self.name].get(next(iter(Key.values())))
        return {"Item": deepcopy(row)} if row is not None else {}


class Store:
    """Tiny evaluator for the deliberately small set of planned Dynamo conditions.

    It evaluates every condition against the old snapshot and commits all or none.
    This tests the intended CAS semantics, not the real Dynamo runtime.
    """
    def __init__(self):
        self.rows = {"invoices": {"inv-a": deepcopy(INVOICE)}, "contacts": {
            "contact-a": deepcopy(CONTACT)}, "keys": {}, "attempts": {}}

    def table(self, name):
        return ReadTable(self, name)

    def transact(self, operations):
        writes = []
        seen = set()
        for op in operations:
            kind, entry = next(iter(op.items()))
            table = entry["TableName"]
            pk = {"invoices": "invoiceId", "contacts": "id", "keys": "orderId",
                  "attempts": "paymentAttemptId"}[table]
            key = decode(entry["Item"] if kind == "Put" else entry["Key"])[pk]
            assert (table, key) not in seen
            seen.add((table, key))
            old = self.rows[table].get(key, {})
            names = entry.get("ExpressionAttributeNames", {})
            values = decode(entry.get("ExpressionAttributeValues", {}))
            for part in entry["ConditionExpression"].split(" AND "):
                absent = re.fullmatch(r"attribute_not_exists\(([^)]+)\)", part)
                if absent:
                    if names.get(absent[1], absent[1]) in old:
                        raise Conflict(part)
                else:
                    a, b = part.split(" = ")
                    attr = names.get(a, a)
                    if attr not in old or old[attr] != values[b]:
                        raise Conflict(part)
            if kind == "Put":
                writes.append((table, key, decode(entry["Item"])))
            elif kind == "Update":
                new = deepcopy(old)
                for setter in entry["UpdateExpression"].removeprefix("SET ").split(", "):
                    a, b = setter.split(" = ")
                    new[names[a]] = values[b]
                writes.append((table, key, new))
            else:
                assert kind == "ConditionCheck"
        for table, key, row in writes:
            self.rows[table][key] = row

    def reserve(self, aid="attempt-a", **changes):
        args = dict(tables=TABLES, invoices=self.table("invoices"), contacts=self.table("contacts"),
                    keys=self.table("keys"), attempts=self.table("attempts"), owner=OWNER,
                    invoice_id="inv-a", reviewed_paise=12345, reviewed_sequence=0, now=1000,
                    configuration_name="fixture-config", account_key_id=KEY_ID, account_mode="test",
                    attempt_id=aid)
        return due.reservation_plan(**{**args, **changes})

    def bound_rows(self):
        a = self.rows["attempts"]["attempt-a"]
        k = self.rows["keys"]
        return dict(tables=TABLES, invoice=deepcopy(self.rows["invoices"]["inv-a"]),
                    attempt=deepcopy(a), claim=deepcopy(k["INVOICECOLLECT#inv-a"]),
                    customer_slot=deepcopy(k[slot.PREFIX + OWNER.customer_id]),
                    payref=deepcopy(k["PAYREF#" + INVOICE["referenceId"]]))

    def settle_args(self):
        args = self.bound_rows()
        args.update(binding=deepcopy(self.rows["keys"]["GATEWAYORDER#order_fixture"]),
                    order=provider_order(paid=True), payment=provider_payment(),
                    verified_account_key_id=KEY_ID, verified_account_mode="test", now=1003)
        return args


def provider_order(paid=False):
    return {"id": "order_fixture", "receipt": INVOICE["referenceId"], "currency": "INR",
            "status": "paid" if paid else "created", "amount": 12345,
            "amount_paid": 12345 if paid else 0, "amount_due": 0 if paid else 12345}


def provider_payment():
    return {"id": "pay_fixture", "order_id": "order_fixture", "status": "captured",
            "captured": True, "amount": 12345, "amount_refunded": 0, "currency": "INR"}


def bind(store):
    store.transact(store.reserve())
    store.transact(due.provider_post_plan(**store.bound_rows()))
    store.transact(due.gateway_binding_plan(**store.bound_rows(), provider_order=provider_order(),
                   verified_account_key_id=KEY_ID, verified_account_mode="test", now=1002))
    return store


def test_two_tabs_one_customer_and_one_invoice_only():
    s = Store()
    a, b = s.reserve("attempt-a"), s.reserve("attempt-b")
    assert due.ENABLED is False
    s.transact(a)
    old = deepcopy(s.rows)
    with pytest.raises(Conflict):
        s.transact(b)
    assert s.rows == old
    assert list(s.rows["invoices"]) == ["inv-a"]
    assert list(s.rows["attempts"]) == ["attempt-a"]
    assert s.rows["invoices"]["inv-a"][due.FENCE] == "attempt-a"
    assert s.rows["keys"]["INVOICECOLLECT#inv-a"][due.FENCE] == "attempt-a"


@pytest.mark.parametrize("key", ["INVOICECOLLECT#inv-a", "PAYREF#WD-PAY-FIXTURE",
                                 "REFERENCE#WD-PAY-FIXTURE",
                                 "REQUESTKEY#customer-a#INVPAY#inv-a#0"])
def test_native_or_historical_claim_blocks_before_or_after_plan(key):
    s = Store()
    plan = s.reserve()
    s.rows["keys"][key] = {"orderId": key, "kind": "existing"}
    before = deepcopy(s.rows)
    with pytest.raises(due.CollectionRefused):
        s.reserve()
    with pytest.raises(Conflict):
        s.transact(plan)
    assert s.rows == before


@pytest.mark.parametrize("field,value", [("total", Decimal("123.46")), ("status", "cancelled"),
     ("paymentStatus", "authorized"), ("collectionSeq", 1), ("contactId", "contact-b"),
     ("customerPhone", "+449876543210"), ("referenceId", "invalid ref"), ("fixedPresetId", "other"),
     ("providerOrderId", "order_existing"), (due.FENCE, ""), ("entryPoint", "pay_flow")])
def test_changed_invoice_refuses_and_stale_transaction_loses(field, value):
    s = Store()
    plan = s.reserve()
    s.rows["invoices"]["inv-a"][field] = value
    before = deepcopy(s.rows)
    with pytest.raises(due.CollectionRefused):
        s.reserve()
    with pytest.raises(Conflict):
        s.transact(plan)
    assert s.rows == before


def test_contact_change_after_plan_fails_atomic_guard():
    s = Store()
    plan = s.reserve()
    s.rows["contacts"]["contact-a"]["deletedAt"] = 1001
    with pytest.raises(Conflict):
        s.transact(plan)
    assert not s.rows["attempts"] and not s.rows["keys"]


@pytest.mark.parametrize("changes", [{"reviewed_paise": 12344}, {"reviewed_paise": True},
                                    {"reviewed_sequence": 1}, {"account_mode": "live"}])
def test_stale_review_or_wrong_merchant_mode_refused(changes):
    with pytest.raises(due.CollectionRefused):
        Store().reserve(**changes)


def test_historical_customer_slot_refused():
    s = Store()
    key = slot.PREFIX + OWNER.customer_id
    s.rows["keys"][key] = {"orderId": key, "kind": slot.KIND, "customerId": OWNER.customer_id,
                          "paymentAttemptId": "historical", "requestKey": "old",
                          "phase": slot.POST_STARTED, "historicalProviderOrderIds": ["order_old"]}
    with pytest.raises(due.CollectionRefused):
        s.reserve()


def test_one_provider_post_and_lost_response_never_authorizes_second():
    s = Store()
    s.transact(s.reserve())
    plan = due.provider_post_plan(**s.bound_rows())
    s.transact(plan)
    with pytest.raises(Conflict):
        s.transact(plan)
    with pytest.raises(due.CollectionRefused):
        due.provider_post_plan(**s.bound_rows())
    for field, value in (("receipt", "wrong"), ("amount", 12346), ("amount_due", 1)):
        with pytest.raises(due.CollectionRefused):
            due.gateway_binding_plan(**s.bound_rows(), provider_order={**provider_order(), field: value},
                verified_account_key_id=KEY_ID, verified_account_mode="test", now=1002)
    with pytest.raises(due.CollectionRefused):
        due.gateway_binding_plan(**s.bound_rows(), provider_order=provider_order(),
            verified_account_key_id=KEY_ID, verified_account_mode="live", now=1002)
    binding = due.gateway_binding_plan(**s.bound_rows(), provider_order=provider_order(),
        verified_account_key_id=KEY_ID, verified_account_mode="test", now=1002)
    s.transact(binding)
    with pytest.raises(Conflict):
        s.transact(binding)


@pytest.mark.parametrize("field,value", [("amount", 12344), ("status", "authorized"),
     ("captured", False), ("amount_refunded", 1), ("order_id", "order_other"),
     ("currency", "USD")])
def test_unverified_or_wrong_capture_refused(field, value):
    s = bind(Store())
    args = s.settle_args()
    args["payment"][field] = value
    with pytest.raises(due.CollectionRefused):
        due.settlement_plan(**args)
    assert s.rows["invoices"]["inv-a"]["status"] == "created"


def test_original_invoice_settlement_exactly_once_no_new_invoice():
    s = bind(Store())
    args = s.settle_args()
    plan = due.settlement_plan(**args)
    s.transact(plan)
    inv = s.rows["invoices"]["inv-a"]
    assert list(s.rows["invoices"]) == ["inv-a"]
    for field in ("invoiceNumber", "referenceId", "total", "subtotal", "tax", "contactId"):
        assert inv[field] == INVOICE[field]
    assert inv["status"] == "paid" and inv["paymentStatus"] == "captured"
    assert inv["paymentId"] == "pay_fixture"
    assert s.rows["attempts"]["attempt-a"]["finalizationStage"] == due.FINALIZED
    assert s.rows["keys"]["PROVIDERPAYMENT#pay_fixture"]["invoiceIdRef"] == "inv-a"
    before = deepcopy(s.rows)
    with pytest.raises(Conflict):
        s.transact(plan)
    assert s.rows == before


def test_provider_payment_already_claimed_or_invoice_modified_rolls_back_everything():
    for mutation in ("payment", "invoice"):
        s = bind(Store())
        plan = due.settlement_plan(**s.settle_args())
        if mutation == "payment":
            s.rows["keys"]["PROVIDERPAYMENT#pay_fixture"] = {"orderId": "PROVIDERPAYMENT#pay_fixture"}
        else:
            s.rows["invoices"]["inv-a"]["tax"] = Decimal("22")
        before = deepcopy(s.rows)
        with pytest.raises(Conflict):
            s.transact(plan)
        assert s.rows == before


def test_native_release_is_fenced_even_for_malformed_website_marker():
    class Protected:
        def delete_item(self, **kwargs):
            assert "attribute_not_exists(websiteDueCollectionAttemptId)" in kwargs["ConditionExpression"]
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "DeleteItem")
    assert order_keys.release_invoice_collection(Protected(), invoice_id="inv-a") is False


def test_read_only_review_redacts_prior_collection_identity():
    s = Store()
    result = customer_dues.review_due(s.table("invoices"), OWNER, "inv-a", keys_table=s.table("keys"))
    assert result["collectionState"] == "DISABLED" and result["paymentAvailable"] is False
    s.rows["keys"]["INVOICECOLLECT#inv-a"] = {"orderId": "INVOICECOLLECT#inv-a",
                                           "providerOrderId": "order_private"}
    result = customer_dues.review_due(s.table("invoices"), OWNER, "inv-a", keys_table=s.table("keys"))
    assert result["collectionState"] == "REVIEW_REQUIRED" and result["paymentAvailable"] is False
    assert "order_private" not in str(result)


def test_generic_reconciler_refuses_original_invoice_before_provider_or_order_allocation():
    from lambda_utils.ecommerce import order_creation

    def forbidden(*args, **kwargs):
        pytest.fail("Generic reconciliation must not verify or allocate a dues order")

    result = order_creation.reconcile_payment(
        table=None, reference_id=INVOICE["referenceId"], verify_payment=forbidden,
        load_attempt=lambda _: {"paymentAttemptId": "attempt-a", "customerId": OWNER.customer_id,
                                "checkoutMode": due.MODE},
        expected_customer_id=OWNER.customer_id)
    assert result.outcome == order_creation.NEEDS_RECONCILIATION
    assert result.has_order is False and result.customer_may_retry is False


def test_dedicated_reservation_exposes_review_only_to_generic_checkout():
    s = Store()
    s.transact(s.reserve())
    row, attempt = slot.active(s.table("keys"), s.table("attempts"),
                               customer_id=OWNER.customer_id, now=999999)
    assert row[slot.DUE_HOLD] == "attempt-a" and attempt == {}
    with pytest.raises(due.CollectionRefused):
        s.reserve("attempt-b", now=999999)
