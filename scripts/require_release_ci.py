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
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener


REPO = "wecare-digital/wecare-digital"
BRANCH = "wecare.digital"
REPO_API = f"https://api.github.com/repos/{REPO}"
AMPLIFY_APP_ID = "d22dm4b0jn71jw"
AMPLIFY_REGION = "us-east-1"


class ReleaseGateError(RuntimeError):
    pass


class PendingEvidenceError(ReleaseGateError):
    """Evidence is not available yet (check running or not reported); safe to retry."""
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
    except (OSError, ValueError) as exc:
        raise ReleaseGateError(f"GitHub API could not verify release ({type(exc).__name__})") from None
    if not isinstance(result, (dict, list)):
        raise ReleaseGateError("Unexpected response from GitHub")
    return result


CHECK = "Public release regression checks"


def _replacement_check(required, head, read):
    """GitHub filter=latest can return multiple suites after CI cancels an older run."""
    query = urlencode({"event": "pull_request", "head_sha": head["sha"], "per_page": 100})
    try:
        page = read(f"/actions/runs?{query}", base=REPO_API)
    except RateLimitedError as exc:
        # An observed cancellation must never fall back to ancestry alone.
        raise ReleaseGateError("Cannot verify replacement CI while rate limited") from exc
    workflows = page.get("workflow_runs") if isinstance(page, dict) else None
    if not isinstance(workflows, list) or not workflows or page.get("total_count") != len(workflows):
        return None
    workflows = [w for w in workflows if w.get("path") == ".github/workflows/ci.yml"]
    suites = {w.get("check_suite_id"): w for w in workflows}
    if len(suites) != len(workflows) or len(suites) != len(required):
        return None
    workflow_id = workflows[0].get("workflow_id")
    ordered = {}
    for check in required:
        suite = (check.get("check_suite") or {}).get("id")
        w = suites.pop(suite, {}) if suite else {}
        number = w.get("run_number")
        if (not workflow_id or w.get("workflow_id") != workflow_id
                or not isinstance(number, int) or number in ordered
                or w.get("event") != "pull_request" or w.get("head_sha") != head["sha"]
                or not head.get("ref") or w.get("head_branch") != head["ref"]
                or (w.get("head_repository") or {}).get("full_name") != REPO
                or w.get("status") != "completed" or w.get("conclusion") != check.get("conclusion")):
            return None
        ordered[number] = check
    latest = ordered[max(ordered)]
    return latest if latest["conclusion"] == "success" else None


def _failed_only_release_gate(check, read):
    # The release hold step runs after all required regression checks and may fail until
    # a hold is removed. Only that exact, provider-reported job failure is supersedable.
    job_id = check.get("id")
    url = check.get("details_url") or ""
    if not isinstance(job_id, int) or not re.fullmatch(
            rf"https://github[.]com/{REPO}/actions/runs/[0-9]+/job/{job_id}", url):
        return False
    try:
        job = read(f"/actions/jobs/{job_id}", base=REPO_API)
    except RateLimitedError as exc:
        raise ReleaseGateError("Cannot verify a prior QA failure while rate limited") from exc
    if not isinstance(job, dict) or (job.get("id"), job.get("head_sha"), job.get("conclusion")) != (
            job_id, check["head_sha"], "failure"):
        return False
    steps = job.get("steps") or []
    return ([step["name"] for step in steps if step.get("conclusion") == "failure"] in
            [["Check production QA approval"], ["Check production release holds"]]
            and any(step.get("name") == "Run PR checks" and step.get("conclusion") == "success"
                    for step in steps))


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
              and (pr.get("base") or {}).get("ref") == BRANCH
              and ((pr.get("base") or {}).get("repo") or {}).get("full_name") == REPO]
    if len(merged) != 1:
        raise ReleaseGateError(
            f"Commit {commit[:12]} is not the merge commit of exactly one reviewed pull request into {BRANCH}")
    pr = merged[0]
    head = (pr.get("head") or {}).get("sha", "")
    if not re.fullmatch("[0-9a-f]{40}", head) or (
            ((pr.get("head") or {}).get("repo") or {}).get("full_name") != REPO):
        raise ReleaseGateError(f"Pull request #{pr.get('number')} has no exact same-repository head revision")
    # GitHub can return the latest attempt of each distinct suite.
    query = urlencode({"check_name": CHECK, "filter": "latest", "per_page": 100})
    result = read(f"/commits/{head}/check-runs?{query}", base=REPO_API)
    runs = result.get("check_runs") if isinstance(result, dict) else None
    if not isinstance(runs, list):
        raise ReleaseGateError("GitHub did not return check runs for the pull request head")
    required = [run for run in runs if run.get("name") == CHECK
                and (run.get("app") or {}).get("slug") == "github-actions"
                and run.get("head_sha") == head]
    if not required:
        raise PendingEvidenceError(f"Required check '{CHECK}' is absent for pull request #{pr['number']} head")
    # A run that CI's concurrency group cancelled lives in its own check suite, so filter=latest
    # still returns it next to the run that replaced it (PR #3727 and #3730, 19 Dec 2026). Ignore a
    # cancelled run only when a run that started LATER on the same head succeeded. A cancelled run
    # with no later success or a regression failure still blocks.
    later_success = [run.get("started_at") for run in required
                     if run.get("conclusion") == "success" and run.get("status") == "completed"
                     and isinstance(run.get("started_at"), str) and run.get("started_at")]
    newest_success = max(later_success) if later_success else None
    required = [run for run in required
                if not (newest_success and isinstance(run.get("started_at"), str)
                        and run["started_at"] < newest_success
                        and (run.get("conclusion") == "cancelled"
                             or (run.get("conclusion") == "failure" and _failed_only_release_gate(run, read))))]
    if any(run.get("status") != "completed" for run in required):
        raise PendingEvidenceError(f"Required check '{CHECK}' is still running for pull request #{pr['number']} head")
    outcomes = {run.get("conclusion") for run in required}
    if outcomes == {"cancelled", "success"} and result.get("total_count") == len(runs):
        replacement = _replacement_check(required, pr["head"], read)
        if replacement:
            required = [replacement]
    if any(run.get("conclusion") != "success" for run in required):
        raise ReleaseGateError(f"Required check '{CHECK}' is not green for pull request #{pr['number']} head")
    return {"commit": commit, "branch": BRANCH, "ci": "pull-request-check",
            "pullRequest": pr["number"], "headSha": head, "checkRunId": max(int(run["id"]) for run in required)}
GEN3 = {"AppName": "wecare-digital", "EnvironmentName": "production"}


def production_deployment(client, commit):
    """Only accept one fully routed deployment from our GitHub repository."""
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        return None
    alias = client.get_alias(**GEN3, AliasName="production")
    routes = alias["RoutingConfig"]
    if len(routes) != 1 or routes[0]["Weight"] != 100:
        return None
    deployment_id = routes[0]["DeploymentId"]
    deployment = client.get_deployment(**GEN3, DeploymentId=deployment_id)
    git = deployment.get("SourceConfig", {}).get("GitSource", {})
    if (deployment["Status"] != "SUCCEEDED" or deployment["DeploymentId"] != deployment_id
            or git.get("CommitId") != commit
            or git.get("RepositoryUrl", "").removesuffix(".git") != "https://github.com/wecare-digital/wecare-digital"):
        return None
    return deployment_id


def check_gen3(commit, client):
    try:
        active = production_deployment(client, commit)
    except Exception as error:
        raise ReleaseGateError(f"Gen 3 verification failed: {type(error).__name__}") from None
    if not active:
        raise PendingEvidenceError("Gen 3 production must route 100% to the exact successful revision")
    return active


def newest_gen3_deployment(client):
    """Newest SUCCEEDED Gen 3 production deployment as {id, commit, ended}, or None.
    The list summary carries no commit, so it is read from GetDeployment."""
    deployments = [d for page in client.get_paginator("list_deployments_for_environment").paginate(**GEN3)
                   for d in page["Deployments"] if d.get("Status") == "SUCCEEDED"]
    if not deployments:
        return None
    newest = max(deployments, key=lambda d: d.get("EndedAt") or d["CreatedAt"])
    detail = client.get_deployment(**GEN3, DeploymentId=newest["DeploymentId"])
    git = detail.get("SourceConfig", {}).get("GitSource", {})
    return {"id": newest["DeploymentId"], "commit": str(git.get("CommitId") or ""),
            "ended": newest.get("EndedAt") or newest["CreatedAt"]}
def check_amplify(commit: str, *, gen3=None) -> dict:
    """Return evidence that the newest SUCCEEDED Gen 3 production deployment is exactly this
    commit and production routes 100% to a successful deployment of it; raise otherwise."""
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise ReleaseGateError("A full lowercase Git commit SHA is required")
    try:
        if gen3 is None:
            import boto3
            gen3 = boto3.client("amplifygen3", region_name=AMPLIFY_REGION)
        newest = newest_gen3_deployment(gen3)
    except Exception as exc:  # noqa: BLE001 - any read failure must block the release
        raise ReleaseGateError(f"Amplify Gen 3 could not verify release ({type(exc).__name__})") from None
    if newest is None:
        raise PendingEvidenceError(f"No successful Gen 3 production deployment found for {commit[:12]}")
    if newest["commit"] != commit:
        raise PendingEvidenceError(f"Newest successful Gen 3 deployment {newest['id']} is {newest['commit'][:12] or 'unknown'}, not {commit[:12]}")
    return {"gen3DeploymentId": check_gen3(commit, gen3)}
def check_protected_ancestry(commit: str, root: Path, *, run=subprocess.run) -> dict:
    """Return evidence that `commit` is on the protected branch, read over Git (not the rate-limited API).

    Branch protection on BRANCH (admins included) only admits pull requests whose head passed CHECK,
    so a commit reachable from the branch tip went through that gate."""
    if not re.fullmatch("[0-9a-f]{40}", commit):
        raise ReleaseGateError("A full lowercase Git commit SHA is required")
    def git(*args):
        return run(["git", "-C", str(root), *args], capture_output=True, text=True, timeout=120)
    # A --depth=1 release clone cannot answer ancestry; unshallow it (commits and trees only).
    shallow = git("rev-parse", "--is-shallow-repository").stdout.strip() == "true"
    extra = ("--filter=blob:none", "--unshallow") if shallow else ()
    fetched = git("fetch", "--quiet", "--no-tags", *extra, f"https://github.com/{REPO}.git", f"refs/heads/{BRANCH}")
    if fetched.returncode != 0:
        raise ReleaseGateError("Could not fetch the protected branch to verify ancestry")
    tip = git("rev-parse", "FETCH_HEAD").stdout.strip()
    if not re.fullmatch("[0-9a-f]{40}", tip):
        raise ReleaseGateError("Protected branch tip is not a commit")
    if git("merge-base", "--is-ancestor", commit, tip).returncode != 0:
        raise ReleaseGateError(f"Commit {commit[:12]} is not on the protected branch {BRANCH}")
    return {"commit": commit, "branch": BRANCH, "ci": "protected-branch-ancestry",
            "apiCheck": "rate-limited", "branchTip": tip}
def wait_for_release(commit: str, wait_seconds: int, *, read=_json, sleep=time.sleep,
                     require_amplify: bool = False, amplify=check_amplify,
                     clock=time.monotonic, ancestry_root: Path | None = None,
                     ancestry=check_protected_ancestry) -> dict:
    """Wait up to wait_seconds for rate limits and pending evidence, then return exact evidence
    or raise. Failed, stale, missing-PR and API-error results block immediately."""
    deadline = clock() + wait_seconds
    while True:
        try:
            evidence = check_release(commit, read=read)
            if require_amplify:
                evidence = {**evidence, **amplify(commit)}
            return evidence
        except RateLimitedError as exc:
            blocked, delay = exc, exc.retry_seconds or 30
        except PendingEvidenceError as exc:
            blocked, delay = exc, 30
        if clock() + delay > deadline:
            if isinstance(blocked, RateLimitedError) and ancestry_root is not None:
                # Only a rate limit falls back; failed, pending or missing evidence still blocks.
                evidence = ancestry(commit, ancestry_root)
                if require_amplify:
                    evidence = {**evidence, **amplify(commit)}
                return evidence
            raise blocked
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


def checkout_root(cwd: Path | None = None) -> Path:
    """Top level of the Git checkout the CLI runs in."""
    out = subprocess.run(["git", "-C", str(cwd or Path.cwd()), "rev-parse", "--show-toplevel"],
                         capture_output=True, text=True)
    if out.returncode != 0 or not out.stdout.strip():
        raise ReleaseGateError("The release gate must run inside the release checkout")
    return Path(out.stdout.strip())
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
    parser.add_argument("--wait-seconds", type=int, default=None,
                        help="default 300 inside CodeBuild, 0 elsewhere")
    parser.add_argument("--require-amplify", action="store_true")
    args = parser.parse_args()
    # CodeBuild release builds (e.g. wecare-docs-scraper-image-build) share a small unauthenticated
    # GitHub budget, so they wait and then fall back to protected-branch ancestry from the checkout
    # they run in. Manual runs fail fast and never fall back.
    in_codebuild = bool(os.environ.get("CODEBUILD_BUILD_ID"))
    wait = args.wait_seconds if args.wait_seconds is not None else (300 if in_codebuild else 0)
    if not 0 <= wait <= 3000:
        parser.error("--wait-seconds must be between 0 and 3000")
    try:
        root = checkout_root() if in_codebuild else None
        if root is not None and subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True,
                                               text=True).stdout.strip() != args.commit:
            raise ReleaseGateError("Checkout HEAD is not the commit being released")
        print(json.dumps(wait_for_release(args.commit, wait, require_amplify=args.require_amplify,
                                          ancestry_root=root), sort_keys=True))
    except (OSError, ValueError, KeyError, TypeError, ReleaseGateError) as exc:
        parser.exit(1, f"Release blocked: {exc}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
