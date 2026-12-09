"""Source of the wecare-release-automation-trigger Lambda. It is embedded
verbatim as ZipFile code in release-automation.json; change both together.

- Amplify job SUCCEED on wecare.digital -> start the release CodeBuild build.
- Amplify job FAILED on wecare.digital -> at most one automatic retry per exact
  commit, only for an explicit transient infrastructure failure; otherwise alert.
- Daily schedule -> start the release build (deploys anything missed, reports drift).
- CodeBuild release or docs-image build FAILED/FAULT/TIMED_OUT -> one alarm email,
  so a build that dies before auto_release.py can report is still noticed.
"""
import os
import re

import boto3
from botocore.exceptions import ClientError

APP, BRANCH, PROJECT = os.environ["APP_ID"], os.environ["BRANCH"], os.environ["PROJECT"]
# Fail closed: source/contract errors and generic command timeouts are not
# infrastructure evidence. Only explicit service/throttling reasons qualify.
TRANSIENT = ("service unavailable", "internalfailure", "internal server error",
             "throttlingexception", "too many requests", "request limit exceeded",
             "rate exceeded", "infrastructure failure")
DETERMINISTIC = ("assertionerror", "release contract", "compilation", "type error",
                 "syntaxerror", "exit code", "command failed", "npm err", "test failed")
TOPIC = os.environ["TOPIC_ARN"]
amplify = boto3.client("amplify")
codebuild = boto3.client("codebuild")
sns = boto3.client("sns")
ledger = boto3.client("dynamodb")
RETRY_TABLE = os.environ["RETRY_TABLE"]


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


def claim(commit, purpose, job_id):
    """Atomic, permanent per-revision claim. A missing ledger never permits retry."""
    try:
        ledger.put_item(
            TableName=RETRY_TABLE,
            Item={"claim": {"S": f"{APP}/{BRANCH}/{commit}/{purpose}"},
                  "jobId": {"S": str(job_id)}},
            ConditionExpression="attribute_not_exists(#claim)",
            ExpressionAttributeNames={"#claim": "claim"},
        )
        return True
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise


def alert_amplify(commit, job_id, reason):
    # Keep the alert safe and concise; do not include arbitrary build-log content.
    if claim(commit, "alert", job_id):
        sns.publish(TopicArn=TOPIC,
                    Subject=f"Amplify FAILED: {BRANCH}"[:100],
                    Message=f"Revision: {commit}\nJob: {job_id}\n{reason}\n"
                            f"https://us-east-1.console.aws.amazon.com/amplify/apps/{APP}/overview")
    else:
        print("failure already alerted", commit)


def maybe_retry(job_id):
    if not isinstance(job_id, str) or not job_id.isdigit():
        print("invalid Amplify job identifier")
        return
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=1).get("jobSummaries", [])
    if not jobs or str(jobs[0].get("jobId")) != job_id:
        print("newer job exists or no job; no retry")
        return
    job = amplify.get_job(appId=APP, branchName=BRANCH, jobId=job_id)["job"]
    summary = job["summary"]
    if summary.get("status") != "FAILED":
        return
    commit = str(summary.get("commitId") or "").lower()
    if not re.fullmatch(r"[0-9a-f]{40}", commit):
        print("missing exact commit; no retry")
        return
    reasons = " ".join((step.get("statusReason") or "") for step in job.get("steps", [])).lower()
    eligible = any(word in reasons for word in TRANSIENT) and not any(word in reasons for word in DETERMINISTIC)
    # Some GetJob responses omit jobType entirely. The durable claim, not that
    # optional field, is the authoritative retry budget.
    if not eligible:
        alert_amplify(commit, job_id, "Deterministic or unclassified failure; automatic retry suppressed.")
        return
    if not claim(commit, "retry", job_id):
        alert_amplify(commit, job_id, "Automatic retry budget already consumed.")
        return
    # Claim before the call, so timeouts, duplicate delivery, and uncertain
    # StartJob outcomes cannot start a second retry for this commit.
    try:
        new = amplify.start_job(appId=APP, branchName=BRANCH, jobType="RETRY", jobId=job_id,
                                jobReason=f"auto-retry of job {job_id}")
        print("retried", job_id, "as", new["jobSummary"]["jobId"])
    except Exception:
        alert_amplify(commit, job_id, "Automatic retry could not be confirmed; budget consumed. Review manually.")
        raise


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
