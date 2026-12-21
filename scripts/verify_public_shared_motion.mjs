#!/usr/bin/env node
// Read-only browser-engine QA for shared web/mobile/WebView behavior.
import assert from 'node:assert/strict';
import {qaOrigin,verifyQaRevision} from './public_qa_origin.mjs';
const {origin,snapshot}=qaOrigin();
await verifyQaRevision(origin);
const engine=process.env.PUBLIC_QA_ENGINE||'chromium';
const pw=await import('playwright');
const browser=await pw[engine].launch();
const profiles=[['fold-cover',280,653,true],['unfolded',900,900,true],['desktop',1440,900,false]];
const activeWord=p=>p.locator('.rp-mark .rp-cyc-word.on').first().textContent();
const frames=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function context(width,height,touch){
 const ctx=await browser.newContext({viewport:{width,height},hasTouch:touch,reducedMotion:'no-preference',ignoreHTTPSErrors:snapshot,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{const req=r.request();return ['GET','HEAD'].includes(req.method())&&new URL(req.url()).origin===origin.origin?r.continue():r.abort();});
 return ctx;
}
try{
 for(const [label,width,height,touch] of profiles){
  const ctx=await context(width,height,touch);
  try{
   const p=await ctx.newPage();
   await p.addInitScript(()=>{window.__sectionMotion=[];document.addEventListener('animationstart',e=>{if(e.animationName.includes('public-section-arrive'))window.__sectionMotion.push(e.target.textContent);});});
   await p.goto(new URL('/terms/',origin).href,{waitUntil:'domcontentloaded'});
   await p.locator('[data-public-motion-foundation="v1"]').waitFor({state:'attached'});
   const first=await activeWord(p);
   await p.waitForFunction(word=>document.querySelector('.rp-mark .rp-cyc-word.on')?.textContent!==word,first);
   const target=await p.locator('.lgd-h2').evaluateAll(els=>els.findIndex(el=>el.getBoundingClientRect().top>=innerHeight+10));
   assert.ok(target>=0,'Expected offscreen legal heading');
   const heading=p.locator('.lgd-h2').nth(target);
   const title=await heading.textContent();
   await heading.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await p.waitForFunction(title=>window.__sectionMotion.includes(title),title);
   await heading.evaluate(el=>{el.focus({preventScroll:true});});
   assert.equal(await heading.getAttribute('data-public-section-reveal'),null,'Keyboard focus settles reveal');
   await p.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
   await frames(p);
   const offscreen=await activeWord(p);
   await p.waitForTimeout(2750); // exceed one 2400ms cycle; clock must stay suspended
   assert.equal(await activeWord(p),offscreen,'Offscreen word must remain stable');
   await p.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
   await p.waitForFunction(word=>document.querySelector('.rp-mark .rp-cyc-word.on')?.textContent!==word,offscreen);
   await p.emulateMedia({reducedMotion:'reduce'});
   await frames(p);
   const reduced=await activeWord(p);
   await p.waitForTimeout(2750);
   assert.equal(await activeWord(p),reduced,'Reduced-motion clock remains stable');
   assert.equal(await p.locator('[data-public-section-reveal]').count(),0);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
   console.log('PUBLIC_SHARED_MOTION_PASS '+JSON.stringify({engine,label,width,height,touch}));
  }finally{await ctx.close();}
 }
 const ctx=await context(390,844,true);
 try{
  const p=await ctx.newPage();
  await p.goto(new URL('/shop/',origin).href,{waitUntil:'domcontentloaded'});
  const track=p.locator('[data-public-shelf-track]').first();
  await track.waitFor({state:'visible'});
  await p.waitForFunction(()=>document.querySelector('[data-public-shelf-track]')?.getAttribute('data-progress-ready')==='true');
  const reads=await track.evaluate(async el=>{
   const descriptor=Object.getOwnPropertyDescriptor(Element.prototype,'scrollWidth');
   if(!descriptor?.get)throw new Error('Native shelf geometry accessor missing');
   let count=0;
   await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   Object.defineProperty(el,'scrollWidth',{configurable:true,get(){count++;return descriptor.get.call(this);}});
   try{
    for(let i=0;i<20;i++)el.dispatchEvent(new Event('scroll'));
    const immediate=count;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    return {immediate,total:count};
   }finally{delete el.scrollWidth;}
  });
  assert.equal(reads.immediate,0,'No synchronous scroll measurement burst');
  assert.ok(reads.total>=1&&reads.total<=2,JSON.stringify(reads));
  console.log('PUBLIC_SHELF_BATCH_PASS '+JSON.stringify({engine,events:20,...reads}));
 }finally{await ctx.close();}
}finally{await browser.close();}
