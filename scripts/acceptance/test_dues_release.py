"""Standalone original-invoice release regression; recovered pre-cleanup tests.
No CI hook, real customer data, provider request or AWS mutation.
Run with pytest and the exact packaged Lambda on PYTHONPATH.
"""
from copy import deepcopy
from decimal import Decimal
import re
from types import SimpleNamespace

from boto3.dynamodb.types import TypeDeserializer
from botocore.exceptions import ClientError
import pytest

from lambda_utils.ecommerce import customer_checkout_slot as slot
from lambda_utils.ecommerce import customer_dues, order_keys, website_due_collection as due
from lambda_utils.ecommerce import website_due_financial as financial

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
        key = (Key["invoiceId"], Key["assetType"]) if self.name == "assets" else next(iter(Key.values()))
        row = self.store.rows[self.name].get(key)
        return {"Item": deepcopy(row)} if row is not None else {}


class Store:
    """Tiny evaluator for the deliberately small set of planned Dynamo conditions.

    It evaluates every condition against the old snapshot and commits all or none.
    This tests the intended CAS semantics, not the real Dynamo runtime.
    """
    def __init__(self):
        self.rows = {"invoices": {"inv-a": deepcopy(INVOICE)}, "contacts": {
            "contact-a": deepcopy(CONTACT)}, "keys": {}, "attempts": {}, "payments": {}, "assets": {}}

    def table(self, name):
        return ReadTable(self, name)

    def transact(self, operations):
        writes = []
        seen = set()
        for op in operations:
            kind, entry = next(iter(op.items()))
            table = entry["TableName"]
            pk = {"invoices": "invoiceId", "contacts": "id", "keys": "orderId",
                  "attempts": "paymentAttemptId", "payments": "id", "assets": "invoiceId"}[table]
            item = decode(entry["Item"] if kind == "Put" else entry["Key"])
            key = (item["invoiceId"], item["assetType"]) if table == "assets" else item[pk]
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
            elif kind == "Delete":
                writes.append((table, key, None))
            else:
                assert kind == "ConditionCheck"
        for table, key, row in writes:
            if row is None:
                self.rows[table].pop(key, None)
            else:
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


# Dedicated execution acceptance uses exactly the same atomic plan evaluator
# above, with isolated table names and injected provider responses.
class FixtureProvider:
    mode = "test"
    key_id = KEY_ID

    def __init__(self):
        self.orders = []
        self.payments = []
        self.posts = 0
        self.lose_post = False
        self.lose_without_order = False
        self.signature_ok = True
        self.reads = 0

    def find_orders(self, receipt):
        self.reads += 1
        return deepcopy([o for o in self.orders if o["receipt"] == receipt])

    def create_order(self, *, amount_paise, receipt, notes):
        self.posts += 1
        if not self.lose_without_order:
            self.orders.append({"id": "order_fixture", "receipt": receipt, "notes": deepcopy(notes),
                "amount": amount_paise, "currency": "INR", "status": "created", "amount_paid": 0,
                "amount_due": amount_paise, "attempts": 0, "partial_payment": False})
        if self.lose_post or self.lose_without_order:
            raise TimeoutError("synthetic lost POST response")
        return deepcopy(self.orders[-1])

    def read_order(self, oid):
        self.reads += 1
        return deepcopy(next(o for o in self.orders if o["id"] == oid))

    def read_payments(self, oid):
        self.reads += 1
        return deepcopy([p for p in self.payments if p["order_id"] == oid])

    def read_payment(self, pid):
        self.reads += 1
        return deepcopy(next(p for p in self.payments if p["id"] == pid))

    def verify_signature(self, oid, pid, signature):
        return self.signature_ok and signature == "valid-fixture-signature"

    def capture(self):
        self.payments = [provider_payment()]
        self.orders[0].update(status="paid", amount_paid=12345, amount_due=0, attempts=1)


class ExecutionFixture:
    def __init__(self):
        from lambda_utils.ecommerce import website_due_execution as execution
        self.store = Store()
        self.provider = FixtureProvider()
        self.names = due.Tables("wecare-dues-test-invoices", "wecare-dues-test-keys",
                                "wecare-dues-test-attempts", "wecare-dues-test-contacts")
        self.fail_stage = None
        self.fail_after = False
        self.write_count = 0
        self.financial = financial.FinancialTables("wecare-dues-test-payments", "wecare-dues-test-assets")
        self.runner = execution.TestExecution(tables=self.names, financial_tables=self.financial,
            dynamodb=self, client=self, provider=self.provider, now=lambda: 1000,
            receipt_exists=lambda asset: asset.get("fixtureObjectVerified") is True)

    def Table(self, name):
        return self.store.table(name.removeprefix("wecare-dues-test-"))

    def transact_write_items(self, *, TransactItems):
        operations = deepcopy(TransactItems)
        for operation in operations:
            entry = next(iter(operation.values()))
            entry["TableName"] = entry["TableName"].removeprefix("wecare-dues-test-")
        self.write_count += 1
        # reservation=1, post-fence=2, binding=3, evidence=4, settlement=5.
        fail = self.fail_stage == self.write_count
        if fail and not self.fail_after:
            raise TimeoutError("synthetic precommit failure")
        self.store.transact(operations)
        if fail and self.fail_after:
            raise TimeoutError("synthetic lost transaction response")

    def prepare(self, **kwargs):
        return self.runner.prepare(OWNER, "inv-a", **{"reviewed_paise": 12345,
                                   "reviewed_sequence": 0, **kwargs})

    def resume(self):
        return self.runner.resume(OWNER, "inv-a", reviewed_paise=12345)

    def callback(self, **kwargs):
        return self.runner.verify_callback(OWNER, "inv-a", **{
            "presented_order_id": "order_fixture", "payment_id": "pay_fixture",
            "signature": "valid-fixture-signature", **kwargs})


def test_execution_requires_test_mode_and_dedicated_store_names():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    with pytest.raises(ex.ExecutionRefused):
        ex.TestExecution(tables=TABLES, financial_tables=f.financial, dynamodb=f,
            client=f, provider=f.provider, now=lambda: 1000, receipt_exists=lambda _: False)
    f.provider.mode = "live"
    with pytest.raises(ex.ExecutionRefused):
        ex.TestExecution(tables=f.names, financial_tables=f.financial, dynamodb=f,
            client=f, provider=f.provider, now=lambda: 1000, receipt_exists=lambda _: False)


def test_execution_end_to_end_and_callback_replay_settle_original_invoice():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    ready = f.prepare()
    assert ready["status"] == ex.READY and ready["options"]["amountPaise"] == 12345
    assert f.resume() == ready and f.provider.posts == 1
    assert f.runner.status(OWNER, "inv-a")["status"] == ex.CONFIRMING
    f.provider.capture()
    assert f.callback(signature="bad")["status"] == ex.REVIEW
    assert f.store.rows["invoices"]["inv-a"]["status"] == "created"
    paid = f.callback()
    assert paid == {"status": ex.PAID, "paymentAvailable": False,
                    "invoiceId": "inv-a", "invoiceNumber": "INV-001",
                    "amountPaise": 12345, "currency": "INR",
                    "receiptAvailable": False, "slotReleased": False}
    count = f.write_count
    assert f.callback() == paid
    assert f.runner.status(OWNER, "inv-a") == paid
    assert f.resume() == paid and f.provider.posts == 1 and f.write_count == count
    assert list(f.store.rows["invoices"]) == ["inv-a"]
    assert f.store.rows["invoices"]["inv-a"]["tax"] == INVOICE["tax"]
    assert f.store.rows["keys"][ex.CAPTURE_PREFIX + "pay_fixture"]["kind"] == ex.CAPTURE_KIND
    assert f.store.rows["keys"][slot.PREFIX + OWNER.customer_id][slot.DUE_HOLD]
    assert f.callback(payment_id="pay_other")["status"] == ex.REVIEW


@pytest.mark.parametrize("lost_create", ["landed", "absent"])
def test_execution_lost_post_never_reposts(lost_create):
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    f.provider.lose_post = lost_create == "landed"
    f.provider.lose_without_order = lost_create == "absent"
    assert f.prepare()["status"] == ex.CONFIRMING
    assert f.provider.posts == 1
    expected = ex.READY if lost_create == "landed" else ex.CONFIRMING
    assert f.resume()["status"] == expected
    assert f.prepare()["status"] == expected
    assert f.provider.posts == 1


@pytest.mark.parametrize("stage,after,posts", [(1, True, 1), (2, True, 0), (3, True, 1)])
def test_execution_lost_transaction_response_does_not_invent_post_right(stage, after, posts):
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    f.fail_stage, f.fail_after = stage, after
    assert f.prepare()["status"] != ex.READY
    f.fail_stage = None
    expected = ex.CONFIRMING if stage == 2 else ex.READY
    assert f.resume()["status"] == expected
    assert f.provider.posts == posts


def test_execution_capture_evidence_survives_settlement_failure():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    assert f.prepare()["status"] == ex.READY
    f.provider.capture()
    f.fail_stage = 5
    assert f.callback()["status"] == ex.CONFIRMING
    assert f.store.rows["invoices"]["inv-a"]["status"] == "created"
    assert ex.CAPTURE_PREFIX + "pay_fixture" in f.store.rows["keys"]
    f.fail_stage = None
    assert f.resume()["status"] == ex.PAID
    assert f.provider.posts == 1


def test_execution_settlement_lost_response_readback_is_paid():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    assert f.prepare()["status"] == ex.READY
    f.provider.capture()
    f.fail_stage, f.fail_after = 5, True
    assert f.callback()["status"] == ex.PAID
    assert f.provider.posts == 1


def test_execution_prior_receipt_refused_before_reservation():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    f.provider.orders = [{"id": "order_old", "receipt": INVOICE["referenceId"]}]
    assert f.prepare()["status"] == ex.REVIEW
    assert not f.store.rows["attempts"] and f.provider.posts == 0 and f.write_count == 0


def test_execution_authorization_incomplete_or_wrong_amount_never_returns_options():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    assert f.prepare()["status"] == ex.READY
    f.provider.payments = [{**provider_payment(), "status": "authorized", "captured": False}]
    f.provider.orders[0].update(status="attempted", attempts=1)
    assert f.resume()["status"] == ex.CONFIRMING
    f.provider.orders[0]["attempts"] = 2
    assert f.resume()["status"] == ex.CONFIRMING
    f.provider.orders[0]["attempts"] = 1
    f.provider.payments[0]["amount"] = 12344
    assert f.resume()["status"] == ex.REVIEW
    assert f.provider.posts == 1


def test_execution_foreign_owner_and_stale_review_refused():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    foreign = customer_dues.Owner("foreign", OWNER.contact_id, OWNER.customer_uuid, OWNER.phone)
    assert f.runner.prepare(foreign, "inv-a", reviewed_paise=12345,
                            reviewed_sequence=0)["status"] == ex.REVIEW
    assert f.prepare(reviewed_paise=12344)["status"] == ex.REVIEW
    assert f.provider.posts == 0 and f.write_count == 0


def test_pinned_test_provider_uses_one_post_exact_receipt_and_hmac():
    import hashlib
    import hmac
    import io
    import json
    from lambda_utils.integrations import razorpay_due_test as rp
    requests = []
    def opener(request, *, timeout):
        requests.append(request)
        if request.get_method() == "POST":
            body = json.loads(request.data)
            assert body["partial_payment"] is False and body["amount"] == 12345
            raise TimeoutError("synthetic provider ambiguity")
        return io.BytesIO(b'{"count":0,"items":[]}')
    with pytest.raises(rp.TestProviderUnavailable):
        rp.TestProvider(key_id="rzp_" + "live_" + "fixture", key_secret="fixture", opener=opener)
    provider = rp.TestProvider(key_id=KEY_ID, key_secret="fixture", opener=opener)
    assert provider.find_orders(INVOICE["referenceId"]) == []
    assert "receipt=WD-PAY-FIXTURE" in requests[0].full_url
    notes = {"purpose": due.MODE, "referenceId": INVOICE["referenceId"],
             "invoiceId": "inv-a", "paymentAttemptId": "attempt-a"}
    with pytest.raises(rp.TestProviderUnavailable):
        provider.create_order(amount_paise=12345, receipt=INVOICE["referenceId"], notes=notes)
    assert sum(r.get_method() == "POST" for r in requests) == 1
    signature = hmac.new(b"fixture", b"order_fixture|pay_fixture", hashlib.sha256).hexdigest()
    assert provider.verify_signature("order_fixture", "pay_fixture", signature)
    assert not provider.verify_signature("order_fixture", "pay_other", signature)
    assert not provider.verify_signature("order_fixture", "pay_fixture", "not-a-signature")
    with pytest.raises(rp.TestProviderUnavailable):
        rp.TestProvider._complete({"count": 1, "items": []})
    with pytest.raises(rp.TestProviderUnavailable):
        rp.TestProvider._complete({"count": 100, "items": [{}] * 100})


def receipt_fixture(f):
    invoice = f.store.rows["invoices"]["inv-a"]
    aid = invoice[due.FENCE]
    return {"invoiceId": "inv-a", "assetType": "image#v2",
            "invoiceNumber": invoice["invoiceNumber"], "referenceId": invoice["referenceId"],
            "generatedAt": 1000, "contentType": "image/png",
            "s3Key": "secure/d/public/Invoice/customer_invoice/fixture.png",
            financial.RECEIPT_ATTEMPT: aid, financial.RECEIPT_PAYMENT: "pay_fixture",
            "fixtureObjectVerified": True}


def test_status_recovers_lost_callback_without_creating_or_opening_modal():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    assert f.prepare()["status"] == ex.READY
    pending = f.runner.recheck(OWNER, "inv-a")
    assert pending["status"] == ex.CONFIRMING and "options" not in pending
    f.provider.capture()
    paid = f.runner.recheck(OWNER, "inv-a")
    assert paid["status"] == ex.PAID and not paid["slotReleased"]
    assert f.provider.posts == 1
    a = f.store.rows["attempts"][f.store.rows["invoices"]["inv-a"][due.FENCE]]
    assert a["postCapturePending"] == "PENDING" and a["postCapturePaymentId"] == "pay_fixture"
    assert financial.ledger_matches(f.store.rows["payments"]["pay_fixture"], a)


def test_no_create_status_recovers_ambiguous_post_and_capture():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    f.provider.lose_post = True
    assert f.prepare()["status"] == ex.CONFIRMING
    f.provider.capture()
    paid = f.runner.recheck(OWNER, "inv-a")
    assert paid["status"] == ex.PAID and f.provider.posts == 1


def test_status_does_not_take_post_right_from_reserved_attempt():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    f.fail_stage, f.fail_after = 1, True
    assert f.prepare()["status"] == ex.REVIEW
    f.fail_stage = None
    status = f.runner.recheck(OWNER, "inv-a")
    assert status["status"] == ex.CONFIRMING and "options" not in status
    assert f.provider.posts == 0
    assert f.resume()["status"] == ex.READY and f.provider.posts == 1


def test_exact_receipt_releases_only_original_due_slot_once():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    assert f.prepare()["status"] == ex.READY
    f.provider.capture()
    assert f.callback()["status"] == ex.PAID
    asset = receipt_fixture(f)
    key = ("inv-a", asset["assetType"])
    f.store.rows["assets"][key] = {**asset, financial.RECEIPT_PAYMENT: "pay_other"}
    assert f.runner.finish_receipt(OWNER, "inv-a", asset_type=asset["assetType"])["status"] == ex.CONFIRMING
    assert slot.PREFIX + OWNER.customer_id in f.store.rows["keys"]
    f.store.rows["assets"][key] = asset
    paid = f.runner.finish_receipt(OWNER, "inv-a", asset_type=asset["assetType"])
    assert paid["status"] == ex.PAID and paid["slotReleased"] and paid["receiptAvailable"]
    assert slot.PREFIX + OWNER.customer_id not in f.store.rows["keys"]
    invoice = f.store.rows["invoices"]["inv-a"]
    aid = invoice[due.FENCE]
    assert invoice[financial.RECEIPT_OWNER] == OWNER.customer_id
    assert invoice[financial.RECEIPT_PAYMENT] == "pay_fixture"
    assert f.store.rows["attempts"][aid]["postCapturePending"] == "COMPLETED"
    before = deepcopy(f.store.rows)
    assert f.runner.finish_receipt(OWNER, "inv-a", asset_type=asset["assetType"]) == paid
    assert f.store.rows == before and f.provider.posts == 1


def test_refunded_ledger_blocks_receipt_and_release():
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    assert f.prepare()["status"] == ex.READY
    f.provider.capture()
    assert f.callback()["status"] == ex.PAID
    asset = receipt_fixture(f)
    f.store.rows["assets"][("inv-a", asset["assetType"])] = asset
    f.store.rows["payments"]["pay_fixture"]["refundAmountPaise"] = 1
    assert f.runner.finish_receipt(OWNER, "inv-a", asset_type=asset["assetType"])["status"] == ex.CONFIRMING
    assert slot.PREFIX + OWNER.customer_id in f.store.rows["keys"]


def test_initiation_rollback_preserves_capture_recovery(monkeypatch):
    from lambda_utils.ecommerce import website_due_execution as ex
    f = ExecutionFixture()
    f.provider.mode = "live"
    f.provider.key_id = "rzp_" + "live_" + "fixture"
    monkeypatch.setattr(due, "ENABLED", True)
    monkeypatch.setattr(due, "INITIATION_ENABLED", False)
    f.runner = ex.LiveExecution(tables=TABLES,
        financial_tables=financial.FinancialTables("payments", "assets"),
        dynamodb=f, client=f, provider=f.provider, now=lambda: 1000,
        receipt_exists=lambda _: False)
    assert f.prepare()["status"] == ex.REVIEW and f.provider.posts == 0
    monkeypatch.setattr(due, "INITIATION_ENABLED", True)
    assert f.prepare()["status"] == ex.READY
    monkeypatch.setattr(due, "INITIATION_ENABLED", False)
    assert f.runner.status(OWNER, "inv-a")["resumeAvailable"] is False
    assert f.resume()["status"] == ex.CONFIRMING
    f.provider.capture()
    assert f.runner.recheck(OWNER, "inv-a")["status"] == ex.PAID
    assert f.provider.posts == 1
