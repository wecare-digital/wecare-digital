#!/usr/bin/env python3
"""Secrets Manager rotation, ownership and expiry report from METADATA only. Read-only.

For every active secret this reports the rotation strategy, the owner tag, the review interval, the
due date (LastChangedDate + `rotation-review-days`) and whether an approved exception is on record.
It calls ListSecrets only. It never calls GetSecretValue / BatchGetSecretValue, never prints a value
and never changes a secret, tag or rotation schedule.

Rotation strategy is policy from `STRATEGY` (reviewed by a human):

* PROVIDER_MANUAL: the provider issues the credential (Razorpay, Meta, Plivo, Sinch, Google, Bing,
  Amadeus). Secrets Manager cannot mint a new value at the provider, so automatic rotation is not
  compatible. Compensating control: owner-approved exception plus the review interval below.
* SELF_GENERATED: WECARE generates the value itself (OTP pepper, RSA key, passphrase, connector
  token). A custom rotation Lambda is possible but needs a coordinated consumer change, so each is
  a planned exception until its consumers are proven to tolerate two valid versions.
* AWS_NATIVE: AWS-managed rotation templates apply (RDS and similar). None exist today.

Exit 0 always when it runs (it is a report); `--strict` exits 1 when a secret has no owner tag, no
review interval, or is past due without the `rotation-exception` tag.

    python scripts/secrets_rotation_report.py [--markdown FILE] [--json FILE] [--strict]
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

REGION = "us-east-1"
ACCOUNT = "775261844268"
DEFAULT_REVIEW_DAYS = 90
DUE_SOON_DAYS = 14

#: name -> strategy. Anything unlisted is UNCLASSIFIED and needs owner review.
STRATEGY: dict[str, str] = {
    "wecare/razorpay/api": "PROVIDER_MANUAL",
    "wecare/razorpay-webhook": "PROVIDER_MANUAL",
    "wecare/meta/payments": "PROVIDER_MANUAL",
    "wecare/meta-system-user-token": "PROVIDER_MANUAL",
    "wecare/plivo/api": "PROVIDER_MANUAL",
    "wecare/plivo-answer": "PROVIDER_MANUAL",
    "wecare/sinch/rcs": "PROVIDER_MANUAL",
    "wecare/sinch/sms": "PROVIDER_MANUAL",
    "wecare/sinch-portal/sms-traffic-analyzer": "PROVIDER_MANUAL",
    "wecare/sinch-portal/acl-console": "PROVIDER_MANUAL",
    "wecare/seo/google-oauth": "PROVIDER_MANUAL",
    "wecare/google/ads": "PROVIDER_MANUAL",
    "wecare/google/cloud": "PROVIDER_MANUAL",
    "wecare/google-maps": "PROVIDER_MANUAL",
    "wecare/bing/api": "PROVIDER_MANUAL",
    "wecare/amadeus-travel-builder": "PROVIDER_MANUAL",
    "wecare/arogya/apollo": "PROVIDER_MANUAL",
    "wecare/flow-private-key": "SELF_GENERATED",
    "wecare/otp/pepper": "SELF_GENERATED",
    "wecare/backup/recovery-passphrase": "SELF_GENERATED",
    "wecare/agent-connector-token": "SELF_GENERATED",
}
#: Tags that mark a known credential exposure; rotation is then overdue by definition.
EXPOSURE_TAGS = ("ExposureStatus", "ExposureDetectedOn")


def tags_of(entry: dict) -> dict[str, str]:
    return {t["Key"]: t.get("Value", "") for t in entry.get("Tags") or []}


def review_days(tags: dict[str, str]) -> int | None:
    raw = tags.get("rotation-review-days", "")
    return int(raw) if raw.isdigit() and int(raw) > 0 else None


def classify(entry: dict, now: datetime) -> dict:
    """`entry` is ListSecrets metadata only (name, tags, dates); it never holds a secret value."""
    name, tags = entry["Name"], tags_of(entry)
    days = review_days(tags)
    changed = entry.get("LastChangedDate")
    due = (changed + timedelta(days=days)) if changed and days else None
    owner = tags.get("owner", "")
    strategy = "AWS_NATIVE" if entry.get("RotationEnabled") else STRATEGY.get(name, "UNCLASSIFIED")
    exposed = any(tags.get(k) for k in EXPOSURE_TAGS)
    exception = tags.get("rotation-exception", "")
    problems = []
    if not owner:
        problems.append("no owner tag")
    if days is None:
        problems.append("no valid rotation-review-days tag")
    if strategy == "UNCLASSIFIED":
        problems.append("rotation strategy not classified")
    overdue = bool(due and due <= now)
    if overdue and not exception:
        problems.append("past review date without rotation-exception tag")
    if exposed:
        problems.append("known exposure recorded; owner rotation at provider required")
    state = ("ROTATING" if strategy == "AWS_NATIVE" else
             "OVERDUE" if overdue else
             "DUE_SOON" if due and due - now <= timedelta(days=DUE_SOON_DAYS) else
             "CURRENT" if due else "UNKNOWN")
    return {
        "name": name, "strategy": strategy, "owner": owner or "MISSING",
        "review_days": days, "last_changed": str(changed)[:10] if changed else "",
        "due": str(due)[:10] if due else "", "state": state, "exposed": exposed,
        "exception": exception, "rotation_enabled": bool(entry.get("RotationEnabled")),
        "problems": problems,
    }


def build(entries: list[dict], now: datetime) -> list[dict]:
    return [classify(s, now) for s in sorted(entries, key=lambda x: x["Name"])
            if not s.get("DeletedDate")]


def strict_failures(rows: list[dict]) -> list[str]:
    """Only structural gaps fail strict mode; recorded exposure is reported, not failed."""
    return [f"{r['name']}: {p}" for r in rows for p in r["problems"]
            if not p.startswith("known exposure")]


def to_markdown(rows: list[dict], when: str) -> str:
    lines = [
        "# Secrets rotation, ownership and expiry report", "",
        f"Generated {when} by `scripts/secrets_rotation_report.py` from ListSecrets metadata only. "
        "No secret value was read.", "",
        f"Active secrets: **{len(rows)}**. Automatic rotation enabled: "
        f"**{sum(r['rotation_enabled'] for r in rows)}**. Overdue: "
        f"**{sum(r['state'] == 'OVERDUE' for r in rows)}**. Due within {DUE_SOON_DAYS} days: "
        f"**{sum(r['state'] == 'DUE_SOON' for r in rows)}**. Known exposure recorded: "
        f"**{sum(r['exposed'] for r in rows)}**.", "",
        "| Secret | Strategy | Owner | Review days | Last changed | Due | State | Exposure | Exception |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in rows:
        lines.append(f"| `{r['name']}` | {r['strategy']} | {r['owner']} | {r['review_days'] or '-'} | "
                     f"{r['last_changed'] or '-'} | {r['due'] or '-'} | {r['state']} | "
                     f"{'yes' if r['exposed'] else 'no'} | {r['exception'] or '-'} |")
    gaps = [(r["name"], p) for r in rows for p in r["problems"]]
    if gaps:
        lines += ["", "## Findings", ""] + [f"- `{n}`: {p}" for n, p in gaps]
    return "\n".join(lines) + "\n"


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--markdown", type=Path)
    parser.add_argument("--json", type=Path)
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args(argv)
    import boto3

    if boto3.client("sts", region_name=REGION).get_caller_identity()["Account"] != ACCOUNT:
        print("refusing: wrong account", file=sys.stderr)
        return 2
    sm = boto3.client("secretsmanager", region_name=REGION)
    inventory = [s for p in sm.get_paginator("list_secrets").paginate(IncludePlannedDeletion=True)
               for s in p["SecretList"]]
    now = datetime.now(timezone.utc)
    rows = build(inventory, now)
    for r in rows:
        print(f"{r['state']:<9} {r['strategy']:<16} {r['name']:<44} due={r['due'] or '-'} owner={r['owner']}")
    print(f"{len(rows)} active secrets (paginated, {REGION})")
    if args.markdown:
        args.markdown.write_text(to_markdown(rows, now.strftime("%Y-%m-%dT%H:%M:%SZ")), encoding="utf-8")
    if args.json:
        args.json.write_text(json.dumps(rows, indent=2), encoding="utf-8")
    failures = strict_failures(rows)
    for line in failures:
        print("STRICT:", line, file=sys.stderr)
    return 1 if args.strict and failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
