"""Lease protocol races in lambda_utils.webhook_dedup, against a table that evaluates conditions.

Offline: the fake Table implements the ConditionExpression forms the module uses
(attribute_exists, attribute_not_exists, equality, AND) so races reproduce deterministically.
"""
import os
import re

import pytest
from botocore.exceptions import ClientError

os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
os.environ.setdefault("AWS_REGION", "us-east-1")

import lambda_utils.webhook_dedup as dedup  # noqa: E402


class FakeTable:
    def __init__(self):
        self.rows = {}
        self.before_put = None  # hook run before the next conditional put (to inject a race)

    @staticmethod
    def _fail(op):
        return ClientError({"Error": {"Code": "ConditionalCheckFailedException", "Message": "x"}}, op)

    @staticmethod
    def _check(row, condition, values):
        if not condition:
            return True
        for clause in condition.split(" AND "):
            clause = clause.strip()
            m = re.fullmatch(r"attribute_not_exists\((\w+)\)", clause)
            if m:
                if row is not None and m.group(1) in row:
                    return False
                continue
            m = re.fullmatch(r"attribute_exists\((\w+)\)", clause)
            if m:
                if row is None or m.group(1) not in row:
                    return False
                continue
            m = re.fullmatch(r"(\w+) = (:\w+)", clause)
            assert m, "unsupported clause: " + clause
            if row is None or row.get(m.group(1)) != values[m.group(2)]:
                return False
        return True

    def get_item(self, Key):
        row = self.rows.get(Key["eventId"])
        return {"Item": dict(row)} if row is not None else {}

    def put_item(self, Item, ConditionExpression=None, ExpressionAttributeValues=None):
        if self.before_put:
            hook, self.before_put = self.before_put, None
            hook()
        row = self.rows.get(Item["eventId"])
        if not self._check(row, ConditionExpression, ExpressionAttributeValues or {}):
            raise self._fail("PutItem")
        self.rows[Item["eventId"]] = dict(Item)

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues,
                    ConditionExpression=None):
        row = self.rows.get(Key["eventId"])
        if not self._check(row, ConditionExpression, ExpressionAttributeValues):
            raise self._fail("UpdateItem")
        if row is None:
            row = self.rows[Key["eventId"]] = {"eventId": Key["eventId"]}  # DynamoDB upsert
        for part in UpdateExpression[len("SET "):].split(","):
            name, value = [x.strip() for x in part.split("=")]
            row[name] = ExpressionAttributeValues[value]


@pytest.fixture
def table(monkeypatch):
    t = FakeTable()
    monkeypatch.setattr(dedup, "_table", lambda: t)
    return t


def _expire(table, event_id="evt"):
    table.rows[event_id]["leaseExpiresAt"] = 1


def test_claim_stores_and_returns_lease_id(table):
    claim = dedup.claim_event_lease("evt")
    assert claim.claimed and claim.lease_id
    assert table.rows["evt"]["leaseId"] == claim.lease_id


def test_completed_between_read_and_salvage_is_not_reclaimable(table):
    first = dedup.claim_event_lease("evt")
    _expire(table)

    def holder_completes_late():
        dedup.complete_event("evt", lease_id=first.lease_id)

    table.before_put = None
    real_get = table.get_item

    def get_then_complete(Key):
        item = real_get(Key)
        holder_completes_late()
        return item

    table.get_item = get_then_complete
    second = dedup.claim_event_lease("evt")
    assert second.state == dedup.LEASE_IN_PROGRESS
    assert "completedAt" in table.rows["evt"]
    assert dedup.claim_event_lease("evt").state == dedup.LEASE_COMPLETED


def test_two_salvagers_one_winner(table):
    dedup.claim_event_lease("evt")
    _expire(table)
    results = []

    def rival_salvages():
        results.append(dedup.claim_event_lease("evt"))

    table.before_put = rival_salvages
    # Own fresh-claim put triggers the hook first, so the rival wins before we even salvage.
    mine = dedup.claim_event_lease("evt")
    assert [r.state for r in results] == [dedup.LEASE_CLAIMED]
    assert mine.state == dedup.LEASE_IN_PROGRESS
    assert table.rows["evt"]["leaseId"] == results[0].lease_id


def test_salvage_cas_loser_after_read(table):
    dedup.claim_event_lease("evt")
    _expire(table)
    real_get = table.get_item
    winner = []

    def get_then_rival(Key):
        item = real_get(Key)
        table.get_item = real_get
        winner.append(dedup.claim_event_lease("evt"))
        return item

    table.get_item = get_then_rival
    loser = dedup.claim_event_lease("evt")
    assert winner[0].claimed
    assert loser.state == dedup.LEASE_IN_PROGRESS
    assert table.rows["evt"]["leaseId"] == winner[0].lease_id


def test_stale_worker_cannot_complete_or_release_new_holder(table):
    old = dedup.claim_event_lease("evt")
    _expire(table)
    new = dedup.claim_event_lease("evt")
    assert new.claimed and new.lease_id != old.lease_id

    dedup.complete_event("evt", lease_id=old.lease_id)
    assert "completedAt" not in table.rows["evt"]
    assert dedup.release_event_lease("evt", old.lease_expires_at, lease_id=old.lease_id) is False
    assert table.rows["evt"]["leaseId"] == new.lease_id
    assert table.rows["evt"]["leaseExpiresAt"] == new.lease_expires_at

    dedup.complete_event("evt", lease_id=new.lease_id)
    assert "completedAt" in table.rows["evt"]


def test_release_by_token_allows_immediate_reclaim(table):
    first = dedup.claim_event_lease("evt")
    assert dedup.release_event_lease("evt", first.lease_expires_at, lease_id=first.lease_id)
    assert dedup.claim_event_lease("evt").claimed


def test_release_by_token_ignores_same_second_expiry(table):
    """ABA: a different lease with an identical expiry must not be released by the old token."""
    old = dedup.claim_event_lease("evt")
    table.rows["evt"]["leaseId"] = "someone-else"  # same leaseExpiresAt, different holder
    assert dedup.release_event_lease("evt", old.lease_expires_at, lease_id=old.lease_id) is False


def test_complete_never_creates_a_row(table):
    dedup.complete_event("gone")
    dedup.complete_event("gone", lease_id="x")
    assert table.rows == {}


def test_complete_cannot_close_twice_or_without_matching_token(table):
    claim = dedup.claim_event_lease("evt")
    dedup.complete_event("evt", lease_id="wrong")
    assert "completedAt" not in table.rows["evt"]
    dedup.complete_event("evt", lease_id=claim.lease_id)
    first = table.rows["evt"]["completedAt"]
    table.rows["evt"]["completedAt"] = first - 5
    dedup.complete_event("evt", lease_id=claim.lease_id)
    assert table.rows["evt"]["completedAt"] == first - 5


def test_tokenless_complete_still_works_for_permanent_callers(table):
    dedup.claim_event_lease("evt")
    dedup.complete_event("evt")
    assert "completedAt" in table.rows["evt"]


def test_legacy_rows_stay_permanent(table):
    table.rows["old"] = {"eventId": "old", "source": "x", "processedAt": 1}
    assert dedup.claim_event_lease("old").state == dedup.LEASE_PERMANENT
    assert dedup.claim_event("old2") is True
    assert dedup.claim_event_lease("old2").state == dedup.LEASE_PERMANENT
    assert "leaseId" not in table.rows["old"]


def test_pre_token_lease_row_is_salvaged_by_expiry(table):
    table.rows["pre"] = {"eventId": "pre", "leaseExpiresAt": 1}
    claim = dedup.claim_event_lease("pre")
    assert claim.claimed and table.rows["pre"]["leaseId"] == claim.lease_id


def test_fail_open_without_event_id_or_table_error(monkeypatch):
    assert dedup.claim_event_lease("").claimed
    monkeypatch.setattr(dedup, "_table", lambda: (_ for _ in ()).throw(RuntimeError("down")))
    claim = dedup.claim_event_lease("evt")
    assert claim.claimed and claim.lease_id is None
    dedup.complete_event("evt", lease_id=claim.lease_id)  # never raises


# --- callers pass the lease token through -----------------------------------------------------

import importlib.util  # noqa: E402
import logging  # noqa: E402
import sys  # noqa: E402
from pathlib import Path  # noqa: E402

_ROOT = Path(__file__).resolve().parents[3]


def _load(name, rel):
    spec = importlib.util.spec_from_file_location(name, _ROOT / rel)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def test_razorpay_handler_passes_lease_id_to_complete(table):
    handler = _load("razorpay_webhook_handler_lease_passthru",
                    "amplify/functions/payments/razorpay-webhook/handler.py")
    old = dedup.claim_event_lease("evt")
    _expire(table)
    new = dedup.claim_event_lease("evt")
    assert new.claimed
    handler._complete_event("evt", "req-1", old)  # stale worker: must not close the new lease
    assert "completedAt" not in table.rows["evt"]
    handler._complete_event("evt", "req-2", new)
    assert "completedAt" in table.rows["evt"]


def _whatsapp_dedup():
    return _load("whatsapp_message_dedup_under_test",
                 "amplify/functions/messaging/inbound-whatsapp-handler/modules/message_dedup.py")


def test_whatsapp_stale_worker_cannot_close_salvaged_lease(table):
    md = _whatsapp_dedup()
    log = logging.getLogger("t")
    stale_tracker, new_tracker = [], []
    assert md.should_skip_duplicate("m1", message_exists=lambda _id: False,
                                    dedup_tracker=stale_tracker, logger=log, request_id="r") is False
    _expire(table, "m1")
    assert md.should_skip_duplicate("m1", message_exists=lambda _id: False,
                                    dedup_tracker=new_tracker, logger=log, request_id="r") is False
    md.process_tracked_message(lambda dedup_tracker: dedup_tracker.extend(stale_tracker))
    assert "completedAt" not in table.rows["m1"]
    md.process_tracked_message(lambda dedup_tracker: dedup_tracker.extend(new_tracker))
    assert "completedAt" in table.rows["m1"]


def test_whatsapp_existing_message_completes_own_lease(table):
    md = _whatsapp_dedup()
    skipped = md.should_skip_duplicate("m2", message_exists=lambda _id: True, dedup_tracker=[],
                                       logger=logging.getLogger("t"), request_id="r")
    assert skipped is True
    assert "completedAt" in table.rows["m2"]


def test_lost_lease_completion_logs_warning(table, caplog):
    old = dedup.claim_event_lease("evt")
    _expire(table)
    dedup.claim_event_lease("evt")
    with caplog.at_level(logging.WARNING):
        dedup.complete_event("evt", lease_id=old.lease_id)
    assert any(r.levelno == logging.WARNING and "webhook_complete_skipped" in r.getMessage()
               for r in caplog.records)
