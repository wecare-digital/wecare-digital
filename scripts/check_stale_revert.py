#!/usr/bin/env python3
"""Stale-base revert guard (stdlib only).

A PR whose files were written from an old copy silently undoes work that already landed on the
base branch: #3619 reverted #3616's flight-proxy hardening that way, and #3620 had to restore it.
The synthetic merge CI runs on does not notice, because the PR diff is simply "valid".

This guard looks at the last LOOKBACK commits on the base. For each file the PR changes, it
counts how many of a recent commit's added lines the PR removes. When the PR removes at least
MIN_LINES of them and at least MIN_SHARE of that commit's additions to the file, it fails, unless a
commit message of the PR carries `Intentional-revert: <sha-prefix>` naming that commit.

  check_stale_revert.py --base <40-hex base sha> [--head HEAD]
  check_stale_revert.py --self-test
"""
from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
import tempfile

LOOKBACK = 40
MIN_LINES = 8
MIN_SHARE = 0.5
TRIVIAL = re.compile(r"^[\s{}()\[\];,]*$")


def git(*args: str, cwd: str | None = None) -> str:
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True,
                          text=True, errors="replace").stdout


def added_lines(commit: str, path: str, cwd: str | None) -> set[str]:
    out = git("diff", "-U0", "--no-renames", f"{commit}^", commit, "--", path, cwd=cwd)
    lines = {ln[1:].strip() for ln in out.splitlines() if ln.startswith("+") and not ln.startswith("+++")}
    return {ln for ln in lines if len(ln) > 3 and not TRIVIAL.match(ln)}


def file_lines(rev: str, path: str, cwd: str | None) -> set[str] | None:
    try:
        return {ln.strip() for ln in git("show", f"{rev}:{path}", cwd=cwd).splitlines()}
    except subprocess.CalledProcessError:
        return None  # file does not exist at rev


def intentional(messages: str) -> set[str]:
    return {m.lower() for m in re.findall(r"^Intentional-revert:\s*([0-9a-f]{7,40})\s*$", messages, re.M | re.I)}


def find_reverts(base: str, head: str, messages: str = "", cwd: str | None = None) -> list[str]:
    paths = [p for p in git("diff", "--name-only", "--no-renames", base, head, "--", cwd=cwd).splitlines() if p]
    allowed = intentional(messages)
    recent = git("rev-list", f"--max-count={LOOKBACK}", "--no-merges", base, cwd=cwd).split()
    findings: list[str] = []
    for path in paths:
        if path.startswith("docs/continuity/"):
            continue  # rolling hand-off notes are rewritten wholesale by design
        head_lines = file_lines(head, path, cwd)
        base_lines = file_lines(base, path, cwd)
        if base_lines is None:
            continue
        for commit in recent:
            if any(commit.startswith(a) or a.startswith(commit[:len(a)]) for a in allowed):
                continue
            try:
                added = added_lines(commit, path, cwd)
            except subprocess.CalledProcessError:
                continue  # root commit
            added &= base_lines  # only lines still present on the base can be reverted
            if not added:
                continue
            removed = {ln for ln in added if head_lines is None or ln not in head_lines}
            if len(removed) >= MIN_LINES and len(removed) / len(added) >= MIN_SHARE:
                findings.append(f"{path}: removes {len(removed)} of {len(added)} lines added by "
                                f"{commit[:8]} ({git('log', '-1', '--format=%s', commit, cwd=cwd).strip()[:80]})")
    return findings


def check(base: str, head: str = "HEAD") -> None:
    if not re.fullmatch(r"[0-9a-f]{40}", base):
        raise SystemExit("Expected an exact base commit SHA")
    parents = git("rev-list", "--parents", "-n", "1", head).split()
    if git("rev-parse", "--is-shallow-repository").strip() == "true":
        # CI checks out depth 2. Deepen both sides; fail closed if that is impossible.
        try:
            git("fetch", "--no-tags", f"--depth={LOOKBACK + 20}", "origin", base, *parents[1:])
        except subprocess.CalledProcessError as error:
            raise SystemExit("Could not fetch history for the stale-base guard: " + error.stderr[-300:])
    # On the synthetic merge commit the PR side is the second parent.
    messages = git("log", "--format=%B", f"--max-count=50", f"{base}..{parents[2]}") if len(parents) > 2 else ""
    findings = find_reverts(base, head, messages)
    if findings:
        print("This PR undoes recently merged work, which usually means it was built on a stale copy:")
        for finding in findings:
            print("  - " + finding)
        print("Rebase on the current base and re-apply only your own change. If the removal is "
              "intended, add `Intentional-revert: <sha>` for each commit to a commit message.")
        raise SystemExit(1)
    print("Stale-base revert guard: no recently merged work is undone.", flush=True)


def self_test() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        def g(*a: str) -> str:
            return git(*a, cwd=tmp)
        g("init", "-q", "-b", "main")
        g("config", "user.email", "t@example.com")
        g("config", "user.name", "t")
        path = os.path.join(tmp, "handler.py")

        def write(lines: list[str]) -> None:
            with open(path, "w", encoding="utf-8") as fh:
                fh.write("\n".join(lines) + "\n")

        old = [f"old_line_{i} = {i}" for i in range(12)]
        hardening = [f"hardening_step_{i}(request)" for i in range(10)]
        write(old); g("add", "."); g("commit", "-qm", "base")
        write(old + hardening); g("add", "."); g("commit", "-qm", "harden")
        harden_sha = g("rev-parse", "HEAD").strip()
        tip = g("rev-parse", "HEAD").strip()
        # Stale PR: rewrites the file from the pre-hardening copy plus an unrelated change.
        g("checkout", "-q", "-b", "stale"); write(old + ["unrelated = 1"]); g("commit", "-qam", "stale")
        stale = g("rev-parse", "HEAD").strip()
        assert find_reverts(tip, stale, cwd=tmp), "stale revert must be flagged"
        assert not find_reverts(tip, stale, f"Intentional-revert: {harden_sha[:10]}", cwd=tmp), "marker must allow"
        # Honest PR: adds a line and keeps the hardening.
        g("checkout", "-q", "main"); g("checkout", "-q", "-b", "honest"); write(old + hardening + ["extra_feature()"])
        g("commit", "-qam", "honest")
        assert not find_reverts(tip, g("rev-parse", "HEAD").strip(), cwd=tmp), "honest PR must pass"
        # Small follow-up edit of a few hardened lines is allowed.
        g("checkout", "-q", "main"); g("checkout", "-q", "-b", "tweak")
        write(old + hardening[:7] + ["tweaked()"]); g("commit", "-qam", "tweak")
        assert not find_reverts(tip, g("rev-parse", "HEAD").strip(), cwd=tmp), "small edit must pass"
    print("Stale-base revert guard self-tests passed.", flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base")
    parser.add_argument("--head", default="HEAD")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    self_test()
    if args.self_test:
        return
    if not args.base:
        parser.error("--base is required")
    check(args.base, args.head)


if __name__ == "__main__":
    sys.exit(main())
