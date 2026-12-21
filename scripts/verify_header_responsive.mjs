#!/usr/bin/env node
// Read-only cross-engine QA against the immutable public web export or live URL.
import assert from 'node:assert/strict';
import { NAV_ICON_PATHS, ROW_CHEVRON_PATH, ROW_CHEVRON_VIEW_BOX } from '../src/lib/publicNavigationIcons.ts';
const origin=new URL(process.env.PUBLIC_QA_BASE||'https://wecare.digital/');
const engine=process.env.PUBLIC_QA_ENGINE||'chromium';
const pw=await import('playwright');
const browser=await pw[engine].launch();
const views=[
 ['zoom-narrow',160,653,true,1],['fold-cover',280,653,true,1],['fold-cover-wide',344,882,true,1],
 ['small-phone',320,640,true,1],['phone',390,844,true,1],['large-phone',430,932,true,1],
 ['phone-landscape',844,390,true,3],['fold-unfolded',768,882,true,3],['fold-unfolded-wide',900,900,true,3],
 ['tablet-landscape',1024,768,true,3],['desktop',1440,900,false,3]
];
try{
 for(const [name,width,height,touch,count] of views){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:touch,reducedMotion:'no-preference',ignoreHTTPSErrors:process.env.PUBLIC_QA_SNAPSHOT==='1',serviceWorkers:'block'});
  await ctx.route('**/*',r=>{const req=r.request();return ['GET','HEAD'].includes(req.method())&&new URL(req.url()).origin===origin.origin?r.continue():r.abort();});
  try{
   const p=await ctx.newPage();
   await p.goto(new URL('/',origin).href,{waitUntil:'domcontentloaded'});
   const trigger=p.locator('.nav-trigger'),nav=p.locator('#public-navigation-menu'),search=nav.getByRole('searchbox',{name:'Search navigation'});
   await trigger.click();
   await nav.waitFor({state:'visible'});
   await p.waitForFunction(()=>document.querySelector('.nav-menu.open')&&getComputedStyle(document.querySelector('.nav-menu.open')).opacity==='1');
   const geometry=await nav.evaluate(n=>{
    const b=n.getBoundingClientRect(),cols=n.querySelector('.nav-cols'),boxes=[...cols.children].map(el=>el.getBoundingClientRect().toJSON());
    return {columns:getComputedStyle(cols).gridTemplateColumns.split(' ').length,boxes,inside:b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=innerHeight+1,bodyFits:cols.scrollWidth<=cols.clientWidth+2,animation:getComputedStyle(n).animationName,docFits:document.documentElement.scrollWidth<=innerWidth+2};
   });
   assert.equal(geometry.columns,count,JSON.stringify({name,geometry}));
   assert.ok(geometry.inside&&geometry.bodyFits&&geometry.docFits,JSON.stringify({name,geometry}));
   if(count===3)assert.ok(geometry.boxes.every(b=>Math.abs(b.top-geometry.boxes[0].top)<2),'All three columns aligned; no wrap');
   assert.match(geometry.animation,/nav-panel-enter/);
   const shop=nav.locator('a[href="/shop/"] .nav-row-icon path');
   assert.equal(await shop.getAttribute('d'),NAV_ICON_PATHS.Shop,'Exact shared artwork');
   const head=nav.locator('.nav-category-disclosure');
   assert.equal(await head.count(),count===1?4:0);
   if(count===1){
    const request=head.filter({hasText:'Request'});
    const products=head.filter({hasText:'Products'});
    assert.equal(await products.getAttribute('aria-expanded'),'true');
    assert.equal(await request.getAttribute('aria-expanded'),'false');
    assert.equal(await request.locator('.nav-row-chevron path').getAttribute('d'),ROW_CHEVRON_PATH);
    assert.equal(await request.locator('.nav-row-chevron').getAttribute('viewBox'),ROW_CHEVRON_VIEW_BOX);
    const target=nav.locator('#'+await request.getAttribute('aria-controls'));
    assert.equal(await target.getAttribute('inert'),'');
    await products.click();
    await request.click();
    await p.waitForFunction(el=>el.getAttribute('data-expanded')==='true'&&!el.inert,await target.elementHandle());
    await target.getByRole('link',{name:'Orders',exact:true}).waitFor({state:'visible'});
    await request.click();
    assert.equal(await target.getAttribute('inert'),'');
    await products.click();
   }
   const family=nav.getByRole('button',{name:'Atmos',exact:true});
   await family.click();
   const child=nav.locator('#'+await family.getAttribute('aria-controls'));
   await child.getByRole('link',{name:'Nano Climate',exact:true}).waitFor({state:'visible'});
   assert.equal(await family.getAttribute('aria-expanded'),'true');
   await family.click();
   assert.equal(await child.getAttribute('inert'),'');
   await search.fill('review');
   const best=nav.locator('.nav-results a[href="/orders/#service=leave-review"]');
   await best.waitFor({state:'visible'});
   await search.press('ArrowDown');
   assert.equal(await p.evaluate(()=>document.activeElement?.textContent?.includes('Leave Review')),true);
   await p.keyboard.press('ArrowUp');
   assert.equal(await search.evaluate(el=>document.activeElement===el),true);
   await search.press('Escape');assert.equal(await search.inputValue(),'');
   await search.press('Escape');
   await p.waitForFunction(()=>!document.querySelector('.nav-menu').classList.contains('closing')&&!document.querySelector('.nav-menu').classList.contains('open'));
   assert.equal(await trigger.getAttribute('aria-expanded'),'false');
   assert.equal(await trigger.evaluate(el=>document.activeElement===el),true);
   await p.emulateMedia({reducedMotion:'reduce'});
   await trigger.click();await nav.waitFor({state:'visible'});
   assert.equal(await nav.evaluate(n=>getComputedStyle(n).animationName),'none');
   await trigger.click();
   assert.equal(await nav.evaluate(n=>n.classList.contains('closing')),false);
   console.log('HEADER_RESPONSIVE_PASS '+JSON.stringify({engine,name,width,height,columns:count,touch}));
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
