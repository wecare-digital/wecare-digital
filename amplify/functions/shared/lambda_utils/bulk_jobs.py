"""Shared bulk-job data model: recipient lookup, status vocabulary and send claims.

Why this exists
---------------
`stack-wecare-digital-BulkRecipientsTable` is keyed by `id` alone. The control and
worker Lambdas queried it with `KeyConditionExpression jobId = ...`, which DynamoDB
rejects (jobId is not a key), so pause, resume, cancel, delete, reports and the
worker's recipient read could never succeed. The three Lambdas also disagreed on
status case (create/control wrote lowercase, the worker read and wrote uppercase),
and every SQS chunk made the worker process the whole job, which would have sent
each message once per chunk as soon as the query worked.

The model, after this change:
- Recipient rows keep `id = f"{jobId}-{index}"`; the `jobId-index` GSI (HASH jobId, RANGE recipientId,
  projection ALL) serves per-job reads.
- One lowercase status vocabulary, shared by all three Lambdas.
- The worker sends only the recipients in its own chunk and claims each one with a
  conditional write (`pending` -> `sending`) before sending, so SQS redelivery,
  duplicate chunks and resume cannot send twice. A crash after the claim leaves the
  row `sending`: at most once, never twice.
"""
from __future__ import annotations

from typing import Any, Dict, Iterable, List, Optional

from boto3.dynamodb.conditions import Attr, Key
from boto3.dynamodb.types import TypeSerializer
from botocore.exceptions import ClientError

RECIPIENTS_JOB_INDEX = "jobId-index"
CHUNK_SIZE = 100  # recipients per SQS message; bulk-job-create uses the same value
# Senders the worker can dispatch from. bulk-job-create admits only these, so it can never
# create a job whose every recipient the worker would then fail as "Unknown WhatsApp sender".
SENDER_META_PHONE = {
    'phone-number-id-waba1-direct-1016149501586345': '1016149501586345',
    'phone-number-id-waba-t-direct-1055232054343117': '1055232054343117',
}

# Job statuses
JOB_SCHEDULED = "scheduled"  # legacy only: no bulk dispatcher
JOB_PENDING = "pending"
JOB_IN_PROGRESS = "in_progress"
JOB_PAUSED = "paused"
JOB_CANCELLED = "cancelled"
JOB_COMPLETED = "completed"
JOB_FAILED = "failed"
JOB_RUNNABLE = frozenset({JOB_PENDING, JOB_IN_PROGRESS})
JOB_HALTED = frozenset({JOB_PAUSED, JOB_CANCELLED, JOB_COMPLETED, JOB_FAILED})

# Recipient statuses
R_PENDING = "pending"
R_SENDING = "sending"
R_SENT = "sent"
R_FAILED = "failed"
R_CANCELLED = "cancelled"


def norm(status: Any) -> str:
    """Rows written before this change may carry uppercase values."""
    return str(status or "").strip().lower()


def recipient_id(job_id: str, index: int) -> str:
    return f"{job_id}-{index}"


def query_job_recipients(table, job_id: str, status: Optional[str] = None) -> List[Dict[str, Any]]:
    """Every recipient row for a job (optionally one status), across all pages."""
    kwargs: Dict[str, Any] = {
        "IndexName": RECIPIENTS_JOB_INDEX,
        "KeyConditionExpression": Key("jobId").eq(job_id),
    }
    if status:
        kwargs["FilterExpression"] = Attr("status").eq(status)
    items: List[Dict[str, Any]] = []
    while True:
        page = table.query(**kwargs)
        items.extend(page.get("Items", []))
        last = page.get("LastEvaluatedKey")
        if not last:
            return items
        kwargs["ExclusiveStartKey"] = last


def chunk_recipient_ids(job_id: str, body: Dict[str, Any]) -> Optional[List[str]]:
    """Recipient ids this SQS message covers, or None when the message names no chunk.

    Create enqueues `recipients` (no ids) with an integer `chunkIndex`; ids follow from
    the global index. Resume enqueues `[{recipientId, contactId}]`.
    """
    if "recipients" not in body:
        return None  # historical replay without chunk metadata
    recipients = body["recipients"]
    if not isinstance(recipients, list) or not recipients:
        raise ValueError("Explicit bulk chunk must contain recipients")
    chunk = body.get("chunkIndex")
    ids: List[str] = []
    for offset, entry in enumerate(recipients):
        if not isinstance(entry, dict):
            raise ValueError("Invalid bulk recipient entry")
        rid = entry.get("recipientId")
        if not rid and type(chunk) is int and chunk >= 0:
            rid = recipient_id(job_id, chunk * CHUNK_SIZE + offset)
        if not isinstance(rid, str) or not rid.startswith(job_id + "-"):
            raise ValueError("Invalid or foreign bulk recipient id")
        ids.append(rid)
    return ids


def claim_recipient(client, jobs_table: str, recipients_table, job_id: str,
                    rid: str, now: int) -> Optional[Dict[str, Any]]:
    """Atomically claim only while the parent job is runnable.

    Updating the parent's timestamp and claiming the child in one transaction
    linearizes the claim with pause/cancel. Both operations use the existing
    UpdateItem grants; no additional IAM privileges are required. A claim that
    committed before pause/cancel may still finish, but no new claim can commit
    afterward. An uncertain transaction response must never trigger a send.
    """
    serializer = TypeSerializer()

    def values(data):
        return {key: serializer.serialize(value) for key, value in data.items()}

    states = sorted(JOB_RUNNABLE | {state.upper() for state in JOB_RUNNABLE})
    placeholders = {f":j{i}": state for i, state in enumerate(states)}
    try:
        client.transact_write_items(TransactItems=[
            {"Update": {"TableName": jobs_table, "Key": values({"id": job_id}),
                        "UpdateExpression": "SET updatedAt = :now",
                        "ConditionExpression": f"#s IN ({', '.join(placeholders)})",
                        "ExpressionAttributeNames": {"#s": "status"},
                        "ExpressionAttributeValues": values({":now": now, **placeholders})}},
            {"Update": {"TableName": recipients_table.name, "Key": values({"id": rid}),
                        "UpdateExpression": "SET #s = :sending, claimedAt = :now, updatedAt = :now",
                        "ConditionExpression": "jobId = :job AND #s IN (:pending, :legacy)",
                        "ExpressionAttributeNames": {"#s": "status"},
                        "ExpressionAttributeValues": values({
                            ":sending": R_SENDING, ":pending": R_PENDING, ":legacy": "PENDING",
                            ":job": job_id, ":now": now,
                        })}},
        ])
    except ClientError as exc:
        reasons = [reason.get("Code") for reason in exc.response.get("CancellationReasons", [])]
        if (exc.response.get("Error", {}).get("Code") == "TransactionCanceledException"
                and len(reasons) == 2 and "ConditionalCheckFailed" in reasons
                and all(reason in ("None", "ConditionalCheckFailed") for reason in reasons)):
            return None
        raise
    row = recipients_table.get_item(Key={"id": rid}, ConsistentRead=True).get("Item")
    if not row or row.get("jobId") != job_id or norm(row.get("status")) != R_SENDING:
        raise RuntimeError("Claim readback could not confirm recipient")
    return row


def record_outcome(client, jobs_table: str, recipients_table: str, job_id: str,
                   rid: str, sent: bool, now: int, error: str = "") -> None:
    """Atomically finalize a claim and count it; uncertain outcomes stay 'sending'."""
    serializer = TypeSerializer()
    def values(data):
        return {key: serializer.serialize(value) for key, value in data.items()}
    rv = {":s": R_SENT if sent else R_FAILED, ":sending": R_SENDING, ":job": job_id, ":now": now}
    expression = "SET #s = :s, updatedAt = :now"
    if sent:
        expression += ", sentAt = :now"
    else:
        expression += ", errorDetails = :error"
        rv[":error"] = error[:500]
    field = "sentCount" if sent else "failedCount"
    client.transact_write_items(TransactItems=[
        {"Update": {"TableName": recipients_table, "Key": values({"id": rid}),
                    "UpdateExpression": expression, "ConditionExpression": "jobId = :job AND #s = :sending",
                    "ExpressionAttributeNames": {"#s": "status"}, "ExpressionAttributeValues": values(rv)}},
        {"Update": {"TableName": jobs_table, "Key": values({"id": job_id}),
                    "UpdateExpression": f"SET updatedAt = :now ADD {field} :one",
                    "ConditionExpression": "attribute_exists(#pk)", "ExpressionAttributeNames": {"#pk": "id"},
                    "ExpressionAttributeValues": values({":one": 1, ":now": now})}},
    ])


def mark_job(jobs_table, job_id: str, status: str, now: int, only_from: Iterable[str]) -> bool:
    """Set the job status only when it is currently one of `only_from`. False if it was not."""
    allowed = sorted(set(only_from) | {s.upper() for s in only_from})
    names = {f":f{i}": v for i, v in enumerate(allowed)}
    try:
        jobs_table.update_item(
            Key={"id": job_id},
            UpdateExpression="SET #s = :s, updatedAt = :now",
            ConditionExpression=f"#s IN ({', '.join(names)})",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":s": status, ":now": now, **names},
        )
    except Exception as exc:
        if "ConditionalCheckFailed" in type(exc).__name__ or "ConditionalCheckFailed" in str(exc):
            return False
        raise
    return True


def is_finished(job: Dict[str, Any]) -> bool:
    total = int(job.get("totalRecipients") or 0)
    done = int(job.get("sentCount") or 0) + int(job.get("failedCount") or 0)
    return total > 0 and done >= total


def counts_by_status(rows: Iterable[Dict[str, Any]]) -> Dict[str, int]:
    out: Dict[str, int] = {}
    for row in rows:
        key = norm(row.get("status"))
        out[key] = out.get(key, 0) + 1
    return out
