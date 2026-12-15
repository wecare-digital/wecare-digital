"""
Create the `jobId-index` GSI on the bulk recipients table.

Why
---
`stack-wecare-digital-BulkRecipientsTable` is keyed by `id` (`f"{jobId}-{index}"`) only.
bulk-job-control (pause, resume, cancel, delete, partial report) and bulk-worker read a
job's recipients with `KeyConditionExpression jobId = ...`, which DynamoDB rejects on the
base table. `lambda_utils.bulk_jobs.query_job_recipients` queries this index instead.

Index: HASH `jobId` (S), RANGE `recipientId` (S), projection ALL (control's report and
the worker need every attribute). bulk-job-create writes `recipientId` on every row, so
every row is indexed. This matches the index created on 2026-12-15 04:24 UTC. A live
index whose keys or projection differ is reported, never reconciled.

Order: create the index before the code that queries it reaches `live`. While the index
is missing the new code fails closed (the query raises; nothing is sent).

Usage:
    python scripts/provision_bulk_recipients_job_index.py           # report only
    python scripts/provision_bulk_recipients_job_index.py --apply   # create, wait ACTIVE
"""
from __future__ import annotations

import argparse
import sys
import time

import boto3

REGION = "us-east-1"
TABLE = "stack-wecare-digital-BulkRecipientsTable"
INDEX = "jobId-index"
HASH_KEY, RANGE_KEY = "jobId", "recipientId"
POLL_SECONDS, POLL_ATTEMPTS = 10, 90  # 15 minutes

INDEX_DEFINITION = {
    "IndexName": INDEX,
    "KeySchema": [{"AttributeName": HASH_KEY, "KeyType": "HASH"},
                  {"AttributeName": RANGE_KEY, "KeyType": "RANGE"}],
    "Projection": {"ProjectionType": "ALL"},
}


def describe(ddb) -> dict:
    return ddb.describe_table(TableName=TABLE)["Table"]


def find_index(table: dict) -> dict | None:
    return next((g for g in table.get("GlobalSecondaryIndexes") or [] if g["IndexName"] == INDEX), None)


def drift(index: dict) -> str:
    keys = [(k["AttributeName"], k["KeyType"]) for k in index["KeySchema"]]
    if keys != [(HASH_KEY, "HASH"), (RANGE_KEY, "RANGE")]:
        return f"KEY DRIFT: live keys {keys}"
    if (index.get("Projection") or {}).get("ProjectionType") != "ALL":
        return f"PROJECTION DRIFT: live {index.get('Projection')}"
    return ""


def wait_active(ddb) -> str:
    status = None
    for _ in range(POLL_ATTEMPTS):
        status = (find_index(describe(ddb)) or {}).get("IndexStatus")
        if status == "ACTIVE":
            return "ACTIVE"
        time.sleep(POLL_SECONDS)
    return f"still {status} after {POLL_SECONDS * POLL_ATTEMPTS}s; re-run to keep waiting"


def ensure_index(ddb, apply: bool) -> tuple[bool, str]:
    table = describe(ddb)
    index = find_index(table)
    if index is not None:
        problem = drift(index)
        if problem:
            return False, f"{INDEX} exists but differs: {problem}. Not reconciled."
        status = index.get("IndexStatus")
        if status != "ACTIVE" and apply:
            return True, f"{INDEX} exists ({status}); {wait_active(ddb)}"
        return status == "ACTIVE" or not apply, f"{INDEX} exists, {status}, definition matches"
    if any(g.get("IndexStatus") != "ACTIVE" for g in table.get("GlobalSecondaryIndexes") or []):
        return False, "another index on the table is not ACTIVE; one GSI operation at a time"
    if not apply:
        return True, (f"would create {INDEX} on {TABLE}: {HASH_KEY} (HASH, S) / "
                      f"{RANGE_KEY} (RANGE, S), projection ALL")
    ddb.update_table(
        TableName=TABLE,
        AttributeDefinitions=[{"AttributeName": HASH_KEY, "AttributeType": "S"},
                              {"AttributeName": RANGE_KEY, "AttributeType": "S"}],
        GlobalSecondaryIndexUpdates=[{"Create": INDEX_DEFINITION}],
    )
    state = wait_active(ddb)
    return state == "ACTIVE", f"creation requested; {state}"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--apply", action="store_true", help="create the index and wait for ACTIVE")
    args = parser.parse_args()
    ok, message = ensure_index(boto3.client("dynamodb", region_name=REGION), args.apply)
    print(message)
    print(f"verify: aws dynamodb query --table-name {TABLE} --index-name {INDEX} "
          f"--key-condition-expression 'jobId = :j' --expression-attribute-values "
          "'{\":j\":{\"S\":\"<jobId>\"}}' --select COUNT")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
