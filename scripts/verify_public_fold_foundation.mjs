#!/usr/bin/env node
// Export-wide shared-foundation inventory plus read-only representative device checks.
// Static coverage and browser template coverage deliberately report separate counts.
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {qaOrigin,verifyQaRevision} from './public_qa_origin.mjs';
const {origin,snapshot}=qaOrigin();
const root=resolve('out');
const xml=readFileSync(resolve(root,'sitemap.xml'),'utf8');
const routes=[...new Set([...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/g)].flatMap(([,loc])=>{
 const u=new URL(loc.trim());
 return u.origin==='https://wecare.digital'&&!u.search&&!u.hash?[u.pathname]:[];
}))];
assert.ok(routes.length>100,'Expected canonical sitemap inventory');
if(process.argv.includes('--inventory')){
const missing=[];
for(const path of routes){
 const relative=decodeURIComponent(path).replace(/^\/+|\/+$/g,'');
 const files=[resolve(root,relative,'index.html'),resolve(root,relative+'.html')];
 const file=files.find(f=>f.startsWith(root+sep)&&existsSync(f));
 if(!file){missing.push(path+' (HTML missing)');continue;}
 const html=readFileSync(file,'utf8');
 if(!/<span\b[^>]*data-public-fold-foundation="v1"/.test(html)||!/<span\b[^>]*data-public-motion-foundation="v1"/.test(html))missing.push(path);
 if(path==='/'&&/<details\b[^>]*class="[^"]*\bwc-policy\b/.test(html))missing.push(path+' (unexpected Home policy)');
}
assert.deepEqual(missing,[],'Canonical exports missing shared fold/motion foundation');
console.log('PUBLIC_FOLD_INVENTORY_PASS '+JSON.stringify({canonicalPages:routes.length}));
process.exit(0);
}
await verifyQaRevision(origin);
const engine=process.env.PUBLIC_QA_ENGINE||'chromium';
const { [engine]:browserType }=await import('playwright');
assert.ok(browserType,'Unknown engine');
const sample=['/','/shop/','/blog/','/contact/','/terms/','/elsewhere/visa/','/atmos/mattercount/',
 routes.find(p=>/^\/post\/[^/]+\/$/.test(p)),
 routes.find(p=>/^\/shop\/(?!page\/)[^/]+\/$/.test(p))].filter(Boolean);
assert.equal(sample.length,9,'Required template families absent');
const browser=await browserType.launch();
const views=[['cover',280,653],['cover-wide',344,882],['unfolded',768,882],['unfolded-wide',900,900],['landscape',844,390],['wide-touch',1440,900]];
let passed=0,failed=[];
try{
 for(const path of sample){
  const ctx=await browser.newContext({viewport:{width:280,height:653},hasTouch:true,serviceWorkers:'block',ignoreHTTPSErrors:snapshot,reducedMotion:'reduce'});
  await ctx.route('**/*',r=>{const req=r.request();return ['GET','HEAD'].includes(req.method())&&new URL(req.url()).origin===origin.origin?r.continue():r.abort();});
  try{
   const page=await ctx.newPage();
   await page.goto(new URL(path,origin).href,{waitUntil:'domcontentloaded'});
   await page.locator('[data-public-fold-foundation="v1"]').waitFor({state:'attached'});
   const measure=()=>page.evaluate(()=>{
    const bounds=sel=>{const el=document.querySelector(sel);if(!el)return null;const b=el.getBoundingClientRect();return {left:b.left,right:b.right,width:b.width};};
    return {width:innerWidth,doc:document.documentElement.scrollWidth,head:bounds('.hdr-in'),foot:bounds('.ft-in'),tail:bounds('.public-action-tail'),body:bounds('.home-layout,main.rh-shell > .rh-layout,main:not(.home-shell,.rh-shell,.vl-page)')};
   });
   for(const [label,width,height] of views){
    await page.setViewportSize({width,height});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const g=await measure();
    const fits=b=>b&&b.width>0&&b.left>=-2&&b.right<=width+2;
    if(g.width!==width||g.doc>width+2||!['head','foot','tail','body'].every(k=>fits(g[k])))failed.push({path,label,g});else passed++;
   }
   if(engine==='chromium'){
    // Activate actual two-pane emulation; never silently substitute a narrow viewport.
    const cdp=await ctx.newCDPSession(page);
    await cdp.send('Emulation.setDeviceMetricsOverride',{width:900,height:900,deviceScaleFactor:1,mobile:false,screenWidth:900,screenHeight:900,displayFeature:{orientation:'vertical',offset:440,maskLength:20}});
    await cdp.send('Emulation.setDevicePostureOverride',{posture:{type:'folded'}});
    await page.waitForFunction(()=>matchMedia('(horizontal-viewport-segments:2)').matches);
    // The posture media query may match before the shared layout has repainted.
    // Measure after the same two-frame settle used by ordinary viewport resizes.
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const g=await measure();
    const fits=b=>b&&b.width>0&&b.left>=-2&&b.right<=442;
    if(!['head','foot','tail','body'].every(k=>fits(g[k])))failed.push({path,label:'real-hinge',g});else passed++;
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await cdp.send('Emulation.clearDevicePostureOverride');
   }
  }catch(error){failed.push({path,error:String(error)});}finally{await ctx.close();}
  const desktop=await browser.newContext({viewport:{width:1440,height:900},hasTouch:false,serviceWorkers:'block',ignoreHTTPSErrors:snapshot,reducedMotion:'reduce'});
  await desktop.route('**/*',r=>{const req=r.request();return ['GET','HEAD'].includes(req.method())&&new URL(req.url()).origin===origin.origin?r.continue():r.abort();});
  try{
   const p=await desktop.newPage();
   await p.goto(new URL(path,origin).href,{waitUntil:'domcontentloaded'});
   const g=await p.evaluate(()=>({desktop:matchMedia('(pointer:fine)').matches,marker:!!document.querySelector('[data-public-fold-foundation="v1"]'),max:document.documentElement.scrollWidth,width:innerWidth}));
   if(!g.desktop||!g.marker||g.max>g.width+2)failed.push({path,label:'desktop',g});else passed++;
  }catch(error){failed.push({path,label:'desktop',error:String(error)});}finally{await desktop.close();}
 }
}finally{await browser.close();}
console.log('PUBLIC_FOLD_MATRIX '+JSON.stringify({engine,templates:sample.length,passed,failed}));
assert.deepEqual(failed,[]);
