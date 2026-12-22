#!/usr/bin/env bash
# On-demand cloud QA. Never deploys or calls production write APIs.
set -euo pipefail
umask 077
[[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]] || { echo 'Use the Linux x86_64 CodeBuild runner.'; exit 2; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
# Pin the commit served in production by Gen 3 (alias routed 100% to a SUCCEEDED deployment) and its Next build identity.
qa_region=us-east-1
qa_branch=wecare.digital
qa_account="$(aws sts get-caller-identity --query Account --output text)"
[[ "$qa_account" =~ ^[0-9]{12}$ ]]
qa_bucket="cdk-hnb659fds-assets-$qa_account-$qa_region"
# Wait for a stable release before pinning. Bound the wait to avoid QA spin.
cat > "$work/select-qa-job.py" <<'QA_JOB_PY'
import json, re, sys
ACTIVE = {"QUEUED", "IN_PROGRESS"}
TERMINAL = {"SUCCEEDED", "FAILED", "EXPIRED", "CANCELLED"}
REPO = "https://github.com/wecare-digital/wecare-digital"
def busy_count(deployments):
    assert isinstance(deployments, list) and deployments, "No Gen 3 deployments"
    assert all(d.get("Status") in ACTIVE | TERMINAL for d in deployments), "Unknown deployment status"
    return sum(1 for d in deployments if d["Status"] in ACTIVE)
def select_ready_deployment(state):
    """Return '<deploymentId> <commit>' for the deployment production serves, or None while one is in flight."""
    if busy_count(state["deployments"]):
        return None
    routes = state["routes"]
    assert len(routes) == 1 and routes[0]["Weight"] == 100, "Production alias is not routed 100% to one deployment"
    active = state["active"]
    assert active["DeploymentId"] == routes[0]["DeploymentId"], "Alias deployment mismatch"
    assert active["Status"] == "SUCCEEDED", "Production deployment did not succeed"
    git = active.get("SourceConfig", {}).get("GitSource", {})
    assert git.get("RepositoryUrl", "").removesuffix(".git") == REPO, "Unexpected deployment repository"
    assert re.fullmatch(r"[0-9a-f]{40}", git.get("CommitId", "")), "Invalid deployed commit"
    assert re.fullmatch(r"[a-z0-9]{6,32}", active["DeploymentId"]), "Invalid deployment id"
    return f'{active["DeploymentId"]} {git["CommitId"]}'
def classic_job_for(summaries, commit):
    """Classic job id (ten digits) that built this commit, for the legacy private build evidence."""
    ok = [j for j in summaries if j.get("status") == "SUCCEED" and j.get("commitId") == commit]
    return f'{int(max(ok, key=lambda j: int(j["jobId"]))["jobId"]):010d}' if ok else ""
def read_state():
    import boto3
    client = boto3.client("amplifygen3", region_name="us-east-1")
    app = {"AppName": "wecare-digital", "EnvironmentName": "production"}
    deployments = [d for page in client.get_paginator("list_deployments_for_environment").paginate(**app)
                   for d in page["Deployments"]]
    routes = client.get_alias(**app, AliasName="production")["RoutingConfig"]
    active = client.get_deployment(**app, DeploymentId=routes[0]["DeploymentId"]) if len(routes) == 1 else {}
    # Keep only identity fields. The deployment response also includes environment variables.
    git = active.get("SourceConfig", {}).get("GitSource", {})
    active = {k: active.get(k) for k in ("DeploymentId", "Status")}
    active["SourceConfig"] = {"GitSource": {k: git.get(k) for k in ("CommitId", "RepositoryUrl")}}
    return json.loads(json.dumps({"deployments": [{k: d.get(k) for k in ("DeploymentId", "Status")} for d in deployments],
                                  "routes": routes, "active": active}, default=str))
def home_build_id(html):
    data = re.findall(r'<script\b[^>]*\bid=["\']__NEXT_DATA__["\'][^>]*>([\s\S]*?)</script\s*>', html, re.I)
    assert len(data) == 1, "Deployment page build identity missing"
    build_id = json.loads(data[0]).get("buildId", "")
    assert re.fullmatch(r"[A-Za-z0-9_-]{1,128}", build_id), "Invalid build identity"
    return build_id
if __name__ == "__main__":
    cmd = sys.argv[1]
    if cmd == "read":
        json.dump(read_state(), open(sys.argv[2], "w"))
    elif cmd == "busy":
        print(busy_count(json.load(open(sys.argv[2]))["deployments"]))
    elif cmd == "select":
        ready = select_ready_deployment(json.load(open(sys.argv[2])))
        if ready is None:
            sys.exit(75)
        print(ready)
    elif cmd == "classic-job":
        print(classic_job_for(json.load(open(sys.argv[2])).get("jobSummaries", []), sys.argv[3]))
    elif cmd == "evidence-build-id":
        raw = open(sys.argv[2], "rb").read(4097)
        assert len(raw) <= 4096, "Oversized build evidence"
        e = json.loads(raw)
        assert e.get("revision") == sys.argv[3], "Build evidence revision mismatch"
        assert re.fullmatch(r"[A-Za-z0-9_-]{1,128}", e.get("buildId", "")), "Invalid private build identity"
        print(e["buildId"])
    elif cmd == "deployment-build-id":
        import urllib.request
        with urllib.request.urlopen(f"https://{sys.argv[2]}--wecare-digital.amplify.app/", timeout=20) as r:
            print(home_build_id(r.read(2_000_000).decode("utf-8", "replace")))
QA_JOB_PY
# Do not pin a revision while a deploy is in flight: a deployment that finishes mid-run replaces the
# site under test. Wait up to 20 minutes for QUEUED/IN_PROGRESS Gen 3 production deployments, then pin the
# deployment production serves. The identity preflight below still fails closed on any mismatch.
qa_read_jobs() {
  local qa_wait qa_busy
  for qa_wait in $(seq 1 60); do
    python3 "$work/select-qa-job.py" read "$work/qa-deployments.json"
    qa_busy="$(python3 "$work/select-qa-job.py" busy "$work/qa-deployments.json")"
    [[ "$qa_busy" == 0 ]] && break
    printf 'QA_WAIT deploy_in_progress=%s attempt=%s\n' "$qa_busy" "$qa_wait"
    sleep 20
  done
}
for qa_attempt in 1 2 3 4 5 6 7 8; do
  qa_read_jobs
  if qa_selection=$(python3 "$work/select-qa-job.py" select "$work/qa-deployments.json"); then
    read -r qa_job qa_revision <<< "$qa_selection"
    break
  else
    qa_rc=$?
    [[ "$qa_rc" -eq 75 ]] || exit "$qa_rc"
    printf 'QA_DEPLOYMENT_ACTIVE attempt=%s\n' "$qa_attempt"
    if [[ "$qa_attempt" -eq 8 ]]; then
      echo 'QA_NOT_CERTIFIED reason=DEPLOYMENT_STILL_ACTIVE'
      exit 75
    fi
    sleep 15
  fi
done
# Build identity: the apex serves the Gen 3 build, so its Next build id is the one the Gen 3 deployment serves at its own
# URL. The private build-evidence.json is written by the classic build (kept until classic is retired) and carries the
# classic build id, which differs from Gen 3's. Read it when it exists for this commit and log whether it agrees; it never
# decides the identity and its absence never fails QA.
qa_classic_job=""
if aws amplify list-jobs --region "$qa_region" --app-id d22dm4b0jn71jw --branch-name "$qa_branch" --max-items 50 --output json > "$work/qa-classic-jobs.json" 2>/dev/null; then
  qa_classic_job="$(python3 "$work/select-qa-job.py" classic-job "$work/qa-classic-jobs.json" "$qa_revision" 2>/dev/null || true)"
fi
qa_key="customer-commerce/validation/$qa_branch/public-performance/$qa_revision/$qa_classic_job/build-evidence.json"
qa_build_id="$(python3 "$work/select-qa-job.py" deployment-build-id "$qa_job" 2>/dev/null)" || {
  echo 'QA_NOT_CERTIFIED reason=BUILD_IDENTITY_UNAVAILABLE'
  exit 75
}
qa_evidence_source=gen3-deployment-url
if [[ -n "$qa_classic_job" ]] && aws s3api get-object --region "$qa_region" --bucket "$qa_bucket" --key "$qa_key" "$work/private-build-evidence.json" > /dev/null 2>&1; then
  if python3 "$work/select-qa-job.py" evidence-build-id "$work/private-build-evidence.json" "$qa_revision" > "$work/private-build-id.txt" 2>/dev/null \
     && [[ "$(cat "$work/private-build-id.txt")" == "$qa_build_id" ]]; then
    qa_evidence_source=private-evidence-and-gen3-url
  else
    printf 'QA_EVIDENCE_NOTE commit=%s classic_job=%s note=%s\n' "$qa_revision" "$qa_classic_job" 'private build evidence is from the classic build (different build id) or unreadable; identity taken from the Gen 3 deployment URL'
  fi
else
  printf 'QA_EVIDENCE_MISSING commit=%s deployment=%s note=%s\n' "$qa_revision" "$qa_job" 'no private build-evidence.json for this commit; using the Next build id served by the Gen 3 deployment URL'
fi
PUBLIC_QA_EVIDENCE_JSON="$(printf '{"revision":"%s","buildId":"%s"}' "$qa_revision" "$qa_build_id")"
# Recheck after reading evidence, before credentials are stripped.
qa_read_jobs
if qa_recheck=$(python3 "$work/select-qa-job.py" select "$work/qa-deployments.json"); then
  if [[ "$qa_recheck" != "$qa_selection" ]]; then
    echo 'QA_NOT_CERTIFIED reason=REVISION_SUPERSEDED_BEFORE_PREFLIGHT'
    exit 75
  fi
else
  qa_rc=$?
  if [[ "$qa_rc" -eq 75 ]]; then echo 'QA_NOT_CERTIFIED reason=DEPLOYMENT_STARTED_BEFORE_PREFLIGHT'; fi
  exit "$qa_rc"
fi
export PUBLIC_QA_EVIDENCE_JSON
printf 'QA_EVIDENCE deployment=%s revision=%s source=%s\n' "$qa_job" "$qa_revision" "$qa_evidence_source"
rm -f "$work/qa-deployments.json" "$work/qa-classic-jobs.json" "$work/private-build-evidence.json" "$work/private-build-id.txt"
# Strip AWS credentials before dependency installation or browser tests.
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_CONTAINER_CREDENTIALS_RELATIVE_URI AWS_CONTAINER_CREDENTIALS_FULL_URI AWS_CONTAINER_AUTHORIZATION_TOKEN AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE
export AWS_EC2_METADATA_DISABLED=true

# Fail closed before installing tools if the public deployment does not match
# private evidence. Brief retries tolerate normal CDN propagation. Do not
# print build identities, page HTML, response bodies or credentials.
cat > qa-home-identity.mjs <<'HOME_IDENTITY_JS'
export function classifyHomeIdentity(html, expectedBuildId) {
  const data=[...html.matchAll(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/gi)];
  if(data.length!==1) return 'HOME_BUILD_ID_MISSING_OR_DUPLICATE';
  let actual;
  try { actual=JSON.parse(data[0][1])?.buildId; }
  catch { return 'HOME_BUILD_ID_INVALID'; }
  return actual===expectedBuildId ? 'MATCH' : 'HOME_BUILD_ID_MISMATCH';
}
HOME_IDENTITY_JS
node --input-type=module <<'PREFLIGHT_JS'
import {classifyHomeIdentity} from './qa-home-identity.mjs';
const evidence=JSON.parse(process.env.PUBLIC_QA_EVIDENCE_JSON||'null');
let reason='HOME_PREFLIGHT_UNAVAILABLE';
for(let attempt=0;attempt<3;attempt++){
  try{
    const r=await fetch('https://wecare.digital/',{redirect:'error',signal:AbortSignal.timeout(12000)});
    if(r.status!==200){reason='HOME_HTTP_STATUS';await r.body?.cancel();}
    else{reason=classifyHomeIdentity(await r.text(),evidence.buildId);}
    if(reason==='MATCH')break;
  }catch{reason='HOME_PREFLIGHT_UNAVAILABLE';}
  if(attempt<2)await new Promise(resolve=>setTimeout(resolve,5000));
}
console.log('QA_PREFLIGHT '+JSON.stringify({status:reason==='MATCH'?'PASS':'FAILED',reason}));
if(reason!=='MATCH')process.exitCode=1;
PREFLIGHT_JS
export PLAYWRIGHT_BROWSERS_PATH="$work/browsers"
export CI=true
export K6_NO_USAGE_REPORT=true
printf '%s\n' '{"name":"wecare-cloud-qa","version":"1.0.0","private":true,"type":"module"}' > package.json
node -v
npm install --save-exact --ignore-scripts --no-audit --no-fund playwright@1.64.1 @axe-core/playwright@4.14.1 lighthouse@13.8.0 @usebruno/cli@4.4.0 @opentelemetry/sdk-trace-base@2.0.1
./node_modules/.bin/playwright install --with-deps chromium
mkdir -p bin
# Pin official release assets and SHA-256 digests verified from release metadata.
# Do not query the unauthenticated GitHub API on every build (shared rate limit).
download_asset() {
  local project="$1" version="$2" asset="$3" member="$4" digest="$5"
  echo "Downloading pinned $project $version"
  curl -fsSL --retry 2 --max-time 100 "https://github.com/$project/releases/download/$version/$asset" -o "$asset" || return 1
  printf '%s  %s\n' "$digest" "$asset" | sha256sum -c - || return 1
  tar -xzf "$asset" -C bin "$member" || return 1
}
if download_asset aquasecurity/trivy v0.77.0 trivy_0.77.0_Linux-64bit.tar.gz trivy c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 && test -x bin/trivy; then echo 'TRIVY_INSTALL PASS'; else echo 'TRIVY_INSTALL FAILED'; fi
if download_asset grafana/k6 v1.8.3 k6-v1.8.3-linux-amd64.tar.gz k6-v1.8.3-linux-amd64/k6 c4f9525c6fbd544a27e9bd72edbb318627ecdb16a4b9cd0ffd8b6ea1006bd8a3 && test -x bin/k6-v1.8.3-linux-amd64/k6; then mv bin/k6-v1.8.3-linux-amd64/k6 bin/k6; echo 'K6_INSTALL PASS'; else echo 'K6_INSTALL FAILED'; fi
export PATH="$work/bin:$work/node_modules/.bin:$PATH"
cat > offline-business.sh <<'BUSINESS_SH'
#!/usr/bin/env bash
# Provider-free, revision-pinned customer/business regressions. No cloud access.
set -euo pipefail
revision="$1"
[[ "$revision" =~ ^[a-f0-9]{40}$ ]]
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
export AWS_ACCESS_KEY_ID=synthetic-local-only AWS_SECRET_ACCESS_KEY=synthetic-local-only
unset AWS_SESSION_TOKEN AWS_PROFILE AWS_DEFAULT_PROFILE AWS_ROLE_ARN AWS_WEB_IDENTITY_TOKEN_FILE AWS_CONTAINER_CREDENTIALS_RELATIVE_URI AWS_CONTAINER_CREDENTIALS_FULL_URI AWS_CONTAINER_AUTHORIZATION_TOKEN AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE
export AWS_CONFIG_FILE=/dev/null AWS_SHARED_CREDENTIALS_FILE=/dev/null AWS_EC2_METADATA_DISABLED=true AWS_DEFAULT_REGION=us-east-1 AWS_REGION=us-east-1
export PYTEST_DISABLE_PLUGIN_AUTOLOAD=1 PIP_DISABLE_PIP_VERSION_CHECK=1
# Public source only. Extract a bounded set of files; never follow archive symlinks.
curl -fsSL --proto '=https' --retry 1 --max-time 120 --max-filesize 262144000 "https://codeload.github.com/wecare-digital/wecare-digital/tar.gz/$revision" -o source.tar.gz
python3 - "$revision" <<'EXTRACT_PY'
from pathlib import Path, PurePosixPath
import sys,tarfile,shutil
revision=sys.argv[1]
root=Path('repo');root.mkdir()
prefix='wecare-digital-'+revision
exact={'requirements-ci.txt','pytest.ini','scripts/check_website_auth.py','src/lib/legalDocuments.ts'}
groups=('amplify/functions/','scripts/acceptance/test_','tests/python/','src/content/legal/')
total=0
with tarfile.open('source.tar.gz','r:gz') as archive:
 for m in archive:
  parts=PurePosixPath(m.name).parts
  if not parts or parts[0]!=prefix or any(p in ('..','.') for p in parts):continue
  name='/'.join(parts[1:])
  if not m.isfile() or not (name in exact or name.startswith(groups)):continue
  if name not in exact and not name.endswith(('.py','.ts','.json','.txt','.md','.yaml','.yml')):continue
  total+=m.size
  if m.size>12*1024*1024 or total>96*1024*1024:raise RuntimeError('Bounded test source exceeded')
  dest=root.joinpath(*parts[1:]);dest.parent.mkdir(parents=True,exist_ok=True)
  with archive.extractfile(m) as src,dest.open('xb') as dst:shutil.copyfileobj(src,dst)
assert all((root/p).is_file() for p in exact)
print('BUSINESS_SOURCE_READY',revision,total)
EXTRACT_PY
rm source.tar.gz
python3 -m venv env
env/bin/python -m pip install --require-hashes --no-input --quiet -r repo/requirements-ci.txt
export PYTHONPATH="$work/repo/amplify/functions/shared"
export HOME="$work/home"
mkdir -p "$HOME"
cd repo
cat > offline-test.py <<'TEST_PY'
import sys,os,json,unittest,importlib.util,io
blocked=[]
socket_creations=[]
def offline(event,args):
 # Libraries can construct a local socket to check platform capability. Only
 # construction is allowed; every other socket audit event remains denied.
 if event.startswith('socket.') and event.split('.')[-1]=='__new__':
  socket_creations.append(1)
  return
 # urllib3 checks IPv6 availability by binding an ephemeral loopback socket.
 # This does not permit connecting, resolving DNS, or transmitting data.
 if event.startswith('socket.') and event.split('.')[-1]=='bind' and len(args)>1 and isinstance(args[1],tuple) and len(args[1])>=2 and args[1][0] in ('::1','127.0.0.1') and args[1][1]==0:
  return
 if event.startswith(('socket.','subprocess.')) or event in {'os.system','os.posix_spawn','os.exec'}:
  blocked.append(event)
  raise PermissionError('External network and child processes forbidden in business regression')
sys.addaudithook(offline)
if sys.argv[1]=='auth':
 spec=importlib.util.spec_from_file_location('website_auth_fixture','scripts/check_website_auth.py')
 mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod)
 suite=unittest.defaultTestLoader.loadTestsFromModule(mod)
 result=unittest.TextTestRunner(stream=io.StringIO(),verbosity=0).run(suite)
 data={'suite':'website-auth','executed':result.testsRun,'failed':len(result.failures)+len(result.errors),'skipped':len(result.skipped),'blocked_network_or_process_attempts':len(blocked),'blocked_event_names':sorted(set(blocked)),'local_socket_creations':len(socket_creations),'failed_tests':[t.id() for t,_ in result.failures+result.errors]}
 print('BUSINESS_TEST_RESULT '+json.dumps(data))
 sys.exit(0 if result.wasSuccessful() and result.testsRun>0 and not result.skipped and not blocked else 1)
import pytest
class Counts:
 def __init__(self):self.passed=set();self.failed=set();self.skipped=set()
 def pytest_runtest_logreport(self,report):
  if report.failed:self.failed.add(report.nodeid)
  elif report.skipped:self.skipped.add(report.nodeid)
  elif report.when=='call' and report.passed:self.passed.add(report.nodeid)
c=Counts()
paths=['tests/python/ecommerce/test_website_nonpayment.py','tests/python/ecommerce/test_website_pickup.py','tests/python/legal/test_legal_acceptance.py','tests/python/legal/test_checkout_legal_gate.py','scripts/acceptance/test_customer_checkout_slot.py','scripts/acceptance/test_dues_release.py','scripts/acceptance/test_website_payment_recheck.py','scripts/acceptance/test_website_request_replies.py']
# Suppress detailed output; public synthetic fixture identifiers and totals only.
from contextlib import redirect_stdout,redirect_stderr
with redirect_stdout(io.StringIO()),redirect_stderr(io.StringIO()):
 rc=pytest.main(['-q','-p','no:cacheprovider','--tb=no',*paths],plugins=[c])
data={'suite':'customer-ownership-legal-checkout-payment-request-fixtures','passed':len(c.passed-c.failed-c.skipped),'failed':len(c.failed),'skipped':len(c.skipped),'blocked_network_or_process_attempts':len(blocked),'blocked_event_names':sorted(set(blocked)),'local_socket_creations':len(socket_creations),'exit_code':int(rc),'failed_tests':sorted(c.failed),'skipped_tests':sorted(c.skipped)}
print('BUSINESS_TEST_RESULT '+json.dumps(data))
sys.exit(0 if rc==0 and c.passed and not c.failed and not c.skipped and not blocked else 1)
TEST_PY
status=0
"$work/env/bin/python" offline-test.py auth || status=1
"$work/env/bin/python" offline-test.py business || status=1
exit "$status"
BUSINESS_SH
cat > run.mjs <<'JS'
import assert from 'node:assert/strict';
import {classifyHomeIdentity} from './qa-home-identity.mjs';
import {createServer} from 'node:http';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {chromium} from 'playwright';
import {AxeBuilder} from '@axe-core/playwright';
import {BasicTracerProvider,SimpleSpanProcessor,InMemorySpanExporter} from '@opentelemetry/sdk-trace-base';
const exec=promisify(execFile);
const exporter=new InMemorySpanExporter();
const provider=new BasicTracerProvider({spanProcessors:[new SimpleSpanProcessor(exporter)]});
const tracer=provider.getTracer('wecare-cloud-qa');
const results=[];
async function check(name,fn) {
  const span=tracer.startSpan(name);
  try {
    const data=await fn();
    results.push({name,status:'PASS',...data});
    span.setStatus({code:1});
  } catch(e) {
    // Report only the error class or process exit status, not response bodies or secrets.
    const safeIdentityReasons=['HOME_HTTP_STATUS','HOME_BUILD_ID_MISSING_OR_DUPLICATE','HOME_BUILD_ID_INVALID','HOME_BUILD_ID_MISMATCH'];
    results.push({name,status:'FAILED',error:e?.name||'Error',code:typeof e?.code==='number'?e.code:undefined,reason:safeIdentityReasons.includes(e?.qaIdentityCode)?e.qaIdentityCode:undefined});
    span.setStatus({code:2});
  } finally {span.end(); console.log('QA_RESULT '+JSON.stringify(results.at(-1)));}
}
const origin='https://wecare.digital';
const read=async url=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
let revision, expectedBuildId;
async function verifyHome(r) {
  const reason=r.status!==200?'HOME_HTTP_STATUS':classifyHomeIdentity(await r.text(),expectedBuildId);
  if(reason!=='MATCH'){
    const error=new Error('Production Home identity verification failed');
    error.qaIdentityCode=reason;
    throw error;
  }
}
let publicPaths=[];
const snapshot=new Map();
let snapshotBytes=0;
let omittedAssets=0;
const snapshotLimit=64*1024*1024;
await check('production-revision-and-headers',async()=>{
  const evidence=JSON.parse(process.env.PUBLIC_QA_EVIDENCE_JSON||'null');
  assert.match(evidence?.revision||'',/^[a-f0-9]{40}$/,'Missing verified deployment commit');
  assert.match(evidence?.buildId||'',/^[A-Za-z0-9_-]{1,128}$/,'Missing private build identity');
  expectedBuildId=evidence.buildId;
  const r=await read(origin+'/'); await verifyHome(r);
  revision=evidence.revision;
  const headers=Object.fromEntries(['strict-transport-security','x-content-type-options','content-security-policy','referrer-policy','permissions-policy','x-frame-options'].map(k=>[k,r.headers.has(k)]));
  assert.ok(Object.values(headers).every(Boolean),'Missing required security header');
  return {revision,headers};
});
await check('public-route-inventory',async()=>{
  assert.match(revision||'',/^[a-f0-9]{40}$/);
  const manifest=await read('https://raw.githubusercontent.com/wecare-digital/wecare-digital/'+revision+'/config/public-pages.json');
  assert.equal(manifest.status,200);
  const inventory=(await manifest.json()).pages;
  assert.ok(Array.isArray(inventory)&&inventory.length>0&&inventory.length<=60,'Unexpected public route count');
  publicPaths=inventory.map(x=>x.path==='/'?'/':x.path.replace(/\/+$/,'')+'/');
  assert.equal(new Set(publicPaths).size,publicPaths.length);
  for(const path of publicPaths){
    assert.match(path,/^\/(?:[a-z0-9-]+\/)*$/);
    assert.ok(!/^\/(?:api|auth|vault|ws|workspace|admin)(?:\/|$)/.test(path),'Non-public route');
  }
  const checks=[];
  for(const path of publicPaths){
    try{
      const r=await fetch(origin+path,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(15000)});
      let ok=r.status===200&&r.headers.get('content-type')?.includes('text/html');
      if(path==='/orders/'&&r.status>=300&&r.status<400){
        const u=new URL(r.headers.get('location')||'/',origin);
        ok=u.origin===origin&&u.pathname.replace(/\/+$/,'')==='/auth'&&u.searchParams.get('return')?.replace(/\/+$/,'')==='/orders';
      }
      await r.body?.cancel();
      checks.push({path,status:r.status,ok:!!ok});
    }catch(e){checks.push({path,error:e.name,ok:false});}
    await new Promise(r=>setTimeout(r,100));
  }
  console.log('PUBLIC_INVENTORY '+JSON.stringify({revision,checks}));
  await verifyHome(await read(origin+'/'));
  assert.ok(checks.every(c=>c.ok),'Public inventory HTTP failures');
  return {revision,checked:checks.length,passed:checks.filter(c=>c.ok).length,scope:'all registered public routes; HTTP smoke only; excludes individual blog articles and authenticated workspace'};
});
await check('public-route-browser-smoke',async()=>{
  assert.ok(publicPaths.length>0);
  const allowedPages=new Set(publicPaths.filter(p=>p!=='/orders/'));
  const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-dev-shm-usage']});
  const results=[];
  try{
    const c=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',acceptDownloads:false});
    try{
      await c.route('**/*',async route=>{
        const req=route.request(),u=new URL(req.url());
        const safe=u.origin===origin&&['GET','HEAD'].includes(req.method())&&((allowedPages.has(u.pathname)&&!u.search)||(/^\/(?:_next\/static\/|vendor\/|fonts\/|images\/)/.test(u.pathname))||/^\/[a-zA-Z0-9_.-]+\.(?:svg|png|ico|css|js|woff2)$/.test(u.pathname));
        if(!safe)return route.abort();
        try{
          const res=await route.fetch({maxRedirects:0,timeout:15000});
          if(res.status()>=300&&res.status()<400)return route.abort();
          await route.fulfill({response:res});
        }catch{await route.abort().catch(()=>{});}
      });
      await c.routeWebSocket('**/*',s=>s.close());
      const page=await c.newPage();
      for(const path of allowedPages){
        try{
          const res=await page.goto(origin+path,{waitUntil:'domcontentloaded',timeout:25000});
          const visible=await page.locator('body').isVisible();
          results.push({path,status:res?.status(),ok:res?.status()===200&&new URL(page.url()).pathname===path&&!!(await page.title()).trim()&&visible});
        }catch(e){results.push({path,error:e.name,ok:false});}
      }
    }finally{await c.close();}
  }finally{await browser.close();}
  console.log('PUBLIC_BROWSER_SMOKE '+JSON.stringify({revision,results}));
  await verifyHome(await read(origin+'/'));
  assert.ok(results.every(c=>c.ok),'One or more public browser smokes failed');
  return {revision,checked:results.length,passed:results.filter(c=>c.ok).length,viewport:390,scope:'registered non-gated public routes; anonymous GET/HEAD only; no form submissions'};
});
await check('public-browser-accessibility-performance',async()=>{
  assert.match(revision||'',/^[a-f0-9]{40}$/);
  const browser=await chromium.launch({headless:true,args:['--disable-background-networking','--disable-dev-shm-usage']});
  const pages=[];
  try{
    for(const profile of [{width:1440,height:900},{width:390,height:844}]){
      const c=await browser.newContext({viewport:profile,serviceWorkers:'block',acceptDownloads:false});
      try {
        await c.route('**/*',async route=>{
          const req=route.request(),u=new URL(req.url());
          const allowed=u.origin===origin && ['GET','HEAD'].includes(req.method()) && (u.pathname==='/' || u.pathname==='/shop/' || /^\/(?:_next\/static\/|vendor\/|fonts\/|images\/)/.test(u.pathname) || /^\/[a-zA-Z0-9_.-]+\.(?:svg|png|ico|css|js|woff2)$/.test(u.pathname));
          if(!allowed) return route.abort();
          try {
            const res=await route.fetch({maxRedirects:0,timeout:20000});
            if(res.status()>=300&&res.status()<400) return route.abort();
            if(req.method()==='GET' && res.status()===200){
              const key=u.pathname+u.search;
              if(!snapshot.has(key)){
                const declared=Number(res.headers()['content-length']||0);
                if(declared>8*1024*1024 || snapshotBytes>=snapshotLimit) omittedAssets++;
                else{
                  const body=await res.body();
                  if(body.length>8*1024*1024 || snapshotBytes+body.length>snapshotLimit) omittedAssets++;
                  else{
                    snapshot.set(key,{body,type:res.headers()['content-type']||'application/octet-stream'});
                    snapshotBytes+=body.length;
                  }
                }
              }
            }
            await route.fulfill({response:res});
          } catch {await route.abort().catch(()=>{});}
        });
        await c.routeWebSocket('**/*',s=>s.close());
        const page=await c.newPage();
        for(const path of ['/','/shop/']){
          const r=await page.goto(origin+path,{waitUntil:'domcontentloaded',timeout:45000});
          assert.equal(r?.status(),200); assert.ok((await page.title()).trim());
          const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
          const perf=await page.evaluate(()=>({domContentLoadedMs:Math.round(performance.getEntriesByType('navigation')[0]?.domContentLoadedEventEnd||0),firstContentfulPaintMs:Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime||0),overflow:document.documentElement.scrollWidth>innerWidth}));
          pages.push({path,viewport:profile.width,accessibilityViolations:axe.violations.length,...perf});
        }
      } finally {await c.close();}
    }
  } finally {await browser.close();}
  await verifyHome(await read(origin+'/'));
  return {pages,snapshotAssets:snapshot.size,snapshotBytes,omittedAssets,method:'anonymous GET-only lab; external requests blocked; findings are not a full WCAG certification'};
});
const server=createServer((req,res)=>{
  if(req.method!=='GET'){res.writeHead(405);return res.end();}
  if(req.url==='/health'){res.setHeader('Content-Type','application/json');return res.end('{"ok":true}');}
  if(req.url==='/'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>QA fixture</title></head><body><main><h1>QA fixture</h1><p>Local synthetic test only.</p></main></body></html>');}
  res.writeHead(404);res.end();
});
await new Promise(r=>server.listen(18765,'127.0.0.1',r));
try {
  await check('bruno-local-api',async()=>{
    await mkdir('collection');
    await writeFile('collection/bruno.json',JSON.stringify({version:'1',name:'Cloud QA fixture',type:'collection',ignore:['node_modules','.git']}));
    await writeFile('collection/health.bru','meta {\n  name: Health\n  type: http\n  seq: 1\n}\nget {\n  url: http://127.0.0.1:18765/health\n  body: none\n  auth: none\n}\nassert {\n  res.status: eq 200\n  res.body.ok: eq true\n}\n');
    await exec('bru',['run','health.bru'],{cwd:'collection',timeout:45000});
    return {target:'loopback synthetic API'};
  });
  await check('bruno-public-api-health',async()=>{
    const endpoint=origin+'/api/webhook/sinch-rcs';
    // Repository scripts/verify_public_webhook_auth.py documents this GET as a public health check.
    const response=await read(endpoint); assert.equal(response.status,200); await response.body?.cancel();
    await writeFile('collection/public-health.bru','meta {\n  name: Public health\n  type: http\n  seq: 2\n}\nget {\n  url: '+endpoint+'\n  body: none\n  auth: none\n}\nassert {\n  res.status: eq 200\n}\n');
    await exec('bru',['run','public-health.bru'],{cwd:'collection',timeout:45000});
    return {method:'GET',path:'/api/webhook/sinch-rcs',expectedStatus:200,credentialed:false};
  });
  await check('lighthouse-local-fixture',async()=>{
    await exec('lighthouse',['http://127.0.0.1:18765/','--quiet','--output=json','--output-path=lh.json','--chrome-flags=--headless --no-sandbox --disable-dev-shm-usage --disable-background-networking'],{env:{...process.env,CHROME_PATH:chromium.executablePath()},timeout:90000});
    const l=JSON.parse(await readFile('lh.json','utf8')); assert.ok(!l.runtimeError);
    return {target:'loopback synthetic page',scores:Object.fromEntries(Object.entries(l.categories).map(([k,v])=>[k,v.score]))};
  });
  await check('k6-local-load',async()=>{
    await writeFile('load.js',"import http from 'k6/http'; import {check} from 'k6'; export const options={vus:1,iterations:5,thresholds:{checks:['rate==1'],http_req_failed:['rate==0']}}; export default function(){const r=http.get('http://127.0.0.1:18765/health');check(r,{'status 200':x=>x.status===200});}");
    await exec('k6',['run','load.js'],{timeout:30000});
    return {target:'loopback only',iterations:5};
  });
}finally {server.closeAllConnections();await new Promise(r=>server.close(r));}
// Serve a bounded capture of the anonymous live page assets. No upstream
// fetching, credential forwarding, or production writes are possible through this server.
const mirror=createServer((req,res)=>{
  const key=req.url||'';
  if(!['GET','HEAD'].includes(req.method)||!key.startsWith('/')||key.startsWith('//')||req.headers.host!=='127.0.0.1:18766'){
    res.writeHead(405);return res.end();
  }
  const item=snapshot.get(key);
  if(!item){res.writeHead(404);return res.end();}
  res.writeHead(200,{'Content-Type':item.type,'Content-Length':item.body.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  res.end(req.method==='HEAD'?undefined:item.body);
});
const denyProxy=createServer((req,res)=>{res.writeHead(403);res.end();});
denyProxy.on('connect',(_req,socket)=>socket.destroy());
denyProxy.on('upgrade',(_req,socket)=>socket.destroy());
await new Promise(r=>mirror.listen(18766,'127.0.0.1',r));
await new Promise(r=>denyProxy.listen(18767,'127.0.0.1',r));
try {
  await check('lighthouse-application-snapshot',async()=>{
    assert.ok(snapshot.has('/'),'Home capture missing');
    await exec('lighthouse',['http://127.0.0.1:18766/','--quiet','--output=json','--output-path=lh-app.json','--only-categories=performance,accessibility','--max-wait-for-load=30000','--no-enable-error-reporting','--chrome-flags=--headless --no-sandbox --disable-dev-shm-usage --disable-background-networking --proxy-server=http://127.0.0.1:18767 --proxy-bypass-list=127.0.0.1'],{env:{...process.env,CHROME_PATH:chromium.executablePath()},timeout:110000});
    const l=JSON.parse(await readFile('lh-app.json','utf8'));
    assert.ok(!l.runtimeError);
    const opportunities=Object.entries(l.audits||{}).map(([id,a])=>({id,ms:Math.round(Math.max(a.metricSavings?.LCP||0,a.metricSavings?.FCP||0,a.details?.overallSavingsMs||0)),bytes:Math.round(a.details?.overallSavingsBytes||0)})).filter(a=>a.ms>0||a.bytes>0).sort((a,b)=>b.ms-a.ms||b.bytes-a.bytes).slice(0,10);
    const resourceTypes={};
    for(const {body,type} of snapshot.values()){const k=type.split(';')[0];resourceTypes[k]=(resourceTypes[k]||0)+body.length;}
    const perAsset=[];
    for(const id of ['unused-css-rules','unused-javascript','render-blocking-insight']){
      for(const item of (l.audits?.[id]?.details?.items||[])){
        if(typeof item.url!=='string')continue;
        let u;try{u=new URL(item.url);}catch{continue;}
        if(u.origin!=='http://127.0.0.1:18766')continue;
        perAsset.push({audit:id,path:u.pathname,unusedBytes:item.wastedBytes??null,totalBytes:item.totalBytes??null,wastedMs:item.wastedMs??null});
      }
    }
    console.log('LIGHTHOUSE_DIAGNOSTICS '+JSON.stringify({revision,opportunities,decodedSnapshotBytesByType:resourceTypes,perAsset:perAsset.slice(0,20),targetPerformance:90}));
    return {revision,scope:'offline capture of public homepage and captured assets; blocked requests and local transport; not live-network or field scores',capturedAssets:snapshot.size,omittedAssets,scores:Object.fromEntries(Object.entries(l.categories).map(([k,v])=>[k,v.score])),lab:{lcpMs:l.audits?.['largest-contentful-paint']?.numericValue??null,cls:l.audits?.['cumulative-layout-shift']?.numericValue??null,tbtMs:l.audits?.['total-blocking-time']?.numericValue??null}};
  });
  await check('k6-application-snapshot-load',async()=>{
    assert.ok(snapshot.has('/')&&snapshot.has('/shop/'),'Page captures missing');
    await writeFile('load-app.js',"import http from 'k6/http'; import {check} from 'k6'; export const options={scenarios:{snapshot:{executor:'shared-iterations',vus:2,iterations:10,maxDuration:'20s'}},thresholds:{checks:['rate==1'],http_req_failed:['rate==0']}}; export default function(){const path=__ITER%2?'/shop/':'/'; const r=http.get('http://127.0.0.1:18766'+path,{redirects:0});check(r,{'status 200':x=>x.status===200});} export function handleSummary(data){return {'load-summary.json':JSON.stringify(data)};}");
    await exec('k6',['run','load-app.js'],{timeout:35000});
    const m=JSON.parse(await readFile('load-summary.json','utf8')).metrics;
    return {scope:'isolated snapshot serving only; no production load or backend capacity assertion',virtualUsers:2,iterations:m.iterations?.values?.count,requests:m.http_reqs?.values?.count,p95Ms:m.http_req_duration?.values?.['p(95)']};
  });
}finally {
  mirror.closeAllConnections();denyProxy.closeAllConnections();
  await Promise.all([new Promise(r=>mirror.close(r)),new Promise(r=>denyProxy.close(r))]);
}
await check('trivy-public-dependency-scan',async()=>{
  assert.match(revision||'',/^[a-f0-9]{40}$/); await mkdir('manifests');
  for(const p of ['package.json','package-lock.json','requirements-ci.txt','amplify/functions/operations/docs-scraper/requirements.txt']){
    const r=await read('https://raw.githubusercontent.com/wecare-digital/wecare-digital/'+revision+'/'+p);
    assert.equal(r.status,200); const dest='manifests/'+p; await mkdir(dest.slice(0,dest.lastIndexOf('/')),{recursive:true}); await writeFile(dest,await r.text());
  }
  await exec('trivy',['fs','--scanners','vuln','--severity','HIGH,CRITICAL','--format','json','--output','trivy.json','--exit-code','0','--timeout','3m','manifests'],{timeout:200000});
  const report=JSON.parse(await readFile('trivy.json','utf8'));
  const counts={HIGH:0,CRITICAL:0};
  for(const r of report.Results||[])for(const v of r.Vulnerabilities||[])if(v.Severity in counts)counts[v.Severity]++;
  console.log('QA_DEPENDENCY_FINDINGS '+JSON.stringify(counts));
  assert.equal(counts.HIGH+counts.CRITICAL,0,'High or critical scoped dependency findings');
  return {revision,scope:'public root npm, CI Python and docs-scraper Python manifests only',findings:counts,clean:true};
});
await check('isolated-authenticated-business-regressions',async()=>{
  assert.match(revision||'',/^[a-f0-9]{40}$/);
  let output,status=0;
  try{const r=await exec('bash',['offline-business.sh',revision],{timeout:360000,maxBuffer:2*1024*1024});output=r.stdout;}
  catch(e){status=1;output=e.stdout||'';}
  const suites=output.split('\n').filter(x=>x.startsWith('BUSINESS_TEST_RESULT ')).map(x=>JSON.parse(x.slice('BUSINESS_TEST_RESULT '.length)));
  console.log('BUSINESS_REGRESSIONS '+JSON.stringify({revision,suites,status}));
  assert.equal(status,0,'Offline business suite failed');assert.equal(suites.length,2);
  return {revision,suites,scope:'real source handlers and mocked AWS/provider operations; no live login, OTP, payment, messaging or customer records'};
});
await provider.forceFlush();
const spans=exporter.getFinishedSpans();
console.log('OTEL_QA '+JSON.stringify({exportedSpans:spans.length,expected:results.length,spans:spans.map(s=>({name:s.name,traceId:s.spanContext().traceId,status:s.status.code,durationMs:Math.round(s.duration[0]*1000+s.duration[1]/1e6)}))}));
const tracePass=spans.length===results.length;
await provider.shutdown();
console.log('QA_SUMMARY '+JSON.stringify({revision,results,tracePass,scope:'cloud QA only; no production runtime instrumentation or writes'}));
if(!tracePass||results.some(r=>r.status==='FAILED')) process.exitCode=1;
JS
qa_rc=0
node run.mjs || qa_rc=$?
if [[ "$qa_rc" -ne 0 ]]; then
  # A failed run is reported as superseded only when the live Home build identity no longer
  # matches the pinned one, i.e. a newer deployment replaced the site during the run. The
  # run still exits non-zero: superseded results are evidence for neither revision.
  if QA_WORK="$work" node --input-type=module <<'SUPERSEDED_JS'
const {classifyHomeIdentity}=await import(process.env.QA_WORK+'/qa-home-identity.mjs');
const evidence=JSON.parse(process.env.PUBLIC_QA_EVIDENCE_JSON||'null');
try{
  const r=await fetch('https://wecare.digital/',{redirect:'error',signal:AbortSignal.timeout(12000)});
  process.exitCode=(r.status===200&&classifyHomeIdentity(await r.text(),evidence.buildId)==='HOME_BUILD_ID_MISMATCH')?0:1;
}catch{process.exitCode=1;}
SUPERSEDED_JS
  then
    echo 'QA_SUPERSEDED {"reason":"HOME_BUILD_ID_MISMATCH","note":"a newer deployment replaced the pinned revision during this run; rerun QA for the new revision"}'
  fi
fi
exit "$qa_rc"
