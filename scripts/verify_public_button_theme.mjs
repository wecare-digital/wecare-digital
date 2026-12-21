#!/usr/bin/env node
// Read-only computed-style regression against approved preview or exact export.
// All requests that could write, send messages, translate or pay are blocked.
import assert from 'node:assert/strict';
import { verifyQaRevision, snapshotOrigin } from './public_qa_origin.mjs';
import { readFile } from 'node:fs/promises';
assert.ok(process.env.PUBLIC_QA_BASE,'Set PUBLIC_QA_BASE to the approved preview or export');
const origin=new URL(process.env.PUBLIC_QA_BASE);
const snapshot=process.env.PUBLIC_QA_SNAPSHOT==='1';
if(snapshot)assert.equal(origin.href,snapshotOrigin.href,'Snapshot QA must use the fixed TLS loopback export');
const startRevision=await verifyQaRevision(origin);
assert.ok(['http:','https:'].includes(origin.protocol));
const {chromium}=await import('playwright');
const browser=await chromium.launch({ ...(process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE } : {}) });
const waitForBackground=(page,selector,color)=>page.waitForFunction(({selector,color})=>{
  const element=document.querySelector(selector);
  return element && getComputedStyle(element).backgroundColor===color;
},{selector,color},{timeout:3000});
const anewRow=JSON.parse(await readFile(new URL('../src/content/cataloguePricing20261207.json',import.meta.url),'utf8')).find(row=>row.slug==='anew');
assert.ok(anewRow?.sku&&anewRow.basePaise>0,'Synthetic Anew catalogue row');
const anewPrices={currency:'INR',prices:{},shopPrices:{anew:{available:true,sku:anewRow.sku,paise:anewRow.basePaise,breakdown:{itemSubtotalPaise:anewRow.basePaise,supplyGstPaise:anewRow.supplyGstPaise,supplyGstBps:1800,delightPaise:anewRow.delightPaise,expressPaise:anewRow.expressPaise,collectionBeforeConveniencePaise:anewRow.basePaise+anewRow.supplyGstPaise-anewRow.delightPaise+anewRow.expressPaise,convenienceFeePaise:anewRow.convenienceFeePaise,convenienceGstPaise:anewRow.convenienceGstPaise,convenienceGstBps:1800,totalPayablePaise:anewRow.totalPayablePaise}}}};
const marker='[data-public-auth-button-theme="active"]';
const readStyle=(page,selector)=>page.locator(selector).first().evaluate(el=>{
  const s=getComputedStyle(el),r=el.getBoundingClientRect();
  const token=name=>{
    const p=document.createElement('span');
    p.style.color='var('+name+')';
    el.append(p);const value=getComputedStyle(p).color;p.remove();return value;
  };
  return {background:s.backgroundColor,color:s.color,radius:s.borderTopLeftRadius,border:s.borderTopWidth,
    decoration:s.textDecorationLine,height:r.height,width:r.width,tint:token('--public-lime-tint'),green:token('--public-brand-green'),lime:token('--public-brand-lime')};
});
const componentSelectors=['.hdr-cart','.nav-trigger','.wc-wa','.wc-chip','.ps-contribute','.ps-subscribe','.ps-review','.ps-share-trigger'];
const preserved=({background,color,radius,border,decoration})=>({background,color,radius,border,decoration});
try {
  for(const width of [1440,768,390,280,160]){
    const page=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce',ignoreHTTPSErrors:snapshot,serviceWorkers:'block'});
    try{
      await page.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url());
        if(!['GET','HEAD'].includes(req.method()))return route.abort();
        if(url.pathname.endsWith('/site-language/languages'))return route.fulfill({json:{languages:[{code:'en',name:'English'},{code:'hi',name:'Hindi'}]},headers:{'access-control-allow-origin':'*'}});
        // Since #2999 (b09abcc3d) product Checkout stays disabled until a live catalogue row matches;
        // answer the read-only price GET with the checked-in synthetic Anew row so the enabled action is themed.
        if(url.pathname.endsWith('/ecommerce/service-prices'))return route.fulfill({json:anewPrices,headers:{'access-control-allow-origin':origin.origin,'cache-control':'no-store'}});
        if(url.origin!==origin.origin)return route.abort();
        if(url.pathname==='/auth/state')return route.fulfill({json:{phase:'phone',csrf:'qa-theme-only',message:'',website:true,returnPath:'/',clientName:'WECARE.DIGITAL'}});
        return route.continue();
      });
      const go=async route=>{
        await page.goto(new URL(route,origin).href,{waitUntil:'domcontentloaded'});
        await page.locator('.wc-chip').waitFor({state:'visible',timeout:15000});
        await page.mouse.move(0,0);
      };
      await go('/');
      assert.equal(await page.locator(marker).count(),0);
      const home=await readStyle(page,'.home-close-cta');
      assert.equal(home.background,'rgb(209, 244, 112)');
      assert.equal(home.color,'rgb(26, 58, 42)');
      assert.equal(await page.locator('h1.home-head').evaluate(el=>getComputedStyle(el).color),'rgb(26, 58, 42)');
      assert.equal(home.decoration,'none');
      assert.equal(home.radius,'13px');
      const original={};
      for(const selector of componentSelectors) original[selector]=await readStyle(page,selector);
      assert.equal(original['.hdr-cart'].background,'rgba(0, 0, 0, 0)');
      assert.equal(original['.wc-chip'].background,'rgba(0, 0, 0, 0)');
      assert.equal(original['.wc-wa'].radius,'50%');
      assert.equal(original['.ps-contribute'].radius,'50%');
      // Dock rest paint is the shared form rest surface since #3068 (8b46e3e6a).
      assert.equal(original['.ps-share-trigger'].background,'rgb(243, 249, 224)');
      assert.deepEqual(preserved(original['.ps-review']),preserved(original['.ps-share-trigger']));
      for(const [route,selector] of [['/auth/','.auth-action'],['/shop/','.shop-card-action'],['/anew/','.checkout-action'],['/contact/','.cl-cta'],['/blog/',null],['/hilos/',null],['/atmos/nano-climate/',null]]){
        await go(route);
        assert.equal(await page.locator(marker).count(),1,route);
        for(const control of componentSelectors){
          const current=await readStyle(page,control);
          assert.deepEqual(preserved(current),preserved(original[control]),route+' '+control+' resting appearance');
          if(control==='.wc-chip'||control==='.wc-wa'){
            assert.ok(Math.abs(current.width-original[control].width)<=1,route+' '+control+' width');
            assert.ok(Math.abs(current.height-original[control].height)<=1,route+' '+control+' height');
          }
        }
        if(selector){
          await page.locator(selector).first().waitFor({state:'visible',timeout:15000});
          if(route==='/anew/')await page.waitForFunction(sel=>document.querySelector(sel)?.disabled===false,selector,{timeout:15000});
          const s=await readStyle(page,selector);
          // Shop alone uses the matching first (amber) card accent; ordinary actions stay lime.
          assert.equal(s.background,route==='/shop/'?'rgb(248, 212, 119)':'rgb(209, 244, 112)',route+' action surface');
          assert.equal(s.color,'rgb(26, 58, 42)',route+' forest action ink');
          assert.equal(s.color,s.green,route+' action ink');
          assert.equal(s.radius,'13px',route+' action radius');
          assert.equal(s.decoration,'none',route+' action label');
          assert.ok(s.height>=(route==='/shop/'?53:51),route+' action height');
        }
        const searches=page.locator('[data-public-search-field] input[type="search"]:visible,[data-public-picker-search] input:visible');
        for(const search of await searches.all()){
          const radii=await search.evaluate(el=>[el.parentElement,el,...el.parentElement.querySelectorAll('button.public-search-clear,button.voice-search-mic')].map(node=>({actual:getComputedStyle(node).borderRadius,expected:node===el.parentElement?'13px':node===el?'10px':'50%'})));
          assert.ok(radii.every(({actual,expected})=>actual===expected),route+' shared search shell/input/accessories: '+JSON.stringify(radii));
        }
        const pager=page.locator('.pager:visible').first();
        if(await pager.count()){
          assert.equal(await pager.locator('.pager-arrow').count(),0,route+' arrow-free pagination');
          assert.equal(await pager.locator('.public-progress-indicator').evaluate(el=>getComputedStyle(el).height),'8px',route+' shared indicator height');
          await pager.locator('summary').click();
          assert.ok(await pager.locator('.pager-option:visible').count()>1,route+' crawlable page selection');
          await pager.locator('summary').click();
        }
        if(width===1440){
          await page.locator('.hdr-cart').hover();
          const {lime}=await readStyle(page,'.hdr-cart');
          await waitForBackground(page,'.hdr-cart',lime);
          const hover=await readStyle(page,'.hdr-cart');
          assert.equal(hover.background,hover.lime,route+' cart strong brand lime hover');
          assert.equal(hover.radius,'13px',route+' cart hover radius');
          await page.locator('.nav-trigger').hover();
          await waitForBackground(page,'.nav-trigger',hover.background);
          const menuHover=await readStyle(page,'.nav-trigger');
          assert.equal(menuHover.background,hover.background,route+' matching header hover surface');
          assert.equal(menuHover.radius,hover.radius,route+' matching header hover radius');
          await page.mouse.move(0,0);
          await waitForBackground(page,'.hdr-cart','rgba(0, 0, 0, 0)');
          assert.equal((await readStyle(page,'.hdr-cart')).background,'rgba(0, 0, 0, 0)',route+' cart returns to neutral');
        }
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),route+' horizontal overflow');
      }
      await go('/');
      assert.equal(await page.locator(marker).count(),0);
      assert.deepEqual(await readStyle(page,'.home-close-cta'),home,'Home CTA after navigation');
      for(const selector of componentSelectors)assert.deepEqual(preserved(await readStyle(page,selector)),preserved(original[selector]),'Home '+selector);
      console.log('Component style PASS',width);
    }finally{await page.close();}
  }
}finally{await browser.close();}
assert.equal(await verifyQaRevision(origin),startRevision,'Deployment changed during button QA');
