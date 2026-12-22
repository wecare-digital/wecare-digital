#!/usr/bin/env python3
"""Release one exact commit and prove Gen 3 production and CodeBuild both succeeded for it.
The commit must be an explicit, full SHA on the protected production branch. Exit 0 only when the Gen 3 `production` alias routes
100% to a SUCCEEDED deployment of that SHA AND a wecare-release-automation build for that same SHA finished successfully
(the same proof the release automation uses).
`aws amplifygen3 deploy` cannot target a remote commit, so this tool never deploys. Production deploys on push to the branch; a
commit that is already built but not live is promoted with `aws amplifygen3 deployment promote --app wecare-digital --env production --id <id>`.
  python3 scripts/release_exact_commit.py --commit <sha>                  # read-only verification
  python3 scripts/release_exact_commit.py --commit <sha> --start --wait   # wait for the deployment, launch the release build, verify
"""
import argparse
from datetime import timedelta
from pathlib import Path
import re
import sys
import time

from require_release_ci import ReleaseGateError, check_protected_ancestry

GEN3 = {"AppName": "wecare-digital", "EnvironmentName": "production"}
BRANCH = "wecare.digital"
REPO_URL = "https://github.com/wecare-digital/wecare-digital"
PROJECT = "wecare-release-automation"
RELEASE_CONTRACT = "exact-sha-v1"
SHA_RE = re.compile(r"[0-9a-f]{40}")
GEN3_ACTIVE = {"QUEUED", "IN_PROGRESS"}
BUILD_DONE = {"SUCCEEDED", "FAILED", "FAULT", "STOPPED", "TIMED_OUT"}


class ReleaseError(RuntimeError):
    pass


def require_sha(value: str) -> str:
    if not SHA_RE.fullmatch(value or ""):
        raise ReleaseError(f"refusing non-exact revision {value!r}; a full lowercase 40-character commit is required")
    return value


def production_deployment(gen3, sha: str):
    """Deployment id when the production alias routes 100% to a SUCCEEDED deployment of exactly `sha`, else None."""
    routes = gen3.get_alias(**GEN3, AliasName="production")["RoutingConfig"]
    if len(routes) != 1 or routes[0]["Weight"] != 100:
        return None
    deployment = gen3.get_deployment(**GEN3, DeploymentId=routes[0]["DeploymentId"])
    git = deployment.get("SourceConfig", {}).get("GitSource", {})
    if (deployment.get("Status") != "SUCCEEDED" or deployment["DeploymentId"] != routes[0]["DeploymentId"]
            or git.get("CommitId") != sha or git.get("RepositoryUrl", "").removesuffix(".git") != REPO_URL):
        return None
    return deployment["DeploymentId"]
def deployments_of(gen3, sha: str, limit=15):
    """(id, status) of the newest production deployments built from `sha`."""
    listed = [d for page in gen3.get_paginator("list_deployments_for_environment").paginate(**GEN3)
              for d in page["Deployments"]]
    listed.sort(key=lambda d: d["CreatedAt"], reverse=True)
    found = []
    for item in listed[:limit]:
        git = gen3.get_deployment(**GEN3, DeploymentId=item["DeploymentId"]).get("SourceConfig", {}).get("GitSource", {})
        if git.get("CommitId") == sha:
            found.append((item["DeploymentId"], item["Status"]))
    return found
def wait_production(gen3, sha: str, timeout=3600, interval=30, clock=time.monotonic, sleep=time.sleep) -> str:
    """Wait while a deployment of `sha` is building, then require that production serves it."""
    deadline = clock() + timeout
    while True:
        live = production_deployment(gen3, sha)
        if live:
            return live
        found = deployments_of(gen3, sha)
        if any(status in GEN3_ACTIVE for _, status in found):
            if clock() > deadline:
                raise ReleaseError(f"a Gen 3 deployment of {sha} did not finish within {timeout}s")
            sleep(interval)
            continue
        built = [dep for dep, status in found if status == "SUCCEEDED"]
        if built:
            raise ReleaseError(f"{sha} is built as Gen 3 deployment {built[0]} but production does not serve it; promote it with "
                               f"`aws amplifygen3 deployment promote --app wecare-digital --env production --id {built[0]}`")
        raise ReleaseError(f"no Gen 3 production deployment of {sha}; production deploys on push to {BRANCH}, so merge the commit first")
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


def deployment_end(gen3, deployment_id: str):
    return gen3.get_deployment(**GEN3, DeploymentId=deployment_id).get("EndedAt")
def release(gen3, codebuild, sha: str, **wait) -> dict:
    sha = require_sha(sha)
    projects = codebuild.batch_get_projects(names=[PROJECT]).get("projects", [])
    if not projects or release_environment(projects[0]).get("RELEASE_CONTRACT") != RELEASE_CONTRACT:
        raise ReleaseError("The exact-SHA release stack must be applied before starting a production release")
    deployment_id = wait_production(gen3, sha, **wait)
    build_id = ensure_build(codebuild, sha, deployment_end(gen3, deployment_id))
    wait_build(codebuild, build_id, sha, **wait)
    return {"commit": sha, "deployment": deployment_id, "codebuild": build_id}
def verify(gen3, codebuild, logs, sha: str):
    live = production_deployment(gen3, sha)
    if live is None:
        if any(status in GEN3_ACTIVE for _, status in deployments_of(gen3, sha)):
            return None
        raise ReleaseError(f"Gen 3 production does not route 100% to a successful deployment of {sha}")
    ended = deployment_end(gen3, live)
    if not ended:
        return None
    for build in recent_builds(codebuild):
        if not build_matches(build, sha, ended):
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
            return {"commit": sha, "deployment": live, "codebuild": build["id"]}
        return None
    return None
def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--commit", required=True, help="full 40-character commit SHA on the protected branch")
    parser.add_argument("--start", action="store_true", help="wait for the Gen 3 deployment of the commit, then start the exact-commit release build if needed")
    parser.add_argument("--wait", action="store_true", help="wait for exact-commit release evidence")
    parser.add_argument("--timeout", type=int, default=5400, help="maximum wait in seconds")
    args = parser.parse_args(argv)
    try:
        import boto3
        sha = require_sha(args.commit)
        check_protected_ancestry(sha, Path(__file__).resolve().parents[1])
        gen3, codebuild, logs = (boto3.client(service, region_name="us-east-1")
                                 for service in ("amplifygen3", "codebuild", "logs"))
        deadline = time.monotonic() + args.timeout
        if args.start:
            release(gen3, codebuild, sha, timeout=args.timeout)
        while True:
            result = verify(gen3, codebuild, logs, sha)
            if result:
                print("RELEASE_VERIFIED commit={commit} gen3_deployment={deployment} codebuild={codebuild}".format(**result))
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
