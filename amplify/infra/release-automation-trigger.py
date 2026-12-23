"""Source of the wecare-release-automation-trigger Lambda. It is embedded
verbatim as ZipFile code in release-automation.json; change both together.

- The commit source is the newest SUCCEEDED Gen 3 production deployment (amplifygen3), accepted only
  while the production alias routes 100% to a successful deployment of that exact commit.
- Daily schedule -> start a build pinned to the latest successful Gen 3 deployment (deploys anything missed, reports drift).
- CodeBuild release or docs-image build FAILED/FAULT/TIMED_OUT -> one alarm email,
  so a build that dies before auto_release.py can report is still noticed.
- Reconcile (every 15 minutes) -> start a release only when the newest SUCCEEDED Gen 3
  deployment commit has no successful backend build, nothing is running, and the
  circuit breaker is closed. This recovers events that were dropped or lost.
- Gen 3 promote (CloudWatch Logs subscription on the Gen 3 build log, line "GEN3 GATES PASSED",
  written by scripts/gen3_build.sh seconds before the service promotes the deployment) -> wait
  briefly until the production alias serves that deployment, then run the same reconcile as
  above. Gen 3 writes no CloudTrail event when it promotes, so this is the earliest signal.
  Reconcile stays as the safety net; the reserved concurrency of 1 serializes both paths, so
  the second sees the build the first started and starts nothing.
- Reconcile budget: at most MAX_ATTEMPTS automatic starts per reconcile key, whatever the
  date. Clearing an exhausted one is a reviewed manual delete of its RetryLedger item
  (documented in the runbook).
- Release switch: SSM parameter RELEASE_SWITCH must read "on" for any automatic start
  (train, promote, reconcile, daily). Missing or unreadable means paused. auto-merge.yml
  reads the same parameter, so "off" also stops merges.
- Release train (every reconcile tick): merges do not deploy (the Gen 3 environment has no
  PUSH trigger). When the branch tip is ahead of production, every first-parent commit
  between them is a merged same-repo PR whose head passed both required checks, no
  deployment or release build is running, and BATCH_MINUTES have passed since the last
  deployment (or a PR in the batch carries URGENT_LABEL, or the owner invokes
  {"source": "train", "urgent": true}), create ONE Gen 3 deployment of the tip. Docs-only
  batches are not deployed.
- Concurrency: the release project runs one build at a time, so a start while one is running is
  skipped without calling StartBuild (no error); reconcile picks the commit up when it ends.
- Frontend-only commits: reconcile does not start a backend build when GitHub compare against the
  last successful release shows only FRONTEND_ONLY paths (see backend_unchanged; any doubt builds).
- Smoke after promote: home (serving the new build id), sign-in page and its state API,
  checkout page and the price API. No form submission, OTP or payment. Failure pauses the
  switch, routes production back to the previous deployment (auto-promote set to MANUAL)
  and emails; the backend release is not started. After a backend release build succeeds
  the same smoke runs again; failure pauses and emails (Lambda alias rollback is manual).
"""
import base64
import datetime
import gzip
import hashlib
import json
import os
import re
import time
import urllib.error
import urllib.request

import boto3
from botocore.exceptions import ClientError

BRANCH, PROJECT = os.environ["BRANCH"], os.environ["PROJECT"]
LEDGER_PREFIX = f"wecare-digital/{BRANCH}"
MAX_ATTEMPTS = 3
TOPIC = os.environ["TOPIC_ARN"]
codebuild = boto3.client("codebuild")
sns = boto3.client("sns")
ledger = boto3.client("dynamodb")
RETRY_TABLE = os.environ["RETRY_TABLE"]
SWITCH = os.environ["RELEASE_SWITCH"]
ssm = boto3.client("ssm")


def releases_enabled():
    """True only when the release switch reads exactly "on"; anything else pauses (fail closed)."""
    try:
        value = ssm.get_parameter(Name=SWITCH)["Parameter"]["Value"]
    except Exception as exc:
        print("release switch unreadable; automatic releases paused:", type(exc).__name__)
        return False
    if value.strip() != "on":
        print("release switch is", repr(value.strip()[:10]), "- automatic releases paused")
        return False
    return True


def pause_releases(why):
    ssm.put_parameter(Name=SWITCH, Value="off", Type="String", Overwrite=True)
    print("release switch set to off:", why)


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
def skipped(build):
    """A release build that ended SUCCEEDED without releasing: its SHA was no longer the newest Gen 3 deployment
    (log line RELEASE_SKIPPED_SUPERSEDED). It is neither a release nor proof that the failure circuit may close."""
    return any(v.get("name") == "RELEASE_OUTCOME" and v.get("value") == "skipped"
               for v in build.get("exportedEnvironmentVariables") or [])
def circuit_open(builds, why):
    """Three newest release builds finished without success: stop every automatic start.

    One alert per incident (keyed by the newest build). Only a successful build,
    started by the owner, closes it."""
    # A running build (for example a manual recovery) cannot close an open circuit;
    # only a build that actually SUCCEEDED does.
    finished = [b for b in builds if b["buildStatus"] != "IN_PROGRESS" and not skipped(b)]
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
    if circuit_open(builds, reason):
        return False
    running = sum(b["buildStatus"] == "IN_PROGRESS" for b in builds)
    if running >= 1:
        # The project runs one build at a time (ConcurrentBuildLimit=1) and CodeBuild does not queue
        # past it: StartBuild would fail with AccountLimitExceededException. Skip without calling it.
        # The running build serializes its own release; reconcile (15 minutes) starts the next one
        # for any later commit once it ends. The except below still covers a start that races it.
        print("a release build is running; reconcile will cover later commits")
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
def budget(fp, purpose, commit, limit=MAX_ATTEMPTS):
    """Atomic attempt counter per failure fingerprint, across commits and days."""
    now = datetime.datetime.now(datetime.timezone.utc)
    try:
        ledger.update_item(
            TableName=RETRY_TABLE,
            Key={"claim": {"S": f"{LEDGER_PREFIX}/fp/{fp}/{purpose}"}},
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
            Key={"claim": {"S": f"{LEDGER_PREFIX}/fp/{fp}/{purpose}"}},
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
def current_build(build, commit, job_end):
    if build["buildStatus"] != "SUCCEEDED" or skipped(build):
        return False
    env = {v["name"]: v["value"] for v in build.get("environment", {}).get("environmentVariables", [])}
    started = build.get("startTime")
    if isinstance(started, str):
        started = datetime.datetime.fromisoformat(started)
    return (env.get("RELEASE_SHA") == commit and env.get("RELEASE_CONTRACT") == "exact-sha-v1"
            and not env.get("DRY_RUN") and job_end is not None and started is not None
            and started >= job_end - datetime.timedelta(seconds=60))


# Backend relevance of a commit. A release build deploys Lambda code, stages backend packages and
# rebuilds the docs-scraper image, so a commit that only touches the paths below cannot change
# anything it would publish. The deployed backend is already what the last SUCCEEDED release build
# (same exact-sha contract, not a dry run, not skipped) published, so a build for such a commit
# would find nothing to do. Skip it only when ALL of these hold; any doubt starts the build:
#   - that baseline build is in the recent history and its RELEASE_SHA is a full SHA;
#   - GitHub compare baseline...commit answers "ahead" with every changed file listed (fewer than
#     300, renames checked on both names);
#   - every changed file (new and previous name) matches FRONTEND_ONLY.
# FRONTEND_ONLY is an allowlist of paths no release step reads. src/content is excluded on purpose:
# scripts/check_live_catalogue_slug_parity.py reads it and deploy_all_lambdas.py packages
# src/content/invoicePresets.json. Only reconcile skips: the daily run (drift check) always builds. Skipped
# commits publish no customer-commerce/*-release/<sha>/ packages; the last released SHA has
# identical ones. The decision is recorded per commit in the ledger so the 15-minute reconcile does
# not ask GitHub again.
FRONTEND_ONLY = re.compile(
    r"(?!.*\.\.)(src/(components|pages|styles|hooks|contexts|panels)/.+|public/.+|docs/.+\.md|[A-Za-z0-9_.-]+\.md)")


def release_baseline(builds):
    """RELEASE_SHA of the newest real, SUCCEEDED release build in `builds`, else ''."""
    for build in builds:
        if build["buildStatus"] != "SUCCEEDED" or skipped(build):
            continue
        env = {v["name"]: v["value"] for v in build.get("environment", {}).get("environmentVariables", [])}
        sha = env.get("RELEASE_SHA", "")
        if env.get("RELEASE_CONTRACT") == "exact-sha-v1" and not env.get("DRY_RUN") and SHA_RE.fullmatch(sha):
            return sha
    return ""


def backend_unchanged(commit, builds):
    """True only when it is proven that `commit` changed nothing a release build would publish."""
    claim = {"claim": {"S": f"{LEDGER_PREFIX}/frontend-only/{commit}"}}
    try:
        if ledger.get_item(TableName=RETRY_TABLE, Key=claim, ConsistentRead=True).get("Item"):
            print("no backend change since the last release (recorded)", commit[:12])
            return True
        base = release_baseline(builds)
        if not base:
            return False
        compare = github(f"compare/{base}...{commit}?per_page=100")
        files, page = list(compare.get("files") or []), 1
        while len(files) == page * 100 and page < 3:
            page += 1
            files += github(f"compare/{base}...{commit}?per_page=100&page={page}").get("files") or []
        if compare.get("status") != "ahead" or not 0 < len(files) < 300:
            return False
        if not all(FRONTEND_ONLY.fullmatch(f.get("filename", "")) and FRONTEND_ONLY.fullmatch(f.get("previous_filename") or f.get("filename", ""))
                   for f in files):
            return False
        ledger.put_item(TableName=RETRY_TABLE, Item={**claim, "baseline": {"S": base}, "files": {"N": str(len(files))}})
    except Exception as exc:  # any doubt, including GitHub or ledger errors, means build
        print("backend change check inconclusive; building:", type(exc).__name__)
        return False
    print(f"no backend change in {len(files)} file(s) since release {base[:12]}; build skipped", commit[:12])
    emit_metric("BuildsSkippedFrontendOnly")
    return True


def reconcile(label="reconcile"):
    done = latest_successful_job()
    commit = str(done.get("commitId") or "")
    if not SHA_RE.fullmatch(commit):
        print("no successful Gen 3 deployment to reconcile")
        return
    builds = recent_builds()
    if any(b["buildStatus"] == "IN_PROGRESS" for b in builds):
        print("a release build is running; nothing to reconcile")
        return
    if circuit_open(builds, label):
        return
    # A prior deployment of the same SHA must not cover a subsequent redeploy.
    job_end = done.get("endTime")
    if isinstance(job_end, str):
        job_end = datetime.datetime.fromisoformat(job_end)
    if any(current_build(build, commit, job_end) for build in builds):
        print("newest successful Gen 3 deployment is already released", commit)
        return
    job_id = done["deploymentId"]
    if not gate_frontend(job_id):
        return
    if backend_unchanged(commit, builds):
        return
    # Budget per unresolved failure, not per deployment: keyed by the last successful
    # build (the incident epoch) and the failed phase of the newest failed build, so a
    # new job, SHA or day does not reset it. A successful build starts a new incident.
    last_ok = next((b["id"].split(":")[-1] for b in builds if b["buildStatus"] == "SUCCEEDED" and not skipped(b)), "none")
    failed = next((b for b in builds if b["buildStatus"] not in ("SUCCEEDED", "IN_PROGRESS")), None)
    phase = next((p.get("phaseType") for p in reversed((failed or {}).get("phases", []))
                  if p.get("phaseStatus") not in (None, "SUCCEEDED")), "none") if failed else "unreleased"
    key = hashlib.sha256(f"{last_ok}|{phase}".encode()).hexdigest()[:16]
    if not budget(f"reconcile-{key}", "start", done.get("commitId", "")):
        print("reconcile budget exhausted for", key, "(deployment", job_id + ")")
        return
    if not start_release(f"{label} deployment {job_id}", commit):
        refund(f"reconcile-{key}", "start")


REPO = "wecare-digital/wecare-digital"
REQUIRED_CHECKS = ("Public release regression checks", "Checkout browsers")
BATCH_MINUTES = int(os.environ.get("BATCH_MINUTES", "60"))
URGENT_LABEL = "urgent-release"
MAX_BATCH = 40
DOCS_ONLY = re.compile(r"(README\.md|docs/[A-Za-z0-9_./-]+\.md)")
GEN3_TERMINAL = {"SUCCEEDED", "FAILED", "CANCELLED", "EXPIRED"}
GITHUB_TOKEN_SECRET = os.environ.get("GITHUB_TOKEN_SECRET", "")
_github_token = None


def github_token():
    """Read-only token from Secrets Manager (plain or {"token": ...}); '' when unavailable. Never printed."""
    global _github_token
    if _github_token is None:
        _github_token = ""
        if GITHUB_TOKEN_SECRET:
            try:
                raw = boto3.client("secretsmanager").get_secret_value(SecretId=GITHUB_TOKEN_SECRET)["SecretString"].strip()
                _github_token = json.loads(raw).get("token", "") if raw.startswith("{") else raw
            except Exception as exc:
                print("GitHub token unavailable; unauthenticated reads:", type(exc).__name__)
    return _github_token


def github(path):
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "wecare-release-train"}
    if github_token():
        headers["Authorization"] = f"Bearer {github_token()}"
    request = urllib.request.Request(f"https://api.github.com/repos/{REPO}/{path}", headers=headers)
    with urllib.request.urlopen(request, timeout=15) as response:
        return json.load(response)


def checks_green(head):
    """Latest run of each required check on this exact commit completed with success."""
    latest = {}
    for run in github(f"commits/{head}/check-runs?per_page=100").get("check_runs", []):
        if (run.get("app") or {}).get("slug") != "github-actions" or run.get("name") not in REQUIRED_CHECKS:
            continue
        prev = latest.get(run["name"])
        if prev is None or (run.get("started_at") or "") > (prev.get("started_at") or ""):
            latest[run["name"]] = run
    return all(latest.get(n, {}).get("status") == "completed" and latest[n].get("conclusion") == "success"
               for n in REQUIRED_CHECKS)


def merged_pr(commit):
    """The one merged same-repo PR into BRANCH whose merge commit is `commit`, else None."""
    prs = [p for p in github(f"commits/{commit}/pulls")
           if p.get("merge_commit_sha") == commit and p.get("merged_at")
           and (p.get("base") or {}).get("ref") == BRANCH
           and ((p.get("head") or {}).get("repo") or {}).get("full_name") == REPO]
    return prs[0] if len(prs) == 1 else None


def gen3_deployments(client):
    return [d for page in client.get_paginator("list_deployments_for_environment").paginate(**GEN3)
            for d in page["Deployments"]]


def as_time(value):
    return datetime.datetime.fromisoformat(value) if isinstance(value, str) else value


def refuse(tip, why):
    """A batch that cannot ship: log every time, email once per tip."""
    print("release train refused", tip[:12], why)
    if budget(f"train-refused-{tip[:12]}", "alert", tip, limit=1):
        sns.publish(TopicArn=TOPIC, Subject=f"Release train refused: {BRANCH}"[:100],
                    Message=f"Tip {tip}\nReason: {why}\nNothing was deployed. Fix the cause or release by hand (runbook).")


def train(urgent=False, now=None):
    """Deploy the branch tip once per batch window. Returns the new deployment id or None."""
    if not releases_enabled():
        return None
    client = boto3.client("amplifygen3")
    env = client.get_environment(**GEN3)
    if (((env.get("Web") or {}).get("EnvironmentAliasConfig") or {}).get("RoutingMode")) != "AUTO_ROUTE_TO_LATEST":
        print("auto-promote is disabled (rollback in place); release train waits")
        return None
    deployments = gen3_deployments(client)
    if any(d.get("Status") not in GEN3_TERMINAL for d in deployments):
        print("a Gen 3 deployment is in progress; release train waits")
        return None
    builds = recent_builds()
    if any(b["buildStatus"] == "IN_PROGRESS" for b in builds):
        print("a release build is running; release train waits")
        return None
    if circuit_open(builds, "train"):
        return None
    live = latest_successful_job()
    live_commit = str(live.get("commitId") or "")
    if not SHA_RE.fullmatch(live_commit):
        print("production is not on the newest successful deployment; release train waits")
        return None
    tip = str(github(f"branches/{BRANCH}")["commit"]["sha"])
    if tip == live_commit:
        return None
    compare = github(f"compare/{live_commit}...{tip}?per_page=100")
    if compare.get("status") != "ahead":
        refuse(tip, f"branch is {compare.get('status')} of production {live_commit[:12]}")
        return None
    by_sha = {c["sha"]: c for c in compare.get("commits", [])}
    chain, cursor = [], tip
    while cursor != live_commit:
        commit = by_sha.get(cursor)
        if commit is None or len(chain) >= MAX_BATCH:
            refuse(tip, f"more than {MAX_BATCH} commits or not a first-parent descendant of production")
            return None
        chain.append(cursor)
        cursor = commit["parents"][0]["sha"]
    files = compare.get("files") or []
    if 0 < len(files) < 300 and all(DOCS_ONLY.fullmatch(f.get("filename", ""))
                                    and DOCS_ONLY.fullmatch(f.get("previous_filename") or f.get("filename", ""))
                                    for f in files):
        print("batch of", len(chain), "is documentation only; not deployed")
        return None
    now = now or datetime.datetime.now(datetime.timezone.utc)
    last = max((as_time(d.get("CreatedAt")) for d in deployments if d.get("CreatedAt")), default=None)
    due = last is None or now - last >= datetime.timedelta(minutes=BATCH_MINUTES)
    prs = []
    for commit in chain:
        pr = merged_pr(commit)
        if pr is None:
            refuse(tip, f"{commit[:12]} is not the merge of exactly one same-repo PR")
            return None
        if not checks_green(pr["head"]["sha"]):
            refuse(tip, f"PR #{pr['number']} head {pr['head']['sha'][:12]} did not pass {', '.join(REQUIRED_CHECKS)}")
            return None
        prs.append(pr)
    urgent = urgent or any(URGENT_LABEL in [l.get("name") for l in pr.get("labels") or []] for pr in prs)
    if not (due or urgent):
        print(f"batch of {len(prs)} PR(s) waits for the {BATCH_MINUTES}-minute window")
        return None
    try:
        ledger.put_item(TableName=RETRY_TABLE,
                        Item={"claim": {"S": f"{LEDGER_PREFIX}/train/{tip}"},
                              "previous": {"S": str(live.get("deploymentId") or "")},
                              "prs": {"S": ",".join(str(pr["number"]) for pr in prs)}},
                        ConditionExpression="attribute_not_exists(#claim)",
                        ExpressionAttributeNames={"#claim": "claim"})
    except ClientError as exc:
        if exc.response.get("Error", {}).get("Code") == "ConditionalCheckFailedException":
            print("tip already deployed by the train", tip[:12])
            return None
        raise
    created = client.create_deployment(**GEN3, SourceConfig={"GitSource": {"GitRef": tip}},
                                       Description=f"release train: {len(prs)} PR(s) {'urgent' if urgent else 'batch'}")
    deployment_id = (created.get("Deployment") or created).get("DeploymentId", "")
    print("release train deployed", tip[:12], "as", deployment_id, "PRs", [pr["number"] for pr in prs])
    emit_metric("TrainDeployments")
    return deployment_id


SITE = "https://wecare.digital"
BUILD_ID = re.compile(r'"buildId":"([^"]+)"')


def fetch(url):
    request = urllib.request.Request(url, headers={"User-Agent": "wecare-release-smoke", "Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return response.status, response.headers.get("content-type", ""), response.read(3_000_000).decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.headers.get("content-type", ""), ""
    except Exception as exc:
        return 0, type(exc).__name__, ""


def smoke_once(deployment_id=""):
    """Read-only production checks: no form submission, OTP or payment. Returns failure strings."""
    failures = []

    def page(path, marker=""):
        status, ctype, body = fetch(SITE + path)
        if status != 200 or "text/html" not in ctype or marker.lower() not in body.lower():
            failures.append(f"{path} -> {status}")
        return body

    def api(path, key):
        status, _, body = fetch(SITE + path)
        try:
            ok = status == 200 and isinstance(json.loads(body), dict) and key in json.loads(body)
        except ValueError:
            ok = False
        if not ok:
            failures.append(f"{path} -> {status}")

    home = page("/")
    if deployment_id:
        own = BUILD_ID.search(fetch(f"https://{deployment_id}--wecare-digital.amplify.app/")[2])
        live = BUILD_ID.search(home)
        if not (own and live and own.group(1) == live.group(1)):
            failures.append(f"home does not serve deployment {deployment_id}")
    page("/auth/", "sign in")
    api("/auth/state", "phase")
    page("/checkout/?test=WCTEST1R26")
    api("/api/ecommerce/service-prices", "prices")
    return failures


def smoke(deployment_id="", attempts=3, pause=15):
    failures = []
    for attempt in range(attempts):
        failures = smoke_once(deployment_id)
        if not failures:
            print("SMOKE_OK", deployment_id or "backend")
            return []
        if attempt + 1 < attempts:
            time.sleep(pause)
    print("SMOKE_FAILED", deployment_id or "backend", failures)
    return failures


def previous_deployment(client, failed_id):
    """Newest SUCCEEDED deployment that ended before the failed one was created."""
    failed = client.get_deployment(**GEN3, DeploymentId=failed_id)
    cutoff = as_time(failed["CreatedAt"])
    now = datetime.datetime.now(datetime.timezone.utc)
    older = [d for d in gen3_deployments(client) if d.get("Status") == "SUCCEEDED"
             and d["DeploymentId"] != failed_id and d.get("EndedAt") and as_time(d["EndedAt"]) <= cutoff
             and not (d.get("ExpiredAt") and as_time(d["ExpiredAt"]) <= now)]
    return max(older, key=lambda d: as_time(d["EndedAt"]))["DeploymentId"] if older else ""


def route_production(client, target, routing_mode="MANUAL"):
    """Auto-promote off first (so nothing re-routes over us), then route 100% to target."""
    client.update_environment(**GEN3, Web={"EnvironmentAliasConfig": {"RoutingMode": routing_mode}})
    client.update_alias_routing(**GEN3, AliasName="production",
                                RoutingConfig=[{"DeploymentId": target, "Weight": 100}])


def frontend_failed(client, deployment_id, failures):
    try:
        pause_releases(f"smoke failed on {deployment_id}")
        paused = "Automatic releases and merges are paused (switch off)."
    except Exception as exc:
        paused = f"COULD NOT PAUSE the release switch ({type(exc).__name__}); set it off by hand."
    try:
        target = previous_deployment(client, deployment_id)
        if target:
            route_production(client, target)
            outcome = f"Production routed back to deployment {target}; auto-promote is MANUAL."
        else:
            outcome = "No earlier deployment to route back to; production still serves the failed deployment."
    except Exception as exc:
        outcome = f"AUTOMATIC ROLLBACK FAILED ({type(exc).__name__}); promote the previous deployment by hand."
    emit_metric("SmokeFailures")
    sns.publish(TopicArn=TOPIC, Subject="Release smoke FAILED: frontend rolled back"[:100],
                Message=f"Deployment {deployment_id} failed the post-deploy smoke:\n" + "\n".join(failures)
                        + f"\n\n{outcome}\n{paused} "
                          "The backend release was not started. Runbook: docs/runbooks/ONCALL-RELEASE-RUNBOOK.md")


def smoke_passed(deployment_id):
    return bool(ledger.get_item(TableName=RETRY_TABLE, ConsistentRead=True,
                                Key={"claim": {"S": f"{LEDGER_PREFIX}/smoke/{deployment_id}"}}).get("Item"))


def gate_frontend(deployment_id):
    """Smoke once per deployment; record a pass. False stops the backend release."""
    if smoke_passed(deployment_id):
        return True
    failures = smoke(deployment_id)
    if failures:
        frontend_failed(boto3.client("amplifygen3"), deployment_id, failures)
        return False
    ledger.put_item(TableName=RETRY_TABLE, Item={"claim": {"S": f"{LEDGER_PREFIX}/smoke/{deployment_id}"}})
    return True


def backend_released(detail):
    """A release build SUCCEEDED: smoke the backend. Failure pauses and emails; no automatic alias change."""
    failures = smoke()
    if not failures:
        return
    pause_releases("smoke failed after backend release")
    emit_metric("SmokeFailures")
    build_id = detail.get("build-id", "").split("/")[-1]
    sns.publish(TopicArn=TOPIC, Subject="Release smoke FAILED after backend release"[:100],
                Message=f"Release build {build_id} succeeded but the smoke failed:\n" + "\n".join(failures)
                        + "\n\nAutomatic releases and merges are paused (switch off). Lambda aliases were not "
                          "changed: repoint `live` to the previous version for the affected function (runbook).")


def drill(event):
    """Owner-run checks with no lasting effect. action=smoke reads only. action=rollback routes production
    to `target` (pick one whose frontend files equal the active one), checks the apex serves it, then routes
    back and restores the previous auto-promote mode. Nothing is paused and no email is sent."""
    if event.get("action") == "smoke":
        return {"failures": smoke_once(str(event.get("deployment") or ""))}
    if event.get("action") != "rollback":
        return {"error": "unknown drill"}
    client = boto3.client("amplifygen3")
    target = str(event.get("target") or "")
    original = client.get_alias(**GEN3, AliasName="production")["RoutingConfig"][0]["DeploymentId"]
    mode = client.get_environment(**GEN3)["Web"]["EnvironmentAliasConfig"]["RoutingMode"]
    if not target or target == original or client.get_deployment(**GEN3, DeploymentId=target)["Status"] != "SUCCEEDED":
        return {"error": "target must be another SUCCEEDED deployment"}
    result = {"original": original, "target": target}
    try:
        route_production(client, target)
        result["rolledBack"] = not smoke(target, attempts=4, pause=5)
    finally:
        route_production(client, original, mode)
        result["restored"] = not smoke(original, attempts=4, pause=5)
    print("DRILL", json.dumps(result))
    return result


BUILD_LOG_GROUP = "/aws/amplifygen3/wecare-digital/build"
PROMOTE_WAIT_SECONDS = 75
def gen3_promote(event):
    """Subscription event from the Gen 3 build log: the log stream is the deployment id.
    Wait until the production alias serves that deployment, then reconcile."""
    payload = json.loads(gzip.decompress(base64.b64decode(event["awslogs"]["data"])))
    if payload.get("messageType") != "DATA_MESSAGE" or payload.get("logGroup") != BUILD_LOG_GROUP:
        return
    deployment_id = str(payload.get("logStream") or "")
    try:
        boto3.client("amplifygen3").get_deployment(**GEN3, DeploymentId=deployment_id)
    except Exception as exc:
        print("not a production deployment; ignored", type(exc).__name__)
        return
    deadline = time.monotonic() + PROMOTE_WAIT_SECONDS
    while True:
        if latest_successful_job().get("deploymentId") == deployment_id:
            reconcile("gen3-promote")
            return
        if time.monotonic() >= deadline:
            print("deployment", deployment_id, "not promoted in time; reconcile will cover")
            return
        time.sleep(5)
def handler(event, _context):
    if event.get("source") == "drill":
        return drill(event)
    if event.get("source") == "aws.codebuild":
        detail = event.get("detail", {})
        if detail.get("build-status") == "SUCCEEDED":
            if detail.get("project-name") == PROJECT:
                backend_released(detail)
            return None
        alert_build(detail)
        return None
    if event.get("source") == "train":
        return {"deployment": train(urgent=bool(event.get("urgent")))}
    if "awslogs" in event:
        if releases_enabled():
            gen3_promote(event)
    elif event.get("source") == "schedule":
        if releases_enabled():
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
        if releases_enabled():
            reconcile()
            train()
    return None
