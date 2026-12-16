#!/usr/bin/env node
// Anonymous controlled production lab. No login, provider requests, telemetry POST,
// OTP, checkout, customer data, or state writes; pin the real deployed revision.
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {canonicalOrigin,verifyQaRevision} from './public_qa_origin.mjs';
import {summarizePublicLab} from './lib/public_perf_stats.mjs';
const revision=process.env.PUBLIC_QA_REVISION,out=process.env.PUBLIC_QA_OUTPUT;
assert.match(revision||'',/^[a-f0-9]{40}$/);assert.ok(out);
await mkdir(out,{recursive:true});await verifyQaRevision(canonicalOrigin,revision);
const evidenceRaw=await readFile(process.env.PUBLIC_QA_EVIDENCE_FILE,'utf8');
const evidence=JSON.parse(evidenceRaw);
assert.equal(evidence.revision,revision);
const browser=await chromium.launch({headless:true,args:['--disable-background-networking']});
const report={revision,origin:canonicalOrigin.origin,method:'Controlled anonymous Chromium lab over live HTTPS; external hosts and API/analytics writes blocked. Event Timing samples are not field p75 INP. Route interception disables HTTP cache; live cache response headers are separate evidence.',samples:[],cacheHeaders:{},field:{status:'not measured by this lab'},complete:false};
const devices=[{name:'desktop',width:1440,height:900,touch:false,rate:1,latency:20,down:2500000},{name:'mobile',width:390,height:844,touch:true,rate:4,latency:80,down:500000}];
const pages=['/','/shop/','/relay-os/'];
const save=()=>writeFile(join(out,'production-performance.json'),JSON.stringify(report,null,2));
try{
  for(const d of devices)for(const path of pages)for(let run=0;run<3;run++){
    const context=await browser.newContext({viewport:{width:d.width,height:d.height},hasTouch:d.touch,deviceScaleFactor:1,serviceWorkers:'block'});
    try{
      await context.route('**/*',route=>{
        const r=route.request(),u=new URL(r.url());
        const staticPath=/^\/(?:_next\/(?:static|data)\/|vendor\/|fonts\/|images\/|get\/o\/)/.test(u.pathname)||/\.(?:svg|png|ico|woff2|css|js)$/.test(u.pathname);
        if(u.origin===canonicalOrigin.origin&&['GET','HEAD'].includes(r.method())&&(!u.search||u.pathname.startsWith('/_next/'))&&(staticPath||pages.includes(u.pathname)))return route.continue();
        return route.abort();
      });
      if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',socket=>socket.close());
      const page=await context.newPage();
      const cdp=await context.newCDPSession(page);
      await cdp.send('Network.enable');await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:d.latency,downloadThroughput:d.down,uploadThroughput:d.down/2});await cdp.send('Emulation.setCPUThrottlingRate',{rate:d.rate});
      await page.addInitScript(()=>{
        const state=window.__livePerf={lcp:null,lcpDetail:null,cls:0,session:0,first:0,last:0,events:{}};
        try{new PerformanceObserver(l=>{for(const e of l.getEntries()){
          state.lcp=e.startTime;
          // Keep only the element kind and same-origin resource timing. No element text/IDs,
          // query strings, or provider URLs are retained.
          const resource=e.url?performance.getEntriesByName(e.url,'resource').at(-1):null;
          let assetPath=null;
          try{const url=new URL(e.url,location.href);if(e.url&&url.origin===location.origin)assetPath=url.pathname;}catch{}
          state.lcpDetail={tag:e.element?.tagName||null,size:e.size,assetPath,loadTime:e.loadTime||null,
            renderTime:e.renderTime||null,requestStart:assetPath?resource?.requestStart??null:null,
            responseEnd:assetPath?resource?.responseEnd??null:null};
        }}).observe({type:'largest-contentful-paint',buffered:true});}catch{}
        try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput){if(!state.first||e.startTime-state.last>1000||e.startTime-state.first>5000){state.first=e.startTime;state.session=0;}state.last=e.startTime;state.session+=e.value;state.cls=Math.max(state.cls,state.session);}}).observe({type:'layout-shift',buffered:true});}catch{}
        try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(e.interactionId)state.events[e.interactionId]=Math.max(state.events[e.interactionId]||0,e.duration);}).observe({type:'event',buffered:true,durationThreshold:16});}catch{}
      });
      const res=await page.goto(new URL(path,canonicalOrigin).href,{waitUntil:'load',timeout:90000});
      assert.equal(res.status(),200);
      assert.equal(new URL(page.url()).pathname,path,'Unexpected sample navigation');
      // Validate every captured export, not only Home at the run boundaries.
      const matched=await page.evaluate(expected=>{
        const nodes=document.querySelectorAll('script#__NEXT_DATA__');
        if(nodes.length!==1)return false;
        try{return JSON.parse(nodes[0].textContent).buildId===expected;}catch{return false;}
      },evidence.buildId);
      assert.ok(matched,'Sample build identifier mismatch');
      await page.evaluate(async()=>{await Promise.race([document.fonts.ready,new Promise(resolve=>setTimeout(resolve,5000))]);});
      await page.waitForTimeout(1500);
      const initial=await page.evaluate(()=>{
        const data=window.__livePerf,resources=performance.getEntriesByType('resource').filter(r=>new URL(r.name).origin===location.origin);
        return {documentResponseStartMs:performance.getEntriesByType('navigation')[0]?.responseStart??null,fontsReady:document.fonts.status==='loaded',lcpDetail:data.lcpDetail,fcpMs:performance.getEntriesByName('first-contentful-paint')[0]?.startTime??null,lcpMs:data.lcp,cls:data.cls,localTransferBytes:resources.reduce((sum,r)=>sum+r.transferSize,0),localRequests:resources.length,css:resources.map(r=>new URL(r.name).pathname).find(p=>/^\/vendor\/global-public\.[a-f0-9]{64}\.css$/.test(p))};
      });
      assert.ok(Number.isFinite(initial.lcpMs)&&Number.isFinite(initial.fcpMs),'Actual production paint entries required');
      const trigger=page.getByRole('button',{name:'Open navigation',exact:true});
      const start=await page.evaluate(()=>performance.now());await trigger.click();
      const nav=page.getByRole('navigation',{name:'Public navigation'}),search=nav.getByRole('searchbox',{name:'Search navigation'});
      await search.waitFor({state:'visible'});
      const menuMs=await page.evaluate(async start=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return performance.now()-start;},start);
      await search.fill('Visa');await nav.locator('.nav-results a[href="/elsewhere/visa/"]').waitFor({state:'visible'});await search.press('Escape');await search.press('Escape');
      await page.waitForTimeout(200);
      const eventTiming=await page.evaluate(()=>Object.values(window.__livePerf.events));
      const record={device:d.name,path,run,...initial,menuMs,observedInteractionMs:eventTiming.length?Math.max(...eventTiming):null,eventTimingSamples:eventTiming.length};
      report.samples.push(record);console.log('LIVE_PERF '+JSON.stringify(record));await save();
    }finally{await context.close();}
  }
  // Three independent cold contexts per profile and path; median plus range.
  // Keep the lab measurements distinct from field Core Web Vitals percentiles.
  report.summary=summarizePublicLab(report.samples,devices.map(d=>d.name),pages);
  console.log('LIVE_PERF_SUMMARY '+JSON.stringify(report.summary));
  const paths=['/','/shop/','/fonts/InterVariable-4.1.woff2',...new Set(report.samples.map(s=>s.css).filter(Boolean))];
  for(const path of paths){
    const r=await fetch(new URL(path,canonicalOrigin),{method:'HEAD',redirect:'error',signal:AbortSignal.timeout(15000)});
    assert.equal(r.status,200,path);
    report.cacheHeaders[path]=Object.fromEntries(['cache-control','age','etag','content-length','last-modified'].map(k=>[k,r.headers.get(k)]));
  }
  await verifyQaRevision(canonicalOrigin,revision);
  assert.equal(await readFile(process.env.PUBLIC_QA_EVIDENCE_FILE,'utf8'),evidenceRaw,'Private evidence changed during lab');
  report.complete=true;
  console.log('LIVE_CACHE_HEADERS '+JSON.stringify(report.cacheHeaders));
}finally{await browser.close();await save();}
