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
                assert ConditionExpression == 'customerId = :owner AND paymentAttemptId = :prior AND #phase = :phase AND #kind = :kind'
                assert ExpressionAttributeNames == {'#phase': 'phase', '#kind': 'kind'}
                v = ExpressionAttributeValues
                ok = bool(old and (old['customerId'], old['paymentAttemptId'], old['phase'], old['kind']) == (v[':owner'], v[':prior'], v[':phase'], v[':kind']))
            if not ok:
                raise conflict()
            self.rows[Item['orderId']] = deepcopy(Item)

    def update_item(self, *, Key, UpdateExpression, ConditionExpression, ExpressionAttributeNames, ExpressionAttributeValues):
        assert ExpressionAttributeNames == {'#phase': 'phase', '#kind': 'kind'}
        assert ConditionExpression == 'customerId = :owner AND paymentAttemptId = :attempt AND requestKey = :key AND #phase = :before AND #kind = :kind'
        assert UpdateExpression == 'SET #phase = :after'
        v = ExpressionAttributeValues
        with self.lock:
            row = self.rows.get(Key['orderId'])
            if not row or (row['customerId'], row['paymentAttemptId'], row['requestKey'], row['phase'], row['kind']) != (v[':owner'], v[':attempt'], v[':key'], v[':before'], v[':kind']):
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
