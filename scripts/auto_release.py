#!/usr/bin/env python3
"""Automatic Lambda release for one commit. Run by the CodeBuild project
`wecare-release-automation` (amplify/infra/release-automation.json) from a clean
clone at COMMIT, after Amplify built that exact commit successfully.

What it does, in order:
1. Zip fleet: `deploy_all_lambdas.py <every non-payment function>`. Unchanged
   functions are skipped by the script itself (sha match), so this is a no-op
   when nothing changed.
2. Payment functions (owner decision 2026-12-02): when any is behind, the
   short-commerce preflight runs, then all nine deploy together. If the deploy
   fails, checkout/commerce differ, the watch is unavailable, or a runtime or
   integrity failure is reported, observed aliases roll back with revision preconditions.
3. wecare-docs-scraper (container image): rebuilt with the existing
   `wecare-docs-scraper-image-build` project when its source or lambda_utils
   changed since the live image's commit, then the function is pointed at the
   new digest.
4. wecare-arogya-booking (CloudFormation): when the built zip differs from the
   live CodeSha256, a change set is created and executed ONLY if it modifies
   nothing but the Function's Code/Runtime. Anything else is left for a human.
5. Backend package staging (scripts/stage_backend_packages.py): the reviewed
   shop-checkout, Arogya, customer-auth, Nano Climate and security-runtime packages
   are built and staged under customer-commerce/<name>-release/<sha>/ in the CDK
   assets bucket. This used to run inside the Amplify site build; it lives here so
   any site host (classic Amplify or Gen 3) builds only the site.
6. One SNS email summarising what changed, what failed, and what is behind.

Usage: python scripts/auto_release.py --commit <sha> [--reason TEXT] [--dry-run]
Exit code 1 when any step failed.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import boto3

from public_build_evidence import BUILD_ID, HomeData
from require_release_ci import ReleaseGateError, _NoRedirect, check_amplify, newest_gen3_deployment

ROOT = Path(__file__).resolve().parents[1]
REGION = "us-east-1"
ACCOUNT = "775261844268"
TOPIC = f"arn:aws:sns:{REGION}:{ACCOUNT}:wecare-alarm-notifications"
# Deployed together, with preflight, error watch and automatic rollback.
PAYMENT_FUNCTIONS = (
    "wecare-checkout", "wecare-commerce", "wecare-razorpay-webhook",
    "wecare-invoice-engine", "wecare-payments-read", "wecare-secure-files",
    "wecare-whatsapp-business-api", "wecare-customer-invoice", "wecare-billing",
)
DOCS_FUNCTION = "wecare-docs-scraper"
DOCS_PROJECT = "wecare-docs-scraper-image-build"
DOCS_REPO = "wecare-docs-scraper"
DOCS_PATHS = ("amplify/functions/operations/docs-scraper", "amplify/functions/shared/lambda_utils")
AROGYA_STACK = "wecare-arogya-booking"
AROGYA_FUNCTION = "wecare-arogya-booking"
WATCH_SECONDS = 300  # runtime and integrity watch after a payment release
PAYMENT_INTEGRITY_METRICS = (
    "PaymentPaidStateIncomplete", "PaymentOrderCompletedBlocked", "PaymentOrderStatusUncertain",
)

session = boto3.session.Session(region_name=REGION)
lam = session.client("lambda")
report: list[str] = []
failures: list[str] = []


def log(msg: str) -> None:
    print(msg, flush=True)


def run(cmd: list[str], **kw) -> subprocess.CompletedProcess:
    log("$ " + " ".join(cmd[:6]) + (" ..." if len(cmd) > 6 else ""))
    return subprocess.run(cmd, cwd=ROOT, stdin=subprocess.DEVNULL, text=True,
                          capture_output=True, **kw)


def deploy_script(args: list[str], echo: bool = True) -> subprocess.CompletedProcess:
    proc = run([sys.executable, "scripts/deploy_all_lambdas.py", *args])
    if echo:
        sys.stdout.write(proc.stdout[-20000:])
    sys.stdout.write(proc.stderr[-5000:])
    return proc


def zip_functions() -> list[str]:
    proc = deploy_script(["--list"], echo=False)
    names = []
    for line in proc.stdout.splitlines():
        parts = line.split()
        if len(parts) >= 2 and parts[1] != "->" and re.fullmatch(r"[a-z0-9-]+", parts[0]):
            names.append(parts[0])
    if not names:
        raise RuntimeError("deploy_all_lambdas.py --list returned no functions")
    return names


def per_function(output: str, marker: str) -> list[str]:
    """Names of functions whose block in deploy_all output contains `marker`."""
    hits, current = [], None
    for line in output.splitlines():
        m = re.fullmatch(r"  ([a-z0-9-]+)", line)
        if m:
            current = m.group(1)
        elif current and marker in line and current not in hits:
            hits.append(current)
    return hits


def summary_line(output: str) -> str:
    found = re.findall(r"updated=\d+ unchanged=\d+ failed=\d+[^\n]*", output)
    return found[-1] if found else "no summary line"


def release_zip_fleet(dry_run: bool) -> None:
    names = [n for n in zip_functions() if n not in PAYMENT_FUNCTIONS]
    proc = deploy_script((["--dry-run"] if dry_run else []) + names)
    line = summary_line(proc.stdout)
    changed = per_function(proc.stdout, "WOULD UPDATE" if dry_run else "$LATEST -> sha")
    log(f"Zip fleet ({len(names)} non-payment functions): {line}")
    if changed:
        report.append(f"Zip fleet {'would update' if dry_run else 'deployed'}: " + ", ".join(changed)
                      + f"  [{line}]")
    if proc.returncode != 0:
        failures.append(f"deploy_all_lambdas.py exited {proc.returncode}")


def lambda_errors(names: list[str], since: float) -> dict[str, float]:
    cw = session.client("cloudwatch")
    import datetime as dt
    start = dt.datetime.fromtimestamp(since - 60, dt.timezone.utc)
    end = dt.datetime.now(dt.timezone.utc)
    out = {}
    for name in names:
        points = cw.get_metric_statistics(Namespace="AWS/Lambda", MetricName="Errors",
                                          Dimensions=[{"Name": "FunctionName", "Value": name},
                                                      {"Name": "Resource", "Value": f"{name}:live"}],
                                          StartTime=start, EndTime=end, Period=60, Statistics=["Sum"])["Datapoints"]
        out[name] = sum(p["Sum"] for p in points)
    return out


def payment_integrity_failures(since: float) -> dict[str, float]:
    """Account-wide sparse counters: positive is a conservative stop signal.
    Silence does not prove a checkout succeeded, nor does a positive count
    prove that the new version caused the incident.
    """
    import datetime as dt
    cw = session.client("cloudwatch")
    start = dt.datetime.fromtimestamp(since, dt.timezone.utc).replace(second=0, microsecond=0)
    end = dt.datetime.now(dt.timezone.utc)
    result = {}
    for metric in PAYMENT_INTEGRITY_METRICS:
        points = cw.get_metric_statistics(Namespace="WECARE.DIGITAL", MetricName=metric,
                                          StartTime=start, EndTime=end, Period=60,
                                          Statistics=["Sum"])["Datapoints"]
        value = sum(point["Sum"] for point in points)
        if value > 0:
            result[metric] = value
    return result


def rollback_observed_payment_aliases(previous: dict, observed: dict, changed: list[str]) -> list[str]:
    """Refuse to overwrite an alias changed after deployment readback."""
    restored = []
    for name in changed:
        expected = observed[name]
        try:
            current = lam.get_alias(FunctionName=name, Name="live")
            if (not expected.get("RevisionId") or current.get("RevisionId") != expected["RevisionId"]
                    or current.get("FunctionVersion") != expected["FunctionVersion"]):
                failures.append(f"PAYMENT ROLLBACK CONFLICT {name}: alias changed; manual review required")
                continue
            lam.update_alias(FunctionName=name, Name="live",
                             FunctionVersion=previous[name]["FunctionVersion"],
                             RevisionId=expected["RevisionId"])
            restored.append(name)
        except Exception as exc:
            failures.append(f"PAYMENT ROLLBACK FAILED {name}: {type(exc).__name__}; manual review required")
    return restored


def release_payment(dry_run: bool) -> None:
    """Deploy all payment functions together, watch :live errors, roll back on any."""
    proc = deploy_script(["--dry-run", *PAYMENT_FUNCTIONS])
    behind = per_function(proc.stdout, "WOULD UPDATE")
    if proc.returncode != 0:
        failures.append(f"payment dry run exited {proc.returncode}")
        return
    if not behind:
        return
    if dry_run:
        report.append("Payment functions would update: " + ", ".join(behind))
        return
    pre = run([sys.executable, "scripts/check_short_commerce_packages.py"])
    if pre.returncode != 0:
        failures.append("payment preflight failed; nothing deployed: " + (pre.stdout + pre.stderr)[-400:])
        return
    previous = {n: lam.get_alias(FunctionName=n, Name="live") for n in PAYMENT_FUNCTIONS}
    if any(not alias.get("RevisionId") or alias.get("RoutingConfig", {}).get("AdditionalVersionWeights")
           for alias in previous.values()):
        failures.append("payment preflight refused missing alias revision or weighted routing")
        return
    started = time.time()
    # All nine together so checkout/commerce/invoice-engine never run different code.
    proc = deploy_script(list(PAYMENT_FUNCTIONS))
    observed = {n: lam.get_alias(FunctionName=n, Name="live") for n in PAYMENT_FUNCTIONS}
    changed = [n for n in PAYMENT_FUNCTIONS
               if observed[n]["FunctionVersion"] != previous[n]["FunctionVersion"]]
    shas = {n: lam.get_function_configuration(FunctionName=f"{n}:live")["CodeSha256"]
            for n in ("wecare-checkout", "wecare-commerce")}
    problem = None
    if proc.returncode != 0:
        problem = f"deploy_all_lambdas.py exited {proc.returncode}"
    elif shas["wecare-checkout"] != shas["wecare-commerce"]:
        problem = "checkout and commerce live code differ"
    elif changed:
        time.sleep(WATCH_SECONDS)
        try:
            errors = {n: v for n, v in lambda_errors(changed, started).items() if v > 0}
            integrity = payment_integrity_failures(started)
            if errors or integrity:
                problem = f"Payment release watch failed: runtime={errors}, integrity={integrity}"
        except Exception as exc:
            problem = f"Payment release watch unavailable: {type(exc).__name__}"
    if problem:
        restored = rollback_observed_payment_aliases(previous, observed, changed)
        failures.append(f"PAYMENT RELEASE FAILED ({problem}). Restored: "
                        + ", ".join(f"{n} v{observed[n]['FunctionVersion']}->v{previous[n]['FunctionVersion']}" for n in restored)
                        + (f"; {len(changed) - len(restored)} moved aliases require manual review"
                           if len(restored) != len(changed) else ""))
        return
    if not changed:
        # A concurrent reconciler may have caught up after the dry-run check.
        # No newly moved alias exists to watch; the deploy status and parity
        # check above are still mandatory. Do not pay for an empty watch.
        log("Payment aliases unchanged; no new version to watch.")
        return
    report.append("Payment functions deployed (no reported runtime/integrity failures in watch window; authenticated acceptance separate): "
                  + ", ".join(f"{n} v{previous[n]['FunctionVersion']}->v{observed[n]['FunctionVersion']}" for n in changed)
                  + "\n  rollback: aws lambda update-alias --function-name <fn> --name live --function-version <old>")


def git(*args: str) -> subprocess.CompletedProcess:
    return run(["git", *args])


def start_docs_build_with_retry(cb, spec: str, commit: str, *,
                                timeout=20 * 60, interval=20,
                                clock=time.monotonic, sleep=time.sleep):
    """Wait only on known concurrency rejection; propagate other errors.
    The build request is identical on each rejected attempt. Never start a
    second build after a successful response or retry an ambiguous error.
    """
    deadline = clock() + timeout
    while True:
        try:
            return cb.start_build(
                projectName=DOCS_PROJECT, buildspecOverride=spec,
                environmentVariablesOverride=[
                    {"name": "RELEASE_SHA", "value": commit, "type": "PLAINTEXT"}
                ])["build"]
        except cb.exceptions.AccountLimitExceededException:
            remaining = deadline - clock()
            if remaining <= 0:
                raise
            log("Docs image build slot busy; retrying within bounded wait")
            sleep(min(interval, remaining))


def docs_scan_counts(ecr, digest: str, wait_seconds: int = 600) -> dict | None:
    """Severity counts of the ECR scan-on-push result for one exact digest, or None.

    The release gate: a docs image is deployed only after its own digest was scanned,
    and only if it has no CRITICAL/HIGH finding with a fix available and no unlisted one
    (see docs_scan_rejection and docs-scraper/scan-allowlist.json)."""
    deadline = time.time() + wait_seconds
    while True:
        try:
            r = ecr.describe_image_scan_findings(repositoryName=DOCS_REPO, imageId={"imageDigest": digest})
            status = r["imageScanStatus"]["status"]
            if status in ("COMPLETE", "ACTIVE"):
                if r.get("imageId", {}).get("imageDigest") != digest:
                    return None
                counts = r.get("imageScanFindings", {}).get("findingSeverityCounts")
                if not isinstance(counts, dict) or any(type(n) is not int or n < 0 for n in counts.values()):
                    return None
                return dict(counts)
            if status not in ("IN_PROGRESS", "PENDING"):
                return None
        except ecr.exceptions.ScanNotFoundException:
            pass
        if time.time() > deadline:
            return None
        time.sleep(15)


DOCS_SCAN_ALLOWLIST = ROOT / "amplify/functions/operations/docs-scraper/scan-allowlist.json"
DOCS_DOCKERFILE = ROOT / "amplify/functions/operations/docs-scraper/Dockerfile"
DOCS_GATED_SEVERITIES = ("CRITICAL", "HIGH")
# Attribute keys under which a scanner reports that a fixed version exists. ECR BASIC scans do not
# report fixes at all; if a scan does, such a finding is never tolerable, allowlisted or not.
DOCS_FIX_KEYS = ("fixedinversion", "fixed_in_version", "fixedversion", "fix_available", "fixavailable")


def docs_scan_findings(ecr, digest: str, wait_seconds: int = 600) -> dict | None:
    """Every finding of the ECR scan for one exact digest (all pages), or None when the scan is
    not complete, is for another digest, or the finding list disagrees with the severity counts."""
    counts = docs_scan_counts(ecr, digest, wait_seconds)
    if counts is None:
        return None
    findings, token = [], None
    while True:
        kwargs = {"repositoryName": DOCS_REPO, "imageId": {"imageDigest": digest}}
        if token:
            kwargs["nextToken"] = token
        page = ecr.describe_image_scan_findings(**kwargs)
        if page.get("imageId", {}).get("imageDigest") != digest:
            return None
        findings += list(page.get("imageScanFindings", {}).get("findings", []))
        token = page.get("nextToken")
        if not token:
            break
    for severity in DOCS_GATED_SEVERITIES:
        if sum(1 for f in findings if f.get("severity") == severity) != counts.get(severity, 0):
            return None
    return {"digest": digest, "counts": counts, "findings": findings}


def docs_scan_allowlist(path=DOCS_SCAN_ALLOWLIST) -> list:
    """Committed allowlist entries; a missing or malformed file allows nothing."""
    try:
        entries = json.loads(Path(path).read_text()).get("entries", [])
    except (OSError, ValueError, AttributeError):
        return []
    return [e for e in entries if isinstance(e, dict)] if isinstance(entries, list) else []


def docs_base_image(path=DOCS_DOCKERFILE) -> str | None:
    """Digest of the committed Dockerfile's first FROM image, only when pinned by sha256.
    An unpinned, missing or unreadable base returns None, so base-keyed entries match nothing."""
    try:
        lines = Path(path).read_text().splitlines()
    except OSError:
        return None
    for line in lines:
        m = re.match(r"\s*FROM\s+(?:--platform=\S+\s+)?(\S+)", line, re.IGNORECASE)
        if m:
            pinned = re.search(r"@(sha256:[0-9a-f]{64})$", m.group(1))
            return pinned.group(1) if pinned else None
    return None
def docs_base_ecosystem(path=DOCS_DOCKERFILE) -> str | None:
    """OSV ecosystem of the committed Dockerfile's first FROM image: 'Debian:12' only when the
    image reference names bookworm. Anything else returns None, so nothing is auto-tolerated."""
    try:
        lines = Path(path).read_text().splitlines()
    except OSError:
        return None
    for line in lines:
        m = re.match(r"\s*FROM\s+(?:--platform=\S+\s+)?(\S+)", line, re.IGNORECASE)
        if m:
            return "Debian:12" if "bookworm" in m.group(1).lower() else None
    return None
_OSV_CACHE: dict = {}
def docs_osv_unfixed(cve: str, package: str, ecosystem: str, fetch=None) -> bool:
    """True only when OSV DEBIAN-<cve> lists `package` in `ecosystem` with no 'fixed' event in any
    range. Any error, 404, absent entry or fixed event returns False (not tolerated). Cached per CVE."""
    def get(url):
        with urllib.request.urlopen(url, timeout=10) as resp:
            return json.loads(resp.read().decode())
    if cve not in _OSV_CACHE or fetch is not None:
        doc = None
        for _ in range(3):  # first try plus 2 retries; a 404 is final
            try:
                doc = (fetch or get)(f"https://api.osv.dev/v1/vulns/DEBIAN-{urllib.parse.quote(cve)}")
                break
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    break
            except Exception:  # noqa: BLE001 - fail closed
                pass
        if fetch is not None:
            return docs_osv_doc_unfixed(doc, package, ecosystem)
        _OSV_CACHE[cve] = doc
    return docs_osv_doc_unfixed(_OSV_CACHE[cve], package, ecosystem)
def docs_osv_doc_unfixed(doc, package: str, ecosystem: str) -> bool:
    if not isinstance(doc, dict) or not isinstance(doc.get("affected"), list):
        return False
    entries = [a for a in doc["affected"] if isinstance(a, dict)
               and isinstance(a.get("package"), dict)
               and a["package"].get("ecosystem") == ecosystem and a["package"].get("name") == package]
    if not entries:
        return False
    for entry in entries:
        for rng in entry.get("ranges") or []:
            if any(isinstance(ev, dict) and "fixed" in ev for ev in (rng.get("events") or [])):
                return False
    return True
def docs_scan_rejection(scan, allowlist, today=None, base=None, ecosystem=None, osv=None, tolerated=None):
    """Release gate for the docs image. HIGH/CRITICAL findings fail the release unless the finding
    has no fix available AND either (a) an unexpired committed allowlist entry names this CVE and
    package and either the exact digest scanned or `base`, the sha256-pinned base image of the
    committed Dockerfile (rebuilds of the same base get new digests); or (b) it is HIGH (never
    CRITICAL), `base` is known, `ecosystem` is 'Debian:12' (Dockerfile FROM names bookworm) and
    OSV DEBIAN-<CVE> lists that exact package in Debian:12 with no fixed event. (b) findings are
    appended to `tolerated` as 'CVE/package' for the release report. Returns a reason string or None."""
    if not scan:
        return "no completed ECR scan for candidate"
    today = today or time.strftime("%Y-%m-%d", time.gmtime())
    osv = osv or docs_osv_unfixed
    blocked = []
    for f in scan["findings"]:
        if f.get("severity") not in DOCS_GATED_SEVERITIES:
            continue
        attrs = {str(a.get("key", "")).lower(): a.get("value") for a in f.get("attributes", [])}
        package = attrs.get("package_name")
        fixable = any(str(attrs.get(k, "")).strip().lower() not in ("", "false", "none", "0", "null")
                      for k in DOCS_FIX_KEYS)
        allowed = any(e.get("cve") == f.get("name") and e.get("package") == package
                      and (e.get("digest") == scan["digest"]
                           or (base is not None and e.get("base_image") == base))
                      and isinstance(e.get("expires"), str)
                      and e["expires"] >= today for e in allowlist)
        if not fixable and not allowed and f.get("severity") == "HIGH" and base is not None \
                and ecosystem == "Debian:12" and isinstance(package, str) and package \
                and isinstance(f.get("name"), str) and osv(f["name"], package, ecosystem):
            if tolerated is not None:
                tolerated.append(f"{f['name']}/{package}")
            continue
        if fixable or not allowed:
            blocked.append(f"{f.get('name')}/{package}" + (" (fix available)" if fixable else ""))
    if blocked:
        return f"{len(blocked)} CRITICAL/HIGH finding(s) not tolerated: " + ", ".join(sorted(blocked))
    return None
def docs_cache_buildspec(spec: str) -> str:
    """Use the private ECR mirror for both builders, without changing the pinned base digest."""
    anchor = '        IMAGE="$REGISTRY/wecare-docs-scraper:$IMAGE_TAG"\n'
    login = '        aws ecr get-login-password --region us-east-1 | docker login --username AWS --password-stdin "$REGISTRY"\n'
    build_arg = ' --build-arg "DOCS_BASE_REGISTRY=$REGISTRY/docker-public/docker/library"'
    replacements = (
        (anchor, anchor + login),
        ("docker buildx build --load --platform linux/amd64", "docker buildx build --load --platform linux/amd64" + build_arg),
        ("DOCKER_BUILDKIT=0 docker build --platform linux/amd64", "DOCKER_BUILDKIT=0 docker build --platform linux/amd64" + build_arg),
    )
    if "DOCS_BASE_REGISTRY=" in spec or any(spec.count(old) != 1 for old, _ in replacements):
        raise ValueError("unexpected docs image buildspec; refusing an unverified base-image pull")
    for old, new in replacements:
        spec = spec.replace(old, new, 1)
    return spec


def release_docs_scraper(commit: str, dry_run: bool) -> None:
    ecr = session.client("ecr")
    # Baseline is what `live` serves, not $LATEST: after a run that updated code but failed to
    # publish, $LATEST is ahead of production and reading it would skip the redeploy forever.
    try:
        alias_cfg = lam.get_alias(FunctionName=DOCS_FUNCTION, Name="live")
        live_version, alias_revision = alias_cfg["FunctionVersion"], alias_cfg["RevisionId"]
    except lam.exceptions.ResourceNotFoundException:
        live_version, alias_revision = None, None
    resolved = lam.get_function(FunctionName=DOCS_FUNCTION,
                                **({"Qualifier": live_version} if live_version else {}))["Code"]["ResolvedImageUri"]
    digest = resolved.split("@", 1)[1]
    tags = ecr.describe_images(repositoryName=DOCS_REPO,
                               imageIds=[{"imageDigest": digest}])["imageDetails"][0].get("imageTags", [])
    live_commit = next((m.group(1) for t in tags if (m := re.fullmatch(r"sha-([0-9a-f]{40})-b\d+", t))), None)
    if live_commit == commit:
        return
    if live_commit and git("cat-file", "-e", f"{live_commit}^{{commit}}").returncode == 0:
        if git("diff", "--quiet", live_commit, commit, "--", *DOCS_PATHS).returncode == 0:
            return
    report.append(f"docs-scraper: source changed since live image ({(live_commit or 'unknown')[:9]})")
    if dry_run:
        return
    cb = session.client("codebuild")
    spec = cb.batch_get_projects(names=[DOCS_PROJECT])["projects"][0]["source"]["buildspec"]
    spec, n = re.subn(r'test "\$RELEASE_SHA" = "[0-9a-f]{40}"', f'test "$RELEASE_SHA" = "{commit}"', spec)
    if n != 1:
        failures.append("docs-scraper: could not pin RELEASE_SHA in the image buildspec")
        return
    try:
        spec = docs_cache_buildspec(spec)
    except ValueError as exc:
        failures.append(f"docs-scraper: {exc}")
        return
    build = start_docs_build_with_retry(cb, spec, commit)
    deadline = time.time() + 40 * 60
    while True:
        build = cb.batch_get_builds(ids=[build["id"]])["builds"][0]
        if build["buildStatus"] != "IN_PROGRESS" or time.time() > deadline:
            break
        time.sleep(20)
    if build["buildStatus"] != "SUCCEEDED":
        failures.append(f"docs-scraper image build {build['id']} {build['buildStatus']}")
        return
    tag = f"sha-{commit}-b{build['buildNumber']}"
    new = ecr.describe_images(repositoryName=DOCS_REPO, imageIds=[{"imageTag": tag}])["imageDetails"][0]["imageDigest"]
    candidate, current = docs_scan_findings(ecr, new), docs_scan_counts(ecr, digest)
    report.append(f"docs-scraper: ECR scan candidate {new[:19]} {candidate and candidate['counts']}; "
                  f"live {digest[:19]} {current}")
    tolerated: list = []
    rejection = docs_scan_rejection(candidate, docs_scan_allowlist(), base=docs_base_image(),
                                    ecosystem=docs_base_ecosystem(), tolerated=tolerated)
    if tolerated:
        report.append(f"docs-scraper: auto-tolerated {len(tolerated)} unfixed Debian:12 finding(s) "
                      f"(OSV, no fixed version): " + ", ".join(sorted(tolerated)))
    if rejection:
        failures.append(f"docs-scraper: {rejection}; not deployed")
        return
    repo_uri = resolved.split("@", 1)[0]
    lam.update_function_code(FunctionName=DOCS_FUNCTION, ImageUri=f"{repo_uri}@{new}")
    lam.get_waiter("function_updated_v2").wait(FunctionName=DOCS_FUNCTION)
    live = lam.get_function(FunctionName=DOCS_FUNCTION)["Code"]["ResolvedImageUri"]
    if not live.endswith(new):
        failures.append("docs-scraper: live image does not match the new digest")
        return
    # API routes and the daily rule invoke the `live` alias once it exists; publish the exact
    # image and move the alias so they serve it. Without the alias, $LATEST serves.
    if live_version is None:
        report.append(f"docs-scraper: deployed {tag} ({new[:19]}) on $LATEST; rollback digest {digest}")
        failures.append("docs-scraper: no `live` alias; routes and the daily rule are not pinned to a version")
        return
    previous = live_version
    sha = lam.get_function_configuration(FunctionName=DOCS_FUNCTION)["CodeSha256"]
    try:
        version = lam.publish_version(FunctionName=DOCS_FUNCTION, CodeSha256=sha, Description=tag[:256])["Version"]
        lam.get_waiter("published_version_active").wait(FunctionName=DOCS_FUNCTION, Qualifier=version)
        # RevisionId: leave the alias alone if another run moved it since it was read above.
        lam.update_alias(FunctionName=DOCS_FUNCTION, Name="live", FunctionVersion=version,
                         RevisionId=alias_revision)
        served = lam.get_function(FunctionName=DOCS_FUNCTION, Qualifier="live")["Code"]["ResolvedImageUri"]
    except Exception as exc:  # publish/alias failure must not leave an unreported $LATEST-ahead state
        failures.append(f"docs-scraper: $LATEST updated but live alias not moved (still v{previous}): {exc}")
        return
    if not served.endswith(new):
        lam.update_alias(FunctionName=DOCS_FUNCTION, Name="live", FunctionVersion=previous)
        failures.append(f"docs-scraper: live alias v{version} did not serve {new[:19]}; restored v{previous}")
        return
    report.append(f"docs-scraper: deployed {tag} ({new[:19]}) as live v{version}; rollback alias to v{previous} "
                  f"(digest {digest})")


def stage_backend_packages(commit: str, dry_run: bool) -> None:
    """Stage (never publish) the reviewed backend packages for this exact commit."""
    proc = run([sys.executable, "scripts/stage_backend_packages.py", "--commit", commit,
                *(["--dry-run"] if dry_run else [])])
    sys.stdout.write(proc.stdout[-6000:])
    if proc.returncode != 0:
        raise RuntimeError("backend package staging failed: " + (proc.stderr or proc.stdout)[-500:])
    if not dry_run:
        report.append(f"staged backend packages for {commit[:12]}")
def release_arogya(dry_run: bool) -> None:
    out = Path(tempfile.mkdtemp(prefix="arogya-"))
    proc = run([sys.executable, "scripts/build_arogya_booking.py", "--output", str(out)])
    if proc.returncode != 0:
        failures.append("arogya: build_arogya_booking.py failed: " + proc.stderr[-500:])
        return
    manifest = json.loads((out / "manifest.json").read_text())
    live = lam.get_function_configuration(FunctionName=AROGYA_FUNCTION)["CodeSha256"]
    if live == manifest["codeSha256"]:
        return
    report.append(f"arogya-booking: live code {live[:10]} differs from {manifest['codeSha256'][:10]}")
    if dry_run:
        return
    s3 = session.client("s3")
    cfn = session.client("cloudformation")
    s3.upload_file(str(out / "arogya-booking.zip"), manifest["s3Bucket"], manifest["s3Key"])
    stack = cfn.describe_stacks(StackName=AROGYA_STACK)["Stacks"][0]
    params = [{"ParameterKey": p["ParameterKey"], "ParameterValue": manifest["s3Key"]}
              if p["ParameterKey"] == "CodeKey" else {"ParameterKey": p["ParameterKey"], "UsePreviousValue": True}
              for p in stack["Parameters"]]
    name = f"auto-{manifest['sha256'][:12]}-{int(time.time())}"
    cfn.create_change_set(StackName=AROGYA_STACK, ChangeSetName=name, ChangeSetType="UPDATE",
                          TemplateBody=(out / "arogya-booking.json").read_text(), Parameters=params,
                          Capabilities=["CAPABILITY_NAMED_IAM"])
    try:
        cfn.get_waiter("change_set_create_complete").wait(StackName=AROGYA_STACK, ChangeSetName=name)
    except Exception as exc:  # noqa: BLE001 - reported, change set removed below
        failures.append(f"arogya: change set failed: {exc}")
        cfn.delete_change_set(StackName=AROGYA_STACK, ChangeSetName=name)
        return
    changes = cfn.describe_change_set(StackName=AROGYA_STACK, ChangeSetName=name)["Changes"]
    safe = all(
        c["ResourceChange"]["Action"] == "Modify"
        and c["ResourceChange"]["LogicalResourceId"] == "Function"
        and c["ResourceChange"].get("Replacement") == "False"
        and all(d["Target"].get("Name") in ("Code", "Runtime") for d in c["ResourceChange"].get("Details", []))
        for c in changes)
    if not changes or not safe:
        summary = [(c["ResourceChange"]["LogicalResourceId"], c["ResourceChange"]["Action"]) for c in changes]
        failures.append(f"arogya: change set {name} touches more than Function code ({summary}); left for manual review")
        return
    cfn.execute_change_set(StackName=AROGYA_STACK, ChangeSetName=name)
    cfn.get_waiter("stack_update_complete").wait(StackName=AROGYA_STACK, WaiterConfig={"Delay": 15, "MaxAttempts": 80})
    if lam.get_function_configuration(FunctionName=AROGYA_FUNCTION)["CodeSha256"] != manifest["codeSha256"]:
        failures.append("arogya: live CodeSha256 does not match the manifest after update")
        return
    url = next((o["OutputValue"] for o in stack.get("Outputs", []) if o["OutputKey"] == "FunctionUrl"), None)
    status = None
    if url:
        try:
            urllib.request.urlopen(urllib.request.Request(url, data=b"{}", method="POST",
                                                          headers={"Content-Type": "application/json"}), timeout=15)
            status = 200
        except urllib.error.HTTPError as exc:
            status = exc.code
        except OSError:
            status = "unreachable"
    report.append(f"arogya-booking: deployed {manifest['codeSha256'][:10]} (unauthenticated POST -> {status}, expected 401)")
    if status != 401:
        failures.append(f"arogya: probe returned {status}, expected 401")


def notify(commit: str, reason: str, dry_run: bool) -> None:
    body = "\n".join([f"Commit: {commit}", f"Trigger: {reason}", f"Dry run: {dry_run}", "",
                      *(report or ["Everything is current; nothing deployed."]),
                      *(["", "FAILURES:", *failures] if failures else [])])
    log("\n" + body)
    # Silent when nothing changed and nothing is behind; otherwise one email.
    if not report and not failures:
        log("Nothing changed; no email.")
        return
    subject = ("Release automation FAILED" if failures else "Release automation") + f" {commit[:9]}"
    session.client("sns").publish(TopicArn=TOPIC, Subject=subject[:100], Message=body)


def record_express49_package_evidence(commit: str) -> None:
    """Read-only evidence from the same release runner, not cutover approval."""
    proc = run([sys.executable, "scripts/build_express49_release_hashes.py", "--commit", commit])
    if proc.returncode != 0:
        failures.append("Express cutover candidate package evidence failed")
        return
    candidate = json.loads(proc.stdout)
    if candidate.get("sourceCommit") != commit or candidate.get("candidateOnly") is not True:
        raise ValueError("Express cutover candidate evidence is not revision-pinned")
    log("EXPRESS49_CANDIDATE " + json.dumps(candidate, sort_keys=True))
    rows = []
    for name, expected in candidate["hashes"].items():
        live = lam.get_function_configuration(FunctionName=name, Qualifier="live")
        rows.append({"function": name, "version": live["Version"],
                     "packageMatches": live["CodeSha256"] == expected,
                     "active": live.get("State") == "Active"})
    log("EXPRESS49_LIVE_COMPARISON " + json.dumps({"sourceCommit": commit, "candidateOnly": True, "functions": rows}, sort_keys=True))


def check_catalogue_slug_parity() -> None:
    """Read-only: every Shop slug the site renders must be priced by the live catalogue."""
    proc = run([sys.executable, "scripts/check_live_catalogue_slug_parity.py"])
    log(proc.stdout.strip() or proc.stderr.strip())
    if proc.returncode != 0:
        failures.append((proc.stdout.strip() or proc.stderr.strip() or "catalogue slug parity failed")[:500])


def check_live_commit(commit: str, client) -> None:
    """The newest SUCCEEDED Gen 3 production deployment is what production serves; it must be exactly `commit`."""
    live = newest_gen3_deployment(client)
    live_commit = live["commit"] if live else ""
    if live_commit != commit:
        raise ReleaseGateError(f"Production frontend is {live_commit[:12] or 'unknown'}, not {commit[:12]}; refusing to publish a different backend")
QA_EVIDENCE_BUCKET = f"cdk-hnb659fds-assets-{ACCOUNT}-{REGION}"
def write_qa_build_evidence(commit: str, deployment_id: str, build_id: str) -> None:
    """Private revision/buildId evidence that tools/cloud-qa/run.sh reads, keyed by the Gen 3 deployment id.
    Advisory for the release: a failed upload is logged and QA reports itself uncertified instead."""
    key = f"customer-commerce/validation/wecare.digital/public-performance/{commit}/{deployment_id}/build-evidence.json"
    try:
        session.client("s3").put_object(Bucket=QA_EVIDENCE_BUCKET, Key=key, ServerSideEncryption="AES256",
                                        ContentType="application/json",
                                        Body=json.dumps({"revision": commit, "buildId": build_id}).encode())
        log(f"QA build evidence written for Gen 3 {deployment_id}")
    except Exception as exc:  # noqa: BLE001 - advisory evidence must not block a verified release
        log(f"QA build evidence not written ({type(exc).__name__})")
def verify_live_frontend(commit: str, dry_run: bool = False) -> None:
    gen3 = session.client("amplifygen3")
    evidence = check_amplify(commit, gen3=gen3)
    check_live_commit(commit, gen3)
    opener = urllib.request.build_opener(_NoRedirect())
    request = urllib.request.Request("https://wecare.digital/", headers={"Cache-Control": "no-cache"})
    with opener.open(request, timeout=20) as response:
        if response.status != 200 or response.headers.get_content_type() != "text/html":
            raise ReleaseGateError("Production Home did not serve a successful HTML response")
        parser = HomeData()
        parser.feed(response.read(2_000_000).decode("utf-8"))
        parser.close()
    build_id = json.loads("".join(parser.data)).get("buildId")
    if parser.count != 1 or not isinstance(build_id, str) or not BUILD_ID.fullmatch(build_id):
        raise ReleaseGateError("Production Home is missing its Next build data")
    log(f"Frontend verified: Gen 3 {evidence['gen3DeploymentId']} for {commit}; production Home served HTML")
    if not dry_run:
        write_qa_build_evidence(commit, evidence["gen3DeploymentId"], build_id)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--commit", required=True)
    ap.add_argument("--reason", default="manual")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--no-notify", action="store_true", help="print the summary, send no email")
    args = ap.parse_args()
    head = subprocess.check_output(["git", "-C", str(ROOT), "rev-parse", "HEAD"], text=True).strip()
    if head != args.commit:
        sys.exit(f"Checkout is at {head}, not {args.commit}")
    os.environ.setdefault("PYTHONDONTWRITEBYTECODE", "1")
    if not args.dry_run:
        try:
            verify_live_frontend(args.commit, args.dry_run)
        except (ReleaseGateError, OSError, TypeError, KeyError, ValueError) as exc:
            sys.exit(f"Release blocked before backend publication: {exc}")

    for step in (lambda: stage_backend_packages(args.commit, args.dry_run),
                 lambda: release_zip_fleet(args.dry_run), lambda: release_payment(args.dry_run),
                 lambda: release_docs_scraper(args.commit, args.dry_run), lambda: release_arogya(args.dry_run),
                 lambda: record_express49_package_evidence(args.commit),
                 check_catalogue_slug_parity):
        try:
            step()
        except Exception as exc:  # noqa: BLE001 - one failed step must not hide the others
            failures.append(f"{type(exc).__name__}: {exc}")
    if args.no_notify:
        print("\n".join(report + failures) or "Everything is current.")
    else:
        notify(args.commit, args.reason, args.dry_run)
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
