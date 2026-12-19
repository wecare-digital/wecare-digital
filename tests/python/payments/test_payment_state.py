"""The customer-facing payment state is server-derived, never guessed by the browser."""
import itertools
import pytest
from lambda_utils.ecommerce import payment_state as ps


@pytest.mark.parametrize("status,order,resume,expected", [
    ("PAYMENT_PAID", "WD-ORD-7ZTSG8X7", False, ps.SUCCESS),
    ("PAYMENT_PAID", None, False, ps.FINALIZING),
    ("PAYMENT_PAID", "", True, ps.FINALIZING),
    ("PAYMENT_FAILED", None, False, ps.RETRY_ALLOWED),
    ("PAYMENT_EXPIRED", None, False, ps.RETRY_ALLOWED),
    ("PAYMENT_CANCELLED", None, False, ps.CANCELLED),
    ("PAYMENT_PENDING", None, False, ps.VERIFYING),
    ("PAYMENT_PENDING", None, True, ps.RETRY_ALLOWED),
    ("PAYMENT_REQUEST_SENT", None, True, ps.VERIFYING),
    ("CREATED", None, False, ps.VERIFYING),
    ("payment_paid ", "WD-ORD-7ZTSG8X7", False, ps.SUCCESS),
    ("SOMETHING_NEW", None, False, ps.UNAVAILABLE),
    (None, None, False, ps.UNAVAILABLE),
])
def test_derive(status, order, resume, expected):
    assert ps.derive(status, order, resume) == expected


def test_only_the_provider_readback_can_make_a_pending_attempt_retryable():
    assert ps.derive("PAYMENT_PENDING", None, False) == ps.VERIFYING
    assert ps.derive("PAYMENT_PENDING", None, "true") == ps.VERIFYING


def test_confirmed_states_never_return_to_a_payable_state():
    for confirmed in (ps.SUCCESS, ps.FINALIZING):
        for later in (ps.READY, ps.PAYMENT_OPEN, ps.RETRY_ALLOWED, ps.CANCELLED, ps.PENDING, ps.VERIFYING):
            assert not ps.may_transition(confirmed, later)
    assert ps.may_transition(ps.FINALIZING, ps.SUCCESS)


def test_stale_pending_cannot_overwrite_success():
    assert not ps.may_transition(ps.SUCCESS, ps.VERIFYING)
    assert not ps.may_transition(ps.SUCCESS, ps.UNAVAILABLE)


def test_every_state_has_transitions_and_targets_are_known():
    assert set(ps.TRANSITIONS) == set(ps.STATES)
    for targets in ps.TRANSITIONS.values():
        assert targets <= set(ps.STATES)
def test_state_sets_come_from_payment_attempt():
    from lambda_utils.ecommerce import payment_attempt as pa
    assert ps._PAID == pa.ORDER_ELIGIBLE_STATES
    assert ps._IN_FLIGHT == pa.IN_FLIGHT_STATES
    assert ps._RETRYABLE | ps._CANCELLED == pa.RETRYABLE_STATES
    assert ps.derive(pa.PAYMENT_CANCELLED, None, True) == ps.CANCELLED
    for status in pa.RETRYABLE_STATES - {pa.PAYMENT_CANCELLED}:
        assert ps.derive(status, None, False) == ps.RETRY_ALLOWED
def _ts_transitions():
    import re
    from pathlib import Path
    text = (Path(__file__).resolve().parents[3] / "src" / "lib" / "paymentState.ts").read_text()
    states = re.search(r"PAYMENT_STATES = \[(.*?)\] as const", text, re.S).group(1)
    states = tuple(re.findall(r"'([A-Z_]+)'", states))
    block = re.search(r"PAYMENT_TRANSITIONS[^=]*=\s*\{(.*?)\n\};", text, re.S).group(1)
    table = {}
    for name, body in re.findall(r"(\w+): new Set\(\s*(.*?)\s*\),?\s*\n", block + "\n"):
        table[name] = set(states) if body == "PAYMENT_STATES" else set(re.findall(r"'([A-Z_]+)'", body))
    return states, table
def test_python_state_machine_matches_browser_mirror():
    states, table = _ts_transitions()
    assert states == ps.STATES
    assert table == ps.TRANSITIONS
