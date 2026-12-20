#!/usr/bin/env python3
"""Reject unpinned Amplify revisions before expensive work or artifact staging."""
import os
import re
import sys


def is_pinned_revision(value: str) -> bool:
    return re.fullmatch(r"[0-9a-f]{40}", value) is not None


def main() -> int:
    if not is_pinned_revision(os.environ.get("AWS_COMMIT_ID", "")):
        print(
            "Refusing unpinned Amplify source revision. "
            "Start a release for an exact 40-character Git commit; "
            "do not retry a symbolic HEAD job. Use: "
            "python3 scripts/release_exact_commit.py --commit <sha> --start --wait",
            file=sys.stderr,
        )
        return 1
    print("Amplify source revision is pinned.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
