#!/usr/bin/env python3
"""Decide whether a conflicting PR may be handed to the approved coding agent.

Used by .github/workflows/auto-merge.yml. This script never resolves conflicts
and never runs PR code. It only fingerprints the defect, counts attempts,
checks the lock, the owner hold and the head SHA, and classifies conflicted
paths. Resolution happens in an isolated worktree owned by the configured agent
hook (repository_dispatch event "conflict-repair").

State is durable in PR comments carrying a marker line. The workflow passes only
comments written by the automation account, so other users cannot forge state:
    <!-- conflict-repair: {"fp": "...", "attempt": 1, "lock_until": 1700000000} -->
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import subprocess
import sys
import time

MAX_ATTEMPTS = 3
MAX_TOTAL_ATTEMPTS = 6  # per PR across all fingerprints, so a pushing agent cannot reset the budget forever
LOCK_SECONDS = 30 * 60
HOLD_LABEL = "do-not-merge"
ESCALATION_LABEL = "conflict-needs-owner"
MARKER_RE = re.compile(r"<!-- conflict-repair: (\{.*?\}) -->")
FORBIDDEN_STRATEGIES = ("ours", "theirs")

# Conflicts here need an owner, never an agent: security, money, legal, infra, CI policy.
SENSITIVE_PATTERNS = (
    r"^amplify/functions/payments/",
    r"^amplify/functions/ecommerce/",
    r"^amplify/(iam-policies|backend|backend-resources|catalog-resources)\.ts$",
    r"^amplify/(auth|infra|storage|data)/",
    r"^amplify/functions/auth/",
    r"^\.github/",
    r"^scripts/(check_pr_contracts|check_release_contracts|auto_release|pr_conflict_repair)\.py$",
    r"^scripts/check_ci_minimal\.cjs$",
    r"^\.kiro/steering/",
    r"^infra/",
    r"^amplify\.yml$",
    r"^amplify/functions/(edge|shared)/",
    r"^(package\.json|customHttp\.yml|_routes\.json)$",
    r"^SECURITY\.md$",
    r"(^|/)(payment|payments|razorpay|refund|refunds|invoice|invoices|billing|checkout)([/_.-]|$)",
    r"(^|/)[^/]*(payment|razorpay|refund|invoice|billing|checkout)[^/]*$",
    r"(^|/)(legal|privacy|terms|policy|policies|dpdp)(/|[-_.])",
    r"(^|/)(\.env[^/]*|[^/]*(secret|credential)[^/]*)$",
    r"(^|/)(package-lock\.json|requirements[^/]*\.txt)$",
)
_SENSITIVE = [re.compile(p, re.IGNORECASE) for p in SENSITIVE_PATTERNS]


def fingerprint(base_sha: str, head_sha: str, files: list[str]) -> str:
    """Stable id of one unchanged defect: same base, same head, same conflicted files."""
    payload = "\n".join([base_sha, head_sha, *sorted(set(files))])
    return hashlib.sha256(payload.encode()).hexdigest()[:16]


def sensitive_files(files: list[str]) -> list[str]:
    return sorted(f for f in set(files) if any(p.search(f) for p in _SENSITIVE))


def parse_state(comments: list[str]) -> list[dict]:
    states = []
    for body in comments:
        for raw in MARKER_RE.findall(body or ""):
            try:
                states.append(json.loads(raw))
            except ValueError:
                continue
    return states


def attempts_for(states: list[dict], fp: str) -> int:
    return max([s.get("attempt", 0) for s in states if s.get("fp") == fp] or [0])


def lock_active(states: list[dict], now: int) -> bool:
    return any(int(s.get("lock_until", 0)) > now for s in states)


def check_strategy(strategy: str | None) -> None:
    if strategy and strategy.lower() in FORBIDDEN_STRATEGIES:
        raise ValueError(f"blanket '{strategy}' conflict resolution is not allowed")


def decide(pr: dict, comments: list[str], base_sha: str, live_head_sha: str,
           files: list[str], now: int | None = None) -> dict:
    """Return {"action": skip|wait|escalate|repair, "reason": ..., ...}."""
    now = int(time.time()) if now is None else now
    labels = {str(n).lower() for n in pr.get("labels", [])}
    if pr.get("isCrossRepository"):
        return {"action": "skip", "reason": "fork PR"}
    if HOLD_LABEL in labels:
        return {"action": "skip", "reason": "owner hold label"}
    if ESCALATION_LABEL in labels:
        return {"action": "skip", "reason": "already escalated to owner"}
    if re.match(r"^qa([/_-]|$)", pr.get("headRefName", ""), re.IGNORECASE):
        return {"action": "skip", "reason": "QA branch"}
    if pr.get("headRefOid") != live_head_sha:
        return {"action": "skip", "reason": "stale head SHA; PR moved since listing"}
    fp = fingerprint(base_sha, live_head_sha, files)
    sensitive = sensitive_files(files)
    if sensitive:
        return {"action": "escalate", "reason": "sensitive paths", "fingerprint": fp,
                "files": sensitive}
    states = parse_state(comments)
    attempt = attempts_for(states, fp)
    if attempt >= MAX_ATTEMPTS:
        return {"action": "escalate", "reason": f"{MAX_ATTEMPTS} attempts used on unchanged defect",
                "fingerprint": fp, "files": []}
    if len([x for x in states if int(x.get("attempt", 0)) >= 1]) >= MAX_TOTAL_ATTEMPTS:
        return {"action": "escalate", "reason": f"{MAX_TOTAL_ATTEMPTS} total repair requests on this PR",
                "fingerprint": fp, "files": []}
    if lock_active(states, now):
        return {"action": "wait", "reason": "repair lock held", "fingerprint": fp}
    return {"action": "repair", "reason": "ok", "fingerprint": fp, "attempt": attempt + 1,
            "lock_until": now + LOCK_SECONDS, "files": sorted(set(files))}


def marker(fp: str, attempt: int, lock_until: int) -> str:
    return "<!-- conflict-repair: " + json.dumps(
        {"fp": fp, "attempt": attempt, "lock_until": lock_until}, sort_keys=True) + " -->"


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


def merge_base(base_ref: str, head_ref: str) -> str:
    return _git("merge-base", base_ref, head_ref).strip()


def conflicted_files(base_ref: str, head_ref: str) -> list[str]:
    """Trial merge in the object store only; no worktree, no PR code executed."""
    proc = subprocess.run(["git", "merge-tree", "--write-tree", "--name-only", "--no-messages",
                           base_ref, head_ref], capture_output=True, text=True)
    if proc.returncode == 0:
        return []
    if proc.returncode != 1:
        raise RuntimeError(proc.stderr.strip() or "git merge-tree failed")
    lines = proc.stdout.splitlines()
    return sorted(set(l for l in lines[1:] if l.strip()))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--pr-json", required=True, help="gh pr view JSON: headRefOid, headRefName, labels[], isCrossRepository")
    ap.add_argument("--comments-json", required=True, help="JSON list of comment bodies")
    ap.add_argument("--base-ref", required=True)
    ap.add_argument("--head-ref", required=True, help="ref or SHA of the PR head already fetched")
    ap.add_argument("--live-head-sha", required=True, help="head SHA re-read just before deciding")
    ap.add_argument("--strategy", help="rejected when ours or theirs")
    args = ap.parse_args(argv)
    try:
        check_strategy(args.strategy)
    except ValueError as exc:
        print(f"::error::{exc}", file=sys.stderr)
        return 2
    pr = json.loads(args.pr_json)
    pr["labels"] = [l["name"] if isinstance(l, dict) else l for l in pr.get("labels", [])]
    files = conflicted_files(args.base_ref, args.head_ref)
    base_sha = merge_base(args.base_ref, args.head_ref)
    result = decide(pr, json.loads(args.comments_json), base_sha, args.live_head_sha, files)
    result["merge_base"] = base_sha
    if result["action"] == "repair":
        result["marker"] = marker(result["fingerprint"], result["attempt"], result["lock_until"])
    print(json.dumps(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
