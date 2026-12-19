from concurrent.futures import ThreadPoolExecutor
from threading import Barrier, Lock
from copy import deepcopy
from decimal import Decimal
from botocore.exceptions import ClientError
import pytest
from lambda_utils.ecommerce import customer_checkout_slot as slot


def conflict():
    return ClientError({'Error': {'Code': 'ConditionalCheckFailedException'}}, 'Write')


class Keys:
    """Atomic, strict in-memory double for DynamoDB's conditional operations."""
    def __init__(self):
        self.rows = {}
        self.lock = Lock()
        self.read_error = False

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead is True
        if self.read_error:
            raise RuntimeError('storage unavailable')
        with self.lock:
            return {'Item': deepcopy(self.rows.get(Key['orderId'], {}))}

    def put_item(self, *, Item, ConditionExpression, ExpressionAttributeValues=None, ExpressionAttributeNames=None):
        with self.lock:
            old = self.rows.get(Item['orderId'])
            if ConditionExpression == 'attribute_not_exists(orderId)':
                ok = old is None
            else:
                assert ConditionExpression == ('customerId = :owner AND paymentAttemptId = :prior AND #phase = :phase AND #kind = :kind'
                    ' AND attribute_not_exists(historicalProviderOrderIds) AND attribute_not_exists(historicalReferenceIds) AND attribute_not_exists(websiteDueCollectionAttemptId)')
                assert ExpressionAttributeNames == {'#phase': 'phase', '#kind': 'kind'}
                v = ExpressionAttributeValues
                ok = bool(old and 'historicalProviderOrderIds' not in old and 'historicalReferenceIds' not in old and slot.DUE_HOLD not in old and (old['customerId'], old['paymentAttemptId'], old['phase'], old['kind']) == (v[':owner'], v[':prior'], v[':phase'], v[':kind']))
            if not ok:
                raise conflict()
            self.rows[Item['orderId']] = deepcopy(Item)

    def update_item(self, *, Key, UpdateExpression, ConditionExpression, ExpressionAttributeNames, ExpressionAttributeValues):
        assert ExpressionAttributeNames == {'#phase': 'phase', '#kind': 'kind'}
        assert ConditionExpression == ('customerId = :owner AND paymentAttemptId = :attempt AND requestKey = :key AND #phase = :before AND #kind = :kind'
            ' AND attribute_not_exists(historicalProviderOrderIds) AND attribute_not_exists(historicalReferenceIds) AND attribute_not_exists(websiteDueCollectionAttemptId)')
        assert UpdateExpression == 'SET #phase = :after'
        v = ExpressionAttributeValues
        with self.lock:
            row = self.rows.get(Key['orderId'])
            if (not row or 'historicalProviderOrderIds' in row or 'historicalReferenceIds' in row or slot.DUE_HOLD in row or (row['customerId'], row['paymentAttemptId'], row['requestKey'], row['phase'], row['kind']) != (v[':owner'], v[':attempt'], v[':key'], v[':before'], v[':kind'])):
                raise conflict()
            row['phase'] = v[':after']


class Attempts:
    def __init__(self):
        self.rows = {}
        self.read_error = False

    def get_item(self, *, Key, ConsistentRead):
        assert ConsistentRead is True
        if self.read_error:
            raise RuntimeError('attempt unavailable')
        return {'Item': deepcopy(self.rows.get(Key['paymentAttemptId'], {}))}


def claim(keys, attempts, key='cart', aid='attempt-a', now=1000, owner='a', fresh=True):
    return slot.acquire(keys, attempts, customer_id=owner, request_key=key,
                        attempt_id=aid, now=now, fresh=fresh)


def start(keys, key='cart', aid='attempt-a', owner='a'):
    return slot.begin_provider(keys, customer_id=owner, request_key=key, attempt_id=aid)


def close(keys, key='cart', aid='attempt-a', owner='a', before='RESERVED'):
    return slot.close_without_provider(keys, customer_id=owner, request_key=key,
                                       attempt_id=aid, before=before)


def paid(**changes):
    return dict({'paymentAttemptId': 'attempt-a', 'customerId': 'a',
                 'checkoutMode': 'WEBSITE_RAZORPAY_STANDARD', 'status': 'PAYMENT_PAID',
                 'finalizationStage': 'ORDER_FINALIZED', 'amountPaise': Decimal(30000),
                 'razorpayChargedPaise': Decimal(30000), 'verifiedCapturedPaise': Decimal(30000),
                 'verifiedProviderPaymentId': 'pay_test', 'providerOrderId': 'order_test',
                 'currency': 'INR'}, **changes)


def test_different_devices_and_purposes_one_create_right():
    keys, attempts = Keys(), Attempts()
    barrier = Barrier(2)
    def submit(key, aid):
        barrier.wait()
        decision = claim(keys, attempts, key, aid)
        return decision.allowed and start(keys, key, aid)
    with ThreadPoolExecutor(2) as pool:
        one = pool.submit(submit, 'cart', 'attempt-a')
        two = pool.submit(submit, 'amendment', 'attempt-b')
        assert sorted([one.result(), two.result()]) == [False, True]
    assert len(keys.rows) == 1


def test_same_attempt_never_posts_twice_even_after_timeout():
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    assert claim(keys, attempts, now=100000, fresh=False).allowed
    assert not start(keys)
    assert not claim(keys, attempts, 'vault', 'attempt-b', now=100000).allowed
    assert not close(keys)


@pytest.mark.parametrize('status', ['PAYMENT_FAILED', 'PAYMENT_CANCELLED', 'PAYMENT_EXPIRED', 'PAYMENT_PENDING'])
def test_local_terminal_status_never_releases_provider_order(status):
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    attempts.rows['attempt-a'] = paid(status=status, paymentRequestExpiresAt=1)
    assert not claim(keys, attempts, 'new', 'attempt-b', now=999999).allowed


@pytest.mark.parametrize('changes', [{'finalizationStage': 'NEEDS_RECONCILIATION'}, {'verifiedCapturedPaise': 29999}, {'verifiedProviderPaymentId': ''}, {'currency': 'USD'}])
def test_partial_or_corrupt_paid_evidence_never_unlocks(changes):
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    attempts.rows['attempt-a'] = paid(**changes)
    assert not claim(keys, attempts, 'new', 'attempt-b').allowed


def test_verified_paid_finalization_allows_next_attempt_not_stale_key():
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    attempts.rows['attempt-a'] = paid()
    assert not claim(keys, attempts, fresh=False).allowed
    assert claim(keys, attempts, 'new', 'attempt-b').allowed
    assert not start(keys)
    assert start(keys, 'new', 'attempt-b')


def test_proven_pre_provider_refusal_can_release_only_exact_holder():
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    assert not close(keys, aid='wrong', before='POST_STARTED')
    assert close(keys, before='POST_STARTED')
    assert not start(keys)
    assert claim(keys, attempts, 'new', 'attempt-b').allowed
    assert not close(keys, before='POST_STARTED')
    assert start(keys, 'new', 'attempt-b')


def test_expired_pre_post_reservation_cannot_later_start():
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed
    assert not claim(keys, attempts, 'new', 'attempt-b', now=1100).allowed
    assert claim(keys, attempts, 'new', 'attempt-b', now=1300).allowed
    assert not start(keys)
    assert start(keys, 'new', 'attempt-b')


def test_legacy_request_without_slot_does_not_create_order():
    keys, attempts = Keys(), Attempts()
    assert not claim(keys, attempts, fresh=False).allowed
    assert not keys.rows


def test_owner_isolation_and_no_foreign_recovery():
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    assert claim(keys, attempts, 'cart', 'attempt-z', owner='b').allowed
    assert not start(keys, aid='attempt-a', owner='b')
    attempts.rows['attempt-a'] = paid(customerId='foreign')
    with pytest.raises(slot.SlotUnavailable):
        slot.active(keys, attempts, customer_id='a', now=1000)


def test_read_outages_are_not_empty_slots():
    keys, attempts = Keys(), Attempts()
    keys.read_error = True
    with pytest.raises(slot.SlotUnavailable):
        claim(keys, attempts)
    keys.read_error = False
    assert claim(keys, attempts).allowed and start(keys)
    attempts.read_error = True
    with pytest.raises(slot.SlotUnavailable):
        claim(keys, attempts, 'new', 'attempt-b')



def test_shared_engine_blocks_other_cart_and_stale_provider_create(monkeypatch):
    """Use real prepare_checkout orchestration; substitute only the external boundaries."""
    from types import SimpleNamespace
    from lambda_utils.ecommerce import website_checkout as engine, order_keys
    from lambda_utils.integrations.razorpay_orders import RazorpayUnavailable

    keys, attempts = Keys(), Attempts()
    reservations = {}
    provider_posts = []
    monkeypatch.setattr(engine, "basket_hash", lambda _: "basket")
    monkeypatch.setattr(engine, "narrow_basket_hash", lambda _: "narrow")
    monkeypatch.setattr(engine, "_live_cart_payment", lambda **_: engine._CartGuard())
    monkeypatch.setattr(order_keys, "claim_cart_narrow_basket", lambda *_, **__: True)

    def reserve(_keys, *, customer_id, request_key, intent_fingerprint, payment_attempt_id, extra):
        if request_key in reservations:
            return dict(reservations[request_key]), False
        row = dict(customerId=customer_id, requestKey=request_key,
                   intentFingerprint=intent_fingerprint, paymentAttemptId=payment_attempt_id, **extra)
        reservations[request_key] = row
        return dict(row), True

    def right(_keys, *, customer_id, request_key, now, reference_id):
        reservations[request_key]["referenceId"] = reference_id
        return reference_id, True

    def provider_post(**kwargs):
        provider_posts.append(kwargs)
        raise RazorpayUnavailable("synthetic lost provider response")

    monkeypatch.setattr(order_keys, "reserve_checkout_request_key", reserve)
    monkeypatch.setattr(engine, "_reference_and_create_right", right)

    def prepare(key, cart_id, now):
        quote = SimpleNamespace(currency="INR", is_payable=True, total_payable_paise=30000,
                                as_payable_money=lambda: SimpleNamespace(paise=30000))
        snapshot = SimpleNamespace(customer_id="a", cart_id=cart_id, cart_revision=1,
                                   snapshot_hash="snapshot-" + cart_id, quote=quote,
                                   frozen_data={}, matches=lambda _: True, is_expired=lambda _: False)
        return engine.prepare_checkout(customer_id="a", snapshot=snapshot,
            presented_snapshot_hash=snapshot.snapshot_hash, request_key=key, now=now,
            keys_table=keys, attempts_table=attempts, create_order=provider_post,
            find_order_by_receipt=lambda _: None, account_mode_of=lambda _: "test",
            initiation_enabled=True, reference_id="WD-PAY-SYNTHETIC")

    first = prepare("key-a", "cart-a", 1000)
    assert first.status == engine.CHECKOUT_AMBIGUOUS
    assert len(provider_posts) == 1
    other = prepare("key-b", "cart-b", 100000)
    assert other.reason == engine.CUSTOMER_PAYMENT_IN_FLIGHT and other.options is None
    same = prepare("key-a", "cart-a", 100000)
    assert same.status == engine.CHECKOUT_AMBIGUOUS and same.options is None
    assert len(provider_posts) == 1


@pytest.mark.parametrize("status, payment_status, expected", [
    ("created", None, "retry"), ("attempted", "failed", "retry"),
    ("attempted", "authorized", "pending"), ("paid", "captured", "captured"),
    ("paid", "failed", "pending"),
])
def test_recovery_only_retries_original_fully_unpaid_provider_order(monkeypatch, status, payment_status, expected):
    from lambda_utils.integrations import razorpay_verify as provider
    items = [] if payment_status is None else [{"id": "pay_test", "order_id": "order_test",
        "amount": 30000, "currency": "INR", "status": payment_status}]
    order = {"id": "order_test", "amount": 30000, "currency": "INR", "attempts": len(items),
             "status": status, "amount_paid": 30000 if status == "paid" else 0,
             "amount_due": 0 if status == "paid" else 30000}
    def get(path, **_kwargs):
        if path == "/orders/order_test":
            return order
        if path == "/payments/pay_test":
            return {**items[0], "captured": payment_status == "captured", "amount_refunded": 0}
        assert path == "/orders/order_test/payments"
        return {"items": items, "count": len(items)}
    monkeypatch.setattr(provider, "_get", get)
    assert provider.website_order_recovery("order_test", 30000)["state"] == expected


def test_incomplete_provider_payment_list_does_not_enable_retry(monkeypatch):
    from lambda_utils.integrations import razorpay_verify as provider
    order = {"id": "order_test", "amount": 30000, "currency": "INR", "attempts": 2,
             "status": "attempted", "amount_paid": 0, "amount_due": 30000}
    monkeypatch.setattr(provider, "_get", lambda path, **_kwargs: order if path == "/orders/order_test" else
                        {"items": [], "count": 0})
    assert provider.website_order_recovery("order_test", 30000) == {"state": "pending"}



def test_paid_request_keeps_customer_exclusion_until_durable_submission():
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    attempts.rows['attempt-a'] = paid(singleOrderService=True)
    assert not claim(keys, attempts, 'other', 'attempt-b').allowed
    attempts.rows['attempt-a'] = paid(singleOrderService=True, websiteSubmissionId='submission-qa')
    assert not claim(keys, attempts, 'other', 'attempt-b').allowed
    attempts.rows['attempt-a'] = paid(singleOrderService=True, websiteSubmissionId='submission-qa',
                                     websiteRequestCompletedAt=Decimal(1100))
    assert claim(keys, attempts, 'other', 'attempt-b', now=1101).allowed


def test_native_drop_docs_requires_exact_durable_document_completion():
    a = paid(singleOrderService=True, websiteForm='F003-website-v1',
             serviceCode='DROP_DOCS', serviceSku='RDD9P3M7', flowCapability='drop_docs',
             websiteSubmissionId='not-a-valid-f003-completion', websiteRequestCompletedAt=1100)
    assert not slot._paid(a)
    a.update(websiteDropDocsCompletedAt=1100, websiteDropDocsVerifiedHash='a' * 64,
             websiteDropDocsDocumentIds=['b' * 32])
    assert slot._paid(a)
    for bad in ([], ['b' * 32, 'b' * 32], ['bad'], [123]):
        assert not slot._paid(dict(a, websiteDropDocsDocumentIds=bad))
    assert not slot._paid(dict(a, serviceSku='RAM5Q8K4'))
    assert not slot._paid(dict(a, verifiedCapturedPaise=1))


@pytest.mark.parametrize('marker', [
    {'historicalProviderOrderIds': {'order_old_a', 'order_old_b'},
     'historicalReferenceIds': {'ref_old_a', 'ref_old_b'}},
    {'historicalProviderOrderIds': []},
    {'historicalReferenceIds': None},
])
def test_migration_hold_blocks_even_finalized_anchor_and_same_key(marker):
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    held = keys.rows[slot.PREFIX + 'a']
    held.update(marker)
    attempts.rows['attempt-a'] = paid()
    before = deepcopy(held)
    assert slot.active(keys, attempts, customer_id='a', now=999999) == (before, {})
    assert not claim(keys, attempts, 'new', 'attempt-b', now=999999).allowed
    assert not claim(keys, attempts, fresh=False).allowed
    assert not close(keys, before='POST_STARTED')
    assert keys.rows[slot.PREFIX + 'a'] == before
    assert claim(keys, attempts, owner='b', aid='attempt-other').allowed


def test_migration_hold_never_ages_out_before_provider_or_allows_transition():
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed
    keys.rows[slot.PREFIX + 'a']['historicalProviderOrderIds'] = {'order_old_a', 'order_old_b'}
    attempts.read_error = True
    assert not claim(keys, attempts, 'new', 'attempt-b', now=999999).allowed
    assert not start(keys)
    assert not close(keys)
    assert slot.active(keys, attempts, customer_id='a', now=999999)[1] == {}


def test_migration_hold_added_between_read_and_replacement_cannot_be_overwritten():
    class RacingKeys(Keys):
        def put_item(self, **kwargs):
            if kwargs['ConditionExpression'] != 'attribute_not_exists(orderId)':
                self.rows[kwargs['Item']['orderId']]['historicalProviderOrderIds'] = {
                    'order_old_a', 'order_old_b'}
            return super().put_item(**kwargs)

    keys, attempts = RacingKeys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    attempts.rows['attempt-a'] = paid()
    assert not claim(keys, attempts, 'new', 'attempt-b').allowed
    held = keys.rows[slot.PREFIX + 'a']
    assert held['paymentAttemptId'] == 'attempt-a'
    assert held['historicalProviderOrderIds'] == {'order_old_a', 'order_old_b'}


@pytest.mark.parametrize("marker", [None, "", "attempt-a"])
def test_dedicated_dues_slot_never_allows_generic_checkout(marker):
    keys, attempts = Keys(), Attempts()
    assert claim(keys, attempts).allowed
    held = keys.rows[slot.PREFIX + 'a']
    held[slot.DUE_HOLD] = marker
    attempts.rows['attempt-a'] = paid()
    before = deepcopy(held)
    assert slot.active(keys, attempts, customer_id='a', now=999999) == (before, {})
    assert not claim(keys, attempts, 'new', 'attempt-b', now=999999).allowed
    assert not claim(keys, attempts, fresh=False).allowed
    assert not start(keys)
    assert not close(keys)
    assert keys.rows[slot.PREFIX + 'a'] == before


def test_dedicated_dues_fence_installed_during_generic_replacement():
    class RacingKeys(Keys):
        def put_item(self, **kwargs):
            if kwargs['ConditionExpression'] != 'attribute_not_exists(orderId)':
                self.rows[kwargs['Item']['orderId']][slot.DUE_HOLD] = "attempt-a"
            return super().put_item(**kwargs)
    keys, attempts = RacingKeys(), Attempts()
    assert claim(keys, attempts).allowed and start(keys)
    attempts.rows['attempt-a'] = paid()
    assert not claim(keys, attempts, 'new', 'attempt-b').allowed
    assert keys.rows[slot.PREFIX + 'a'][slot.DUE_HOLD] == "attempt-a"
