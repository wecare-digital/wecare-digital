"""Source of the wecare-release-automation-trigger Lambda. It is embedded
verbatim as ZipFile code in release-automation.json; change both together.

- The commit source is the newest SUCCEEDED Gen 3 production deployment (amplifygen3), accepted only
  while the production alias routes 100% to a successful deployment of that exact commit.
- Classic Amplify job SUCCEED on wecare.digital (kept until the classic app is retired) -> start the release
  CodeBuild build only for the Gen 3 deployment of the same commit (circuit breaker applies; the build is
  started with RELEASE_SHA; one claim per Gen 3 deployment id, so a duplicate delivery releases once and
  a redeploy of the same SHA, which has a new deployment id, releases again).
- Amplify job FAILED on wecare.digital -> at most one automatic retry per exact
  commit, only for an explicit transient infrastructure failure; otherwise alert.
- Daily schedule -> start a build pinned to the latest successful Gen 3 deployment (deploys anything missed, reports drift).
- CodeBuild release or docs-image build FAILED/FAULT/TIMED_OUT -> one alarm email,
  so a build that dies before auto_release.py can report is still noticed.
- Reconcile (every 15 minutes) -> start a release only when the newest SUCCEEDED Gen 3
  deployment commit has no successful backend build, nothing is running, and the
  circuit breaker is closed. This recovers events that were dropped or lost.
- Failure budget: at most MAX_ATTEMPTS automatic attempts per failure fingerprint,
  whatever the commit and whatever the date. Neither a new commit nor midnight resets
  it. A different fingerprint has its own budget; clearing an exhausted one is a
  reviewed manual delete of its RetryLedger item (documented in the runbook).
"""
import datetime
import hashlib
import json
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
def start_release(reason, commit):
    if not SHA_RE.fullmatch(commit):
        print("missing exact commit; no backend release", reason)
        return False
    builds = recent_builds()
    running = sum(b["buildStatus"] == "IN_PROGRESS" for b in builds)
    if running >= 2:
        # One build is releasing and one is already waiting behind it.
        # Reconciliation covers a later commit if its event cannot start a build.
        print("a release build is already queued; reconcile will cover later commits")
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
GEN3 = {"AppName": "wecare-digital", "EnvironmentName": "production"}


def production_deployment(client, commit):
    """Only accept one fully routed deployment from our GitHub repository."""
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        return None
    alias = client.get_alias(**GEN3, AliasName="production")
    routes = alias["RoutingConfig"]
    if len(routes) != 1 or routes[0]["Weight"] != 100:
        return None
    deployment_id = routes[0]["DeploymentId"]
    deployment = client.get_deployment(**GEN3, DeploymentId=deployment_id)
    git = deployment.get("SourceConfig", {}).get("GitSource", {})
    if (deployment["Status"] != "SUCCEEDED" or deployment["DeploymentId"] != deployment_id
            or git.get("CommitId") != commit
            or git.get("RepositoryUrl", "").removesuffix(".git") != "https://github.com/wecare-digital/wecare-digital"):
        return None
    return deployment_id


def emit_metric(name):
    """CloudWatch Embedded Metric Format line: Wecare/Release <name> = 1 per Function, no extra IAM.

    Only inside the deployed Lambda. CloudWatch Logs extracts EMF from any log group, so the
    same code run by the Gen 3 build tests must never print it, and the alarms match the
    Function dimension so stray test output can never count."""
    function = os.environ.get("AWS_LAMBDA_FUNCTION_NAME")
    if not function:
        return
    print(json.dumps({"_aws": {"Timestamp": int(datetime.datetime.now(datetime.timezone.utc).timestamp() * 1000),
                               "CloudWatchMetrics": [{"Namespace": "Wecare/Release", "Dimensions": [["Function"]],
                                                      "Metrics": [{"Name": name, "Unit": "Count"}]}]},
                      "Function": function, name: 1}))


def monitor_gen3(client):
    # Cover failures even if a later deployment already recovered between polls.
    cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=24)
    for page in client.get_paginator("list_deployments_for_environment").paginate(**GEN3):
        for deployment in page["Deployments"]:
            if deployment["Status"] != "FAILED" or deployment.get("EndedAt", deployment["CreatedAt"]) < cutoff:
                continue
            identifier = deployment["DeploymentId"]
            key = {"claim": {"S": f"gen3/production/failed/{identifier}"}}
            if ledger.get_item(TableName=RETRY_TABLE, Key=key, ConsistentRead=True).get("Item"):
                continue
            # Record only after SNS accepts it so a transient outage can be retried.
            sns.publish(TopicArn=TOPIC, Subject="Amplify Gen 3 production deployment failed",
                        Message=f"wecare-digital production deployment {identifier} failed.")
            try:
                ledger.put_item(TableName=RETRY_TABLE, Item=key,
                                ConditionExpression="attribute_not_exists(#claim)",
                                ExpressionAttributeNames={"#claim": "claim"})
            except ClientError as exc:
                if exc.response.get("Error", {}).get("Code") != "ConditionalCheckFailedException":
                    raise


def job_commit(deployment_id):
    """Commit of a SUCCEEDED Gen 3 production deployment, else ''."""
    try:
        deployment = boto3.client("amplifygen3").get_deployment(**GEN3, DeploymentId=str(deployment_id))
        if deployment.get("Status") != "SUCCEEDED":
            return ""
        return str(deployment.get("SourceConfig", {}).get("GitSource", {}).get("CommitId") or "")
    except Exception as exc:
        print("could not read deployment commit", type(exc).__name__)
        return ""
def latest_successful_job():
    """Newest SUCCEEDED Gen 3 production deployment, only while the alias gate accepts its commit."""
    client = boto3.client("amplifygen3")
    done = [d for page in client.get_paginator("list_deployments_for_environment").paginate(**GEN3)
            for d in page["Deployments"] if d.get("Status") == "SUCCEEDED"]
    if not done:
        return {}
    newest = max(done, key=lambda d: d.get("EndedAt") or d["CreatedAt"])
    deployment_id = str(newest["DeploymentId"])
    commit = job_commit(deployment_id)
    if not commit or not production_deployment(client, commit):
        return {}
    return {"deploymentId": deployment_id, "commitId": commit, "endTime": newest.get("EndedAt") or newest["CreatedAt"]}
def classic_job_commit(job_id):
    try:
        summary = amplify.get_job(appId=APP, branchName=BRANCH, jobId=str(job_id))["job"]["summary"]
        return str(summary.get("commitId") or "") if summary.get("status") == "SUCCEED" else ""
    except Exception as exc:
        print("could not read job commit", type(exc).__name__)
        return ""
def latest_classic_job():
    jobs = amplify.list_jobs(appId=APP, branchName=BRANCH, maxResults=10).get("jobSummaries", [])
    done = next((j for j in jobs if j.get("status") == "SUCCEED"), {})
    if done and production_deployment(boto3.client("amplifygen3"), done.get("commitId") or ""):
        return done
    return {}
def current_build(build, commit, job_end):
    if build["buildStatus"] != "SUCCEEDED":
        return False
    env = {v["name"]: v["value"] for v in build.get("environment", {}).get("environmentVariables", [])}
    started = build.get("startTime")
    if isinstance(started, str):
        started = datetime.datetime.fromisoformat(started)
    return (env.get("RELEASE_SHA") == commit and env.get("RELEASE_CONTRACT") == "exact-sha-v1"
            and not env.get("DRY_RUN") and job_end is not None and started is not None
            and started >= job_end - datetime.timedelta(seconds=60))


def reconcile():
    done = latest_successful_job()
    commit = str(done.get("commitId") or "")
    if not SHA_RE.fullmatch(commit):
        print("no successful Gen 3 deployment to reconcile")
        return
    builds = recent_builds()
    if any(b["buildStatus"] == "IN_PROGRESS" for b in builds):
        print("a release build is running; nothing to reconcile")
        return
    if circuit_open(builds, "reconcile"):
        return
    # A prior deployment of the same SHA must not cover a subsequent redeploy.
    job_end = done.get("endTime")
    if isinstance(job_end, str):
        job_end = datetime.datetime.fromisoformat(job_end)
    if any(current_build(build, commit, job_end) for build in builds):
        print("newest successful Gen 3 deployment is already released", commit)
        return
    job_id = done["deploymentId"]
    # Budget per unresolved failure, not per deployment: keyed by the last successful
    # build (the incident epoch) and the failed phase of the newest failed build, so a
    # new job, SHA or day does not reset it. A successful build starts a new incident.
    last_ok = next((b["id"].split(":")[-1] for b in builds if b["buildStatus"] == "SUCCEEDED"), "none")
    failed = next((b for b in builds if b["buildStatus"] not in ("SUCCEEDED", "IN_PROGRESS")), None)
    phase = next((p.get("phaseType") for p in reversed((failed or {}).get("phases", []))
                  if p.get("phaseStatus") not in (None, "SUCCEEDED")), "none") if failed else "unreleased"
    key = hashlib.sha256(f"{last_ok}|{phase}".encode()).hexdigest()[:16]
    if not budget(f"reconcile-{key}", "start", done.get("commitId", "")):
        print("reconcile budget exhausted for", key, "(deployment", job_id + ")")
        return
    if not start_release(f"reconcile deployment {job_id}", commit):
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
        alert_amplify(f"unpinned-job-{job_id}", job_id,
                      "Start a pinned release: python3 scripts/release_exact_commit.py --commit <sha> --start --wait")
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
        new = amplify.start_job(appId=APP, branchName=BRANCH, jobType="RELEASE", commitId=commit,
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
            job_id = str(detail.get("jobId") or "")
            if not job_id.isdigit():
                return
            commit = classic_job_commit(job_id)
            latest = latest_classic_job()
            # An old event for a previous deployment of the SAME SHA is also stale.
            if (not SHA_RE.fullmatch(commit) or commit != latest.get("commitId")
                    or job_id != str(latest.get("jobId"))):
                return
            # Gen 3 is the commit source: release only the Gen 3 deployment of this commit.
            # If it is not live yet, the 15-minute reconcile releases it.
            gen3 = latest_successful_job()
            if gen3.get("commitId") != commit:
                print("Gen 3 has not deployed", commit, "yet; reconcile will cover")
                return
            deployment_id = gen3["deploymentId"]
            # EventBridge is at-least-once. A successful or in-flight build for
            # this exact event must not be queued again, even after a cold start.
            reason = f"amplify job {job_id}"
            for build in recent_builds():
                env = {v["name"]: v["value"] for v in build.get("environment", {}).get("environmentVariables", [])}
                if (build["buildStatus"] in ("IN_PROGRESS", "SUCCEEDED")
                        and env.get("RELEASE_SHA") == commit
                        and env.get("RELEASE_CONTRACT") == "exact-sha-v1"
                        and not env.get("DRY_RUN")
                        and env.get("RELEASE_REASON") in (reason, f"reconcile job {job_id}",
                                                          f"reconcile deployment {deployment_id}")):
                    print("exact Amplify event already covered", job_id, commit)
                    return
            # Persist one claim per Gen 3 deployment id, not per SHA: a deliberate
            # redeploy of the same SHA has a new id and can still be released. If
            # starting is blocked or fails, the bounded reconciliation recovers it.
            if claim(commit, f"release-gen3-{deployment_id}", deployment_id):
                start_release(reason, commit)
            else:
                print("duplicate successful Gen 3 deployment", deployment_id)
        elif detail.get("jobStatus") == "FAILED":
            maybe_retry(detail.get("jobId"))
    elif event.get("source") == "aws.codebuild":
        alert_build(event.get("detail", {}))
    elif event.get("source") == "schedule":
        start_release("daily", str(latest_successful_job().get("commitId") or ""))
    elif event.get("source") == "reconcile":
        try:
            monitor_gen3(boto3.client("amplifygen3"))
            emit_metric("Gen3MonitorRuns")
        except Exception as error:
            # A monitor failure must not stop release reconciliation, but it must be
            # visible: the Gen3MonitorErrors alarm pages the owner.
            print("gen3 failure monitor error", type(error).__name__, error)
            emit_metric("Gen3MonitorErrors")
        reconcile()
