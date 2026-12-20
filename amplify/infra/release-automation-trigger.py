"""Source of the wecare-release-automation-trigger Lambda. It is embedded
verbatim as ZipFile code in release-automation.json; change both together.

- Amplify job SUCCEED on wecare.digital -> start the release CodeBuild build (circuit breaker applies;
  the build is started with RELEASE_SHA so coverage can be matched on the exact commit).
- Amplify job FAILED on wecare.digital -> at most one automatic retry per exact
  commit, only for an explicit transient infrastructure failure; otherwise alert.
- Daily schedule -> start the release build for the newest SUCCEED Amplify commit
  (deploys anything missed, reports drift).
- Every release build is started with an exact 40-character RELEASE_SHA. The build
  releases only that commit and the trigger never starts a build without one.
- Amplify job FAILED with a symbolic revision (for example HEAD from a manual StartJob
  without a commit) -> never retried; one alert per job pointing to the pinned release script.
- CodeBuild release or docs-image build FAILED/FAULT/TIMED_OUT -> one alarm email,
  so a build that dies before auto_release.py can report is still noticed.
- Reconcile (every 15 minutes) -> start a release only when the newest SUCCEED Amplify
  job has no SUCCEEDED release build for the same RELEASE_SHA that started after the
  job ended, nothing is running, and the circuit breaker is closed. This recovers events that were dropped or lost.
- Failure budget: at most MAX_ATTEMPTS automatic attempts per failure fingerprint,
  whatever the commit and whatever the date. Neither a new commit nor midnight resets
  it. A different fingerprint has its own budget; clearing an exhausted one is a
  reviewed manual delete of its RetryLedger item (documented in the runbook).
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
    """Five newest release builds, newest first. BatchGetBuilds does not promise to keep
    the request order, so rebuild it from the ListBuildsForProject IDs. A missing record
    fails closed: incomplete history must never permit an automatic launch."""
    ids = codebuild.list_builds_for_project(projectName=PROJECT, sortOrder="DESCENDING")["ids"][:5]
    if not ids:
        return []
    records = {b["id"]: b for b in codebuild.batch_get_builds(ids=ids)["builds"]}
    if any(i not in records for i in ids):
        raise RuntimeError("incomplete release build history; refusing automatic launch")
    return [records[i] for i in ids]
def circuit_open(builds, why):
    """Three newest release builds finished without success: stop every automatic start.

    One alert per incident (keyed by the newest build). Only a successful build,
    started by the owner, closes it."""
    # A running build (for example a manual recovery) cannot close an open circuit;
    # only a build that actually SUCCEEDED does.
    finished = [b for b in builds if b["buildStatus"] != "IN_PROGRESS"]
    if len(finished) < 3 or any(b["buildStatus"] == "SUCCEEDED" for b in finished[:3]):
        return False
    if budget(f"circuit-{finished[0]['id'].split(':')[-1]}", "alert", "", limit=1):
        sns.publish(TopicArn=TOPIC, Subject=f"Release circuit open: {BRANCH}"[:100],
                    Message="The last three release builds did not succeed. Automatic "
                            "release starts are paused until a release build succeeds.\n"
                            f"https://us-east-1.console.aws.amazon.com/codesuite/codebuild/projects/{PROJECT}")
    print("circuit open; automatic release paused:", why)
    return True


SHA_RE = re.compile(r"[0-9a-f]{40}")
def newest_succeeded():
    """Newest SUCCEED Amplify job summary on the branch, or None. Its commit is what is live."""
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=10).get("jobSummaries", [])
    return next((j for j in jobs if j.get("status") == "SUCCEED"), None)
def _when(value):
    """CodeBuild/Amplify timestamps as aware UTC datetimes (boto3 returns datetimes)."""
    if isinstance(value, str):
        value = datetime.datetime.fromisoformat(value)
    if not isinstance(value, datetime.datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=datetime.timezone.utc)
def start_release(reason, commit=""):
    commit = str(commit or "").lower()
    if not SHA_RE.fullmatch(commit):
        # Never start a build without an exact commit: resolve the live (newest SUCCEED) one.
        done = newest_succeeded()
        commit = str((done or {}).get("commitId") or "").lower()
        if not SHA_RE.fullmatch(commit):
            print("no exact commit to release; not starting", reason)
            return False
    builds = recent_builds()
    running = sum(b["buildStatus"] == "IN_PROGRESS" for b in builds)
    if running >= 2:
        # One build is releasing and one is already waiting behind it; the waiting
        # build reads the newest successful Amplify job when it starts work.
        print("a release build is already queued; it will pick up the newest commit")
        return False
    if circuit_open(builds, reason):
        return False
    try:
        env = [{"name": "RELEASE_REASON", "value": reason, "type": "PLAINTEXT"},
               {"name": "RELEASE_SHA", "value": commit, "type": "PLAINTEXT"}]
        build = codebuild.start_build(projectName=PROJECT, environmentVariablesOverride=env)["build"]
    except ClientError as exc:
        err = exc.response.get("Error", {})
        # CodeBuild reports the project concurrency limit as AccountLimitExceededException; the
        # message match covers the same condition arriving under another code.
        if err.get("Code") == "AccountLimitExceededException" or "concurrent build limit" in str(err.get("Message", "")).lower():
            # The project runs one build at a time. The 15-minute reconcile starts
            # the release again if this event is not covered by the running build.
            print("release build limit reached; reconcile will cover", reason)
            return False
        raise
    print("started", build["id"], reason)
    return True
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
def refund(fp, purpose):
    """Give back one budget unit spent for a start that did not happen. Never below 0."""
    try:
        ledger.update_item(
            TableName=RETRY_TABLE,
            Key={"claim": {"S": f"{APP}/{BRANCH}/fp/{fp}/{purpose}"}},
            UpdateExpression="ADD attempts :neg",
            ConditionExpression="attempts > :zero",
            ExpressionAttributeValues={":neg": {"N": "-1"}, ":zero": {"N": "0"}},
        )
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
            raise
def reconcile():
    done = newest_succeeded()
    if not done:
        print("no successful Amplify job to reconcile")
        return
    builds = recent_builds()
    if any(b["buildStatus"] == "IN_PROGRESS" for b in builds):
        print("a release build is running; nothing to reconcile")
        return
    if circuit_open(builds, "reconcile"):
        return
    # Coverage is exact-SHA: a SUCCEEDED build counts only when it was started for this
    # job's commit (RELEASE_SHA) after the job ended. The time condition stops an old build
    # from covering a later redeploy (for example a rollback) of the same commit; a timestamp
    # alone never proves which revision a build released.
    commit = str(done.get("commitId") or "").lower()
    job_end = _when(done.get("endTime"))
    def covers(build):
        if build["buildStatus"] != "SUCCEEDED":
            return False
        if job_end is None:
            return True
        started = _when(build.get("startTime"))
        return started is not None and started >= job_end - datetime.timedelta(seconds=60)
    released = {v.get("value") for b in builds if covers(b)
                for v in b.get("environment", {}).get("environmentVariables", []) if v.get("name") == "RELEASE_SHA"}
    if SHA_RE.fullmatch(commit) and commit in released:
        print("newest successful Amplify job is already released", commit)
        return
    job_id = str(done.get("jobId"))
    # Budget per unresolved failure, not per Amplify job: keyed by the last successful
    # build (the incident epoch) and the failed phase of the newest failed build, so a
    # new job, SHA or day does not reset it. A successful build starts a new incident.
    last_ok = next((b["id"].split(":")[-1] for b in builds if b["buildStatus"] == "SUCCEEDED"), "none")
    failed = next((b for b in builds if b["buildStatus"] not in ("SUCCEEDED", "IN_PROGRESS")), None)
    phase = next((p.get("phaseType") for p in reversed((failed or {}).get("phases", []))
                  if p.get("phaseStatus") not in (None, "SUCCEEDED")), "none") if failed else "unreleased"
    key = hashlib.sha256(f"{last_ok}|{phase}".encode()).hexdigest()[:16]
    if not budget(f"reconcile-{key}", "start", done.get("commitId", "")):
        print("reconcile budget exhausted for", key, "(last job", job_id + ")")
        return
    if not start_release(f"reconcile job {job_id}", commit):
        refund(f"reconcile-{key}", "start")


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
        # A symbolic revision (HEAD) is refused by amplify.yml before deployment. Retrying
        # it would build an unknown commit again, so never retry; tell the owner once.
        print("symbolic commit; no retry")
        if claim(f"job-{job_id}", "symbolic-alert", job_id):
            sns.publish(TopicArn=TOPIC, Subject=f"Amplify job {job_id} refused: symbolic revision"[:100],
                        Message=f"Job {job_id} on {BRANCH} was started without an exact commit "
                                f"(revision {summary.get('commitId')!r}) and was refused before deployment.\n"
                                "Nothing was deployed. Start a pinned release instead:\n"
                                "python3 scripts/release_exact_commit.py --commit <40-char sha> --start --wait\n"
                                f"https://us-east-1.console.aws.amazon.com/amplify/apps/{APP}/overview")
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
        alert_amplify(commit, job_id, f"Failure {fp} used {MAX_ATTEMPTS} automatic attempts; budget is permanent until the ledger item is cleared; escalating.")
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


def job_commit(job_id):
    try:
        summary = amplify.get_job(appId=APP, branchName=BRANCH, jobId=str(job_id))["job"]["summary"]
        return str(summary.get("commitId") or "").lower()
    except Exception as exc:
        print("could not read job commit", type(exc).__name__)
        return ""
def handler(event, _context):
    if event.get("source") == "aws.amplify":
        detail = event.get("detail", {})
        if detail.get("appId") != APP or detail.get("branchName") != BRANCH:
            return
        if detail.get("jobStatus") == "SUCCEED":
            start_release(f"amplify job {detail.get('jobId')}", job_commit(detail.get("jobId")))
        elif detail.get("jobStatus") == "FAILED":
            maybe_retry(detail.get("jobId"))
    elif event.get("source") == "aws.codebuild":
        alert_build(event.get("detail", {}))
    elif event.get("source") == "schedule":
        start_release("daily")  # resolves the newest SUCCEED Amplify commit
    elif event.get("source") == "reconcile":
        reconcile()
