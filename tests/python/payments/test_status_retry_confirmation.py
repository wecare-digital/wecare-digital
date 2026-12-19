"""`_status` offers a retry only after a provider read-back of the same order says `retry`.
No AWS or Razorpay call is made: tables and the provider read-back are fakes.
"""
import json
from types import SimpleNamespace
import pytest
from test_magic_era_attempt_not_resumed import (  # noqa: F401 - checkout is a fixture
    AID, ORDER, OWNER, IDENTITY, MAGIC_ERA_CREATED_AT, POST_RETIREMENT_CREATED_AT,
    _attempt, _world, checkout)
NOW = POST_RETIREMENT_CREATED_AT + 10
ORIGIN = "https://wecare.digital"
class CasTable:
    """Evaluates only the two read-back throttles; every other write is recorded."""
    def __init__(self, inner):
        self.inner = inner
        self.writes = []
    def get_item(self, *a, **k):
        return self.inner.get_item(*a, **k)
    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues=None, **kwargs):
        values = ExpressionAttributeValues or {}
        row = self.inner.rows[Key[self.inner.key_name]]
        for field in ("websiteProviderRecheckAt", "websiteRetryReadAt"):
            if field + " <= :cutoff" in kwargs.get("ConditionExpression", "") \
                    and row.get(field, 0) > values[":cutoff"]:
                from botocore.exceptions import ClientError
                raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        self.writes.append(UpdateExpression)
        sets, _, removes = UpdateExpression[4:].partition(" REMOVE ")
        for part in sets.split(","):
            name, token = [x.strip() for x in part.split("=")]
            row[name] = values[token]
        for name in filter(None, (x.strip() for x in removes.split(","))):
            row.pop(name, None)
class Clock:
    now = NOW
@pytest.fixture
def world(checkout, monkeypatch):
    def build(attempt=None, state="retry", initiation=True):
        keys, attempts, readbacks = _world(
            checkout, monkeypatch, attempt or _attempt(POST_RETIREMENT_CREATED_AT), state)
        attempts = CasTable(attempts)
        Clock.now = NOW
        monkeypatch.setattr(checkout, "time", SimpleNamespace(time=lambda: Clock.now))
        monkeypatch.setattr(checkout.customer_checkout_slot, "time",
                            SimpleNamespace(time=lambda: Clock.now), raising=False)
        monkeypatch.setattr(checkout, "_keys_table", lambda: keys)
        monkeypatch.setattr(checkout, "_attempts_table", lambda: attempts)
        monkeypatch.setattr(checkout, "INITIATION_ENABLED", initiation)
        monkeypatch.setattr(checkout, "_attempt_receipt", lambda a: {"items": [1]})
        monkeypatch.setattr(checkout, "_finalize_from_claim", lambda *a, **k: False)
        return keys, attempts, readbacks
    return build
def _status(checkout):
    body = json.loads(checkout._status(IDENTITY, {"paymentAttemptId": AID}, ORIGIN)["body"])
    return body["attempt"]
def test_provider_retry_makes_status_retry_allowed(checkout, world):
    _, attempts, readbacks = world()
    entry = _status(checkout)
    assert entry["resumeAvailable"] is True and entry["paymentState"] == "RETRY_ALLOWED"
    assert (ORDER, 100) in readbacks
@pytest.mark.parametrize("state", ["pending", "authorized", "captured-in-flight", "other"])
def test_other_provider_answers_stay_verifying(checkout, world, state):
    world(state=state)
    entry = _status(checkout)
    assert "resumeAvailable" not in entry and entry["paymentState"] == "VERIFYING"
def test_unreadable_provider_stays_verifying(checkout, world, monkeypatch):
    world()
    def outage(order_id, amount):
        raise RuntimeError("provider unavailable")
    monkeypatch.setattr(checkout.razorpay_verify, "website_order_recovery", outage)
    entry = _status(checkout)
    assert "resumeAvailable" not in entry and entry["paymentState"] == "VERIFYING"
def test_initiation_disabled_never_offers_retry(checkout, world):
    _, attempts, readbacks = world(initiation=False)
    entry = _status(checkout)
    assert "resumeAvailable" not in entry and entry["paymentState"] == "VERIFYING"
    assert len(readbacks) <= 1   # at most the pre-existing capture reconcile read
    assert not any("websiteRetry" in w for w in attempts.writes)
def test_magic_era_attempt_never_offers_retry(checkout, world):
    _, attempts, readbacks = world(_attempt(MAGIC_ERA_CREATED_AT))
    entry = _status(checkout)
    assert "resumeAvailable" not in entry and entry["paymentState"] == "VERIFYING"
    assert len(readbacks) <= 1   # at most the pre-existing capture reconcile read
    assert not any("websiteRetry" in w for w in attempts.writes)
@pytest.mark.parametrize("status", ["CREATED", "PAYMENT_READINESS_CHECKED", "PAYMENT_REQUEST_SENT"])
def test_pre_pending_states_never_offer_retry(checkout, world, status):
    _, _, readbacks = world(_attempt(POST_RETIREMENT_CREATED_AT, status=status))
    entry = _status(checkout)
    assert "resumeAvailable" not in entry and entry["paymentState"] == "VERIFYING"
    assert readbacks == []
def test_resume_binding_requires_pending(checkout, world):
    keys, attempts, _ = world(_attempt(POST_RETIREMENT_CREATED_AT, status="PAYMENT_REQUEST_SENT"))
    row = keys.rows[checkout.customer_checkout_slot.PREFIX + OWNER]
    assert checkout._resume_binding(keys, row, attempts.inner.rows[AID]) is None
def test_status_polls_respect_the_provider_read_throttle(checkout, world):
    _, attempts, readbacks = world()
    # The capture reconcile (30s CAS) and the retry read (10s CAS) each read once on poll 1.
    assert _status(checkout)["resumeAvailable"] is True
    first = len(readbacks)
    assert first == 2
    for offset in (1, 3, 5):   # inside both throttles: no further provider read
        Clock.now = NOW + offset
        entry = _status(checkout)
        assert entry["resumeAvailable"] is True and entry["paymentState"] == "RETRY_ALLOWED"
    assert len(readbacks) == first
    Clock.now = NOW + 11       # retry throttle expired, capture throttle (30s) has not
    assert _status(checkout)["resumeAvailable"] is True
    assert len(readbacks) == first + 1
def test_throttled_status_without_stored_retry_answer_is_not_confirmed(checkout, world):
    _, attempts, readbacks = world(state="pending")
    assert "resumeAvailable" not in _status(checkout)
    Clock.now = NOW + 2
    assert "resumeAvailable" not in _status(checkout)
    assert len(readbacks) == 2
@pytest.mark.parametrize("state", ["authorized", "pending", "captured-in-flight"])
def test_resume_checkout_with_provider_payment_is_ambiguous(checkout, world, state):
    world(state=state)
    response = checkout._resume_checkout(
        IDENTITY, {"action": "resume-checkout", "paymentAttemptId": AID}, ORIGIN)
    body = json.loads(response["body"])
    assert body == {"status": "CHECKOUT_AMBIGUOUS"} and "options" not in body
def test_resume_checkout_still_opens_on_provider_retry(checkout, world):
    world()
    body = json.loads(checkout._resume_checkout(
        IDENTITY, {"action": "resume-checkout", "paymentAttemptId": AID}, ORIGIN)["body"])
    assert body["status"] == checkout.website_checkout.CHECKOUT_OPTIONS_READY
