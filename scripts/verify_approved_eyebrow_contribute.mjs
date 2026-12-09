#!/usr/bin/env node
// Focused pre-deploy QA. No external requests or checkout activation.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {verifyQaRevision,snapshotOrigin} from './public_qa_origin.mjs';
const require=createRequire(import.meta.url);
assert.ok(process.env.PUBLIC_MOTION_QA_DEPS);
const {chromium}=require(join(process.env.PUBLIC_MOTION_QA_DEPS,'node_modules/playwright'));
const origin=snapshotOrigin, revision=process.env.PUBLIC_QA_REVISION;
assert.match(revision||'',/^[a-f0-9]{40}$/);
await verifyQaRevision(origin,revision);
const routes=[['/',false],['/relay-os/',true],['/elsewhere/visa/',true],['/terms/',true],['/privacy/',true],['/contact/',true],['/blog/',true],['/shop/',false]];
const browser=await chromium.launch({headless:true});
try{
  for(const device of [{width:1440,height:900,motion:'no-preference'},{width:390,height:844,motion:'no-preference'},{width:390,height:844,motion:'reduce'}]){
    const context=await browser.newContext({viewport:{width:device.width,height:device.height},hasTouch:device.width<768,reducedMotion:device.motion,ignoreHTTPSErrors:true,serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const r=route.request(),url=new URL(r.url());
      return url.origin===origin.origin&&['GET','HEAD'].includes(r.method())?route.continue():route.abort();
    });
    await context.addInitScript(()=>{
      window.__approvedEyebrowStarts=[];
      document.addEventListener('animationstart',e=>{
        if(e.target instanceof HTMLElement&&e.target.matches('.rh-eyebrow')&&e.animationName.includes('rh-eyebrow-enter'))
          window.__approvedEyebrowStarts.push({name:e.animationName,duration:getComputedStyle(e.target).animationDuration});
      },true);
    });
    try{
      for(const [path,hasBadge] of routes){
        const page=await context.newPage();
        try{
          const response=await page.goto(new URL(path,origin).href,{waitUntil:'domcontentloaded'});
          assert.equal(response.status(),200,path);
          assert.equal(new URL(page.url()).pathname,path);
          const brow=page.locator('.rh-eyebrow');
          assert.equal(await brow.count(),hasBadge?1:0,path+' badge inventory');
          if(hasBadge){
            await brow.waitFor({state:'visible'});
            if(device.motion==='no-preference'){
              await page.waitForFunction(()=>window.__approvedEyebrowStarts.length>=1);
              await brow.evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));});
            }
            const badge=brow.locator('.brand-badge');
            const colourMotion=await badge.evaluate(async el=>{
              const css=getComputedStyle(el);
              const result={name:css.animationName,duration:css.animationDuration,iterations:css.animationIterationCount};
              await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));
              return result;
            });
            if(device.motion==='reduce') assert.equal(colourMotion.name,'none');
            else {assert.match(colourMotion.name,/brand-badge-colour-enter/);assert.equal(colourMotion.duration,'1.2s');assert.equal(colourMotion.iterations,'1');}
            const style=await brow.evaluate(el=>{
              const s=getComputedStyle(el),badge=el.querySelector('.brand-badge'),b=badge.getBoundingClientRect(),bs=getComputedStyle(badge);
              return {animation:s.animationName,duration:s.animationDuration,delay:s.animationDelay,iterations:s.animationIterationCount,opacity:s.opacity,transform:s.transform,background:bs.backgroundColor,color:bs.color,mark:!!badge.querySelector('svg'),fits:b.left>=-1&&b.right<=document.documentElement.clientWidth+1&&b.width<=el.clientWidth+1,label:badge.querySelector('.brand-badge-label')?.textContent.trim(),starts:window.__approvedEyebrowStarts.slice()};
            });
            assert.ok(style.fits&&style.mark&&style.label,path+' unchanged badge fits');
            assert.equal(style.background,'rgb(209, 244, 112)');
            assert.equal(style.color,'rgb(26, 58, 42)');
            assert.equal(style.opacity,'1');assert.equal(style.transform,'none');
            if(device.motion==='reduce'){
              assert.equal(style.animation,'none');assert.equal(style.starts.length,0);
            }else{
              assert.match(style.animation,/rh-eyebrow-enter/);
              assert.equal(style.duration,'0.48s');assert.equal(style.delay,'0s');assert.equal(style.iterations,'1');
              assert.equal(style.starts.length,1,path+' one actual entrance');
              assert.equal(style.starts[0].duration,'0.48s');
            }
          }
          if(path==='/'||path==='/relay-os/'){
            const trigger=page.getByRole('button',{name:'Contribute',exact:true});
            await trigger.waitFor({state:'visible'});
            const menu=page.locator('#ps-contribute-menu');
            assert.equal(await trigger.getAttribute('aria-expanded'),'false');
            assert.equal(await trigger.locator('svg path').getAttribute('d'),'M6 4h12M6 8h12M7 4c7 0 7 8 0 8H6l10 8');
            await trigger.click();await menu.waitFor({state:'visible'});
            assert.equal(await trigger.getAttribute('aria-expanded'),'true');
            assert.equal((await menu.locator('.contribute-label').innerText()).trim(),'Contribute');
            assert.equal((await menu.locator('.ps-menu-sub').innerText()).trim(),'Give back');
            assert.equal((await menu.locator('.ps-menu-note').innerText()).trim(),'A gesture of appreciation');
            assert.equal(await menu.getByRole('link',{name:/Checkout/}).getAttribute('href'),'/checkout/?contribute=1');
            assert.doesNotMatch(await menu.innerText(),/₹|300/,'No promotional amount label');
            await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
            assert.equal(await trigger.getAttribute('aria-expanded'),'false');
            assert.ok(await trigger.evaluate(el=>document.activeElement===el),'Focus returns to trigger');
            if(hasBadge)assert.equal(await page.evaluate(()=>window.__approvedEyebrowStarts.length),device.motion==='reduce'?0:1,'Dropdown cannot replay entrance');
          }
          console.log(JSON.stringify({revision,path,viewport:device.width,motion:device.motion,pass:true}));
        }finally{await page.close();}
      }
    }finally{await context.close();}
  }
}finally{await browser.close();}
await verifyQaRevision(origin,revision);
console.log('Approved eyebrow and contribution label desktop/mobile regression passed.');

// Blog archive QA is explicitly scoped to the owner-approved editorial change.
// Do not run the long crawl for unrelated future eyebrow or checkout changes.
const {execFileSync}=await import('node:child_process');
let blogQaChanged=false;
try{blogQaChanged=execFileSync('git',['diff','--name-only','HEAD^1','HEAD'],{encoding:'utf8'}).split(/\r?\n/).includes('scripts/verify_blog_archive_browser.mjs');}catch{}
if(process.env.PUBLIC_BLOG_QA_ALL==='1'||blogQaChanged){
  const {verifyBlogArchive}=await import('./verify_blog_archive_browser.mjs');
  await verifyBlogArchive({chromium,origin,revision});
}
