"""Source of the wecare-release-automation-trigger Lambda. It is embedded
verbatim as ZipFile code in release-automation.json; change both together.

- Amplify job SUCCEED on wecare.digital -> start the release CodeBuild build.
- Amplify job FAILED on wecare.digital -> retry it once per commit when the failure
  looks transient; otherwise (or when the commit was already attempted) email once.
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


def notify_failed_job(job_id, commit, reason, detail=""):
    link = f"https://us-east-1.console.aws.amazon.com/amplify/apps/{APP}/branches/{BRANCH}/deployments"
    sns.publish(TopicArn=TOPIC, Subject=f"Amplify deploy FAILED: {BRANCH} job {job_id}"[:100],
                Message=f"Job {job_id}\nCommit: {commit}\nNo automatic retry: {reason}\n{detail[:300]}\n{link}")
    print("alerted", job_id, commit, reason)


def maybe_retry(job_id):
    """Retry a failed Amplify job at most once per commit, only for transient failures.

    GetJob summaries do not reliably carry jobType, so a retry is detected by
    counting Amplify jobs for the same commit id (the retry job shares it).
    Any other job for the commit means the one automatic attempt is spent.
    """
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=50)["jobSummaries"]
    if not jobs or jobs[0]["jobId"] != job_id:
        print("newer job exists; no retry")
        return
    job = amplify.get_job(appId=APP, branchName=BRANCH, jobId=job_id)["job"]
    commit = job["summary"].get("commitId") or jobs[0].get("commitId")
    if not commit:
        notify_failed_job(job_id, "unknown", "commit id unavailable, cannot enforce the retry limit")
        return
    attempts = [j["jobId"] for j in jobs if j.get("commitId") == commit]
    if len(attempts) > 1:
        notify_failed_job(job_id, commit, f"commit already built {len(attempts)} times ({', '.join(attempts)})")
        return
    reasons = " ".join((s.get("statusReason") or "") for s in job.get("steps", [])).lower()
    if not any(w in reasons for w in TRANSIENT):
        notify_failed_job(job_id, commit, "failure is not transient; rebuilding would fail again", reasons)
        return
    print("retrying failed job", job_id, commit, reasons[:300])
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
