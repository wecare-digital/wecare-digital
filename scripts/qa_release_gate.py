#!/usr/bin/env python3
"""Check explicit holds before a production merge or release."""

import argparse
import re
import sys

from require_release_ci import BRANCH, REPO, ReleaseGateError, _json, check_release

HOLD_LABELS = {"do-not-merge", "qa-only"}


def pages(path, read):
    for page in range(1, 21):
        rows = read(f"{path}?per_page=100&page={page}")
        if not isinstance(rows, list):
            raise ReleaseGateError(f"Invalid history from GitHub for {path}")
        yield from rows
        if len(rows) < 100:
            return
    raise ReleaseGateError(f"Too much history to verify {path}")


def check_holds(pr, *, read=_json):
    """Reject currently held PRs and releases that were held at merge."""
    number = pr["number"]
    head = pr["head"]["sha"]
    if pr["base"]["ref"] != BRANCH or pr["head"]["repo"]["full_name"] != REPO:
        raise ReleaseGateError(f"PR #{number} is outside the production release policy")
    if not re.fullmatch("[0-9a-f]{40}", head):
        raise ReleaseGateError(f"PR #{number} is missing its exact head SHA")
    labels = {label["name"].casefold() for label in pr["labels"]}
    if held := labels & HOLD_LABELS:
        raise ReleaseGateError(f"PR #{number} is held by {', '.join(sorted(held))}")

    if merged_at := pr.get("merged_at"):
        last_event = {}
        for event in pages(f"/issues/{number}/events", read):
            label = (event.get("label") or {}).get("name", "").casefold()
            if label not in HOLD_LABELS or event["event"] not in {"labeled", "unlabeled"}:
                continue
            when = event["created_at"]
            if when > merged_at or (when == merged_at and event["event"] == "unlabeled"):
                continue
            order = (when, event["id"])
            if label not in last_event or order > last_event[label][0]:
                last_event[label] = (order, event["event"])
        held = sorted(label for label, (_, event) in last_event.items() if event == "labeled")
        if held:
            raise ReleaseGateError(f"PR #{number} was held when it merged ({', '.join(held)})")
    return f"PR #{number} has no release hold"


def check_production(commit):
    evidence = check_release(commit)
    pr = _json(f"/pulls/{evidence['pullRequest']}")
    if (pr.get("merge_commit_sha") != commit
            or pr["head"]["sha"] != evidence["headSha"]
            or not pr.get("merged_at")):
        raise ReleaseGateError("The pull request no longer identifies the exact release")
    return check_holds(pr)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--pr", type=int)
    group.add_argument("--commit")
    parser.add_argument("--head", help="expected PR head before merge")
    args = parser.parse_args()
    try:
        if args.commit:
            print(check_production(args.commit))
            return
        pr = _json(f"/pulls/{args.pr}")
        if pr["state"] != "open" or not args.head or pr["head"]["sha"] != args.head:
            raise ReleaseGateError("The pull request moved or closed")
        print(check_holds(pr))
    except (KeyError, TypeError, ValueError, ReleaseGateError) as exc:
        parser.exit(1, f"Release blocked: {exc}\n")


if __name__ == "__main__":
    main()
