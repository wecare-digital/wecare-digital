#!/usr/bin/env python3
"""Release gate. Push CI is retired; the protected branch only takes pull requests whose head
passed "Public release regression checks". The gate requires exact evidence of that for the commit
being released and fails closed when it is missing, pending, failed or ambiguous."""
from __future__ import annotations

import argparse
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
from shutil import copyfileobj
import subprocess
import tarfile
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, Request, build_opener


REPO = "wecare-digital/wecare-digital"
BRANCH = "wecare.digital"
REPO_API = f"https://api.github.com/repos/{REPO}"


class ReleaseGateError(RuntimeError):
    pass


class RateLimitedError(ReleaseGateError):
    def __init__(self, retry_seconds: float | None = None):
        super().__init__("GitHub API rate limited the gate; retry after it resets "
                         "or configure the scoped Actions-read token")
        self.retry_seconds = retry_seconds


def rate_limit_delay(headers) -> float | None:
    """Respect GitHub's provider headers; never retry before the primary reset."""
    delays = []
    retry = headers.get("Retry-After", "")
    if retry.isdigit():
        delays.append(float(retry))
    reset = headers.get("X-RateLimit-Reset", "")
    if headers.get("X-RateLimit-Remaining") == "0" and reset.isdigit():
        delays.append(max(1.0, float(reset) - time.time() + 1))
    return max(1.0, *delays) if delays else None


class _NoRedirect(HTTPRedirectHandler):
    # Never forward the optional Actions-read credential to another origin.
    def redirect_request(self, *_args, **_kwargs):
        return None


def _json(path: str, base: str = REPO_API):
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": "wecare-release-gate",
    }
    token = os.environ.get("WECARE_GITHUB_ACTIONS_READ_TOKEN", "").strip()
    if token:
        headers["Authorization"] = f"Bearer {token}"
    request = Request(base + path, headers=headers)
    try:
        with build_opener(_NoRedirect()).open(request, timeout=10) as response:
            result = json.load(response)
    except HTTPError as exc:
        if exc.code == 429 or exc.headers.get("X-RateLimit-Remaining") == "0" or (
            exc.code == 403 and exc.headers.get("Retry-After")
        ):
            raise RateLimitedError(rate_limit_delay(exc.headers)) from None
        raise ReleaseGateError(f"GitHub API could not verify release (HTTP {exc.code})") from None
    if not isinstance(result, (dict, list)):
        raise ReleaseGateError("Unexpected response from GitHub")
    return result


CHECK = "Public release regression checks"
def check_release(commit: str, *, read=_json) -> dict:
    """Return exact evidence that `commit` is the merge of a PR whose head passed required CI.

    Push CI is retired (owner decision); the protected branch accepts changes only through
    pull requests whose head passed CHECK. Missing, pending, failed or ambiguous evidence raises."""
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise ReleaseGateError("A full lowercase Git commit SHA is required")
    pulls = read(f"/commits/{commit}/pulls?per_page=30", base=REPO_API)
    if not isinstance(pulls, list):
        raise ReleaseGateError("GitHub did not return pull requests for the commit")
    merged = [pr for pr in pulls if isinstance(pr, dict) and pr.get("merged_at")
              and pr.get("merge_commit_sha") == commit
              and (pr.get("base") or {}).get("ref") == BRANCH]
    if len(merged) != 1:
        raise ReleaseGateError(
            f"Commit {commit[:12]} is not the merge commit of exactly one reviewed pull request into {BRANCH}")
    pr = merged[0]
    head = (pr.get("head") or {}).get("sha", "")
    if not re.fullmatch("[0-9a-f]{40}", head):
        raise ReleaseGateError(f"Pull request #{pr.get('number')} has no exact head revision")
    result = read(f"/commits/{head}/check-runs?per_page=100", base=REPO_API)
    runs = result.get("check_runs") if isinstance(result, dict) else None
    if not isinstance(runs, list):
        raise ReleaseGateError("GitHub did not return check runs for the pull request head")
    required = [run for run in runs if run.get("name") == CHECK
                and (run.get("app") or {}).get("slug") == "github-actions"
                and run.get("head_sha") == head]
    if not required:
        raise ReleaseGateError(f"Required check '{CHECK}' is absent for pull request #{pr['number']} head")
    if any((run.get("status"), run.get("conclusion")) != ("completed", "success") for run in required):
        # Any non-success run for the exact head, including a stale failure, blocks the release.
        raise ReleaseGateError(f"Required check '{CHECK}' is not green for pull request #{pr['number']} head")
    return {"commit": commit, "branch": BRANCH, "ci": "pull-request-check",
            "pullRequest": pr["number"], "headSha": head, "checkRunId": max(int(run["id"]) for run in required)}
def wait_for_release(commit: str, wait_seconds: int, *, read=_json, sleep=time.sleep) -> dict:
    """Wait up to wait_seconds for rate limits to clear, then return exact evidence or raise."""
    deadline = time.monotonic() + wait_seconds
    while True:
        try:
            return check_release(commit, read=read)
        except RateLimitedError as exc:
            delay = exc.retry_seconds or 30
            if time.monotonic() + delay > deadline:
                raise
            sleep(delay)
def clean_checkout_commit(root: Path) -> str:
    """Bind local publish artifacts to a clean checkout, never an unproven archive."""
    def git(*args):
        return subprocess.check_output(["git", "-C", str(root), *args], text=True,
                                       stderr=subprocess.DEVNULL).strip()

    try:
        if Path(git("rev-parse", "--show-toplevel")).resolve() != root.resolve():
            raise ReleaseGateError("Run from the root of a clean repository checkout")
        if git("status", "--porcelain=v1", "--untracked-files=normal"):
            raise ReleaseGateError("Commit or isolate local changes before releasing")
        return git("rev-parse", "HEAD")
    except (OSError, subprocess.CalledProcessError) as exc:
        raise ReleaseGateError("A clean Git checkout is required for production release") from exc


@contextmanager
def committed_function_sources(root: Path, commit: str, extra_paths=()):
    """Yield a private snapshot of regular function files from the verified commit."""
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise ReleaseGateError("A full lowercase Git commit SHA is required")
    paths = tuple(Path(name) for name in ("amplify/functions", *extra_paths))
    if any(path.is_absolute() or not path.parts or ".." in path.parts for path in paths):
        raise ReleaseGateError("Function package inputs must stay within the repository")
    with tempfile.TemporaryDirectory(prefix="wecare-verified-source-") as tmp:
        snapshot = Path(tmp).resolve()
        with tempfile.TemporaryFile() as archive:
            try:
                subprocess.run(
                    ["git", "-C", str(root), "archive", "--format=tar", commit,
                     "--", *(path.as_posix() for path in paths)], stdout=archive, check=True,
                )
            except subprocess.CalledProcessError as exc:
                raise ReleaseGateError("Could not export the verified function sources") from exc
            archive.seek(0)
            with tarfile.open(fileobj=archive, mode="r:") as files:
                for entry in files:
                    rel = Path(entry.name)
                    if (rel.is_absolute() or ".." in rel.parts
                            or not (entry.isdir() or entry.isreg())
                            or not any(rel.is_relative_to(path)
                                       or (entry.isdir() and path.is_relative_to(rel))
                                       for path in paths)):
                        raise ReleaseGateError("Unexpected path or file type in function source export")
                    target = snapshot / rel
                    if entry.isdir():
                        target.mkdir(parents=True, exist_ok=True)
                    else:
                        target.parent.mkdir(parents=True, exist_ok=True)
                        with files.extractfile(entry) as source, target.open("xb") as destination:
                            copyfileobj(source, destination)
        yield snapshot / "amplify" / "functions"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--commit", required=True)
    parser.add_argument("--wait-seconds", type=int, default=0)
    args = parser.parse_args()
    if not 0 <= args.wait_seconds <= 3000:
        parser.error("--wait-seconds must be between 0 and 3000")
    try:
        print(json.dumps(wait_for_release(args.commit, args.wait_seconds), sort_keys=True))
    except (OSError, ValueError, KeyError, TypeError, ReleaseGateError) as exc:
        parser.exit(1, f"Release blocked: {exc}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
