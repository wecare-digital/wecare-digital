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
let revision;
let publicPaths=[];
const snapshot=new Map();
let snapshotBytes=0;
let omittedAssets=0;
const snapshotLimit=64*1024*1024;
await check('production-revision-and-headers',async()=>{
  const rr=await read(origin+'/revision.txt'); assert.equal(rr.status,200);
  revision=(await rr.text()).trim(); assert.match(revision,/^[a-f0-9]{40}$/);
  const r=await read(origin+'/'); assert.equal(r.status,200); await r.body?.cancel();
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
  const rr=await read(origin+'/revision.txt');assert.equal(rr.status,200);assert.equal((await rr.text()).trim(),revision);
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
  const rr=await read(origin+'/revision.txt');assert.equal(rr.status,200);assert.equal((await rr.text()).trim(),revision);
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
  const rr=await read(origin+'/revision.txt'); assert.equal(rr.status,200); assert.equal((await rr.text()).trim(),revision);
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
    console.log('LIGHTHOUSE_DIAGNOSTICS '+JSON.stringify({revision,opportunities,decodedSnapshotBytesByType:resourceTypes}));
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
  return {revision,scope:'public root npm, CI Python and docs-scraper Python manifests only',findings:counts,clean:counts.HIGH===0&&counts.CRITICAL===0};
});
await provider.forceFlush();
const spans=exporter.getFinishedSpans();
console.log('OTEL_QA '+JSON.stringify({exportedSpans:spans.length,expected:results.length,spans:spans.map(s=>({name:s.name,traceId:s.spanContext().traceId,status:s.status.code,durationMs:Math.round(s.duration[0]*1000+s.duration[1]/1e6)}))}));
const tracePass=spans.length===results.length;
await provider.shutdown();
console.log('QA_SUMMARY '+JSON.stringify({revision,results,tracePass,scope:'cloud QA only; no production runtime instrumentation or writes'}));
if(!tracePass||results.some(r=>r.status==='FAILED')) process.exitCode=1;
JS
node run.mjs
