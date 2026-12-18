"""Source of the wecare-release-automation-trigger Lambda. It is embedded
verbatim as ZipFile code in release-automation.json; change both together.

- Amplify job SUCCEED on wecare.digital -> start the release CodeBuild build.
  Every start (Amplify success, daily, reconcile) goes through start_release, which
  refuses to start while the circuit is open and records the target Amplify commit
  in the build as RELEASE_COMMIT.
- Amplify job FAILED on wecare.digital -> at most one automatic retry per exact
  commit, only for an explicit transient infrastructure failure; otherwise alert.
- Daily schedule -> start the release build (deploys anything missed, reports drift).
- CodeBuild release or docs-image build FAILED/FAULT/TIMED_OUT -> one alarm email,
  so a build that dies before auto_release.py can report is still noticed.
- Reconcile (every 15 minutes) -> start a release only when no SUCCEEDED release build
  recorded the exact commit of the newest SUCCEED Amplify job, nothing is running, and
  the circuit breaker is closed. A build that recorded no commit never counts as
  covering by timestamp alone. This recovers events that were dropped or lost.
- Circuit breaker: the last three release builds are all failed. While open, no path
  starts a release; one alert per incident (keyed by the newest build id). It closes
  when a release build succeeds (start one manually after review).
- Failure budget: at most MAX_ATTEMPTS automatic attempts per failure fingerprint,
  whatever the commit and whatever the date. Neither a new commit nor midnight resets
  it. The reconcile start budget is keyed by the fingerprint of the unresolved release
  build failure (status, failed phases, normalized messages), not by the Amplify job id;
  with no failure evidence it is keyed by the exact commit. A different fingerprint has
  its own budget; clearing an exhausted one is a reviewed manual delete of its
  RetryLedger item (documented in the runbook).
"""
import datetime
import hashlib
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
MAX_ATTEMPTS = 3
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


def recent_builds():
    ids = codebuild.list_builds_for_project(projectName=PROJECT, sortOrder="DESCENDING")["ids"][:5]
    return codebuild.batch_get_builds(ids=ids)["builds"] if ids else []


def newest_success(limit=10):
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=limit).get("jobSummaries", [])
    return next((j for j in jobs if j.get("status") == "SUCCEED"), None)


def valid_commit(value):
    return isinstance(value, str) and re.fullmatch(r"[0-9a-f]{40}", value) is not None


def circuit_open(builds):
    return len(builds) >= 3 and all(b["buildStatus"] not in ("SUCCEEDED", "IN_PROGRESS") for b in builds[:3])


def pause_if_open(builds, commit):
    """True while the circuit is open. One alert per incident (newest build id)."""
    if not circuit_open(builds):
        return False
    if budget(f"circuit-{builds[0]['id'].split(':')[-1]}", "alert", commit or "", limit=1):
        sns.publish(TopicArn=TOPIC, Subject=f"Release circuit open: {BRANCH}"[:100],
                    Message="The last three release builds did not succeed. Automatic release "
                            "starts (Amplify success, daily and reconcile) are paused until a "
                            "release build succeeds; start one manually after review. The retry "
                            "budget is permanent: it is not reset by a new commit or UTC midnight, "
                            "only by reviewed deletion of its RetryLedger item.\n"
                            f"https://us-east-1.console.aws.amazon.com/codesuite/codebuild/projects/{PROJECT}")
    print("circuit open; automatic release start paused")
    return True


def build_revision(build):
    for var in build.get("environment", {}).get("environmentVariables", []):
        if var.get("name") == "RELEASE_COMMIT" and valid_commit(var.get("value")):
            return var["value"]
    return None


def start_release(reason, builds=None, commit=None):
    if builds is None:
        builds = recent_builds()
    if commit is None:
        done = newest_success()
        commit = (done or {}).get("commitId")
    if pause_if_open(builds, commit):
        return
    if sum(b["buildStatus"] == "IN_PROGRESS" for b in builds) >= 2:
        # One build is releasing and one is already waiting behind it; the waiting
        # build reads the newest successful Amplify job when it starts work.
        print("a release build is already queued; it will pick up the newest commit")
        return
    overrides = [{"name": "RELEASE_REASON", "value": reason, "type": "PLAINTEXT"}]
    if valid_commit(commit):
        # The build releases the newest SUCCEED job at run time, which is this commit
        # or newer. The recorded value is what reconcile compares for coverage.
        overrides.append({"name": "RELEASE_COMMIT", "value": commit, "type": "PLAINTEXT"})
    try:
        build = codebuild.start_build(projectName=PROJECT, environmentVariablesOverride=overrides)["build"]
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "AccountLimitExceededException":
            # The project runs one build at a time. The 15-minute reconcile starts
            # the release again if this event is not covered by the running build.
            print("release build limit reached; reconcile will cover", reason)
            return
        raise
    print("started", build["id"], reason)


def fingerprint(text):
    """Stable id of a failure class: the sorted transient markers found in the text."""
    hits = sorted(word for word in TRANSIENT if word in text)
    return hashlib.sha256("|".join(hits).encode()).hexdigest()[:16]
def budget(fp, purpose, commit, limit=MAX_ATTEMPTS):
    """Atomic attempt counter per failure fingerprint, across commits and days."""
    now = datetime.datetime.now(datetime.timezone.utc)
    try:
        ledger.update_item(
            TableName=RETRY_TABLE,
            Key={"claim": {"S": f"{APP}/{BRANCH}/fp/{fp}/{purpose}"}},
            UpdateExpression="ADD attempts :one SET lastSha = :sha, lastAt = :at",
            ConditionExpression="attribute_not_exists(attempts) OR attempts < :max",
            ExpressionAttributeValues={":one": {"N": "1"}, ":max": {"N": str(limit)},
                                       ":sha": {"S": str(commit)}, ":at": {"S": now.isoformat()}},
        )
        return True
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            return False
        raise
def build_fingerprint(builds):
    """Stable id of the unresolved release failure: the distinct failure classes of the
    newest consecutive non-SUCCEEDED builds. Ids, digits and hashes are stripped so the
    same failure on a new build, commit or day maps to the same fingerprint."""
    classes = set()
    for b in builds:
        if b["buildStatus"] == "SUCCEEDED":
            break
        phases = []
        for ph in b.get("phases", []):
            if ph.get("phaseStatus") in (None, "SUCCEEDED"):
                continue
            ctx = sorted(f"{c.get('statusCode', '')}:{normalize(c.get('message', ''))}" for c in ph.get("contexts", []))
            phases.append(f"{ph.get('phaseType')}={ph.get('phaseStatus')}[{';'.join(ctx)}]")
        classes.add(f"{b['buildStatus']}|{'|'.join(sorted(phases))}")
    if not classes:
        return None
    return hashlib.sha256("\n".join(sorted(classes)).encode()).hexdigest()[:16]


def normalize(message):
    text = str(message).lower()
    text = re.sub(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", "", text)
    text = re.sub(r"\b[0-9a-f]{7,}\b", "", text)
    text = re.sub(r"\d+", "", text)
    return re.sub(r"\s+", " ", text).strip()[:160]


def reconcile():
    done = newest_success()
    if not done:
        print("no successful Amplify job to reconcile")
        return
    builds = recent_builds()
    if any(b["buildStatus"] == "IN_PROGRESS" for b in builds):
        print("a release build is running; nothing to reconcile")
        return
    commit = done.get("commitId", "")
    if pause_if_open(builds, commit):
        return
    # Coverage is the exact revision, never a timestamp: a build with no recorded
    # RELEASE_COMMIT, or a different one, does not cover this Amplify commit.
    if valid_commit(commit) and any(b["buildStatus"] == "SUCCEEDED" and build_revision(b) == commit for b in builds):
        print("newest successful Amplify job is already released")
        return
    fp = build_fingerprint(builds)
    key = f"reconcile-fail-{fp}" if fp else f"reconcile-rev-{commit or 'unknown'}"
    if not budget(key, "start", commit):
        print("reconcile budget exhausted for", key)
        return
    start_release(f"reconcile job {done.get('jobId')}", builds, commit)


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
    fp = fingerprint(reasons)
    # Some GetJob responses omit jobType entirely. The durable claim, not that
    # optional field, is the authoritative retry budget.
    if not eligible:
        alert_amplify(commit, job_id, "Deterministic or unclassified failure; automatic retry suppressed.")
        return
    if not claim(commit, "retry", job_id):
        alert_amplify(commit, job_id, "Automatic retry budget already consumed.")
        return
    if not budget(fp, "retry", commit):
        alert_amplify(commit, job_id, f"Failure {fp} used {MAX_ATTEMPTS} automatic attempts. The budget is permanent: a new "
                                 "commit or UTC midnight does not reset it. Reset needs reviewed deletion of "
                                 f"RetryLedger item {APP}/{BRANCH}/fp/{fp}/retry; escalating.")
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
    elif event.get("source") == "reconcile":
        reconcile()
