#!/usr/bin/env python3
"""Fresh start: delete customer, conversation and order data, keeping every PAID customer.

Dry run by default: prints what would be kept and deleted, and changes nothing.

    AWS_PROFILE=wecare-prod python scripts/fresh_start_keep_paid.py
    AWS_PROFILE=wecare-prod python scripts/fresh_start_keep_paid.py --apply

Destructive apply and the legacy unconditional restore path are suspended while financial
records are being reconciled. This command is preview-only. Reviewed recovery is separate.

`--keep-phone +91XXXXXXXXXX` (repeatable) also keeps an unpaid customer, for example the QA
number.

What is protected and why is documented in `amplify/functions/shared/lambda_utils/fresh_start.py`,
which the workspace "Fresh start" action (operations/system-cleanup, mode=fresh-start) uses
too. The invoice counter is never changed.
"""
from __future__ import annotations

import argparse
import os
import sys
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


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="suspended: preview-only during financial recovery")
    parser.add_argument("--keep-phone", action="append", default=[], help="also keep this customer")
    parser.add_argument("--backup-dir", default="", help="legacy option; apply suspended")
    parser.add_argument("--restore", default="", help="legacy restore suspended; use reviewed recovery")
    args = parser.parse_args(argv)

    if args.apply:
        print(f"REFUSED: {fresh_start.FRESH_START_BLOCK_REASON}", file=sys.stderr)
        return 2
    if args.restore:
        print("REFUSED: historical restores require reviewed conditional recovery; "
              "this legacy unconditional overwrite path is suspended.", file=sys.stderr)
        return 2

    session = _session()
    store = fresh_start.Boto3Store(session.client("dynamodb"), session.client("s3"))
    try:
        plan = fresh_start.build_plan(store, extra_keep_phones=args.keep_phone)
    except fresh_start.PlanIncomplete as exc:
        print(f"REFUSED: {exc}. Nothing was deleted.", file=sys.stderr)
        return 2
    summary = plan.summary()
    _print_summary(summary)

    print("\nDRY RUN: nothing was deleted. " + fresh_start.FRESH_START_BLOCK_REASON)
    return 0


if __name__ == "__main__":
    sys.exit(main())
