#!/usr/bin/env bash
# On-demand cloud QA. Never deploys or calls production write APIs.
set -euo pipefail
umask 077
[[ "$(uname -s)" == Linux && "$(uname -m)" == x86_64 ]] || { echo 'Use the Linux x86_64 CodeBuild runner.'; exit 2; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"
# The runner needs no AWS credentials; the build service retains its own log access.
unset AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_SESSION_TOKEN AWS_CONTAINER_CREDENTIALS_RELATIVE_URI AWS_CONTAINER_CREDENTIALS_FULL_URI AWS_CONTAINER_AUTHORIZATION_TOKEN AWS_CONTAINER_AUTHORIZATION_TOKEN_FILE
export AWS_EC2_METADATA_DISABLED=true
export PLAYWRIGHT_BROWSERS_PATH="$work/browsers"
export CI=true
export K6_NO_USAGE_REPORT=true
printf '%s\n' '{"name":"wecare-cloud-qa","version":"1.0.0","private":true,"type":"module"}' > package.json
node -v
npm install --save-exact --ignore-scripts --no-audit --no-fund playwright@1.64.1 @axe-core/playwright@4.14.1 lighthouse@13.8.0 @usebruno/cli@4.4.0 @opentelemetry/sdk-trace-base@2.0.1
./node_modules/.bin/playwright install --with-deps chromium
mkdir -p bin
# Pin release tags and verify the exact official GitHub release asset SHA-256.
download_asset() {
  local project="$1" version="$2" asset="$3" member="$4"
  curl -fsS --retry 2 --max-time 30 "https://api.github.com/repos/$project/releases/tags/$version" > release.json || return 1
  python3 - "$project" "$version" "$asset" <<'PY' || return 1
import json,re,sys
repo,tag,name=sys.argv[1:]
data=json.load(open("release.json"))
assert data["tag_name"]==tag
a=next(x for x in data["assets"] if x["name"]==name)
assert a["browser_download_url"].startswith("https://github.com/"+repo+"/releases/download/"+tag+"/")
assert re.fullmatch(r"sha256:[a-f0-9]{64}",a.get("digest",""))
open("asset.sha256","w").write(a["digest"].split(":")[1]+"  "+name+"\n")
PY
  curl -fsSL --retry 2 --max-time 100 "https://github.com/$project/releases/download/$version/$asset" -o "$asset" || return 1
  sha256sum -c asset.sha256 || return 1
  tar -xzf "$asset" -C bin "$member" || return 1
}
# A failed optional scanner installation is reported, not silently treated as success.
if download_asset aquasecurity/trivy v0.77.0 trivy_0.77.0_Linux-64bit.tar.gz trivy && test -x bin/trivy; then echo 'TRIVY_INSTALL PASS'; else echo 'TRIVY_INSTALL FAILED'; fi
if download_asset grafana/k6 v1.8.3 k6-v1.8.3-linux-amd64.tar.gz k6-v1.8.3-linux-amd64/k6 && test -x bin/k6-v1.8.3-linux-amd64/k6; then mv bin/k6-v1.8.3-linux-amd64/k6 bin/k6; echo 'K6_INSTALL PASS'; else echo 'K6_INSTALL FAILED'; fi
export PATH="$work/bin:$work/node_modules/.bin:$PATH"
cat > run.mjs <<'JS'
import assert from 'node:assert/strict';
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
    results.push({name,status:'FAILED',error:e?.name||'Error',code:typeof e?.code==='number'?e.code:undefined});
    span.setStatus({code:2});
  } finally {span.end(); console.log('QA_RESULT '+JSON.stringify(results.at(-1)));}
}
const origin='https://wecare.digital';
const read=async url=>fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
let revision, expectedBuildId;
async function verifyHome(r) {
  assert.equal(r.status,200);
  const html=await r.text();
  const data=[...html.matchAll(/<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script\s*>/gi)];
  assert.equal(data.length,1);
  assert.equal(JSON.parse(data[0][1]).buildId,expectedBuildId);
}
await check('production-revision-and-headers',async()=>{
  const evidence=JSON.parse(process.env.PUBLIC_QA_EVIDENCE_JSON||'null');
  assert.match(evidence?.revision||'',/^[a-f0-9]{40}$/);
  assert.match(evidence?.buildId||'',/^[A-Za-z0-9_-]{1,128}$/);
  expectedBuildId=evidence.buildId;
  const r=await read(origin+'/'); await verifyHome(r);
  revision=evidence.revision;
  const headers=Object.fromEntries(['strict-transport-security','x-content-type-options','content-security-policy','referrer-policy','permissions-policy','x-frame-options'].map(k=>[k,r.headers.has(k)]));
  return {revision,headers};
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
  return {pages,method:'anonymous GET-only lab; external requests blocked; findings are not a full WCAG certification'};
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
}finally {await new Promise(r=>server.close(r));}
await check('trivy-public-dependency-scan',async()=>{
  assert.match(revision||'',/^[a-f0-9]{40}$/); await mkdir('manifests');
  for(const p of ['package.json','package-lock.json','requirements-ci.txt']){
    const r=await read('https://raw.githubusercontent.com/wecare-digital/wecare-digital/'+revision+'/'+p);
    assert.equal(r.status,200); await writeFile('manifests/'+p,await r.text());
  }
  await exec('trivy',['fs','--scanners','vuln','--severity','HIGH,CRITICAL','--format','json','--output','trivy.json','--exit-code','0','--timeout','3m','manifests'],{timeout:200000});
  const report=JSON.parse(await readFile('trivy.json','utf8'));
  const counts={HIGH:0,CRITICAL:0};
  for(const r of report.Results||[])for(const v of r.Vulnerabilities||[])if(v.Severity in counts)counts[v.Severity]++;
  return {revision,scope:'public root npm and CI Python manifests only',findings:counts};
});
await provider.forceFlush();
const spans=exporter.getFinishedSpans();
console.log('OTEL_QA '+JSON.stringify({exportedSpans:spans.length,expected:results.length,spans:spans.map(s=>({name:s.name,status:s.status.code,durationMs:Math.round(s.duration[0]*1000+s.duration[1]/1e6)}))}));
const tracePass=spans.length===results.length;
await provider.shutdown();
console.log('QA_SUMMARY '+JSON.stringify({revision,results,tracePass,scope:'cloud QA only; no production runtime instrumentation or writes'}));
if(!tracePass||results.some(r=>r.status==='FAILED')) process.exitCode=1;
JS
node run.mjs
