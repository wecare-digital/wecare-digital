#!/usr/bin/env python3
"""Deterministic guards for the Auto-merge conflict-repair job (stdlib only).

The semantic merge is done by an approved coding agent inside .github/workflows/auto-merge.yml.
This script decides whether the agent may run, bounds retries, and verifies the agent's output.
It never talks to GitHub and never needs credentials.

  plan    --pr N --comments FILE   read unmerged paths from `git diff --name-only --diff-filter=U`,
                                   print JSON {fingerprint, files, attempts, action, reason}
  verify  --files-json FILE        check the working tree after the agent ran; exit 1 on failure
  stage   --files-json FILE --src DIR
                                   copy the agent's resolved files (an untrusted artifact) into this
                                   checkout; refuses symlinks, extra files and paths outside the set

The agent runs in its own job without AUTOMERGE_TOKEN. Only its resolved files cross to the push
job, as data. State markers count only when a repository owner, member or collaborator wrote them
(the automation token belongs to the owner), so other users cannot exhaust or suppress repair.
"""
import argparse
import hashlib
import json
import os
import shutil
import re
import subprocess
import sys

MAX_ATTEMPTS = 3
MARKER = "<!-- auto-repair:"
# Financial, security, identity, infrastructure and dependency paths are never repaired by an agent.
ESCALATE = re.compile(
    r"(^|/)(\.github/|\.kiro/steering/|amplify/|infra/|iam/)"
    r"|(^|/)(amplify\.jsonc|gen3_build\.sh|package(-lock)?\.json|requirements[^/]*\.txt|\.nvmrc)$"
    r"|^scripts/(check_|auto_release|auto_merge_repair|test_auto_merge_|provision_|recover_)"
    r"|(^|/)(CODEOWNERS|Dockerfile[^/]*|buildspec[^/]*|\.npmrc|\.husky/|\.kiro/(hooks|settings)/|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Pipfile(\.lock)?|pyproject\.toml|\.node-version|next\.config\.[cm]?[jt]s|public/_headers|public/_redirects)"
    r"|athena|workgroup"
    r"|payment|razorpay|checkout|invoice|gst|webhook|secret|credential|auth|cognito|iam|policy"
    r"|payout|refund|settle|ledger|whatsapp|messag|sms|notif|(^|/)(ops|operations|backend|lambda|dynamo[^/]*)(/|$)"
    r"|deploy|release|rollback|cloudformation|(^|/)template\.ya?ml$",
    re.I)
TRUSTED = {"OWNER", "MEMBER", "COLLABORATOR"}
RESET_RE = re.compile(r"^/auto-repair-reset\s*$", re.M)
MARKER_RE = re.compile(r"^(<<<<<<< |>>>>>>> )", re.M)
# A lone "=======" line (markdown setext underline) is legitimate; it only counts as a marker after an opening one.
def has_markers(text):
    return bool(MARKER_RE.search(text))


def sh(*args):
    return subprocess.run(args, check=True, capture_output=True, text=True).stdout


def fingerprint(pr, files):
    return hashlib.sha256((str(pr) + "|" + "|".join(sorted(files))).encode()).hexdigest()[:16]


def normalise(comments):
    """Accept plain strings or {body, authorAssociation}; return (body, trusted) pairs, oldest first."""
    out = []
    for c in comments:
        if isinstance(c, str):
            out.append((c, False))
        else:
            out.append((c.get("body", ""), c.get("authorAssociation") in TRUSTED))
    return out


def since_reset(comments):
    """Trusted comments after the last trusted `/auto-repair-reset`.

    Only owner, member or collaborator comments count, so a public commenter can neither reset,
    exhaust nor suppress repair by posting marker text."""
    items = [body for body, trusted in normalise(comments) if trusted]
    start = 0
    for i, body in enumerate(items):
        if RESET_RE.search(body):
            start = i + 1
    return items[start:]


def count_attempts(comments, fp):
    return sum(1 for body in comments if f"{MARKER}{fp} " in body or f"{MARKER}{fp}-->" in body)


def already_escalated(comments, fp):
    return any(f"<!-- auto-escalated:{fp} -->" in body for body in comments)


def decide(pr, files, comments):
    comments = since_reset(comments)
    fp = fingerprint(pr, files)
    attempts = count_attempts(comments, fp)
    if not files:
        return dict(fingerprint=fp, files=files, attempts=attempts, action="none", reason="no conflicts")
    risky = [f for f in files if ESCALATE.search(f)]
    if risky:
        return dict(fingerprint=fp, files=files, attempts=attempts, escalated=already_escalated(comments, fp), action="escalate",
                    reason="protected paths need a person: " + ", ".join(risky[:10]))
    if attempts >= MAX_ATTEMPTS:
        return dict(fingerprint=fp, files=files, attempts=attempts, escalated=already_escalated(comments, fp), action="escalate",
                    reason=f"{attempts} corrective attempts already made for this conflict")
    return dict(fingerprint=fp, files=files, attempts=attempts, action="repair", reason="eligible")


def unmerged():
    # -z: git otherwise quotes non-ASCII or special paths ("docs/caf\\303\\251.md"), which no file open matches.
    return [f for f in sh("git", "diff", "--name-only", "-z", "--diff-filter=U").split("\0") if f]


def verify(allowed):
    """The agent may only edit the conflicted files, and must leave no conflict markers."""
    allowed = set(allowed)
    problems = []
    changed = set(sh("git", "diff", "--name-only", "-z").split("\0"))  # worktree vs index
    changed |= set(sh("git", "ls-files", "-z", "--others", "--exclude-standard").split("\0"))
    changed.discard("")
    for f in sorted(changed - allowed):
        problems.append(f"edited a file outside the conflict set: {f}")
    for f in sorted(allowed):
        try:
            with open(f, encoding="utf-8") as fh:
                text = fh.read()
        except (OSError, UnicodeDecodeError) as exc:
            problems.append(f"{f}: unreadable ({exc})")
            continue
        if has_markers(text):
            problems.append(f"{f}: conflict markers remain")
    return problems


def safe_path(f):
    parts = f.split("/")
    return bool(f) and not f.startswith("/") and ".." not in parts and parts[0] != ".git" and "\\" not in f


def stage(allowed, src):
    """Copy resolved files from an untrusted directory into the worktree. Return problems."""
    allowed = set(allowed)
    problems = [f"unsafe path in conflict set: {f}" for f in sorted(allowed) if not safe_path(f)]
    if problems:
        return problems
    found = set()
    for root, dirs, files in os.walk(src, followlinks=False):
        for name in dirs + files:
            full = os.path.join(root, name)
            rel = os.path.relpath(full, src).replace(os.sep, "/")
            if os.path.islink(full):
                problems.append(f"symlink in agent output: {rel}")
            elif os.path.isfile(full):
                found.add(rel)
                if rel not in allowed:
                    problems.append(f"agent output has a file outside the conflict set: {rel}")
            elif not os.path.isdir(full):
                problems.append(f"not a regular file in agent output: {rel}")
    for f in sorted(allowed - found):
        problems.append(f"agent output is missing {f}")
    if problems:
        return problems
    for f in sorted(allowed):
        if os.path.islink(f):
            return [f"conflicted path is a symlink in the checkout: {f}"]
        shutil.copyfile(os.path.join(src, f), f)
    return []


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("plan")
    p.add_argument("--pr", required=True)
    p.add_argument("--comments", required=True, help="JSON list of comment bodies")
    v = sub.add_parser("verify")
    v.add_argument("--files-json", required=True)
    st = sub.add_parser("stage")
    st.add_argument("--files-json", required=True)
    st.add_argument("--src", required=True)
    a = ap.parse_args()
    if a.cmd == "plan":
        with open(a.comments) as fh:
            comments = json.load(fh)
        print(json.dumps(decide(a.pr, unmerged(), comments)))
        return 0
    with open(a.files_json) as fh:
        files = json.load(fh)
    problems = stage(files, a.src) if a.cmd == "stage" else verify(files)
    for line in problems:
        print("VERIFY FAILED:", line, file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
