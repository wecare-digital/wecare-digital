#!/usr/bin/env python3
"""Release one exact commit and prove Amplify and CodeBuild both succeeded for it.

The commit must be an explicit, full SHA on the protected production branch. Exit 0 only when an Amplify job AND a wecare-release-automation
build, both for that same SHA, finished successfully.

  python3 scripts/release_exact_commit.py --commit <sha>                  # read-only verification
  python3 scripts/release_exact_commit.py --commit <sha> --start --wait   # launch and verify
"""
import argparse
from datetime import timedelta
from pathlib import Path
import re
import sys
import time

from require_release_ci import ReleaseGateError, check_protected_ancestry

APP = "d22dm4b0jn71jw"
BRANCH = "wecare.digital"
PROJECT = "wecare-release-automation"
RELEASE_CONTRACT = "exact-sha-v1"
SHA_RE = re.compile(r"[0-9a-f]{40}")
AMPLIFY_DONE = {"SUCCEED", "FAILED", "CANCELLED"}
BUILD_DONE = {"SUCCEEDED", "FAILED", "FAULT", "STOPPED", "TIMED_OUT"}


class ReleaseError(RuntimeError):
    pass


def require_sha(value: str) -> str:
    if not SHA_RE.fullmatch(value or ""):
        raise ReleaseError(f"refusing non-exact revision {value!r}; a full lowercase 40-character commit is required")
    return value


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


def wait_amplify(amplify, job_id: str, sha: str, timeout=3600, interval=30, clock=time.monotonic, sleep=time.sleep) -> dict:
    deadline = clock() + timeout
    while True:
        summary = amplify.get_job(appId=APP, branchName=BRANCH, jobId=job_id)["job"]["summary"]
        got = str(summary.get("commitId", "")).lower()
        if got != sha:
            raise ReleaseError(f"Amplify job {job_id} built {got or 'no commit'}, not {sha}")
        status = summary.get("status")
        if status == "SUCCEED":
            return summary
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


def recent_builds(codebuild):
    ids = codebuild.list_builds_for_project(projectName=PROJECT, sortOrder="DESCENDING").get("ids", [])[:20]
    builds = codebuild.batch_get_builds(ids=ids).get("builds", []) if ids else []
    by_id = {build["id"]: build for build in builds}
    return [by_id[build_id] for build_id in ids if build_id in by_id]


def build_matches(build, sha, job_end):
    return (is_exact_build(build, sha)
            and (job_end is None or (build.get("startTime") is not None
                                     and build["startTime"] >= job_end - timedelta(seconds=60))))


def ensure_build(codebuild, sha: str, job_end=None) -> str:
    match = next((b for b in recent_builds(codebuild) if build_matches(b, sha, job_end)
                  and b["buildStatus"] in ("SUCCEEDED", "IN_PROGRESS")), None)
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
    job = wait_amplify(amplify, job_id, sha, **wait)
    build_id = ensure_build(codebuild, sha, job.get("endTime"))
    wait_build(codebuild, build_id, sha, **wait)
    return {"commit": sha, "amplifyJob": job_id, "codebuild": build_id}


def verify(amplify, codebuild, logs, sha: str):
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=50).get("jobSummaries", [])
    live = next((job for job in jobs if job.get("status") == "SUCCEED"), None)
    latest = next((job for job in jobs if job.get("commitId") == sha), None)
    if latest is None or latest.get("status") in {"PENDING", "RUNNING", "PROVISIONING", "CANCELLING"}:
        return None
    if latest.get("status") != "SUCCEED" or live is None or live["jobId"] != latest["jobId"]:
        raise ReleaseError(f"Amplify has no current successful production job for {sha}")
    job = amplify.get_job(appId=APP, branchName=BRANCH, jobId=str(live["jobId"]))["job"]["summary"]
    if job.get("commitId") != sha or job.get("status") != "SUCCEED" or not job.get("endTime"):
        return None
    for build in recent_builds(codebuild):
        if not build_matches(build, sha, job["endTime"]):
            continue
        if build["buildStatus"] == "IN_PROGRESS":
            return None
        if build["buildStatus"] != "SUCCEEDED":
            raise ReleaseError(f"CodeBuild {build['id']} ended {build['buildStatus']} for {sha}")
        location = build.get("logs", {})
        if not location.get("groupName") or not location.get("streamName"):
            return None
        marker = f"RELEASED_SHA={sha}"
        events = logs.filter_log_events(logGroupName=location["groupName"], logStreamNames=[location["streamName"]],
                                        filterPattern=f'"{marker}"').get("events", [])
        if any(event["message"].strip() == marker for event in events):
            return {"commit": sha, "amplifyJob": str(job["jobId"]), "codebuild": build["id"]}
        return None
    return None


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--commit", required=True, help="full 40-character commit SHA on the protected branch")
    parser.add_argument("--start", action="store_true", help="start an exact-commit release if needed")
    parser.add_argument("--wait", action="store_true", help="wait for exact-commit release evidence")
    parser.add_argument("--timeout", type=int, default=5400, help="maximum wait in seconds")
    args = parser.parse_args(argv)
    try:
        import boto3
        sha = require_sha(args.commit)
        check_protected_ancestry(sha, Path(__file__).resolve().parents[1])
        amplify, codebuild, logs = (boto3.client(service, region_name="us-east-1")
                                    for service in ("amplify", "codebuild", "logs"))
        deadline = time.monotonic() + args.timeout
        if args.start:
            release(amplify, codebuild, sha, timeout=args.timeout)
        while True:
            result = verify(amplify, codebuild, logs, sha)
            if result:
                print("RELEASE_VERIFIED commit={commit} amplify_job={amplifyJob} codebuild={codebuild}".format(**result))
                return 0
            if not args.wait or time.monotonic() >= deadline:
                print(f"RELEASE_PENDING commit={sha}")
                return 2
            time.sleep(30)
    except (ReleaseError, ReleaseGateError) as exc:
        print(f"RELEASE_NOT_VERIFIED: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
