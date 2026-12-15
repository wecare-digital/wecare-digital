#!/usr/bin/env python3
"""Offline regressions for the bulk recipient data model. No AWS calls, sends or customer data.

Live table `stack-wecare-digital-BulkRecipientsTable` is keyed by `id` only. Until 2026-12-15
every recipient lookup queried the base table by `jobId` (a ValidationException), the worker
selected `PENDING` while create wrote `pending`, the worker ignored pause and lower-case
cancel, concurrent chunk workers could send to one recipient twice, and cancel reports were
written under the CloudFront-served `o/` root. These tests pin the fixes:

* every recipient read goes through the `jobId-index` GSI, with pagination;
* statuses compare case-insensitively;
* a recipient is claimed (pending -> sending) before any send, so it is sent once;
* pause and cancel stop the worker and are never overwritten by its final status;
* reports go to `secure/d/internal/operations/bulk-reports/` whatever REPORT_PREFIX says.
"""
from __future__ import annotations

import importlib.util
import json
import os
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "amplify" / "functions" / "shared"))
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
os.environ.setdefault("AWS_REGION", "us-east-1")
os.environ["REPORT_PREFIX"] = "o/stream/media/reports/"  # the old public value must be ignored


class ConditionalCheckFailedException(Exception):
    pass


def _cond_values(cond):
    """(attribute, value) from a boto3 Key('x').eq(v) condition."""
    key, value = cond.get_expression()["values"]
    return key.name, value


class FakeTable:
    def __init__(self, key="id", page_size=2):
        self.key, self.items, self.page_size, self.queries = key, {}, page_size, []

    # --- reads
    def get_item(self, Key):
        item = self.items.get(Key[self.key])
        return {"Item": dict(item)} if item else {}

    def query(self, IndexName=None, KeyConditionExpression=None, ExclusiveStartKey=None, **_):
        if IndexName != "jobId-index":
            raise AssertionError("recipient query must use jobId-index, got %r" % IndexName)
        name, value = _cond_values(KeyConditionExpression)
        self.queries.append(name)
        rows = sorted((i for i in self.items.values() if i.get(name) == value),
                      key=lambda i: i["recipientId"])
        start = ExclusiveStartKey["n"] if ExclusiveStartKey else 0
        page = rows[start:start + self.page_size]
        out = {"Items": [dict(r) for r in page]}
        if start + self.page_size < len(rows):
            out["LastEvaluatedKey"] = {"n": start + self.page_size}
        return out

    # --- writes
    def put_item(self, Item):
        self.items[Item[self.key]] = dict(Item)

    def delete_item(self, Key, **_):
        self.items.pop(Key[self.key], None)
        return {}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues=None,
                    ExpressionAttributeNames=None, ConditionExpression=None, **_):
        names = ExpressionAttributeNames or {}
        values = ExpressionAttributeValues or {}
        item = self.items.setdefault(Key[self.key], {self.key: Key[self.key]})
        if ConditionExpression:
            m = re.fullmatch(r"(NOT )?(#\w+) IN \(([^)]*)\)", ConditionExpression.strip())
            assert m, ConditionExpression
            allowed = [values[v.strip()] for v in m.group(3).split(",")]
            inside = item.get(names[m.group(2)]) in allowed
            if inside == bool(m.group(1)):
                raise ConditionalCheckFailedException("ConditionalCheckFailed")
        assert UpdateExpression.startswith("SET "), UpdateExpression
        for part in UpdateExpression[4:].split(","):
            attr, val = (p.strip() for p in part.split("="))
            item[names.get(attr, attr)] = values[val]
        return {}

    def batch_writer(self):
        table = self

        class _Batch:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def put_item(self, Item):
                table.put_item(Item)

            def delete_item(self, Key):
                table.delete_item(Key)
        return _Batch()


class FakeDynamo:
    def __init__(self, tables):
        self.tables = tables

    def Table(self, name):
        return self.tables[name]


class FakeS3:
    def __init__(self):
        self.puts = []

    def put_object(self, **kw):
        self.puts.append(kw)


class FakeSQS:
    def __init__(self):
        self.sent = []

    def send_message(self, **kw):
        self.sent.append(json.loads(kw["MessageBody"]))


def load(rel, name):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


CONTROL = load("amplify/functions/operations/bulk-job-control/handler.py", "bulk_control")
WORKER = load("amplify/functions/operations/bulk-worker/handler.py", "bulk_worker")


def seed(n=5, status="pending", job_status="pending"):
    jobs, recipients, contacts = FakeTable(), FakeTable(page_size=2), FakeTable()
    jobs.put_item({"id": "J1", "jobId": "J1", "status": job_status, "channel": "WHATSAPP",
                   "totalRecipients": n})
    for i in range(n):
        recipients.put_item({"id": f"J1-{i}", "recipientId": f"J1-{i}", "jobId": "J1",
                             "contactId": f"C{i}", "status": status})
        contacts.put_item({"id": f"C{i}", "phone": f"+9100000000{i}"})
    recipients.put_item({"id": "J2-0", "recipientId": "J2-0", "jobId": "J2", "status": "pending"})
    db = FakeDynamo({CONTROL.BULK_JOBS_TABLE: jobs, CONTROL.BULK_RECIPIENTS_TABLE: recipients,
                     WORKER.CONTACTS_TABLE: contacts})
    return db, jobs, recipients


class BulkRecipientIndex(unittest.TestCase):
    def setUp(self):
        self.db, self.jobs, self.recipients = seed()
        self.s3, self.sqs = FakeS3(), FakeSQS()
        CONTROL.dynamodb, CONTROL.s3, CONTROL.sqs = self.db, self.s3, self.sqs
        CONTROL.BULK_QUEUE_URL = "https://sqs.invalid/q"
        WORKER.dynamodb = self.db
        WORKER.SEND_MODE = "LIVE"
        WORKER.RATE_LIMIT_PER_SECOND = 10_000
        WORKER.check_rate_limit = lambda *a, **k: True
        self.sends = []
        WORKER._send_whatsapp = lambda phone, *a, **k: self.sends.append(phone)

    def control(self, action):
        event = {"requestContext": {}, "httpMethod": "PUT", "pathParameters": {"jobId": "J1"},
                 "body": json.dumps({"action": action})}
        event["requestContext"] = {}
        return json.loads(CONTROL.handler({"pathParameters": {"jobId": "J1"},
                                           "body": json.dumps({"action": action})}, None)["body"])

    def test_report_prefix_is_private_even_with_public_override(self):
        self.assertEqual(CONTROL.REPORT_PREFIX, "secure/d/internal/operations/bulk-reports/")

    def test_pending_recipients_use_index_all_pages_and_only_this_job(self):
        pending = CONTROL._get_pending_recipients("J1")
        self.assertEqual(sorted(p["recipientId"] for p in pending), [f"J1-{i}" for i in range(5)])
        self.assertTrue(self.recipients.queries and set(self.recipients.queries) == {"jobId"})

    def test_mixed_case_pending_is_selected(self):
        self.recipients.items["J1-0"]["status"] = "PENDING"
        self.assertEqual(len(CONTROL._get_pending_recipients("J1")), 5)

    def test_worker_sends_each_recipient_once_and_completes(self):
        result = WORKER._process_job({"jobId": "J1"}, "t")
        self.assertEqual(result["status"], "completed")
        self.assertEqual(len(self.sends), 5)
        again = WORKER._process_job({"jobId": "J1"}, "t2")  # SQS redelivery / second chunk
        self.assertEqual(again["status"], "skipped")
        self.assertEqual(len(self.sends), 5)
        self.assertEqual({r["status"] for k, r in self.recipients.items.items() if k.startswith("J1")}, {"sent"})
        self.assertEqual(int(self.jobs.items["J1"]["sentCount"]), 5)

    def test_claim_blocks_a_concurrent_second_worker(self):
        self.assertTrue(WORKER._claim_recipient(self.recipients, "J1-0"))
        self.assertFalse(WORKER._claim_recipient(self.recipients, "J1-0"))

    def test_pause_stops_worker_and_resume_requeues_only_unsent(self):
        sent_before_pause = []

        def send_then_pause(phone, *a, **k):
            sent_before_pause.append(phone)
            if len(sent_before_pause) == 2:
                self.jobs.items["J1"]["status"] = "paused"
        WORKER._send_whatsapp = send_then_pause
        result = WORKER._process_job({"jobId": "J1"}, "t")
        self.assertEqual(result["status"], "paused")
        self.assertEqual(self.jobs.items["J1"]["status"], "paused")
        self.assertEqual(len(sent_before_pause), 2)
        body = self.control("resume")
        self.assertEqual(body["status"], "pending")
        requeued = [r["recipientId"] for m in self.sqs.sent for r in m["recipients"]]
        self.assertEqual(sorted(requeued), ["J1-2", "J1-3", "J1-4"])

    def test_cancel_marks_pending_writes_private_report_and_survives_worker(self):
        self.recipients.items["J1-0"]["status"] = "sent"
        self.recipients.items["J1-1"]["status"] = "sending"  # claimed by a worker
        body = self.control("cancel")
        self.assertEqual(body["status"], "cancelled")
        statuses = {k: r["status"] for k, r in self.recipients.items.items() if k.startswith("J1")}
        self.assertEqual(statuses, {"J1-0": "sent", "J1-1": "sending", "J1-2": "cancelled",
                                    "J1-3": "cancelled", "J1-4": "cancelled"})
        self.assertEqual(self.recipients.items["J2-0"]["status"], "pending")
        self.assertEqual(len(self.s3.puts), 1)
        self.assertTrue(self.s3.puts[0]["Key"].startswith("secure/d/internal/operations/bulk-reports/"))
        report = json.loads(self.s3.puts[0]["Body"])
        self.assertEqual((report["sentCount"], report["cancelledCount"]), (1, 3))
        WORKER._process_job({"jobId": "J1"}, "t")
        self.assertEqual(self.jobs.items["J1"]["status"], "cancelled")
        self.assertEqual(self.sends, [])

    def test_state_transitions_are_case_insensitive(self):
        self.jobs.items["J1"]["status"] = "IN_PROGRESS"
        self.assertEqual(self.control("pause")["status"], "paused")
        self.jobs.items["J1"]["status"] = "COMPLETED"
        resp = CONTROL.handler({"pathParameters": {"jobId": "J1"}, "body": json.dumps({"action": "cancel"})}, None)
        self.assertEqual(resp["statusCode"], 400)

    def test_delete_removes_every_page_of_recipients(self):
        CONTROL._delete_job("J1", "t")
        self.assertFalse([k for k in self.recipients.items if k.startswith("J1")])
        self.assertIn("J2-0", self.recipients.items)


if __name__ == "__main__":
    unittest.main(verbosity=1)
