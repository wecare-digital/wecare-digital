"""Pay-click cooldown for resume-checkout, CANCELLED mapping, and the Request Application
LEGAL_ACCEPTANCE_REQUIRED answer. No AWS or Razorpay call: tables and read-backs are fakes.
"""
import json
from types import SimpleNamespace
import pytest
from test_magic_era_attempt_not_resumed import (  # noqa: F401 - checkout is a fixture
    AID, ORDER, IDENTITY, POST_RETIREMENT_CREATED_AT, _attempt, _world, checkout)
from test_status_retry_confirmation import CasTable, Clock, NOW, ORIGIN, world  # noqa: F401
from lambda_utils.ecommerce import payment_attempt, payment_state
def _resume(checkout):
    return json.loads(checkout._resume_checkout(
        IDENTITY, {"action": "resume-checkout", "paymentAttemptId": AID}, ORIGIN)["body"])
def test_five_rapid_resume_calls_make_at_most_one_provider_read(checkout, world):
    _, _, readbacks = world()
    bodies = []
    for offset in range(5):
        Clock.now = NOW + offset
        bodies.append(_resume(checkout))
    assert len(readbacks) == 1
    assert all(b["status"] == checkout.website_checkout.CHECKOUT_OPTIONS_READY for b in bodies)
def test_resume_reads_again_after_the_cooldown(checkout, world):
    _, _, readbacks = world()
    _resume(checkout)
    Clock.now = NOW + checkout.RETRY_READ_SECONDS + 1
    _resume(checkout)
    assert len(readbacks) == 2
def test_second_tab_cannot_get_options_when_cached_state_is_not_retry(checkout, world):
    _, _, readbacks = world(state="pending")
    assert _resume(checkout) == {"status": "CHECKOUT_AMBIGUOUS"}
    Clock.now = NOW + 1
    second = _resume(checkout)
    assert second == {"status": "CHECKOUT_AMBIGUOUS"} and "options" not in second
    assert len(readbacks) == 1
def test_throttled_resume_without_any_cached_state_is_ambiguous(checkout, world):
    _, attempts, readbacks = world()
    # A read slot was won elsewhere a moment ago but its answer is not stored yet.
    attempts.inner.rows[AID]["websiteRetryReadAt"] = NOW
    assert _resume(checkout) == {"status": "CHECKOUT_AMBIGUOUS"}
    assert readbacks == []
def test_cached_retry_older_than_ttl_is_not_trusted(checkout, world):
    _, attempts, readbacks = world()
    row = attempts.inner.rows[AID]
    row["websiteRetryState"] = "retry"
    row["websiteRetryReadAt"] = NOW - checkout.RETRY_ANSWER_TTL_SECONDS - 1
    Clock.now = NOW
    # Past the 10s cooldown the call wins the slot and reads the provider itself.
    assert _resume(checkout)["status"] == checkout.website_checkout.CHECKOUT_OPTIONS_READY
    assert len(readbacks) == 1
def test_throttle_storage_failure_is_ambiguous_not_options(checkout, world, monkeypatch):
    _, attempts, readbacks = world()
    def boom(**kwargs):
        raise RuntimeError("dynamo down")
    monkeypatch.setattr(attempts, "update_item", boom)
    assert _resume(checkout) == {"status": "CHECKOUT_AMBIGUOUS"}
    assert readbacks == []
def test_cancelled_label_state_and_can_retry_agree():
    entry = payment_attempt.payment_history_entry(
        {"paymentAttemptId": "a", "status": payment_attempt.PAYMENT_CANCELLED})
    assert entry["canRetry"] is True and entry["label"] == payment_attempt.CANCELLED_LABEL
    assert "failed" not in entry["label"].lower() and entry["orderNumber"] is None
    assert payment_state.derive(payment_attempt.PAYMENT_CANCELLED, None, False) == payment_state.CANCELLED
    # Resume never applies to a cancelled attempt, so it cannot loop on the status page.
    assert payment_state.derive(payment_attempt.PAYMENT_CANCELLED, None, True) == payment_state.CANCELLED
    for status in (payment_attempt.PAYMENT_FAILED, payment_attempt.PAYMENT_EXPIRED):
        failed = payment_attempt.payment_history_entry({"paymentAttemptId": "a", "status": status})
        assert failed["label"] == payment_attempt.FAILED_LABEL and failed["canRetry"] is True
        assert payment_state.derive(status, None, False) == payment_state.RETRY_ALLOWED
def _application_pay(checkout, monkeypatch, f004_result):
    from lambda_utils.ecommerce import request_applications
    def execute(body, *args, checkout=None, **principal):
        return checkout("pay", "rk-1", {"reference": "REF", "form": {"title": "T"}}, 100)
    monkeypatch.setattr(request_applications, "execute", execute)
    monkeypatch.setattr(checkout, "_keys_table", lambda: None)
    monkeypatch.setattr(checkout, "_orders_table", lambda: None)
    monkeypatch.setattr(checkout, "_attempts_table", lambda: None)
    monkeypatch.setattr(checkout, "_table", lambda name: None)
    monkeypatch.setattr(checkout, "_website_f004", lambda *a, **k: f004_result)
    return checkout._request_record({"order": "WD-ORD-AAAAAAAA"}, ORIGIN, identity=IDENTITY, customer=IDENTITY.customer_id)
def test_request_application_legal_gate_is_409_with_status(checkout, monkeypatch):
    refusal = {"statusCode": 409, "body": json.dumps(checkout._legal_required_body())}
    response = _application_pay(checkout, monkeypatch, refusal)
    body = json.loads(response["body"])
    assert response["statusCode"] == 409
    assert body["status"] == "LEGAL_ACCEPTANCE_REQUIRED" and body["error"] == "LEGAL_ACCEPTANCE_REQUIRED"
    assert body["legalVersions"] == checkout.legal_acceptance.current_versions()
@pytest.mark.parametrize("code,error", [(409, "PROFILE_REQUIRED"), (503, "X"), (400, "INVALID_REQUEST")])
def test_request_application_other_refusals_stay_generic(checkout, monkeypatch, code, error):
    response = _application_pay(checkout, monkeypatch, {"statusCode": code, "body": json.dumps({"error": error})})
    assert response["statusCode"] == 400 and json.loads(response["body"]) == {"error": "REQUEST_UNAVAILABLE"}
def test_concurrent_tab_mid_read_never_gets_the_previous_retry_answer(checkout, world, monkeypatch):
    """Tab A wins the slot and is reading the provider; the stored answer is from the last window."""
    _, attempts, readbacks = world()
    _resume(checkout)                                  # window 1 stores state "retry"
    Clock.now = NOW + checkout.RETRY_READ_SECONDS + 1  # window 2: slot is free again
    seen = []
    original = checkout.razorpay_verify.website_order_recovery
    def slow_read(order_id, amount):
        Clock.now += 1
        seen.append(_resume(checkout))                 # tab B arrives while A's read is in flight
        return {"state": "authorized"}                 # the provider now reports a payment
    monkeypatch.setattr(checkout.razorpay_verify, "website_order_recovery", slow_read)
    assert _resume(checkout) == {"status": "CHECKOUT_AMBIGUOUS"}
    assert seen == [{"status": "CHECKOUT_AMBIGUOUS"}], "tab B must not open options on the stale answer"
    assert attempts.inner.rows[AID]["websiteRetryState"] == "authorized"
def test_stale_snapshot_loser_judges_the_cached_answer_on_a_fresh_read(checkout, world):
    _, attempts, readbacks = world()
    _resume(checkout)
    row = attempts.inner.rows[AID]
    row["websiteRetryReadAt"] = NOW + 11               # a winner took the slot after our snapshot
    row["websiteRetryState"] = "pending"               # ...and has already stored its answer
    Clock.now = NOW + 12
    stale = dict(row, websiteRetryState="retry", websiteRetryReadAt=NOW)
    assert checkout._retry_read_slot(attempts, stale, {"gatewayOrderId": ORDER}, Clock.now) == (False, False)
def test_eight_concurrent_tabs_make_one_provider_read(checkout, world, monkeypatch):
    import threading
    _, attempts, readbacks = world()
    lock = threading.Lock()
    update = attempts.update_item
    def locked(**kwargs):
        with lock:                                      # DynamoDB conditional writes are atomic
            return update(**kwargs)
    monkeypatch.setattr(attempts, "update_item", locked)
    gate, bodies = threading.Barrier(8), []
    def tab():
        gate.wait()
        bodies.append(_resume(checkout))
    threads = [threading.Thread(target=tab) for _ in range(8)]
    [t.start() for t in threads]; [t.join() for t in threads]
    assert len(readbacks) == 1
    assert len(bodies) == 8 and all(b["status"] in (
        checkout.website_checkout.CHECKOUT_OPTIONS_READY, "CHECKOUT_AMBIGUOUS") for b in bodies)
    assert sum(b["status"] == checkout.website_checkout.CHECKOUT_OPTIONS_READY for b in bodies) >= 1
