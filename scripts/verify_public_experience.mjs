#!/usr/bin/env node
// Provider-free revision-pinned WebView-sized browser QA. No native-device claim.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {qaOrigin,verifyQaRevision} from './public_qa_origin.mjs';
const {origin,snapshot}=qaOrigin();
assert.ok(snapshot,'This suite requires isolated static export');
await verifyQaRevision(origin);
const engine=process.env.PUBLIC_QA_ENGINE||'chromium';
const pw=await import('playwright');
const browser=await pw[engine].launch();
const profiles=[['phone',390,844,true],['folded',280,653,true],['unfolded',900,900,true],['desktop',1440,900,false]];
try{
 for(const [profile,width,height,touch] of profiles){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:touch,reducedMotion:'reduce',ignoreHTTPSErrors:true,serviceWorkers:'block'});
  await ctx.route('**/*',r=>{const q=r.request();return ['GET','HEAD'].includes(q.method())&&new URL(q.url()).origin===origin.origin?r.continue():r.abort();});
  try{
   const page=await ctx.newPage();
   await page.addInitScript(()=>{
    window.__publicPerf={lcp:null,cls:null};
    try{new PerformanceObserver(l=>{for(const e of l.getEntries())window.__publicPerf.lcp=e.startTime;}).observe({type:'largest-contentful-paint',buffered:true});}catch{}
    try{new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__publicPerf.cls=(window.__publicPerf.cls??0)+e.value;}).observe({type:'layout-shift',buffered:true});}catch{}
   });
   await page.goto(new URL('/',origin).href,{waitUntil:'load'});
   await page.locator('[data-public-motion-foundation="v1"]').waitFor({state:'attached'});
   assert.equal(await page.locator('details.wc-policy,.public-policy-tail').count(),0,'Home only: no disclosure or empty tail');
   assert.equal(await page.locator('.public-share').count(),1);
   const status=page.locator('.public-offline-status');
   assert.equal(await status.textContent(),'');
   await page.evaluate(()=>document.fonts.ready);
   const header=page.locator('header.hdr');
   const first=await header.screenshot({animations:'disabled',caret:'hide',scale:'css'});
   await ctx.setOffline(true);
   await page.waitForFunction(()=>document.querySelector('.public-offline-status')?.textContent?.startsWith('You are offline.'));
   await status.waitFor({state:'visible'});
   assert.equal(await status.getAttribute('role'),'status');
   assert.ok(await status.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1;}));
   await ctx.setOffline(false);
   await page.waitForFunction(()=>document.querySelector('.public-offline-status')?.textContent==='');
   const second=await header.screenshot({animations:'disabled',caret:'hide',scale:'css'});
   assert.deepEqual(first,second,'Online recovery must preserve the header pixels');
   const perf=await page.evaluate(()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    return {lcpMs:window.__publicPerf.lcp,unassistedLayoutShiftSum:window.__publicPerf.cls,domContentLoadedMs:nav?.domContentLoadedEventEnd??null,resources:performance.getEntriesByType('resource').length};
   });
   for(const path of ['/shop/','/terms/','/privacy/']){
    await page.goto(new URL(path,origin).href,{waitUntil:'domcontentloaded'});
    assert.equal(await page.locator('details.wc-policy').count(),1,path+': retain policy');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),path+': horizontal reflow');
   }
   console.log('PUBLIC_EXPERIENCE_PASS '+JSON.stringify({engine,profile,width,height,headerSha256:createHash('sha256').update(first).digest('hex'),labOnly:perf}));
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
