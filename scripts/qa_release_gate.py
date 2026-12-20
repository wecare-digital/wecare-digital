#!/usr/bin/env python3
"""Check trusted, revision-specific QA evidence before a production merge or release."""

import argparse
import re
import sys

from require_release_ci import BRANCH, REPO, ReleaseGateError, _json, check_release

HOLD = "do-not-merge"
QA_LABELS = {"qa-only", HOLD}
QA_TITLE = re.compile(r"^(?:\[qa[- ]only\]|qa[- ]only\b|qa/)", re.I)
QA_BRANCH = re.compile(r"^qa(?:[/_-]|$)", re.I)
OWNER = REPO.split("/", 1)[0]


def pages(path, read):
    for page in range(1, 21):
        rows = read(f"{path}?per_page=100&page={page}")
        if not isinstance(rows, list):
            raise ReleaseGateError(f"Invalid history from GitHub for {path}")
        yield from rows
        if len(rows) < 100:
            return
    raise ReleaseGateError(f"Too much history to verify {path}")


def check_qa(pr, *, read=_json):
    """Either return verified QA evidence or raise with the reason production is held."""
    number = pr["number"]
    head = pr["head"]["sha"]
    if pr["base"]["ref"] != BRANCH or pr["head"]["repo"]["full_name"] != REPO:
        raise ReleaseGateError(f"PR #{number} is outside the production release policy")
    if not re.fullmatch("[0-9a-f]{40}", head):
        raise ReleaseGateError(f"PR #{number} is missing its exact head SHA")
    labels = {label["name"].casefold() for label in pr["labels"]}
    if HOLD in labels:
        raise ReleaseGateError(f"PR #{number} is held by {HOLD}")

    events = list(pages(f"/issues/{number}/events", read))
    merged_at = pr.get("merged_at")
    hold_events = [e for e in events
                   if e["event"] in {"labeled", "unlabeled"}
                   and e.get("label", {}).get("name", "").casefold() == HOLD
                   and (not merged_at or e["created_at"] < merged_at
                        or (e["created_at"] == merged_at and e["event"] == "labeled"))]
    if hold_events and max(hold_events, key=lambda e: (e["created_at"], e["id"]))["event"] == "labeled":
        raise ReleaseGateError(f"PR #{number} was held when it merged")

    qa_required = (
        bool(labels & QA_LABELS)
        or QA_TITLE.match(pr["title"])
        or QA_BRANCH.match(pr["head"]["ref"])
        or any(e["event"] == "labeled" and e.get("label", {}).get("name", "").casefold() in QA_LABELS
               or e["event"] == "renamed" and QA_TITLE.match(e.get("rename", {}).get("from", ""))
               for e in events)
    )
    if not qa_required:
        return f"PR #{number} has no QA hold"

    commands = []
    for comment in pages(f"/issues/{number}/comments", read):
        if (comment.get("author_association") != "OWNER"
                or (comment.get("user") or {}).get("login", "").casefold() != OWNER):
            continue
        if merged_at and (comment["updated_at"] > merged_at or comment["created_at"] >= merged_at):
            continue
        match = re.fullmatch(r"/qa-(passed|revoke) ([0-9a-f]{40})", comment.get("body", "").strip())
        if match and match[2] == head:
            commands.append((comment["updated_at"], comment["id"], match[1]))
    if not commands or max(commands)[2] != "passed":
        raise ReleaseGateError(f"PR #{number} needs owner approval: /qa-passed {head}")
    return f"PR #{number} has owner QA approval for {head}"


def check_production(commit):
    evidence = check_release(commit)
    pr = _json(f"/pulls/{evidence['pullRequest']}")
    if (pr.get("merge_commit_sha") != commit
            or pr["head"]["sha"] != evidence["headSha"]
            or not pr.get("merged_at")):
        raise ReleaseGateError("The pull request no longer identifies the exact release")
    return check_qa(pr)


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
        print(check_qa(pr))
    except (KeyError, TypeError, ValueError, ReleaseGateError) as exc:
        parser.exit(1, f"Release blocked: {exc}\n")


if __name__ == "__main__":
    main()
