#!/usr/bin/env node
// QA-only: production static UI, isolated browser contexts, synthetic API replies.
// Never send a live OTP, customer request, payment, invoice or analytics call.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { allowedCheckoutStatic, isPublicStyleAsset } from './checkout_fixture_static.mjs';
const {chromium, firefox, webkit, devices}=createRequire(import.meta.url)(process.env.QA_PLAYWRIGHT);
const engine=process.env.QA_ENGINE || 'chromium';
assert.ok(['chromium','firefox','webkit'].includes(engine),'Unsupported QA engine');
const origin=new URL('https://wecare.digital/');
const out=process.env.QA_OUTPUT || '/tmp/direct-signin-qa';
await mkdir(out,{recursive:true});
// Manual QA only: require an explicitly reviewed full deployed revision, not branch HEAD.
const expectedRevision=process.env.PUBLIC_QA_REVISION;
assert.match(expectedRevision||'',/^[a-f0-9]{40}$/,'Set PUBLIC_QA_REVISION to the independently verified deployed commit');
async function fingerprint(){
  const r=await fetch(new URL('/revision.txt',origin),{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200,'Live revision endpoint');
  const revision=(await r.text()).trim();
  assert.equal(revision,expectedRevision,'Unreviewed live revision: '+revision);
  const h=await fetch(origin,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
  assert.equal(h.status,200);
  const html=await h.text(), match=html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  assert.ok(match,'Live Next build identity');
  const assets=[...new Set([...html.matchAll(/(?:src|href)="([^"]*\/_next\/static\/[^"]+)"/g)].map(x=>x[1]))].sort();
  assert.ok(assets.length);
  return {revision,buildId:JSON.parse(match[1]).buildId,assetsHash:createHash('sha256').update(JSON.stringify(assets)).digest('hex')};
}
const start=await fingerprint();
console.log('QA_START '+JSON.stringify(start));
const profile={status:'PROFILE_READY',contactId:'qa-contact',name:'Synthetic Customer',firstName:'Synthetic',lastName:'Customer',profileComplete:true,companyName:'Synthetic organisation',designation:'Tester',addressComplete:true,address:{addressLine1:'Synthetic street',addressLine2:'Synthetic unit',locality:'Synthetic area',city:'Kolkata',state:'West Bengal',postalCode:'700001',country:'India',countryCode:'IN',fullAddress:'Synthetic street, Synthetic unit, Synthetic area, Kolkata'},phone:'',email:''};
const cartId='24fa0f39-330b-5365-b7eb-9caf27ad37f1', variant='CNT5Q2M8';
const quote={status:'QUOTE_READY',quote:{currency:'INR',items:[{name:'Contribution',quantity:1,unitPricePaise:20645,totalPaise:20645}],charges:{merchandisePaise:20645,supplyGstPaise:3716,discountPaise:121,deliveryPaise:4900,convenienceFeePaise:729,convenienceGstPaise:131,totalPaise:30000}}};
const seed={productId:cartId,variantId:variant,ref:cartId+':'+variant,slug:'contribute',name:'Contribute',formattedPrice:'₹300.00',quantity:1};
const cors={'access-control-allow-origin':origin.origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type, x-customer-csrf','cache-control':'no-store'};
const json=(route,data,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
const price=(sku,base)=>{const gst=Math.floor((base*1800+5000)/10000),delight=Math.max(1,Math.floor((base+gst)*50/10000)),express=4900,collection=base+gst-delight+express,fee=Math.floor((collection*250+5000)/10000),feeGst=Math.floor((fee*1800+5000)/10000);return{available:true,sku,paise:base,breakdown:{itemSubtotalPaise:base,supplyGstPaise:gst,supplyGstBps:1800,delightPaise:delight,expressPaise:express,collectionBeforeConveniencePaise:collection,convenienceFeePaise:fee,convenienceGstPaise:feeGst,convenienceGstBps:1800,totalPayablePaise:collection+fee+feeGst}}};
const extraPages=new Set(['/vault/','/get/','/shop/merchandise/']);
const browser=await {chromium,firefox,webkit}[engine].launch({headless:true,...(engine==='chromium'&&process.env.QA_CHROME?{executablePath:process.env.QA_CHROME}:{})});
const rows=[];
const authPath=u=>u.origin===origin.origin&&u.pathname.replace(/\/$/,'')==='/auth';
const url=(path)=>new URL(path,origin).href;
const hash=u=>new URLSearchParams(u.hash.slice(1));
async function run(device,name,fn,settings={}){
  const row={device:device.name,scenario:name,status:'FAIL'};
  const context=await browser.newContext({...device.options,serviceWorkers:'block',reducedMotion:'reduce'});
  let signedIn=!!settings.signedIn, events=[], forbidden=[], authReturn='/';
  try {
    if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',ws=>ws.close());
    await context.addInitScript(({seedCart,seedHint,blockedPopup,cart})=>{
      if(!sessionStorage.getItem('qa-init')){
        sessionStorage.setItem('qa-init','1');
        if(seedCart)localStorage.setItem('wecare.cart.v1',JSON.stringify([cart]));
        if(seedHint)localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-only',expiresAt:Date.now()+3600000,persistent:false}));
      }
      if(blockedPopup)window.open=()=>null;
    },{seedCart:!!settings.seedCart,seedHint:!!(settings.signedIn||settings.expired),blockedPopup:!!settings.blockedPopup,cart:seed});
    await context.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url()),method=req.method(),path=u.pathname;
      if(u.origin!==origin.origin)return route.abort();
      if(method==='OPTIONS'&&path.startsWith('/api/'))return route.fulfill({status:204,headers:cors});
      if(path==='/auth/state'&&method==='GET'){
        authReturn=u.searchParams.get('return')||'/';events.push('auth-state');
        return json(route,{phase:settings.expired?'code':'phone',csrf:'qa-only',message:'',website:true,returnPath:authReturn,clientName:'WECARE.DIGITAL',destination:'synthetic fixture'});
      }
      if(path==='/auth/step'&&method==='POST'){
        events.push('auth-step');signedIn=true;return json(route,{redirect:authReturn});
      }
      if(path==='/api/ecommerce/customer-session'&&method==='POST'){
        events.push('session:'+req.postDataJSON()?.action);
        return signedIn?json(route,{accessToken:'qa-only-not-a-real-token',expiresAt:Date.now()+3600000}):json(route,{error:'UNAUTHORIZED'},401);
      }
      if(path==='/api/customer/profile'&&method==='POST'){
        events.push('profile-save');return signedIn?json(route,profile):json(route,{error:'UNAUTHORIZED'},401);
      }
      if(path==='/api/ecommerce/service-prices'&&method==='GET'){
        events.push('catalogue');
        return json(route,{currency:'INR',prices:{},shopPrices:{'elsewhere-trip':price('ETR6M3K8',12300),merchandise:price('PMD9Q3P6',199900)}});
      }
      if(path==='/api/ecommerce/prepare-checkout'&&method==='POST'){
        const action=req.postDataJSON()?.action;events.push(String(action));
        if(action==='profile')return signedIn?json(route,profile):json(route,{error:'UNAUTHORIZED'},401);
        if(action==='quote')return signedIn?json(route,quote):json(route,{error:'UNAUTHORIZED'},401);
        forbidden.push(String(action));return json(route,{error:'QA_BLOCKED'},400);
      }
      if(path==='/api/ecommerce/checkout/status'&&method==='POST'){
        const action=req.postDataJSON()?.action;events.push('status:'+action);
        if(action==='active-checkout'||action==='status')return json(route,{state:'idle'});
        forbidden.push(String(action));return json(route,{error:'QA_BLOCKED'},400);
      }
      if(method!=='GET'&&method!=='HEAD'){
        // Do not forward even an unrecognized same-origin mutation.
        if(path.startsWith('/api/')&&!/analytics|telemetry|events|metrics|pixel|beacon/i.test(path))forbidden.push(path);
        return route.abort();
      }
      if(path.startsWith('/api/')||path.startsWith('/auth/step'))return route.abort();
      const staticType=['document','script','stylesheet','image','font','manifest'].includes(req.resourceType());
      if((allowedCheckoutStatic(u,origin)||extraPages.has(path)||isPublicStyleAsset(path)||/^\/_next\/data\/[^/]+\/vault\.json$/.test(path))&&(staticType||path.startsWith('/_next/data/')))return route.continue();
      return route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(18000);
    const auth=async(p=page,returnPath='/checkout/',phase='phone')=>{
      await p.waitForURL(u=>authPath(u)&&u.searchParams.get('return')===returnPath,{timeout:20000});
      await p.locator(phase==='code'?'#auth-code':'#auth-phone').waitFor({state:'visible'});
      await p.waitForFunction(()=>document.querySelector('.auth-card form')?.getAttribute('aria-busy')==='false');
      assert.equal(await p.locator('.cart-signin,.cart-review-grid,.cart-pay-website').count(),0,'No intermediate checkout/sign-in action');
      assert.equal(await p.getByRole('link',{name:'Sign in to continue',exact:true}).count(),0);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+2),'Auth fits viewport');
    };
    const go=path=>page.goto(url(path),{waitUntil:'domcontentloaded'});
    const basket=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1')||'[]'));
    const setHint=()=>page.evaluate(()=>localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-only',expiresAt:Date.now()+3600000,persistent:false})));
    await fn({page,context,auth,go,basket,events,setHint});
    assert.equal(forbidden.length,0,'Unexpected private/transactional API call: '+forbidden.join(', '));
    row.status='PASS';row.events=events;
    await page.screenshot({path:join(out,device.name+'-'+name+'.png'),animations:'disabled',timeout:5000}).catch(()=>{});
  }catch(e){row.error=String(e.message||e).slice(0,1000);row.events=events;row.forbidden=forbidden;}
  finally{rows.push(row);console.log('QA_CASE '+JSON.stringify(row));await context.close();}
}
const profiles=[
{name:engine+'-desktop',options:{viewport:{width:1440,height:900}}},
...(engine==='firefox'?[{name:'firefox-narrow-touch',options:{viewport:{width:390,height:844},hasTouch:true}}]:
engine==='webkit'?[{name:'webkit-iphone-emulation',options:{...devices['iPhone 13']}}]:
[{name:'chromium-mobile',options:{...devices['Pixel 7']}},{name:'chromium-whatsapp-ua-emulation',options:{...devices['Pixel 7'],userAgent:devices['Pixel 7'].userAgent+' WhatsApp/2.26.1'}}])
];
try{
await Promise.all(profiles.map(async device=>{
  await run(device,'header-cart',async({page,go,auth,basket,events})=>{
    await go('/');await page.locator('.hdr-cart').click();await auth();
    assert.equal((await basket())[0]?.variantId,variant);assert.ok(!events.includes('quote')&&!events.includes('profile'));
  },{seedCart:true});
  await run(device,'contribute',async({go,auth,basket,events})=>{
    await go('/checkout/?contribute=1');await auth();
    assert.deepEqual((await basket()).map(x=>[x.productId,x.variantId,x.quantity]),[[cartId,variant,1]]);
    assert.ok(!events.includes('quote')&&!events.includes('profile'));
  });
  await run(device,'product-checkout',async({page,go,auth,basket})=>{
    await go('/elsewhere/trip/');
    const button=page.getByRole('button',{name:'Checkout',exact:true});
    await page.waitForFunction(()=>document.querySelector('.pbb-price')?.textContent==='₹123.00');
    await button.click();await auth();
    assert.equal((await basket())[0]?.variantId,'ETR6M3K8');
  });
  await run(device,'payment-recovery',async({page,go,auth})=>{
    await go('/checkout/?active=1');await auth();assert.equal(hash(new URL(page.url())).get('active'),'1');
  });
  await run(device,'payment-status',async({page,go,auth})=>{
    await go('/checkout/?a=qa-attempt');await auth();
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('wecare.checkout.statusReturn')),'qa-attempt');
  });
  await run(device,'due-invoice',async({page,go,auth})=>{
    await go('/checkout/#due=qa-invoice');await auth(page,'/orders/');
    assert.equal(hash(new URL(page.url())).get('action'),'review-pay');assert.equal(hash(new URL(page.url())).get('invoice'),'qa-invoice');
  });
  await run(device,'orders',async({page,go,auth})=>{await go('/orders/');await auth(page,'/orders/');});
  await run(device,'request',async({page,go,auth})=>{
    await go('/orders/request/#action=submit-request&order=WD-ORD-QA0001');await auth(page,'/orders/');
    assert.equal(hash(new URL(page.url())).get('action'),'submit-request');assert.equal(hash(new URL(page.url())).get('order'),'WD-ORD-QA0001');
  });
  await run(device,'vault',async({page,go,auth})=>{
    await go('/vault/?file=qa-phase7-synthetic-file');await auth(page,'/vault/');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('wecare.vault.authReturnFile')),'qa-phase7-synthetic-file');
  });
  await run(device,'appointment',async({page,context,go,auth})=>{
    await go('/elsewhere/arogya-yatra/');
    await page.locator('input[name="city"]').fill('Pune');
    await page.locator('input[name="preferredDate"]').fill(new Date(Date.now()+7*864e5).toISOString().slice(0,10));
    await page.locator('input[name="patientName"]').fill('QA Synthetic');
    await page.locator('input[name="mobile"]').fill('919999999999');
    await page.locator('#ay-consent').check();
    const opened=context.waitForEvent('page',{timeout:20000});
    await page.getByRole('button',{name:'Submit request',exact:true}).click();
    const popup=await opened;await auth(popup,'/elsewhere/arogya-yatra/');
    assert.equal(await popup.evaluate(()=>window.opener===null),true);
    assert.equal(await page.locator('input[name="patientName"]').inputValue(),'QA Synthetic');
    assert.equal(await page.getByRole('heading',{name:'Sign in to submit your request',exact:true}).count(),0);
    await popup.close();
  });
  await run(device,'appointment-popup-blocked',async({page,go})=>{
    await go('/elsewhere/arogya-yatra/');
    await page.getByRole('button',{name:'View my submitted requests',exact:true}).click();
    const link=page.getByRole('link',{name:'Sign in with WhatsApp (new tab)',exact:true});
    await link.waitFor();assert.equal(await link.getAttribute('target'),'_blank');
  },{blockedPopup:true});
  await run(device,'expired-session-return',async({page,go,auth,setHint,basket,events})=>{
    await go('/checkout/?contribute=1');await auth(page,'/checkout/','code');assert.ok(events.includes('session:refresh'));
    const before=await basket();await setHint();await page.locator('#auth-code').fill('000000');
    await page.getByRole('button',{name:'Verify',exact:true}).click();
    const save=page.getByRole('button',{name:'Save & continue',exact:true});await save.click();
    await page.waitForURL(u=>u.pathname==='/checkout/'&&!u.search);
    await page.locator('.cart-review-grid').waitFor();assert.deepEqual(await basket(),before);
    assert.ok(!events.includes('prepare'));
  },{expired:true});
  await run(device,'signed-in-bypass',async({page,go,basket,events})=>{
    await go('/checkout/?contribute=1');await page.locator('.cart-review-grid').waitFor();
    assert.equal(new URL(page.url()).pathname,'/checkout/');assert.equal((await basket())[0]?.variantId,variant);
    assert.ok(!events.includes('auth-state')&&!events.includes('auth-step')&&!events.includes('prepare'));
  },{signedIn:true});
}));
}finally{await browser.close();}
let end=null,revisionError=null;
try{end=await fingerprint();assert.deepEqual(end,start,'Production deployment changed during QA; discard mixed-revision evidence');}catch(e){revisionError=String(e.message||e);}
const report={start,end,revisionError,syntheticOnly:true,actualWhatsAppApp:false,rows,passed:rows.filter(r=>r.status==='PASS').length,failed:rows.filter(r=>r.status==='FAIL').length};
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
console.log('QA_SUMMARY '+JSON.stringify(report));
assert.equal(revisionError,null);
assert.equal(report.failed,0,'One or more functional assertions failed');
