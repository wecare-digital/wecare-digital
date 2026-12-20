#!/usr/bin/env python3
"""Start or verify a production release for one exact commit.

Verifies, for the same 40-character commit:
  1. Amplify (app d22dm4b0jn71jw, branch wecare.digital): the newest job for the commit is SUCCEED
     and it is the newest SUCCEED job on the branch (the commit is what production serves).
  2. CodeBuild wecare-release-automation: a SUCCEEDED build with RELEASE_SHA=<commit>, started
     after that Amplify job ended, whose log shows RELEASED_SHA=<commit> (not RELEASE_SUPERSEDED).

--start never starts anything without the exact commit: an Amplify RELEASE job always carries
commitId=<commit>, so a symbolic HEAD job (like job 1755) cannot be created by this script.

Usage:
  python3 scripts/release_exact_commit.py --commit <sha>                  # verify only, read-only
  python3 scripts/release_exact_commit.py --commit <sha> --start --wait   # release and wait
Exit codes: 0 verified, 1 failed or refused, 2 still pending (without --wait or after timeout).
"""
import argparse
import datetime
import json
import re
import subprocess
import sys
import time
from pathlib import Path

import boto3

ROOT = Path(__file__).resolve().parents[1]
REGION, APP, BRANCH = "us-east-1", "d22dm4b0jn71jw", "wecare.digital"
PROJECT, REPO = "wecare-release-automation", "wecare-digital/wecare-digital"
PENDING = {"PENDING", "PROVISIONING", "RUNNING", "CANCELLING"}
SHA = re.compile(r"[0-9a-f]{40}")


def on_protected_branch(commit: str) -> bool:
    def git(*args):
        return subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, timeout=180)
    if git("fetch", "--quiet", "--no-tags", f"https://github.com/{REPO}.git", f"refs/heads/{BRANCH}").returncode:
        sys.exit("Could not fetch the protected branch to verify the commit")
    return git("merge-base", "--is-ancestor", commit, "FETCH_HEAD").returncode == 0


def utc(value):
    if isinstance(value, str):
        value = datetime.datetime.fromisoformat(value)
    if isinstance(value, datetime.datetime) and value.tzinfo is None:
        value = value.replace(tzinfo=datetime.timezone.utc)
    return value


class Release:
    def __init__(self, commit: str):
        self.commit = commit
        self.amplify = boto3.client("amplify", region_name=REGION)
        self.codebuild = boto3.client("codebuild", region_name=REGION)
        self.logs = boto3.client("logs", region_name=REGION)
        self.amplify_started = False

    def jobs(self):
        return self.amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=50).get("jobSummaries") or []

    def amplify_state(self):
        jobs = self.jobs()
        exact = [j for j in jobs if j.get("commitId") == self.commit]
        job = max(exact, key=lambda j: int(j["jobId"])) if exact else None
        live = next((j.get("commitId") for j in jobs if j.get("status") == "SUCCEED"), None)
        return job, live

    def builds(self):
        ids = self.codebuild.list_builds_for_project(projectName=PROJECT, sortOrder="DESCENDING")["ids"][:20]
        return self.codebuild.batch_get_builds(ids=ids)["builds"] if ids else []

    def release_build(self, job_end):
        """Newest build started for this exact commit after the Amplify job ended."""
        for build in self.builds():  # newest first
            env = {v["name"]: v.get("value") for v in build.get("environment", {}).get("environmentVariables", [])}
            if env.get("RELEASE_SHA") != self.commit:
                continue
            if job_end and utc(build["startTime"]) < utc(job_end) - datetime.timedelta(seconds=60):
                continue
            return build
        return None

    def build_outcome(self, build):
        """RELEASED or SUPERSEDED, read from the build log markers."""
        group, stream = build["logs"].get("groupName"), build["logs"].get("streamName")
        if not group or not stream:
            return "UNKNOWN"
        events = self.logs.filter_log_events(logGroupName=group, logStreamNames=[stream],
                                             filterPattern='?"RELEASED_SHA=" ?"RELEASE_SUPERSEDED" ?"releasing"').get("events", [])
        text = "\n".join(e["message"] for e in events)
        if re.search(rf"^RELEASED_SHA={self.commit}\s*$", text, re.M):
            return "RELEASED"
        # Builds before the single-commit buildspec released one round per commit.
        rounds = re.findall(r"^== Round \d+: releasing ([0-9a-f]{40}) ==\s*$", text, re.M)
        if rounds and set(rounds) == {self.commit}:
            return "RELEASED"
        if "RELEASE_SUPERSEDED" in text:
            return "SUPERSEDED"
        return "UNKNOWN"

    def check(self, start: bool):
        """One pass. Returns (state, report): state is ok, pending or failed."""
        report = {"commit": self.commit}
        job, live = self.amplify_state()
        report["amplify"] = job and {"jobId": job["jobId"], "status": job["status"]}
        report["liveCommit"] = live
        if job is None or job["status"] in ("FAILED", "CANCELLED"):
            if not start or self.amplify_started:
                return ("failed" if job else "pending") if not self.amplify_started else "pending", report
            self.amplify_started = True  # start the Amplify job at most once per run
            new = self.amplify.start_job(appId=APP, branchName=BRANCH, jobType="RELEASE", commitId=self.commit,
                                         jobReason=f"Pinned release {self.commit[:12]}")["jobSummary"]
            if new.get("commitId") not in (None, self.commit):
                report["error"] = f"Amplify started job {new.get('jobId')} for {new.get('commitId')}, not the commit"
                return "failed", report
            report["amplify"] = {"jobId": new["jobId"], "status": new.get("status", "PENDING"), "started": True}
            return "pending", report
        if job["status"] in PENDING:
            return "pending", report
        if job["status"] != "SUCCEED":
            return "failed", report
        if live != self.commit:
            report["error"] = f"production serves {live}, a newer commit; this commit is superseded"
            return "failed", report
        detail = self.amplify.get_job(appId=APP, branchName=BRANCH, jobId=job["jobId"])["job"]["summary"]
        build = self.release_build(detail.get("endTime"))
        if build is None:
            ended = utc(detail.get("endTime"))
            waited = ended and datetime.datetime.now(datetime.timezone.utc) - ended > datetime.timedelta(minutes=3)
            busy = any(b["buildStatus"] == "IN_PROGRESS" for b in self.builds())
            if start and waited and not busy:
                # The trigger normally starts this on Amplify SUCCEED; cover a lost event.
                b = self.codebuild.start_build(projectName=PROJECT, environmentVariablesOverride=[
                    {"name": "RELEASE_SHA", "value": self.commit, "type": "PLAINTEXT"},
                    {"name": "RELEASE_REASON", "value": f"manual pinned release {self.commit[:12]}", "type": "PLAINTEXT"}])["build"]
                report["codebuild"] = {"build": b["id"], "status": "IN_PROGRESS", "started": True}
            return "pending", report
        report["codebuild"] = {"build": build["id"], "buildNumber": build.get("buildNumber"), "status": build["buildStatus"]}
        if build["buildStatus"] == "IN_PROGRESS":
            return "pending", report
        if build["buildStatus"] != "SUCCEEDED":
            return "failed", report
        outcome = self.build_outcome(build)
        report["codebuild"]["outcome"] = outcome
        return ("ok" if outcome == "RELEASED" else "failed"), report


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--commit", required=True, help="exact 40-character lowercase commit on wecare.digital")
    ap.add_argument("--start", action="store_true", help="start a pinned Amplify release (and CodeBuild if its event was lost)")
    ap.add_argument("--wait", action="store_true", help="poll until verified or failed")
    ap.add_argument("--timeout", type=int, default=3600, help="seconds to wait (default 3600)")
    args = ap.parse_args()
    commit = args.commit.strip()
    if not SHA.fullmatch(commit):
        sys.exit("Refusing: --commit must be the full 40-character lowercase SHA (never HEAD, a branch or a short SHA)")
    if not on_protected_branch(commit):
        sys.exit(f"Refusing: {commit} is not on the protected branch {BRANCH}")
    release = Release(commit)
    deadline = time.time() + args.timeout
    while True:
        state, report = release.check(args.start)
        print(json.dumps({"state": state, **report}, default=str), flush=True)
        if state != "pending" or not args.wait or time.time() > deadline:
            return {"ok": 0, "failed": 1}.get(state, 2)
        time.sleep(30)


if __name__ == "__main__":
    raise SystemExit(main())
