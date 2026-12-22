#!/usr/bin/env python3
"""Reject unpinned Amplify revisions before expensive work or artifact staging."""
import os
from pathlib import Path
import re
import subprocess
import sys


def is_pinned_revision(value: str) -> bool:
    return re.fullmatch(r"[0-9a-f]{40}", value) is not None


def main() -> int:
    revision = os.environ.get("AWS_COMMIT_ID", "")
    if not is_pinned_revision(revision):
        print(
            "Refusing unpinned Amplify source revision. "
            "Start a release for an exact 40-character Git commit; "
            "do not retry a symbolic HEAD job. Use: "
            "python3 scripts/release_exact_commit.py --commit <sha> --start --wait",
            file=sys.stderr,
        )
        return 1
    # Amplify sometimes supplies a source archive without Git metadata.
    root = Path(__file__).resolve().parents[1]
    if (root / ".git").exists():
        revision_check = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"],
                                        capture_output=True, text=True)
        if revision_check.returncode or revision_check.stdout.strip() != revision:
            print("Amplify checkout does not match AWS_COMMIT_ID.", file=sys.stderr)
            return 1
    print("Amplify source revision is pinned.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
