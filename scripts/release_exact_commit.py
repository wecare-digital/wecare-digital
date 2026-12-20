#!/usr/bin/env python3
"""Release one exact commit and prove Amplify and CodeBuild both succeeded for it.

Never accepts a symbolic revision (HEAD, a branch or a tag): the commit is a full
40-character SHA, or it is resolved once from the remote branch tip and then used
everywhere as that SHA. Exit 0 only when an Amplify job AND a wecare-release-automation
build, both for that same SHA, finished successfully.

  python3 scripts/release_exact_commit.py                # tip of origin wecare.digital
  python3 scripts/release_exact_commit.py --commit <sha>
"""
import argparse
import re
import subprocess
import sys
import time

APP = "d22dm4b0jn71jw"
BRANCH = "wecare.digital"
PROJECT = "wecare-release-automation"
RELEASE_CONTRACT = "exact-sha-v1"
REPO_URL = "https://github.com/wecare-digital/wecare-digital.git"
SHA_RE = re.compile(r"[0-9a-f]{40}")
AMPLIFY_DONE = {"SUCCEED", "FAILED", "CANCELLED"}
BUILD_DONE = {"SUCCEEDED", "FAILED", "FAULT", "STOPPED", "TIMED_OUT"}


class ReleaseError(RuntimeError):
    pass


def require_sha(value: str) -> str:
    if not SHA_RE.fullmatch(value or ""):
        raise ReleaseError(f"refusing non-exact revision {value!r}; a full lowercase 40-character commit is required")
    return value


def resolve_branch_tip(run=subprocess.run) -> str:
    out = run(["git", "ls-remote", REPO_URL, f"refs/heads/{BRANCH}"], capture_output=True, text=True, check=True).stdout
    return require_sha(out.split()[0] if out.split() else "")


def amplify_job_for(amplify, sha: str):
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=50).get("jobSummaries", [])
    return next((j for j in jobs if str(j.get("commitId", "")).lower() == sha), None)


def ensure_amplify_job(amplify, sha: str) -> str:
    job = amplify_job_for(amplify, sha)
    if job and job.get("status") != "FAILED" and job.get("status") != "CANCELLED":
        return str(job["jobId"])
    started = amplify.start_job(appId=APP, branchName=BRANCH, jobType="RELEASE", commitId=sha,
                                jobReason=f"pinned release {sha}")["jobSummary"]
    return str(started["jobId"])


def wait_amplify(amplify, job_id: str, sha: str, timeout=3600, interval=30, clock=time.monotonic, sleep=time.sleep) -> None:
    deadline = clock() + timeout
    while True:
        summary = amplify.get_job(appId=APP, branchName=BRANCH, jobId=job_id)["job"]["summary"]
        got = str(summary.get("commitId", "")).lower()
        if got != sha:
            raise ReleaseError(f"Amplify job {job_id} built {got or 'no commit'}, not {sha}")
        status = summary.get("status")
        if status == "SUCCEED":
            return
        if status in AMPLIFY_DONE:
            raise ReleaseError(f"Amplify job {job_id} ended {status} for {sha}")
        if clock() > deadline:
            raise ReleaseError(f"Amplify job {job_id} did not finish within {timeout}s")
        sleep(interval)


def release_environment(record) -> dict:
    return {variable["name"]: variable["value"]
            for variable in record.get("environment", {}).get("environmentVariables", [])}


def is_exact_build(build, sha: str) -> bool:
    env = release_environment(build)
    return (env.get("RELEASE_SHA") == sha and env.get("RELEASE_CONTRACT") == RELEASE_CONTRACT
            and not env.get("DRY_RUN"))


def ensure_build(codebuild, sha: str) -> str:
    ids = codebuild.list_builds_for_project(projectName=PROJECT, sortOrder="DESCENDING").get("ids", [])[:20]
    builds = codebuild.batch_get_builds(ids=ids).get("builds", []) if ids else []
    match = next((b for b in builds if is_exact_build(b, sha) and b["buildStatus"] in ("SUCCEEDED", "IN_PROGRESS")), None)
    if match:
        return match["id"]
    return codebuild.start_build(
        projectName=PROJECT,
        environmentVariablesOverride=[
            {"name": "RELEASE_REASON", "value": f"pinned release {sha}", "type": "PLAINTEXT"},
            {"name": "RELEASE_SHA", "value": sha, "type": "PLAINTEXT"},
        ])["build"]["id"]


def wait_build(codebuild, build_id: str, sha: str, timeout=5400, interval=30, clock=time.monotonic, sleep=time.sleep) -> None:
    deadline = clock() + timeout
    while True:
        builds = codebuild.batch_get_builds(ids=[build_id]).get("builds", [])
        if not builds or not is_exact_build(builds[0], sha):
            raise ReleaseError(f"CodeBuild {build_id} does not prove an exact production release for {sha}")
        build = builds[0]
        status = build["buildStatus"]
        if status == "SUCCEEDED":
            return
        if status in BUILD_DONE:
            raise ReleaseError(f"build {build_id} ended {status} for {sha}")
        if clock() > deadline:
            raise ReleaseError(f"build {build_id} did not finish within {timeout}s")
        sleep(interval)


def release(amplify, codebuild, sha: str, **wait) -> dict:
    sha = require_sha(sha)
    projects = codebuild.batch_get_projects(names=[PROJECT]).get("projects", [])
    if not projects or release_environment(projects[0]).get("RELEASE_CONTRACT") != RELEASE_CONTRACT:
        raise ReleaseError("The exact-SHA release stack must be applied before starting a production release")
    job_id = ensure_amplify_job(amplify, sha)
    wait_amplify(amplify, job_id, sha, **wait)
    build_id = ensure_build(codebuild, sha)
    wait_build(codebuild, build_id, sha, **wait)
    return {"commit": sha, "amplifyJob": job_id, "codebuild": build_id}


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--commit", help="full 40-character commit SHA (default: remote branch tip)")
    args = parser.parse_args(argv)
    try:
        import boto3
        sha = require_sha(args.commit) if args.commit else resolve_branch_tip()
        result = release(boto3.client("amplify", region_name="us-east-1"),
                         boto3.client("codebuild", region_name="us-east-1"), sha)
    except ReleaseError as exc:
        print(f"RELEASE_NOT_VERIFIED: {exc}", file=sys.stderr)
        return 1
    print("RELEASE_VERIFIED commit={commit} amplify_job={amplifyJob} codebuild={codebuild}".format(**result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
