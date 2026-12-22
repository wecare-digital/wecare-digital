#!/usr/bin/env python3
"""Release one exact commit and prove Amplify Gen 3 and CodeBuild both succeeded for it.

The commit must be an explicit, full SHA on the protected production branch. Exit 0 only when a Gen 3 production deployment that the production alias routes 100% to AND a wecare-release-automation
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

from require_release_ci import GEN3, ReleaseGateError, check_protected_ancestry, production_deployment

PROJECT = "wecare-release-automation"
RELEASE_CONTRACT = "exact-sha-v1"
SHA_RE = re.compile(r"[0-9a-f]{40}")
GEN3_ACTIVE = {"QUEUED", "IN_PROGRESS"}
GEN3_REUSABLE = GEN3_ACTIVE | {"SUCCEEDED"}
BUILD_DONE = {"SUCCEEDED", "FAILED", "FAULT", "STOPPED", "TIMED_OUT"}


class ReleaseError(RuntimeError):
    pass


def require_sha(value: str) -> str:
    if not SHA_RE.fullmatch(value or ""):
        raise ReleaseError(f"refusing non-exact revision {value!r}; a full lowercase 40-character commit is required")
    return value


def deployment_commit(gen3, deployment_id: str) -> str:
    detail = gen3.get_deployment(**GEN3, DeploymentId=str(deployment_id))
    return str(detail.get("SourceConfig", {}).get("GitSource", {}).get("CommitId") or "").lower()
def amplify_job_for(gen3, sha: str):
    """Newest Gen 3 production deployment of exactly `sha` among the 20 most recent, else None."""
    deployments = [d for page in gen3.get_paginator("list_deployments_for_environment").paginate(**GEN3)
                   for d in page["Deployments"]]
    deployments.sort(key=lambda d: d.get("EndedAt") or d["CreatedAt"], reverse=True)
    return next((d for d in deployments[:20] if deployment_commit(gen3, d["DeploymentId"]) == sha), None)
def ensure_amplify_job(gen3, sha: str) -> str:
    job = amplify_job_for(gen3, sha)
    if job and job.get("Status") in GEN3_REUSABLE:
        return str(job["DeploymentId"])
    started = gen3.create_deployment(**GEN3, SourceConfig={"GitSource": {"GitRef": sha}},
                                     Description=f"pinned release {sha}")
    return str(started["DeploymentId"])
def wait_amplify(gen3, job_id: str, sha: str, timeout=3600, interval=30, clock=time.monotonic, sleep=time.sleep) -> dict:
    deadline = clock() + timeout
    while True:
        detail = gen3.get_deployment(**GEN3, DeploymentId=job_id)
        got = str(detail.get("SourceConfig", {}).get("GitSource", {}).get("CommitId") or "").lower()
        if got != sha:
            raise ReleaseError(f"Gen 3 deployment {job_id} built {got or 'no commit'}, not {sha}")
        status = detail.get("Status")
        if status == "SUCCEEDED":
            return {"jobId": job_id, "endTime": detail.get("EndedAt")}
        if status not in GEN3_ACTIVE:
            raise ReleaseError(f"Gen 3 deployment {job_id} ended {status} for {sha}")
        if clock() > deadline:
            raise ReleaseError(f"Gen 3 deployment {job_id} did not finish within {timeout}s")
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
    if not job.get("endTime") or production_deployment(amplify, sha) != job_id:
        raise ReleaseError("Requested deployment is not the fully routed production version")
    build_id = ensure_build(codebuild, sha, job["endTime"])
    wait_build(codebuild, build_id, sha, **wait)
    return {"commit": sha, "gen3Deployment": job_id, "codebuild": build_id}


def verify(gen3, codebuild, logs, sha: str):
    job = amplify_job_for(gen3, sha)
    if job is None or job.get("Status") in GEN3_ACTIVE:
        return None
    if job.get("Status") != "SUCCEEDED":
        raise ReleaseError(f"Amplify Gen 3 has no successful production deployment for {sha}")
    # Only the deployment production routes 100% to counts as released.
    if production_deployment(gen3, sha) != job["DeploymentId"]:
        return None
    job = {"jobId": job["DeploymentId"], "endTime": job.get("EndedAt")}
    if not job["endTime"]:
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
            return {"commit": sha, "gen3Deployment": str(job["jobId"]), "codebuild": build["id"]}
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
                                    for service in ("amplifygen3", "codebuild", "logs"))
        deadline = time.monotonic() + args.timeout
        if args.start:
            release(amplify, codebuild, sha, timeout=args.timeout)
        while True:
            result = verify(amplify, codebuild, logs, sha)
            if result:
                print("RELEASE_VERIFIED commit={commit} gen3_deployment={gen3Deployment} codebuild={codebuild}".format(**result))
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
