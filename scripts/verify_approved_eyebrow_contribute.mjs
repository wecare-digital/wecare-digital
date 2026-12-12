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
const routes=[['/',false],['/relay-os/',true],['/elsewhere/visa/',true],['/terms/',true],['/privacy/',true],['/contact/',true],['/blog/',true],['/shop/',true],['/bharat-search/geography/',true],['/atmos/mattercount/',true]];
const browser=await chromium.launch({headless:true});
try{
  for(const device of [{width:1440,height:900,motion:'no-preference'},{width:390,height:844,motion:'no-preference'},{width:390,height:844,motion:'reduce'},{width:390,height:844,motion:'no-preference',forcedColors:'active'}]){
    const context=await browser.newContext({viewport:{width:device.width,height:device.height},hasTouch:device.width<768,reducedMotion:device.motion,forcedColors:device.forcedColors||'none',ignoreHTTPSErrors:true,serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const r=route.request(),url=new URL(r.url());
      return url.origin===origin.origin&&['GET','HEAD'].includes(r.method())?route.continue():route.abort();
    });
    await context.addInitScript(()=>{
      window.__approvedEyebrowStarts=[];
      document.addEventListener('animationstart',e=>{
        if(e.target instanceof Element&&e.target.closest('.rh-eyebrow'))
          window.__approvedEyebrowStarts.push({name:e.animationName,target:e.target.matches('.brand-badge > .brand-mark')?'mark':e.pseudoElement==='::before'&&e.target.matches('.brand-badge-maker')?'maker':'other',duration:getComputedStyle(e.target,e.pseudoElement||null).animationDuration});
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
            const skipMotion=device.motion==='reduce'||device.forcedColors==='active';
            const badge=brow.locator('.brand-badge');
            const mark=badge.locator('.brand-mark');
            assert.equal(await mark.count(),1,path+' one existing brand mark');
            if(!skipMotion) await page.waitForFunction(()=>window.__approvedEyebrowStarts.length>=1);
            const markMotion=await mark.evaluate(async el=>{
              const css=getComputedStyle(el);
              const result={name:css.animationName,duration:css.animationDuration,delay:css.animationDelay,iterations:css.animationIterationCount};
              await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));
              const settled=getComputedStyle(el);
              return {...result,opacity:settled.opacity,transform:settled.transform};
            });
            assert.equal(markMotion.opacity,'1');assert.equal(markMotion.transform,'none');
            if(skipMotion) assert.equal(markMotion.name,'none');
            else {assert.match(markMotion.name,/brand-mark-reveal/);assert.equal(markMotion.duration,'0.48s');assert.equal(markMotion.delay,'0s');assert.equal(markMotion.iterations,'1');}
            const style=await brow.evaluate(el=>{
              const s=getComputedStyle(el),badge=el.querySelector('.brand-badge'),b=badge.getBoundingClientRect(),bs=getComputedStyle(badge);
              const label=badge.querySelector('.brand-badge-label'),ls=getComputedStyle(label);
              return {animation:s.animationName,opacity:s.opacity,transform:s.transform,badgeAnimation:bs.animationName,badgeTransform:bs.transform,badgeOpacity:bs.opacity,labelAnimation:ls.animationName,labelOpacity:ls.opacity,labelTransform:ls.transform,background:bs.backgroundColor,color:bs.color,mark:!!badge.querySelector('svg'),fits:b.left>=-1&&b.right<=document.documentElement.clientWidth+1&&b.width<=el.clientWidth+1,label:label.textContent.trim(),starts:window.__approvedEyebrowStarts.slice()};
            });
            assert.ok(style.fits&&style.mark&&style.label,path+' unchanged badge fits');
            if(device.forcedColors!=='active'){
              assert.equal(style.background,'rgb(209, 244, 112)');
              assert.equal(style.color,'rgb(26, 58, 42)');
            }
            assert.deepEqual([style.animation,style.badgeAnimation,style.labelAnimation],['none','none','none'],'Wrapper, pill and text remain stationary');
            assert.deepEqual([style.opacity,style.badgeOpacity,style.labelOpacity],['1','1','1'],'Pill and label always visible');
            assert.deepEqual([style.transform,style.badgeTransform,style.labelTransform],['none','none','none'],'Stationary eyebrow geometry');
            if(!skipMotion)await page.waitForFunction(()=>window.__approvedEyebrowStarts.length>=2);
            const starts=await page.evaluate(()=>window.__approvedEyebrowStarts.slice());
            assert.equal(starts.length,skipMotion?0:2,path+' one mark and one attribution-fill entrance');
            if(!skipMotion){
              assert.equal(starts[0].target,'mark');assert.equal(starts[0].duration,'0.48s');assert.equal(starts[1].target,'maker');assert.equal(starts[1].duration,'0.42s');
              if(path==='/relay-os/'){
                const active=page.locator('.rh-head .rp-cyc-word.on').first();
                const word=await active.textContent();
                await page.waitForFunction(previous=>document.querySelector('.rh-head .rp-cyc-word.on')?.textContent!==previous,word,{timeout:7000});
                assert.equal(await page.evaluate(()=>window.__approvedEyebrowStarts.length),2,'Headline rotation cannot replay eyebrow');
                assert.equal(await badge.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(209, 244, 112)','Headline rotation cannot recolor eyebrow');
              }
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
            if(hasBadge)assert.equal(await page.evaluate(()=>window.__approvedEyebrowStarts.length),device.motion==='reduce'||device.forcedColors==='active'?0:2,'Dropdown cannot replay entrance');
          }
          console.log(JSON.stringify({revision,path,viewport:device.width,motion:device.motion,forcedColors:device.forcedColors||'none',pass:true}));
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
