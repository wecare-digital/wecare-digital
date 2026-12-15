#!/usr/bin/env python3
"""Ensure the BulkRecipientsTable `jobId-index` GSI exists. Plan by default; additive only.

The live table is keyed by `id` alone, while every bulk handler lists a job's recipients by
`jobId`. This GSI (HASH jobId, RANGE recipientId, projection ALL) is that access path. It was
created live on 2026-12-15 on the then-empty table; this script reproduces or verifies it and
never deletes or changes anything else. Usage: provision_bulk_recipient_index.py [--apply]
"""
from __future__ import annotations

import sys
import time

import boto3

TABLE = "stack-wecare-digital-BulkRecipientsTable"
INDEX = "jobId-index"
KEYS = [{"AttributeName": "jobId", "KeyType": "HASH"},
        {"AttributeName": "recipientId", "KeyType": "RANGE"}]


def main() -> int:
    apply = "--apply" in sys.argv[1:]
    ddb = boto3.client("dynamodb", region_name="us-east-1")
    table = ddb.describe_table(TableName=TABLE)["Table"]
    index = next((g for g in table.get("GlobalSecondaryIndexes", []) if g["IndexName"] == INDEX), None)
    if index:
        ok = index["KeySchema"] == KEYS and index["Projection"]["ProjectionType"] == "ALL"
        print(f"{INDEX}: {index['IndexStatus']}, schema {'matches' if ok else 'DIFFERS'}")
        return 0 if ok else 1
    print(f"{INDEX}: missing on {TABLE}")
    if not apply:
        print("plan only; rerun with --apply to create it (additive, online)")
        return 0
    ddb.update_table(
        TableName=TABLE,
        AttributeDefinitions=[{"AttributeName": "jobId", "AttributeType": "S"},
                              {"AttributeName": "recipientId", "AttributeType": "S"}],
        GlobalSecondaryIndexUpdates=[{"Create": {"IndexName": INDEX, "KeySchema": KEYS,
                                                 "Projection": {"ProjectionType": "ALL"}}}],
    )
    for _ in range(90):
        status = next(g["IndexStatus"] for g in ddb.describe_table(TableName=TABLE)["Table"]["GlobalSecondaryIndexes"]
                      if g["IndexName"] == INDEX)
        if status == "ACTIVE":
            print(f"{INDEX}: ACTIVE")
            return 0
        time.sleep(10)
    print(f"{INDEX}: still {status}")
    return 1


if __name__ == "__main__":
    sys.exit(main())
