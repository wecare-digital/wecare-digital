#!/usr/bin/env python3
"""Fresh start: delete customer, conversation and order data, keeping every PAID customer.

Dry run by default: prints what would be kept and deleted, and changes nothing.

    AWS_PROFILE=wecare-prod python scripts/fresh_start_keep_paid.py
    AWS_PROFILE=wecare-prod python scripts/fresh_start_keep_paid.py --apply

`--apply` first writes every row and S3 object it is about to delete to a local backup
directory (default `~/wecare-ops/fresh-start-<epoch>/`), then deletes. Rows can be put back
with `--restore <dir>`; S3 objects are also recoverable from bucket versioning, and every
target table has point-in-time recovery.

`--keep-phone +91XXXXXXXXXX` (repeatable) also keeps an unpaid customer, for example the QA
number.

What is protected and why is documented in `amplify/functions/shared/lambda_utils/fresh_start.py`,
which the workspace "Fresh start" action (operations/system-cleanup, mode=fresh-start) uses
too. The invoice counter is never changed.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "amplify" / "functions" / "shared"))

from lambda_utils import fresh_start  # noqa: E402


def _session():
    import boto3
    return boto3.Session(region_name=os.environ.get("AWS_REGION", "us-east-1"))


def _print_summary(summary: dict) -> None:
    print("Protected customers:")
    for c in summary["protectedCustomers"]:
        print(f"  {c['name'] or '(no name)'}  {c['phone']}  {c['contactId']}")
    if not summary["protectedCustomers"]:
        print("  (none)")
    print(f"Paid references: {', '.join(summary['paidReferences']) or '(none)'}")
    print(f"\n{'table':28} keep  delete")
    for table, v in summary["tables"].items():
        print(f"{table:28} {v['keep']:4}  {v['delete']:6}")
    print(f"\n{'S3 prefix':44} keep  delete")
    for prefix, v in summary["prefixes"].items():
        print(f"{prefix:44} {v['keep']:4}  {v['delete']:6}")
    if summary["absentTables"]:
        print(f"\nTables that do not exist (skipped): {', '.join(summary['absentTables'])}")
    print(f"\nTotal: delete {summary['deleteRowTotal']} rows and {summary['deleteObjectTotal']} files")


def _restore(directory: Path) -> int:
    session = _session()
    ddb, s3 = session.client("dynamodb"), session.client("s3")
    rows = json.loads((directory / "rows.json").read_text())
    put = 0
    for table, items in rows.items():
        for item in items:
            ddb.put_item(TableName=fresh_start.TABLE_PREFIX + table, Item=item)
            put += 1
    files = 0
    for path in sorted((directory / "s3").glob("*")):
        key = path.name.replace("__", "/")
        s3.put_object(Bucket=fresh_start.MEDIA_BUCKET, Key=key, Body=path.read_bytes())
        files += 1
    print(f"Restored {put} rows and {files} files from {directory}")
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="delete (default is a dry run)")
    parser.add_argument("--keep-phone", action="append", default=[], help="also keep this customer")
    parser.add_argument("--backup-dir", default="", help="where --apply saves deleted data")
    parser.add_argument("--restore", default="", help="put back rows and files from a backup dir")
    args = parser.parse_args(argv)

    if args.restore:
        return _restore(Path(args.restore).expanduser())

    session = _session()
    store = fresh_start.Boto3Store(session.client("dynamodb"), session.client("s3"))
    try:
        plan = fresh_start.build_plan(store, extra_keep_phones=args.keep_phone)
    except fresh_start.PlanIncomplete as exc:
        print(f"REFUSED: {exc}. Nothing was deleted.", file=sys.stderr)
        return 2
    summary = plan.summary()
    _print_summary(summary)

    if not args.apply:
        print("\nDRY RUN: nothing was deleted. Re-run with --apply to delete.")
        return 0

    backup = Path(args.backup_dir or f"~/wecare-ops/fresh-start-{int(time.time())}").expanduser()
    (backup / "s3").mkdir(parents=True, exist_ok=False)
    (backup / "rows.json").write_text(json.dumps(plan.delete_rows))
    (backup / "summary.json").write_text(json.dumps(summary, indent=2))
    for keys in plan.delete_objects.values():
        for key in keys:
            (backup / "s3" / key.replace("/", "__")).write_bytes(store.get_object_bytes(key))
    print(f"\nBackup written to {backup}")

    result = fresh_start.apply_plan(store, plan)
    print(f"Deleted rows: {result.deleted_rows}")
    print(f"Deleted files: {result.deleted_objects}")
    if result.errors:
        print(f"Errors ({len(result.errors)}): {result.errors[:20]}", file=sys.stderr)
        return 1
    print(f"Done. Undo with: python scripts/fresh_start_keep_paid.py --restore {backup}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
