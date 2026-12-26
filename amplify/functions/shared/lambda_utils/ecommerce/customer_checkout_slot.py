"""Atomic account-wide exclusion for website Standard Checkout.

A reservation can expire before a provider POST only: the same row gates that
POST with a conditional transition. Once started, no timeout, failed payment,
missing record, or empty receipt lookup permits another provider create.
"""
from dataclasses import dataclass
from decimal import Decimal

from botocore.exceptions import ClientError

PREFIX = 'WEBCUSTOMERPAYMENT#'
KIND = 'WEBSITE_CUSTOMER_PAYMENT_SLOT'
RESERVED = 'RESERVED'
POST_STARTED = 'POST_STARTED'
CLOSED = 'CLOSED_BEFORE_PROVIDER'
PRE_POST_SECONDS = 30  # Reclaim only the pre-POST reservation; never expire a provider order.
HISTORICAL_ORDER_IDS = 'historicalProviderOrderIds'
HISTORICAL_REFERENCE_IDS = 'historicalReferenceIds'
DUE_HOLD = 'websiteDueCollectionAttemptId'
# Stamped on an UNPAID website attempt whose provider order was created while Razorpay Magic
# Checkout was live (removed in #3564), and only after a provider readback proved the order has
# no paid or authorized payment. The attempt keeps its status, so a late capture still settles.
MAGIC_SUPERSEDED = 'magicCheckoutSupersededAt'
# Presence is the fence, including malformed or empty migration metadata.
_NO_HISTORICAL_HOLD = (' AND attribute_not_exists(historicalProviderOrderIds)'
                       ' AND attribute_not_exists(historicalReferenceIds)'
                       ' AND attribute_not_exists(websiteDueCollectionAttemptId)')


class SlotUnavailable(RuntimeError):
    pass


@dataclass(frozen=True)
class Decision:
    allowed: bool
    active_attempt_id: str = ''
    reason: str = ''


def _conflict(error):
    return (isinstance(error, ClientError)
            and error.response.get('Error', {}).get('Code') == 'ConditionalCheckFailedException')


def _read(table, key):
    try:
        return table.get_item(Key=key, ConsistentRead=True).get('Item') or {}
    except Exception as error:
        raise SlotUnavailable('payment exclusion read unavailable') from error


def _positive_paise(value):
    if isinstance(value, bool) or not isinstance(value, (int, Decimal)):
        return None
    if isinstance(value, Decimal) and not value.is_finite():
        return None
    return int(value) if value > 0 and value == int(value) else None


def _paid(attempt):
    amount = _positive_paise(attempt.get('amountPaise'))
    # For attached paid requests, order finalization precedes the durable
    # website submission. Keep exclusion until the receiver has committed it.
    if attempt.get('singleOrderService') is True:
        if attempt.get('websiteForm') == 'F003-website-v1':
            # Native Drop Docs has no request/submission ID. Only the atomic
            # paid document publication transaction may set these markers.
            ids = attempt.get('websiteDropDocsDocumentIds')
            if (attempt.get('serviceCode') != 'DROP_DOCS'
                    or attempt.get('serviceSku') != 'RDD9P3M7'
                    or attempt.get('flowCapability') != 'drop_docs'
                    or _positive_paise(attempt.get('websiteDropDocsCompletedAt')) is None
                    or not isinstance(ids, list) or not 1 <= len(ids) <= 50
                    or not all(isinstance(d, str) and len(d) == 32
                               and all(ch in '0123456789abcdef' for ch in d) for d in ids)
                    or len(set(ids)) != len(ids)
                    or not isinstance(attempt.get('websiteDropDocsVerifiedHash'), str)
                    or len(attempt['websiteDropDocsVerifiedHash']) != 64
                    or not all(ch in '0123456789abcdef' for ch in attempt['websiteDropDocsVerifiedHash'])):
                return False
        elif (not isinstance(attempt.get('websiteSubmissionId'), str)
                or not attempt['websiteSubmissionId']
                or _positive_paise(attempt.get('websiteRequestCompletedAt')) is None):
            return False
    return (attempt.get('checkoutMode') == 'WEBSITE_RAZORPAY_STANDARD'
            and attempt.get('status') == 'PAYMENT_PAID'
            and attempt.get('finalizationStage') == 'ORDER_FINALIZED'
            and isinstance(attempt.get('verifiedProviderPaymentId'), str)
            and attempt['verifiedProviderPaymentId'].startswith('pay_')
            and isinstance(attempt.get('providerOrderId'), str)
            and attempt['providerOrderId'].startswith('order_')
            and attempt.get('currency') == 'INR' and amount is not None
            and _positive_paise(attempt.get('razorpayChargedPaise')) == amount
            and _positive_paise(attempt.get('verifiedCapturedPaise')) == amount)


def _historical_hold(row):
    return HISTORICAL_ORDER_IDS in row or HISTORICAL_REFERENCE_IDS in row


def _protected_hold(row):
    return _historical_hold(row) or DUE_HOLD in row


def _current(keys, attempts, owner, now):
    if not owner or attempts is None:
        raise SlotUnavailable('payment exclusion requires an owner and attempt store')
    row = _read(keys, {'orderId': PREFIX + owner})
    if not row:
        return row, {}, True
    if (row.get('kind') != KIND or row.get('customerId') != owner
            or not isinstance(row.get('paymentAttemptId'), str) or not row['paymentAttemptId']
            or not isinstance(row.get('requestKey'), str) or not row['requestKey']
            or row.get('phase') not in (RESERVED, POST_STARTED, CLOSED)):
        raise SlotUnavailable('payment exclusion row inconsistent')
    # A migration hold can represent multiple still-payable historical orders.
    # Its anchor attempt alone is not proof that every provider order is closed.
    # Return a review-only row, never expose an anchor as a retryable attempt.
    if _protected_hold(row):
        return row, {}, False
    aid = row['paymentAttemptId']
    attempt = _read(attempts, {'paymentAttemptId': aid})
    if attempt and (attempt.get('customerId') != owner or attempt.get('paymentAttemptId') != aid
                    or attempt.get('checkoutMode') != 'WEBSITE_RAZORPAY_STANDARD'):
        raise SlotUnavailable('payment exclusion attempt inconsistent')
    # Time-based reclaim applies only to the PRE-POST reservation, and its CAS
    # fences off the old worker before it can take the POST right.
    reserved = row.get('reservedAt')
    stale_pre_post = (row['phase'] == RESERVED and not attempt
                      and isinstance(reserved, (int, Decimal)) and not isinstance(reserved, bool)
                      and 0 < reserved <= now - PRE_POST_SECONDS)
    superseded = bool(attempt and row['phase'] == POST_STARTED
                      and attempt.get('status') == 'PAYMENT_PENDING'
                      and _positive_paise(attempt.get(MAGIC_SUPERSEDED)) is not None)
    replaceable = bool(_paid(attempt) or (row['phase'] == CLOSED and not attempt) or stale_pre_post
                       or superseded)
    return row, attempt, replaceable


def active(keys, attempts, *, customer_id, now):
    """Internal, owner-checked recovery record; do not expose raw fields to the browser."""
    row, attempt, replaceable = _current(keys, attempts, customer_id, now)
    return ({}, {}) if replaceable else (row, attempt)


def acquire(keys, attempts, *, customer_id, request_key, attempt_id, now, fresh):
    if not request_key or not attempt_id:
        raise SlotUnavailable('payment exclusion requires a request and attempt')
    for _ in range(3):
        row, attempt, replaceable = _current(keys, attempts, customer_id, now)
        if _protected_hold(row):
            return Decision(False, '', 'ACTIVE')
        if row and row['paymentAttemptId'] == attempt_id:
            if row['requestKey'] != request_key:
                raise SlotUnavailable('payment exclusion request inconsistent')
            return Decision(not replaceable, attempt_id if attempt else '', 'CLOSED' if replaceable else '')
        if not replaceable:
            return Decision(False, row['paymentAttemptId'] if attempt else '', 'ACTIVE')
        if not fresh:
            # A pre-migration, lost, or closed request key cannot create a new order.
            return Decision(False, '', 'REVIEW')
        item = {'orderId': PREFIX + customer_id, 'kind': KIND, 'customerId': customer_id,
                'paymentAttemptId': attempt_id, 'requestKey': request_key, 'phase': RESERVED,
                'reservedAt': int(now)}
        condition = {'ConditionExpression': 'attribute_not_exists(orderId)'}
        if row:
            condition = {'ConditionExpression': 'customerId = :owner AND paymentAttemptId = :prior AND #phase = :phase AND #kind = :kind' + _NO_HISTORICAL_HOLD,
                         'ExpressionAttributeNames': {'#phase': 'phase', '#kind': 'kind'},
                         'ExpressionAttributeValues': {':owner': customer_id, ':prior': row['paymentAttemptId'], ':phase': row['phase'], ':kind': KIND}}
        try:
            keys.put_item(Item=item, **condition)
            return Decision(True)
        except Exception as error:
            if not _conflict(error):
                raise SlotUnavailable('payment exclusion reservation unavailable') from error
    raise SlotUnavailable('payment exclusion changed repeatedly')


def _transition(keys, *, customer_id, request_key, attempt_id, before, after):
    try:
        keys.update_item(Key={'orderId': PREFIX + customer_id},
                         UpdateExpression='SET #phase = :after',
                         ConditionExpression='customerId = :owner AND paymentAttemptId = :attempt AND requestKey = :key AND #phase = :before AND #kind = :kind' + _NO_HISTORICAL_HOLD,
                         ExpressionAttributeNames={'#phase': 'phase', '#kind': 'kind'},
                         ExpressionAttributeValues={':owner': customer_id, ':attempt': attempt_id, ':key': request_key,
                                                    ':before': before, ':after': after, ':kind': KIND})
        return True
    except Exception as error:
        if _conflict(error):
            return False
        raise SlotUnavailable('payment exclusion transition unavailable') from error


def begin_provider(keys, *, customer_id, request_key, attempt_id):
    return _transition(keys, customer_id=customer_id, request_key=request_key, attempt_id=attempt_id,
                       before=RESERVED, after=POST_STARTED)


def close_without_provider(keys, *, customer_id, request_key, attempt_id, before=RESERVED):
    """POST_STARTED is legal only for the winning worker with proven local pre-POST refusal."""
    if before not in (RESERVED, POST_STARTED):
        raise SlotUnavailable('invalid no-provider transition')
    return _transition(keys, customer_id=customer_id, request_key=request_key, attempt_id=attempt_id,
                       before=before, after=CLOSED)
