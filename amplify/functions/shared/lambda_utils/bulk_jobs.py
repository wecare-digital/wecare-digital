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

RECIPIENTS_JOB_INDEX = "jobId-index"
CHUNK_SIZE = 100  # recipients per SQS message; bulk-job-create uses the same value

# Job statuses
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
    recipients = body.get("recipients")
    if not isinstance(recipients, list) or not recipients:
        return None
    chunk = body.get("chunkIndex")
    ids: List[str] = []
    for offset, entry in enumerate(recipients):
        rid = entry.get("recipientId") if isinstance(entry, dict) else None
        if not rid and isinstance(chunk, int) and not isinstance(chunk, bool):
            rid = recipient_id(job_id, chunk * CHUNK_SIZE + offset)
        if rid:
            ids.append(str(rid))
    return ids


def claim_recipient(table, job_id: str, rid: str, now: int) -> Optional[Dict[str, Any]]:
    """Move one row pending -> sending. Returns the row, or None if another worker has it."""
    try:
        resp = table.update_item(
            Key={"id": rid},
            UpdateExpression="SET #s = :sending, claimedAt = :now, updatedAt = :now",
            ConditionExpression="jobId = :job AND #s IN (:pending, :legacy)",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={
                ":sending": R_SENDING, ":pending": R_PENDING, ":legacy": "PENDING",
                ":job": job_id, ":now": now,
            },
            ReturnValues="ALL_NEW",
        )
    except Exception as exc:  # ConditionalCheckFailedException from any client flavour
        if "ConditionalCheckFailed" in type(exc).__name__ or "ConditionalCheckFailed" in str(exc):
            return None
        raise
    return resp.get("Attributes") or {}


def finish_recipient(table, rid: str, sent: bool, now: int, error: str = "") -> None:
    """Record the outcome of a claimed row."""
    if sent:
        table.update_item(
            Key={"id": rid},
            UpdateExpression="SET #s = :s, sentAt = :now, updatedAt = :now",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":s": R_SENT, ":now": now},
        )
    else:
        table.update_item(
            Key={"id": rid},
            UpdateExpression="SET #s = :s, errorDetails = :e, updatedAt = :now",
            ExpressionAttributeNames={"#s": "status"},
            ExpressionAttributeValues={":s": R_FAILED, ":e": error[:500], ":now": now},
        )


def add_job_outcome(jobs_table, job_id: str, sent: bool, now: int) -> Dict[str, Any]:
    """Atomically count one outcome on the job; returns the job after the update.

    Chunks run concurrently, so a read-modify-write of sentCount would lose updates.
    """
    field = "sentCount" if sent else "failedCount"
    resp = jobs_table.update_item(
        Key={"id": job_id},
        UpdateExpression=f"ADD {field} :one SET updatedAt = :now",
        ExpressionAttributeValues={":one": 1, ":now": now},
        ReturnValues="ALL_NEW",
    )
    return resp.get("Attributes") or {}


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
