"""Source of the wecare-release-automation-trigger Lambda. It is embedded
verbatim as ZipFile code in release-automation.json; change both together.

- Amplify job SUCCEED on wecare.digital -> start the release CodeBuild build.
- Amplify job FAILED on wecare.digital -> retry it once per commit (any reason;
  flaky failures recover, a real code failure fails again and emails once, no third try).
- Daily schedule -> start the release build (deploys anything missed, reports drift).
- CodeBuild release or docs-image build FAILED/FAULT/TIMED_OUT -> one alarm email,
  so a build that dies before auto_release.py can report is still noticed.
"""
import os

import boto3

APP, BRANCH, PROJECT = os.environ["APP_ID"], os.environ["BRANCH"], os.environ["PROJECT"]
TRANSIENT = ("timed out", "timeout", "rate limit", "throttl", "internal error", "internalfailure")
TOPIC = os.environ["TOPIC_ARN"]
amplify = boto3.client("amplify")
codebuild = boto3.client("codebuild")
sns = boto3.client("sns")


def alert_build(detail):
    build_id = detail.get("build-id", "").split("/")[-1]
    project, status = detail.get("project-name"), detail.get("build-status")
    phase = next((p.get("phase-type") for p in reversed(detail.get("additional-information", {}).get("phases", []))
                  if p.get("phase-status") not in (None, "SUCCEEDED")), "unknown")
    link = f"https://us-east-1.console.aws.amazon.com/codesuite/codebuild/projects/{project}/build/{build_id}"
    sns.publish(TopicArn=TOPIC, Subject=f"CodeBuild {status}: {project}"[:100],
                Message=f"Build {build_id}\nProject: {project}\nStatus: {status}\nFailed phase: {phase}\n{link}")
    print("alerted", project, status, build_id)


def start_release(reason):
    ids = codebuild.list_builds_for_project(projectName=PROJECT, sortOrder="DESCENDING")["ids"][:5]
    running = sum(b["buildStatus"] == "IN_PROGRESS" for b in codebuild.batch_get_builds(ids=ids)["builds"]) if ids else 0
    if running >= 2:
        # One build is releasing and one is already waiting behind it; the waiting
        # build reads the newest successful Amplify job when it starts work.
        print("a release build is already queued; it will pick up the newest commit")
        return
    build = codebuild.start_build(projectName=PROJECT, environmentVariablesOverride=[
        {"name": "RELEASE_REASON", "value": reason, "type": "PLAINTEXT"}])["build"]
    print("started", build["id"], reason)


def alert_failed_job(job_id, commit, reasons):
    sns.publish(TopicArn=TOPIC, Subject=f"Amplify job {job_id} FAILED again; not retrying"[:100],
                Message=f"Amplify job {job_id} on {BRANCH} failed for commit {commit}.\n"
                        f"An automatic retry for this commit already ran, so no more are started.\n"
                        f"Status reasons: {reasons[:500]}\n"
                        f"https://us-east-1.console.aws.amazon.com/amplify/apps/{APP}/branches/{BRANCH}/deployments")
    print("alerted failed job", job_id, commit)
def maybe_retry(job_id):
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=50)["jobSummaries"]
    if jobs[0]["jobId"] != job_id:
        print("newer job exists; no retry")
        return
    job = amplify.get_job(appId=APP, branchName=BRANCH, jobId=job_id)["job"]
    commit = job["summary"].get("commitId")
    reasons = " ".join((s.get("statusReason") or "") for s in job.get("steps", [])).lower()
    # GetJob does not return jobType/jobReason for retried jobs, so the limit is
    # counted per commit: the first job of a commit may be retried once, any later
    # failed job for the same commit only sends an alert.
    same_commit = [j for j in jobs if j.get("commitId") == commit]
    if not commit or len(same_commit) > 1:
        print("commit already retried; not retrying again", job_id, commit, len(same_commit))
        alert_failed_job(job_id, commit, reasons)
        return
    print("retrying failed job", job_id, "transient" if any(w in reasons for w in TRANSIENT) else "non-transient", reasons[:300])
    new = amplify.start_job(appId=APP, branchName=BRANCH, jobType="RETRY", jobId=job_id,
                            jobReason=f"auto-retry of job {job_id}")
    print("retried", job_id, "as", new["jobSummary"]["jobId"])
def handler(event, _context):
    if event.get("source") == "aws.amplify":
        detail = event.get("detail", {})
        if detail.get("appId") != APP or detail.get("branchName") != BRANCH:
            return
        if detail.get("jobStatus") == "SUCCEED":
            start_release(f"amplify job {detail.get('jobId')}")
        elif detail.get("jobStatus") == "FAILED":
            maybe_retry(detail.get("jobId"))
    elif event.get("source") == "aws.codebuild":
        alert_build(event.get("detail", {}))
    elif event.get("source") == "schedule":
        start_release("daily")
