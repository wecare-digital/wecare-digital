#!/usr/bin/env python3
"""Offline checks for the bulk-job data model (no AWS, no sends).

Loads the real bulk-worker, bulk-job-control and bulk-job-create handlers and swaps
their DynamoDB resource for an in-memory fake that pages queries, honours the
condition expressions the handlers use, and rejects a base-table query on `jobId`
the way DynamoDB does. Sends are replaced by a recorder.

Asserts:
- each chunk sends only its own recipients, and a redelivered chunk sends nothing;
- every contact is sent exactly once across all chunks, and the job completes with
  atomic counts;
- a paused or cancelled job sends nothing; cancel moves only pending rows;
- resume re-enqueues only pending rows, with row ids the worker can claim;
- legacy uppercase PENDING rows are still claimable;
- per-job reads use the jobId-index GSI and follow every page.

Usage: python scripts/test_bulk_job_model.py
"""
from __future__ import annotations

import copy
import importlib.util
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FUNCTIONS = ROOT / "amplify" / "functions"
sys.path.insert(0, str(FUNCTIONS / "shared"))
os.environ.setdefault("AWS_REGION", "us-east-1")
os.environ.setdefault("AWS_DEFAULT_REGION", "us-east-1")
os.environ.setdefault("AWS_ACCESS_KEY_ID", "offline")
os.environ.setdefault("AWS_SECRET_ACCESS_KEY", "offline")

PAGE = 30  # small page size so pagination is exercised


class ConditionalCheckFailedException(Exception):
    pass


class ValidationException(Exception):
    pass


def _resolve(token: str, names: dict, values: dict):
    token = token.strip()
    if token.startswith(":"):
        return ("v", values[token])
    return ("a", names.get(token, token))


def _eval_condition(expr: str, item: dict, names: dict, values: dict) -> bool:
    for clause in re.split(r"\s+AND\s+", expr.strip()):
        exists = re.fullmatch(r"attribute_exists\(([^)]+)\)", clause.strip())
        if exists:
            if names.get(exists.group(1), exists.group(1)) not in item:
                return False
            continue
        m = re.fullmatch(r"(\S+)\s+IN\s+\((.*)\)", clause.strip())
        if m:
            attr = _resolve(m.group(1), names, values)[1]
            options = [values[t.strip()] for t in m.group(2).split(",")]
            if item.get(attr) not in options:
                return False
            continue
        m = re.fullmatch(r"(\S+)\s*=\s*(\S+)", clause.strip())
        if not m:
            raise AssertionError(f"fake cannot evaluate condition {clause!r}")
        attr = _resolve(m.group(1), names, values)[1]
        if item.get(attr) != values[m.group(2)]:
            return False
    return True


def _apply_update(expr: str, item: dict, names: dict, values: dict) -> None:
    for part in re.split(r"\s+(?=SET\s|ADD\s|REMOVE\s)", expr.strip()):
        verb, body = part.split(None, 1)
        for assignment in body.split(","):
            assignment = assignment.strip()
            if verb == "SET":
                left, right = [x.strip() for x in assignment.split("=")]
                item[_resolve(left, names, values)[1]] = values[right]
            elif verb == "ADD":
                left, right = assignment.split()
                attr = _resolve(left, names, values)[1]
                item[attr] = item.get(attr, 0) + values[right]
            else:
                raise AssertionError(f"fake does not support {verb}")


class FakeTable:
    def __init__(self, name: str, gsis=()):
        self.name, self.items, self.gsis = name, {}, set(gsis)
        self.query_calls = []

    def get_item(self, Key, **_):
        item = self.items.get(Key["id"])
        return {"Item": copy.deepcopy(item)} if item else {}

    def put_item(self, Item):
        self.items[Item["id"]] = copy.deepcopy(Item)

    def delete_item(self, Key, ConditionExpression=None, ExpressionAttributeNames=None, ExpressionAttributeValues=None):
        if ConditionExpression and not _eval_condition(ConditionExpression, self.items.get(Key["id"], {}),
                ExpressionAttributeNames or {}, ExpressionAttributeValues or {}):
            raise ConditionalCheckFailedException("The conditional request failed")
        self.items.pop(Key["id"], None)

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues,
                    ExpressionAttributeNames=None, ConditionExpression=None, ReturnValues=None):
        names = ExpressionAttributeNames or {}
        item = copy.deepcopy(self.items.get(Key["id"], {"id": Key["id"]}))
        if ConditionExpression and not _eval_condition(ConditionExpression, item, names,
                                                       ExpressionAttributeValues):
            raise ConditionalCheckFailedException("The conditional request failed")
        _apply_update(UpdateExpression, item, names, ExpressionAttributeValues)
        self.items[Key["id"]] = item
        return {"Attributes": copy.deepcopy(item)} if ReturnValues == "ALL_NEW" else {}

    def query(self, KeyConditionExpression, IndexName=None, FilterExpression=None,
              ExclusiveStartKey=None, **_):
        if not isinstance(KeyConditionExpression, str):
            attr, value = KeyConditionExpression.get_expression()["values"]
            attr = attr.name
        else:
            attr, value = "jobId", None
        if attr != "id" and IndexName not in self.gsis:
            raise ValidationException("Query condition missed key schema element: id")
        self.query_calls.append(IndexName)
        rows = sorted((i for i in self.items.values() if i.get(attr) == value), key=lambda i: i["id"])
        start = 0
        if ExclusiveStartKey:
            start = next(n for n, r in enumerate(rows) if r["id"] == ExclusiveStartKey["id"]) + 1
        page = rows[start:start + PAGE]
        if FilterExpression is not None:
            f_attr, f_value = FilterExpression.get_expression()["values"]
            page = [r for r in page if r.get(f_attr.name) == f_value]
        out = {"Items": copy.deepcopy(page)}
        if start + PAGE < len(rows):
            out["LastEvaluatedKey"] = {"id": rows[start + PAGE - 1]["id"]}
        return out

    def scan(self, **_):
        raise AssertionError("per-job reads must not scan")

    def batch_writer(self):
        table = self

        class _Writer:
            def __enter__(self):
                return table

            def __exit__(self, *exc):
                return False
        return _Writer()


class FakeTransactionClient:
    def __init__(self, tables):
        self.tables = tables

    def transact_write_items(self, TransactItems):
        from boto3.dynamodb.types import TypeDeserializer
        de = TypeDeserializer()
        staging = copy.deepcopy(self.tables)
        for idx, item in enumerate(TransactItems):
            update = copy.deepcopy(item["Update"])
            table = staging[update.pop("TableName")]
            for field in ("Key", "ExpressionAttributeValues"):
                update[field] = {key: de.deserialize(value) for key, value in update[field].items()}
            try:
                table.update_item(**update)
            except ConditionalCheckFailedException:
                from botocore.exceptions import ClientError
                reasons = [{"Code": "None"} for _ in TransactItems]
                reasons[idx] = {"Code": "ConditionalCheckFailed"}
                raise ClientError({"Error": {"Code": "TransactionCanceledException", "Message": "fixture"},
                                   "CancellationReasons": reasons}, "TransactWriteItems") from None
        for name, table in staging.items():
            self.tables[name].items = table.items


class FakeResource:
    def __init__(self, tables):
        self.tables = tables

    def Table(self, name):
        return self.tables[name]


os.environ["REPORT_PREFIX"] = "o/stream/media/reports/"  # the old public live value must be ignored


def load(name: str, folder: str):
    spec = importlib.util.spec_from_file_location(name, FUNCTIONS / "operations" / folder / "handler.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


worker = load("bulk_worker_handler", "bulk-worker")
control = load("bulk_control_handler", "bulk-job-control")
create = load("bulk_create_handler", "bulk-job-create")
from lambda_utils import bulk_jobs  # noqa: E402

JOBS, RECIPIENTS, CONTACTS = (worker.BULK_JOBS_TABLE, worker.BULK_RECIPIENTS_TABLE,
                              worker.CONTACTS_TABLE)


def fresh(total: int, status: str = "in_progress", recipient_status: str = "pending", gsi: bool = True):
    tables = {JOBS: FakeTable(JOBS), CONTACTS: FakeTable(CONTACTS),
              RECIPIENTS: FakeTable(RECIPIENTS, gsis=["jobId-index"] if gsi else [])}
    job_id = "job-1"
    tables[JOBS].put_item({"id": job_id, "jobId": job_id, "status": status, "channel": "WHATSAPP",
                           "totalRecipients": total, "sentCount": 0, "failedCount": 0,
                           "templateName": "t", "phoneNumberId": "p"})
    for idx in range(total):
        tables[CONTACTS].put_item({"id": f"c{idx}", "phone": f"+91900000{idx:04d}"})
        tables[RECIPIENTS].put_item({"id": bulk_jobs.recipient_id(job_id, idx), "jobId": job_id,
                                     "recipientId": bulk_jobs.recipient_id(job_id, idx),
                                     "contactId": f"c{idx}", "status": recipient_status})
    resource = FakeResource(tables)
    for module in (worker, control, create):
        module.dynamodb = resource
    worker.outcome_client = FakeTransactionClient(tables)
    worker.claim_client = FakeTransactionClient(tables)
    sends = []
    worker.SEND_MODE = "LIVE"
    worker.BULK_DISPATCH_APPROVED = True
    worker.check_rate_limit = lambda *a, **k: True
    worker._send_whatsapp = lambda phone, *a, **k: sends.append(phone)
    worker.time.sleep = lambda *_: None
    return tables, job_id, sends


def chunk_messages(job_id: str, total: int):
    """The messages bulk-job-create enqueues: no ids, integer chunkIndex."""
    size = bulk_jobs.CHUNK_SIZE
    return [{"jobId": job_id, "chunkIndex": n,
             "recipients": [{"contactId": f"c{i}"} for i in range(n * size, min(total, (n + 1) * size))]}
            for n in range((total + size - 1) // size)]


def run(body):
    return worker._process_job(json.loads(json.dumps(body)), "test")


def check(cond: bool, label: str):
    if not cond:
        raise AssertionError(label)
    print(f"ok  {label}")


def test_chunks_send_once():
    tables, job_id, sends = fresh(250, status="pending")
    msgs = chunk_messages(job_id, 250)
    first = run(msgs[0])
    check(first["sent"] == 100 and len(sends) == 100, "chunk 0 sends only its 100 recipients")
    check(run(msgs[0])["sent"] == 0 and len(sends) == 100, "redelivered chunk 0 sends nothing")
    run(msgs[2])
    run(msgs[1])
    check(len(sends) == 250 and len(set(sends)) == 250, "every contact sent exactly once")
    job = tables[JOBS].items[job_id]
    check(job["sentCount"] == 250 and job["status"] == "completed", "job completed with atomic counts")
    check(all(r["status"] == "sent" for r in tables[RECIPIENTS].items.values()), "all rows sent")
    check(set(tables[RECIPIENTS].query_calls) <= {"jobId-index"}, "no base-table jobId query")


def test_paused_and_cancelled_send_nothing():
    for state in ("paused", "cancelled", "PAUSED"):
        tables, job_id, sends = fresh(5, status=state)
        result = run(chunk_messages(job_id, 5)[0])
        check(result["status"] == "skipped" and not sends, f"{state} job sends nothing")
        check(all(r["status"] == "pending" for r in tables[RECIPIENTS].items.values()),
              f"{state} job leaves rows pending")


def test_cancel_then_report():
    tables, job_id, sends = fresh(65)
    tables[RECIPIENTS].items[f"{job_id}-0"]["status"] = "sent"
    tables[RECIPIENTS].items[f"{job_id}-1"]["status"] = "sending"
    puts = []
    control.s3.put_object = lambda **kw: puts.append(kw)
    result = control._cancel_job(job_id, tables[JOBS].items[job_id], "test")
    statuses = [r["status"] for r in tables[RECIPIENTS].items.values()]
    check(result["status"] == "cancelled", "cancel succeeds through the GSI")
    check(statuses.count("cancelled") == 63 and statuses.count("sent") == 1
          and statuses.count("sending") == 1, "cancel moves only pending rows (all pages)")
    report = json.loads(puts[0]["Body"])
    check(report["sentCount"] == 1 and report["cancelledCount"] == 63 and "recipients" not in report,
          "partial report counts every page")
    check(puts[0]["Key"].startswith("secure/d/internal/operations/bulk-reports/"),
          "partial report (contact ids, errors) is written under the CloudFront-denied private root")
    run(chunk_messages(job_id, 65)[0])
    check(not sends, "chunk after cancel sends nothing")


def test_resume_only_pending():
    tables, job_id, sends = fresh(40, status="paused")
    for idx in range(10):
        tables[RECIPIENTS].items[f"{job_id}-{idx}"]["status"] = "sent"
    tables[JOBS].items[job_id]["sentCount"] = 10  # counted when they were sent
    queued = []
    control.BULK_QUEUE_URL = "https://sqs.invalid/q"
    control.sqs.send_message = lambda **kw: queued.append(json.loads(kw["MessageBody"]))
    result = control._resume_job(job_id, tables[JOBS].items[job_id], "test")
    check(result["status"] == "pending" and len(queued) == 1 and len(queued[0]["recipients"]) == 30,
          "resume re-enqueues only the 30 pending rows")
    check(queued[0]["phoneNumberId"] == "p", "resume carries the job's sender")
    run(queued[0])
    check(len(sends) == 30, "resumed chunk sends the 30 pending recipients")
    run(chunk_messages(job_id, 40)[0])
    check(len(sends) == 30, "late original chunk after resume sends nothing more")
    check(tables[JOBS].items[job_id]["status"] == "completed", "resumed job completes")


def test_legacy_uppercase_rows():
    tables, job_id, sends = fresh(3, recipient_status="PENDING")
    run(chunk_messages(job_id, 3)[0])
    check(len(sends) == 3, "legacy uppercase PENDING rows are claimed")


def test_message_without_chunk_falls_back():
    tables, job_id, sends = fresh(45)
    tables[RECIPIENTS].items[f"{job_id}-3"]["status"] = "sent"
    run({"jobId": job_id})
    check(len(sends) == 44, "message without recipients sends the job's pending rows once")
    run({"jobId": job_id})
    check(len(sends) == 44, "repeat sends nothing")


def test_missing_index_fails_closed():
    tables, job_id, sends = fresh(5, gsi=False)
    try:
        run({"jobId": job_id})
    except ValidationException:
        pass
    check(not sends, "without the GSI the fallback read fails and nothing is sent")


def test_create_stats():
    tables, job_id, _ = fresh(70)
    tables[RECIPIENTS].items[f"{job_id}-0"]["status"] = "sent"
    tables[RECIPIENTS].items[f"{job_id}-1"]["status"] = "FAILED"
    stats = create._get_recipient_stats(job_id)
    check(stats["pendingCount"] == 68 and stats["sentCount"] == 1 and stats["failedCount"] == 1,
          "create stats read every page through the GSI")
    check(create.CHUNK_SIZE == bulk_jobs.CHUNK_SIZE, "create and worker share the chunk size")


def test_race_and_retry_fail_closed():
    tables, job_id, sends = fresh(2, status="completed")
    check(control._pause_job(job_id, "test")["status"] == "conflict", "stale pause cannot reopen completed job")
    check(control._resume_job(job_id, tables[JOBS].items[job_id], "test")["status"] in ("error", "conflict"), "stale resume cannot reopen completed job")
    check(control._cancel_job(job_id, tables[JOBS].items[job_id], "test")["status"] == "conflict", "stale cancel cannot overwrite completed job")
    check(not sends, "stale controls never send")
    tables, job_id, sends = fresh(2, status="paused")
    control.BULK_QUEUE_URL = "https://sqs.invalid/q"
    def fail(**_):
        raise RuntimeError("synthetic queue failure")
    control.sqs.send_message = fail
    check(control._resume_job(job_id, tables[JOBS].items[job_id], "test")["status"] == "error", "failed enqueue is not reported as success")
    check(tables[JOBS].items[job_id]["status"] == "paused", "failed resume leaves retryable paused job")
    check(not sends, "failed resume did not send")


def test_report_privacy_and_cancel_failure():
    tables, job_id, sends = fresh(3)
    tables[RECIPIENTS].items[f"{job_id}-0"].update({"status": "failed", "errorDetails": "bad +919000000000"})
    puts = []
    control.s3.put_object = lambda **kw: puts.append(kw)
    control._cancel_job(job_id, tables[JOBS].items[job_id], "test")
    body = puts[0]["Body"]
    check("c0" not in body and "9000000" not in body and "errorDetails" not in body,
          "report holds no contact ids, phones or error text")
    tables, job_id, sends = fresh(3)
    saved = control._cancel_pending_recipients
    control._cancel_pending_recipients = lambda _j: 0  # simulate cancellation that did not land
    try:
        check(control._cancel_job(job_id, tables[JOBS].items[job_id], "test")["status"] == "error",
              "cancel with rows still pending is not reported as success")
    finally:
        control._cancel_pending_recipients = saved
    check(not sends, "failed cancel sent nothing")

def test_dispatch_gate_and_status_case():
    tables, job_id, sends = fresh(2)
    worker.BULK_DISPATCH_APPROVED = False
    check("error" in run(chunk_messages(job_id, 2)[0]) and not sends, "unapproved dispatch sends nothing")
    check(all(r["status"] == "pending" for r in tables[RECIPIENTS].items.values()), "unapproved dispatch claims nothing")
    check(worker.BULK_DISPATCH_APPROVED is False and os.environ.get("BULK_DISPATCH_APPROVED") is None,
          "gate defaults off")
    worker.BULK_DISPATCH_APPROVED = True
    tables, job_id, sends = fresh(2, status="IN_PROGRESS", recipient_status="PENDING")
    run(chunk_messages(job_id, 2)[0])
    check(len(sends) == 2 and all(r["status"] == "sent" for r in tables[RECIPIENTS].items.values()),
          "uppercase legacy job and rows are processed and rewritten lowercase")
    check(bulk_jobs.norm(" PENDING ") == "pending", "norm lowercases")

def test_report_failure_and_terminal_delete():
    tables, job_id, sends = fresh(2)
    def fail(**_):
        raise RuntimeError("synthetic report failure")
    control.s3.put_object = fail
    try:
        control._cancel_job(job_id, tables[JOBS].items[job_id], "test")
    except RuntimeError:
        pass
    else:
        raise AssertionError("report failure was swallowed")
    check(tables[JOBS].items[job_id]["status"] == "cancelled", "cancel is durable and report can be retried")
    puts = []
    control.s3.put_object = lambda **kw: puts.append(kw)
    check(control._cancel_job(job_id, tables[JOBS].items[job_id], "test")["status"] == "cancelled" and len(puts) == 1, "retry repairs private report")
    check(control._delete_job(job_id, "test")["deleted"], "terminal job deletion completes")
    tables, job_id, sends = fresh(2)
    check(not control._delete_job(job_id, "test")["deleted"], "running job deletion refused")
    check(job_id in tables[JOBS].items and len(tables[RECIPIENTS].items) == 2, "running job retained")


def test_sqs_failure_is_not_acknowledged():
    tables, job_id, sends = fresh(2, gsi=False)
    try:
        worker.handler({"Records": [{"body": json.dumps({"jobId": job_id})}]}, None)
    except ValidationException:
        pass
    else:
        raise AssertionError("SQS storage failure incorrectly acknowledged")
    check(not sends, "failed batch sends nothing")
    tables, job_id, sends = fresh(2)
    event = {"Records": [{"body": json.dumps(chunk_messages(job_id, 2)[0])}]}
    worker.handler(event, None)
    worker.handler(event, None)
    check(len(sends) == 2, "successful batch replay does not resend")


def test_bulk_worker_uses_job_and_fails_closed():
    tables, job_id, sends = fresh(2)
    captured = []
    worker._send_whatsapp = lambda phone, sender, template, params, content, *rest: captured.append((sender, template, content))
    body = chunk_messages(job_id, 2)[0]
    body.update({"channel": "SMS", "phoneNumberId": "wrong", "templateName": "unapproved", "content": "override"})
    run(body)
    check(captured == [("p", "t", ""), ("p", "t", "")], "queue cannot override approved fields")
    tables, job_id, sends = fresh(2)
    worker.check_rate_limit = lambda *a, **k: False
    try:
        run(chunk_messages(job_id, 2)[0])
    except RuntimeError:
        pass
    else:
        raise AssertionError("exhausted rate limit was acknowledged")
    check(not sends and all(row["status"] == "pending" for row in tables[RECIPIENTS].items.values()),
          "rate denial does not claim or send")
    tables, job_id, sends = fresh(2)
    worker.SEND_MODE = "SIMULATION"
    check("error" in run(chunk_messages(job_id, 2)[0]) and not sends, "disabled delivery never counts a sent row")
    tables, job_id, sends = fresh(2)
    try:
        run({"jobId": job_id, "recipients": []})
    except ValueError:
        pass
    else:
        raise AssertionError("empty explicit chunk fell through to entire job")
    check(not sends, "empty chunk cannot send the entire job")


def test_bulk_outcome_transaction_and_uncertain_delivery():
    tables, job_id, sends = fresh(1)
    class BrokenTransaction:
        def transact_write_items(self, **_):
            raise RuntimeError("synthetic transaction error")
    worker.outcome_client = BrokenTransaction()
    try:
        run(chunk_messages(job_id, 1)[0])
    except RuntimeError:
        pass
    else:
        raise AssertionError("failed transaction acknowledged")
    check(len(sends) == 1 and tables[JOBS].items[job_id]["sentCount"] == 0
          and tables[RECIPIENTS].items[job_id + "-0"]["status"] == "sending",
          "transaction failure leaves uncertain claim, no split count")
    worker.outcome_client = FakeTransactionClient(tables)
    run(chunk_messages(job_id, 1)[0])
    check(len(sends) == 1, "uncertain outcome cannot resend on redelivery")
    tables, job_id, sends = fresh(1)
    def uncertain(*args, **kwargs):
        sends.append("attempted")
        raise worker.DeliveryUncertain("synthetic timeout")
    worker._send_whatsapp = uncertain
    try:
        run(chunk_messages(job_id, 1)[0])
    except worker.DeliveryUncertain:
        pass
    else:
        raise AssertionError("uncertain provider outcome counted as terminal")
    check(tables[RECIPIENTS].items[job_id + "-0"]["status"] == "sending"
          and tables[JOBS].items[job_id]["sentCount"] == 0, "ambiguous delivery remains unconfirmed")
    run(chunk_messages(job_id, 1)[0])
    check(len(sends) == 1, "provider timeout never triggers a repeat send")


_REAL_ELIGIBLE_RECIPIENTS = create._eligible_recipients


def test_bulk_create_queue_failure():
    tables, job_id, sends = fresh(1, status="pending")
    create.BULK_QUEUE_URL = "https://sqs.invalid/q"
    def fail(**_):
        raise RuntimeError("synthetic queue failure")
    create.sqs.send_message = fail
    create._sender_waba = lambda *_: "waba-fixture"
    create._approved_template = lambda *_: {"category": "UTILITY"}
    create._eligible_recipients = lambda rows, *args: (rows, {"droppedOptedOut": 0, "droppedUnknownContacts": 0})
    response = create._create_job({"recipients": [{"contactId": "c0"}], "templateName": "approved"}, "test", "fixture")
    data = json.loads(response["body"])
    check(response["statusCode"] == 503 and data["status"] == "paused"
          and tables[JOBS].items[data["jobId"]]["status"] == "paused", "incomplete enqueue returns recoverable job")
    check(not sends, "creation failure never sends")
    tables, job_id, sends = fresh(1, status="pending")
    def fast_worker(**_):
        tables[JOBS].items[job_id]["status"] = "completed"
    create.sqs.send_message = fast_worker
    create._enqueue_job(job_id, "WHATSAPP", "", "approved", [], "p", [{"contactId": "c0"}])
    check(tables[JOBS].items[job_id]["status"] == "completed", "enqueue cannot resurrect completed job")
    create.BULK_QUEUE_URL = ""
    before = len(tables[JOBS].items)
    response = create._create_job({"recipients": [{"contactId": "c0"}], "templateName": "approved"}, "test", "fixture")
    check(response["statusCode"] == 503 and len(tables[JOBS].items) == before, "missing queue rejects before creation")


def test_pause_during_rate_limit_prevents_claim():
    for stop in ("paused", "cancelled"):
        tables, job_id, sends = fresh(1)
        def stop_during_limit(*a, **kw):
            tables[JOBS].items[job_id]["status"] = stop
            return True
        worker.check_rate_limit = stop_during_limit
        result = run(chunk_messages(job_id, 1)[0])
        check(result["status"] == stop and not sends, "halt during limiter cannot start a new send")
        check(tables[RECIPIENTS].items[job_id + "-0"]["status"] == "pending",
              "halt and claim transaction is atomic")

    tables, job_id, sends = fresh(1)
    class BrokenClaim:
        def transact_write_items(self, **_):
            raise RuntimeError("synthetic uncertain claim")
    worker.claim_client = BrokenClaim()
    try:
        run(chunk_messages(job_id, 1)[0])
    except RuntimeError:
        pass
    else:
        raise AssertionError("uncertain claim incorrectly acknowledged")
    check(not sends, "unknown claim outcome cannot send")


def test_bulk_scheduling_and_duplicate_recipient_guard():
    tables, job_id, sends = fresh(1)
    before = len(tables[JOBS].items)
    def forbidden(*args, **kwargs):
        raise AssertionError("invalid job touched provider or recipient lookup")
    create._approved_template = forbidden
    create._eligible_recipients = _REAL_ELIGIBLE_RECIPIENTS  # earlier tests stub it; pytest runs them in file order
    response = create._create_job({"recipients": [{"contactId": "c0"}],
                                   "templateName": "approved", "scheduledAt": 1234567890}, "test", "fixture")
    check(response["statusCode"] == 400 and len(tables[JOBS].items) == before,
          "unsupported scheduled bulk job rejected before provider or persistence")
    response = create._create_job({"recipients": [{"contactId": "c0"}],
                                   "templateName": "approved", "templateParams": {"bad": "shape"}}, "test", "fixture")
    check(response["statusCode"] == 400 and len(tables[JOBS].items) == before,
          "invalid template parameters rejected before provider or persistence")
    rows, dropped = create._eligible_recipients(
        [{"contactId": "c0"}, {"contactId": "c0"}, {"contactId": "missing"}], "WHATSAPP", "UTILITY")
    check(len(rows) == 1 and dropped["droppedDuplicateContacts"] == 1
          and dropped["droppedUnknownContacts"] == 1, "canonical contact duplicates removed")
    tables, job_id, sends = fresh(1, status="scheduled")
    control.s3.put_object = lambda **kw: None
    result = control._cancel_job(job_id, tables[JOBS].items[job_id], "test")
    check(result["status"] == "cancelled" and not sends, "legacy stranded scheduled job is cancellable")


def main() -> int:
    for test in (test_report_privacy_and_cancel_failure, test_dispatch_gate_and_status_case, test_chunks_send_once, test_paused_and_cancelled_send_nothing, test_cancel_then_report,
                 test_resume_only_pending, test_legacy_uppercase_rows,
                 test_message_without_chunk_falls_back, test_missing_index_fails_closed, test_create_stats,
                 test_race_and_retry_fail_closed, test_report_failure_and_terminal_delete,
                 test_sqs_failure_is_not_acknowledged, test_bulk_worker_uses_job_and_fails_closed,
                 test_bulk_outcome_transaction_and_uncertain_delivery, test_pause_during_rate_limit_prevents_claim,
                 test_bulk_scheduling_and_duplicate_recipient_guard, test_bulk_create_queue_failure):
        test()
    print("bulk job model: all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
