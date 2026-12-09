#!/usr/bin/env node
// Actual browser regression against the built static export. No remote requests.
import assert from 'node:assert/strict';
import { verifyAuthLegalControls } from './verify_auth_legal_controls.mjs';
import {createServer} from 'node:http';
import {readFile,stat,realpath} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.HOME_QA_PLAYWRIGHT);
const root=await realpath(resolve('out'));
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.mjs':'application/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.woff':'font/woff'};
const server=createServer(async(req,res)=>{
  try{
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
    const url=new URL(req.url,'http://127.0.0.1');
    let file=resolve(root,'.'+decodeURIComponent(url.pathname));
    if((await stat(file)).isDirectory())file=resolve(file,'index.html');
    file=await realpath(file);
    assert(file.startsWith(root+sep));
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(req.method==='HEAD'?undefined:bytes);
  }catch{if(!res.headersSent)res.writeHead(404);res.end();}
});
await new Promise((r,j)=>{server.once('error',j);server.listen(0,'127.0.0.1',r);});
const origin='http://127.0.0.1:'+server.address().port;
const profiles=[{name:'desktop',width:1440,height:900,touch:false,body:20,code:16},{name:'mobile',width:390,height:844,touch:true,body:22,code:18},{name:'fold',width:280,height:653,touch:true,body:22,code:18},{name:'desktop-short',width:1440,height:420,touch:false,body:20,code:16}];
const roles=['headline','description','flow-title','flow-lead','feature1','feature2','feature3','closing-eyebrow','closing-rule','closing1','closing2','closing3','closing-cta'];
const timings=[[480,0],[450,120],[480,0],[450,120],[480,0],[480,120],[480,240],[480,0],[620,0],[500,340],[500,430],[500,520],[240,620]];
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.HOME_QA_CHROME,args:['--disable-background-networking']});
  const contextFor=async(d,reducedMotion='no-preference',javaScriptEnabled=true)=>{
    const context=await browser.newContext({viewport:{width:d.width,height:d.height},hasTouch:d.touch,deviceScaleFactor:1,reducedMotion,javaScriptEnabled,serviceWorkers:'block'});
    await context.route('**/*',r=>r.request().url().startsWith(origin+'/')&&['GET','HEAD'].includes(r.request().method())?r.continue():r.abort());
    return context;
  };
  const install=page=>page.addInitScript(()=>{
    window.__homeMotionEvents=[];
    const selectors=['.home-head-line','.home-sub','.home-flow-title','.home-flow-lead','.home-flow-list > li:nth-child(1)','.home-flow-list > li:nth-child(2)','.home-flow-list > li:nth-child(3)','.home-close .cb-eyebrow','.home-close .cb-rule','.home-close .cb-points > li:nth-child(1)','.home-close .cb-points > li:nth-child(2)','.home-close .cb-points > li:nth-child(3)','.home-close .cb-cta'];
    const names=['headline','description','flow-title','flow-lead','feature1','feature2','feature3','closing-eyebrow','closing-rule','closing1','closing2','closing3','closing-cta'];
    document.addEventListener('animationstart',e=>{
      if(!(e.target instanceof HTMLElement)||!(/home-readable-rise|cb-eyebrow-enter|cb-home-rule-enter|cb-home-point-enter|cb-home-action-rise/.test(e.animationName)))return;
      const i=selectors.findIndex(s=>e.target.matches(s));
      if(i<0)return;
      const anim=e.target.getAnimations().find(a=>a.animationName===e.animationName);
      const frames=anim?.effect?.getKeyframes()||[];
      const timing=anim?.effect?.getTiming();
      window.__homeMotionEvents.push({role:names[i],name:e.animationName,duration:timing?.duration,delay:timing?.delay,from:frames[0],to:frames.at(-1)});
    },true);
  });
  const count=async page=>page.evaluate(()=>window.__homeMotionEvents.length);
  const waitRoles=async(page,expected,subset=roles)=>{
    await page.waitForFunction(({expected,subset})=>subset.every(role=>window.__homeMotionEvents.filter(x=>x.role===role).length>=expected),{expected,subset},{timeout:15000});
  };
  const scroll=async(page,selector)=>page.locator(selector).evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  const pass=async(page,n)=>{
    await scroll(page,'.home-flow-title');
    await waitRoles(page,n,['flow-title','flow-lead']);
    await scroll(page,'.home-flow-list > li:first-child');
    await waitRoles(page,n,['feature1','feature2','feature3']);
    await scroll(page,'.home-close .cb-eyebrow');
    await waitRoles(page,n,['closing-eyebrow','closing-rule','closing1','closing2','closing3','closing-cta']);
    await page.waitForTimeout(1100);
  };
  const inspect=async(page,d)=>{
    const m=await page.evaluate(()=>{
      const q=s=>document.querySelector(s);
      const size=s=>parseFloat(getComputedStyle(q(s)).fontSize);
      return {title:q('.wt-bar-title').textContent.trim(),body:size('.home-sub'),flow:size('.home-flow-lead'),closing:size('.home-close .cb-lead'),code:size('.wt-call-text'),time:size('.wt-time'),count:size('.wt-foot-right'),status:size('.wt-foot-left'),fit:document.documentElement.scrollWidth<=document.documentElement.clientWidth+2,heroControls:!!q('.rp-toggle'),terminalControls:!!q('.wt-play'),closingTitleAnimation:getComputedStyle(q('.home-close .cb-title')).animationName,closingLeadAnimation:getComputedStyle(q('.home-close .cb-lead')).animationName};
    });
    assert.equal(m.title,'platform');assert.equal(m.body,d.body);assert.equal(m.flow,d.body);assert.equal(m.closing,d.body);
    for(const k of ['code','time','count','status'])assert.equal(m[k],d.code);
    assert(m.fit&&m.heroControls&&m.terminalControls);
    assert.equal(m.closingTitleAnimation,'none');assert.equal(m.closingLeadAnimation,'none');
    return m;
  };
  for(const d of profiles){
    const context=await contextFor(d);
    try{
      const page=await context.newPage();await install(page);
      await page.goto(origin+'/',{waitUntil:'load'});await page.evaluate(()=>document.fonts.ready);
      await waitRoles(page,1,['headline','description']);
      await pass(page,1);
      const before=await count(page);
      assert.equal(before,roles.length);
      // A small reversal never replays a section.
      await page.evaluate(()=>window.scrollBy({top:-60,behavior:'instant'}));
      await page.waitForTimeout(250);
      await page.evaluate(()=>window.scrollBy({top:60,behavior:'instant'}));
      await page.waitForTimeout(700);
      assert.equal(await count(page),before,'Small reverse scroll must not rearm');
      for(const n of [2,3]){
        await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
        await waitRoles(page,n,['headline','description']);
        await pass(page,n);
        assert.equal(await count(page),roles.length*n,'Each entrance exactly once per full pass');
      }
      const events=await page.evaluate(()=>window.__homeMotionEvents);
      for(const [i,role] of roles.entries()){
        const matching=events.filter(e=>e.role===role);assert.equal(matching.length,3,role);
        for(const event of matching){
          assert.equal(event.duration,timings[i][0],role+' duration');
          assert.equal(event.delay,timings[i][1],role+' delay');
          if(i<7){assert.equal(Number(event.from.opacity),.75,role+' starts at 75%');assert.equal(Number(event.to.opacity),1,role+' settles at 100%');assert.match(event.from.transform,/translateY\(10px\)/,role+' rises 10px');}
        }
      }
      const layout=await inspect(page,d);
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.waitForFunction(()=>document.querySelector('.home-shell')?.hasAttribute('data-home-motion-static'));
      await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
      await scroll(page,'.home-close');
      await page.waitForTimeout(1100);
      assert.equal(await count(page),roles.length*3,'Reduced motion stops future entrances');
      assert.equal(await page.locator('.home-shell [data-public-motion-in], .home-shell [data-closing-motion]').count(),0);
      console.log('HOME_MOTION_PASS '+JSON.stringify({device:d.name,width:d.width,height:d.height,passes:3,events:events.length,layout}));
    }finally{await context.close();}
  }
  for(const d of profiles.slice(0,2)){
    const context=await contextFor(d,'reduce');
    try{
      const page=await context.newPage();await install(page);await page.goto(origin+'/',{waitUntil:'load'});
      await scroll(page,'.home-close');await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));await scroll(page,'.home-close');
      await page.waitForTimeout(1100);
      assert.equal(await count(page),0,'Reduced-motion visit is static');
      assert.equal(await page.locator('.home-shell [data-public-motion-in], .home-shell [data-closing-motion]').count(),0);
      console.log('HOME_MOTION_REDUCED_PASS '+d.name);
    }finally{await context.close();}
    const noJS=await contextFor(d,'reduce',false);
    try{
      const page=await noJS.newPage();await page.goto(origin+'/',{waitUntil:'load'});
      for(const s of ['.home-head-line','.home-sub','.home-flow-title','.home-flow-list','.home-close .cb-cta'])assert(await page.locator(s).isVisible(),s+' visible without JS');
      console.log('HOME_MOTION_NO_JS_PASS '+d.name);
    }finally{await noJS.close();}
  }
  console.log('PASS: Home animation timing, gentle fade, controlled replay, reduced motion and desktop/mobile typography and control regression.');
  await verifyAuthLegalControls(contextFor, origin);
}finally{await browser?.close();await new Promise(r=>server.close(r));}
