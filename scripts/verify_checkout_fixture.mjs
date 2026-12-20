#!/usr/bin/env node
/**
 * Browser checkout acceptance with synthetic responses only. Never forward a
 * non-static request, even on error. No production session, OTP, charge or invoice.
 * Run against the approved production HTML; all transactional endpoints are
 * intercepted before navigation and every other non-static request is aborted.
 */
import { launchQaBrowser } from './launch_qa_browser.mjs';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { get as httpsGet } from 'node:https';
import * as playwright from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { readFile } from 'node:fs/promises';
import { canonicalOrigin, snapshotOrigin, qaOrigin, verifyQaRevision } from './public_qa_origin.mjs';
import { allowedCheckoutStatic } from './checkout_fixture_static.mjs';
import { sdk } from './checkout_fixture_payment_sdk.mjs';
import { NAV_ICON_PATHS, FILLED_NAV_ICON_LABELS, navIconViewBox } from '../src/lib/publicNavigationIcons.ts';

const {origin, snapshot} = qaOrigin();
const expectedRevision = await verifyQaRevision(origin);
const engine = process.env.PUBLIC_QA_ENGINE || 'chromium';
assert.ok(['chromium','firefox','webkit'].includes(engine));
const out = process.env.PUBLIC_QA_OUTPUT || '/tmp/wecare-checkout-fixture';
await mkdir(out,{recursive:true});
// Refuse mixed deployment evidence, just as the public-page audit does.
// The fingerprint is an observed asset identity, not proof of a Git SHA.
async function deploymentFingerprint() {
  const html = snapshot ? await new Promise((resolve,reject) => {
    const request = httpsGet(origin, {rejectUnauthorized:new URL(origin).hostname!=='127.0.0.1', timeout:15000,headers:{'Cache-Control':'no-cache'}}, res => {
      if(res.statusCode!==200){res.resume();reject(new Error('Home fingerprint HTTP '+res.statusCode));return;}
      let body='';res.setEncoding('utf8');res.on('data',chunk=>{body+=chunk;if(body.length>8000000){reject(new Error('Unexpected Home response size'));res.destroy();}});res.on('end',()=>resolve(body));res.on('error',reject);
    });request.on('timeout',()=>request.destroy(new Error('Home fingerprint timeout')));request.on('error',reject);
  }) : await (async()=>{const res=await fetch(origin,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});if(!res.ok)throw new Error('Home fingerprint HTTP '+res.status);return res.text();})();
  const data = html.match(/<script[^>]*id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const buildId = data ? JSON.parse(data[1]).buildId : null;
  const assets = [...new Set([...html.matchAll(/(?:src|href)="([^"\s]*\/_next\/static\/[^"\s]+)"/g)].map(m => m[1]))].sort();
  if (!buildId || !assets.length) throw new Error('No Next build ID/assets in Home');
  return {buildId, hash: createHash('sha256').update(JSON.stringify(assets)).digest('hex')};
}
const startFingerprint = await deploymentFingerprint();
let endFingerprint = null;
// Isolate independent synthetic scenarios in separate browser processes, not
// only separate contexts. Firefox repeatedly crashed after the appointment
// scenario on the shared process. A crash in an isolated scenario still fails
// the run; do not retry assertions, skip scenes, or forward live requests.
async function withIsolatedBrowser(run) {
  const browser = await launchQaBrowser(playwright[engine], {headless:true});
  try { return await run(browser); }
  finally { await browser.close(); }
}
const failures=[], evidence=[];
const profile = {status:'PROFILE_READY', contactId:'qa-contact', name:'Synthetic Customer', firstName:'Synthetic', lastName:'Customer', profileComplete:true, companyName:'Synthetic organisation', designation:'Tester', addressComplete:true, address:{addressLine1:'Synthetic street',addressLine2:'Synthetic unit',locality:'Synthetic area',city:'Kolkata',state:'West Bengal',postalCode:'700001',country:'India',countryCode:'IN',fullAddress:'Synthetic street, Synthetic unit, Synthetic area, Kolkata'}, phone:'', email:''};
const amount=41307, productId='24fa0f39-330b-5365-b7eb-9caf27ad37f1', variantId='CNT5Q2M8';
const quote = delta => ({status:'QUOTE_READY',quote:{currency:'INR',items:[{name:'Contribution',quantity:1,unitPricePaise:30000,totalPaise:30000}],charges:{merchandisePaise:30000,supplyGstPaise:5400,discountPaise:177,deliveryPaise:4900,convenienceFeePaise:1003+delta,convenienceGstPaise:181,totalPaise:amount+delta}}});
const attempt='qa-attempt', order='WD-ORD-QA0001';

const allowedStatic = url => allowedCheckoutStatic(url, origin);
const cors = {'access-control-allow-origin':origin.origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type, x-customer-csrf','cache-control':'no-store'};
const json = (route,data,status=200) => route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(data)});
// WebKit requires a network attachment, even when the live page itself
// uses intercepted APIs. Run serve_public_qa.mjs on the fixed loopback port
// for this mode. Only the synthetic marker is served from that origin.
const localReceipt = !snapshot && engine==='webkit';
const markerPath='/qa-fixture/invoice?X-Amz-Signature=synthetic-only';
const invoiceUrl = new URL(markerPath,origin).href;
const markerUrl = new URL(markerPath,snapshotOrigin).href;
// The isolated WebKit context accepts the loopback certificate. Fetch every
// allowed public asset independently with strict TLS and no browser cookies.
const publicAssets = localReceipt ? await playwright.request.newContext({ignoreHTTPSErrors:false}) : null;
async function loadStatic(route) {
  if (!publicAssets) return route.continue();
  const url=new URL(route.request().url());
  assert.equal(route.request().method(),'GET');
  assert.ok(allowedStatic(url));
  let response=await publicAssets.get(url.href,{maxRedirects:0});
  if (url.pathname==='/auth' && [301,302,307,308].includes(response.status())) {
    const target=new URL(response.headers().location,url);
    assert.equal(target.origin,origin.origin);
    assert.equal(target.pathname,'/auth/');
    assert.equal(target.searchParams.toString(),url.searchParams.toString());
    await response.dispose();
    response=await publicAssets.get(target.href,{maxRedirects:0});
  }
  try {
    assert.ok(response.status()<300 || response.status()>=400,'Unexpected static redirect: '+url.pathname);
    await route.fulfill({response});
  } finally {await response.dispose();}
}
const bookingEndpoint = JSON.parse(await readFile(new URL('../src/content/arogyaBookingConfig.json',import.meta.url),'utf8')).endpoint;
const apiPaths = new Set(['/api/ecommerce/customer-session','/api/ecommerce/prepare-checkout','/api/customer/profile','/api/ecommerce/verify-callback','/api/ecommerce/checkout/status','/api/ecommerce/my-orders','/api/ecommerce/my-invoice','/api/ecommerce/checkout']);
const isFixtureApi = url => (url.origin===origin.origin||url.origin===canonicalOrigin.origin)&&apiPaths.has(url.pathname);
async function scenario(width,mode) {
  return withIsolatedBrowser(browser=>runScenario(browser,width,mode));
}
async function runScenario(browser,width,mode) {
  const context=await browser.newContext({viewport:{width,height:width>=768?900:844},hasTouch:width<768,reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true,ignoreHTTPSErrors:snapshot||localReceipt});
  const events=[];let prepare=0,verify=0,native=0,profileSaved=mode!=='profile',paid=false;
  let statusRejected=false, statusRefreshed=false, resumed=0;
  try {
    if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*',socket=>socket.close());
    await context.addInitScript(() => {
      // Auth fixture's session hint is synthetic; access token exists only
      // in the mock response and is never passed through to a live endpoint.
      if (sessionStorage.getItem('qa-sign-in')==='yes') localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false}));
    });
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if (url.href==='https://checkout.razorpay.com/v1/checkout.js') return route.fulfill({status:200,contentType:'application/javascript',body:sdk});
      if (method==='OPTIONS' && isFixtureApi(url)) return route.fulfill({status:204,headers:cors});
      if (url.origin!==origin.origin && !isFixtureApi(url)) return route.abort();
      if (url.pathname==='/auth/state' && method==='GET') return json(route,{phase:'code',csrf:'qa-csrf',message:'',website:true,returnPath:'/checkout/',clientName:'WECARE.DIGITAL',destination:'synthetic fixture'});
      if (url.pathname==='/auth/step' && method==='POST') {
        events.push('auth:mock-verify');
        return json(route,{redirect:'/checkout/'});
      }
      if (url.pathname==='/api/ecommerce/customer-session' && method==='POST') {
        if(statusRejected) statusRefreshed=true;
        return json(route,{accessToken:statusRefreshed?'qa-refreshed-token':'qa-only-not-a-real-token',expiresAt:Date.now()+3600000});
      }
      if (url.pathname==='/api/ecommerce/prepare-checkout' && method==='POST') {
        const body=req.postDataJSON();events.push(body.action);
        if(body.action==='profile') return json(route,profileSaved?profile:{status:'PROFILE_REQUIRED'});
        const lines=body.lineItems;
        assert.equal(lines.length,1);
        assert.equal(lines[0].catalogReference.catalogItemId,productId);
        assert.equal(lines[0].catalogReference.options.variantId,variantId);
        assert.equal(lines[0].quantity,1);
        if(body.action==='quote') return profileSaved?json(route,quote(mode==='mismatch'?1:0)):json(route,{error:'PROFILE_REQUIRED'},409);
        if(body.action==='prepare'){
          assert.equal(body.expectedTotalPaise,amount,'Prepare must carry reviewed total');
          prepare++;
          if (mode==='prepared-race') {
            // Simulate a different tab clearing the cart while the provider
            // order is reserved, but before the browser receives the options.
            await page.evaluate(()=>localStorage.removeItem('wecare.cart.v1'));
          }
          if (mode==='malformed-options') return json(route,{status:'CHECKOUT_OPTIONS_READY',paymentAttemptId:attempt});
          return json(route,{status:'CHECKOUT_OPTIONS_READY',paymentAttemptId:attempt,options:{keyId:'rzp_test_fixture',orderId:'order_fixtureCheckout',amountPaise:mode==='prepared-amount-change'?amount+1:amount,currency:'INR'}});
        }
        return json(route,{error:'UNEXPECTED_FIXTURE_ACTION'},400);
      }
      if (url.pathname==='/api/customer/profile' && method==='POST'){
        const body=req.postDataJSON()||{};
        if(body.fullName){
          assert.ok(!('username' in body),'Blank optional username is not overwritten');
          assert.equal(body.companyName??(profileSaved?profile.companyName:undefined),profile.companyName);
          assert.equal(body.designation??(profileSaved?profile.designation:undefined),profile.designation);
          for(const key of ['addressLine1','addressLine2','locality','city','state','postalCode','country','countryCode'])assert.equal(body.address[key],profile.address[key],key+' is required');
          assert.deepEqual([body.firstName,body.lastName,body.fullName],['Synthetic','Customer','Synthetic Customer'],'Split fields preserve canonical profile payload');
          profileSaved=true;events.push('profile:saved');
        }
        return json(route,profile);
      }
      if (url.pathname==='/api/ecommerce/verify-callback'&&method==='POST'){
        verify++;paid=true;events.push('verify:mock-paid');
        return json(route,{status:'VERIFIED_PAID',paymentAttemptId:attempt});
      }
      if (url.pathname==='/api/ecommerce/checkout/status'&&method==='POST'){
        const body=req.postDataJSON();
        assert.equal(body.paymentAttemptId,attempt);
        if(body.action==='resume-checkout'){
          assert.equal(prepare,1,'An abandoned browser window must not allocate another order');
          assert.equal(paid,false);resumed++;
          return json(route,{status:'CHECKOUT_OPTIONS_READY',options:{paymentAttemptId:attempt,keyId:'rzp_test_fixture',orderId:'order_fixtureCheckout',amountPaise:amount,currency:'INR'}});
        }
        assert.equal(body.action,'status');
        if(paid&&!statusRejected){
          statusRejected=true;
          return json(route,{error:'UNAUTHORIZED'},401);
        }
        if(paid) assert.equal(req.headers().authorization,'Bearer qa-refreshed-token','Status must retry with a renewed session');
        return json(route,{attempt:{paymentState:paid?'SUCCESS':'RETRY_ALLOWED',status:paid?'PAYMENT_PAID':'PAYMENT_PENDING',orderNumber:paid?order:null,amountPaise:amount,currency:'INR',receipt:quote(0).quote,resumeAvailable:!paid,...(paid?{invoiceIdentity:{referenceId:'qa-order-ref',createdAt:1700000000}}:{})}});
      }
      if(url.pathname==='/api/ecommerce/my-orders'&&method==='POST') return json(route,{orders:paid?[{orderNumber:order,referenceId:'qa-order-ref',createdAt:1700000000,amountPaise:amount,currency:'INR',currencyUnexpected:false,status:'captured'}]:[],cursor:''});
      if(url.pathname==='/api/ecommerce/my-invoice'&&method==='POST'){
        assert.deepEqual(req.postDataJSON(),{referenceId:'qa-order-ref',createdAt:1700000000,format:'png'});
        events.push('invoice:mock');
        return json(route,{available:true,url:invoiceUrl});
      }
      if(url.href===invoiceUrl&&method==='GET') {
        // Use real HTTPS response headers in the immutable snapshot. WebKit's
        // intercepted attachment behavior is not evidence of a real download.
        if(snapshot||localReceipt)return route.continue({url:markerUrl});
        return route.fulfill({status:200,headers:{'content-type':'text/plain','content-disposition':'attachment; filename="synthetic-checkout-fixture.txt"'},body:'SYNTHETIC CHECKOUT QA ONLY - NOT AN INVOICE'});
      }
      if(url.pathname==='/api/ecommerce/checkout'&&method==='POST'){
        if(req.postDataJSON()?.action==='customer-dues-list'){
          assert.deepEqual(req.postDataJSON(),{action:'customer-dues-list'});
          return json(route,{invoices:[]});
        }
        if(req.postDataJSON()?.action==='request-linked-receipts') return json(route,{orderNumber:req.postDataJSON().orderNumber,linkedReceipts:[],complete:true});
        if(req.postDataJSON()?.action==='request-service-web-summaries') return json(route,{requestsByOrder:{}});
        native++;return json(route,{error:'TEST_BLOCKED'},400);
      }
      if(method==='GET'&&allowedStatic(url)&&req.resourceType()!=='fetch'&&req.resourceType()!=='xhr') return loadStatic(route);
      // Next client navigation may read only its own generated static JSON.
      if(method==='GET'&&url.pathname.startsWith('/_next/data/')&&allowedStatic(url)) return loadStatic(route);
      return route.abort();
    });
    let page=await context.newPage();page.setDefaultTimeout(20000);
    let phase='initial navigation';
    const logCrash=()=>console.error(JSON.stringify({engine,width,mode,diagnostic:'page-crash',phase,events:[...events]}));
    page.on('crash',logCrash);
    async function captureSnapshot(label){
      phase='snapshot geometry: '+label;
      const geom=await page.evaluate(()=>{
        const width=document.documentElement.clientWidth,scroll=document.documentElement.scrollWidth;
        // Record geometry only, not page content or customer data. Include shared chrome.
        const overflowTargets=scroll>width+2?[...document.querySelectorAll('body *')].flatMap(el=>{
          const r=el.getBoundingClientRect(),style=getComputedStyle(el);
          if(!r.width||!r.height||style.visibility==='hidden'||style.display==='none'||(r.right<=width+2&&r.left>=-2)) return [];
          return [{tag:el.tagName.toLowerCase(),classes:typeof el.className==='string'?el.className.split(/\s+/).slice(0,4):[],left:Math.round(r.left),right:Math.round(r.right),position:style.position}];
        }).sort((a,b)=>Math.max(b.right-width,-b.left)-Math.max(a.right-width,-a.left)).slice(0,25):[];
        return {width,scroll,overflowTargets};
      });
      phase='accessibility scan: '+label;
      // Firefox (Playwright build 1572) segfaults its content process in the
      // profile scenario whenever axe has scanned that page: no crash with axe off,
      // a crash with any single scan (CI bisect, PRs #2553/#2554), and still with all
      // stylesheets disabled or the profile section removed. Firefox scans the same
      // review/signed-out/auth states in the mismatch and ready scenarios; Chromium
      // and WebKit scan every profile state, including name-only-profile.
      if(engine==='firefox'&&mode==='profile'){
        const result={engine,width,mode,label,geometry:geom,axeSkipped:'firefox-content-process-crash'};
        evidence.push(result);console.log(JSON.stringify(result));
        await page.screenshot({path:join(out,engine+'-'+width+'-'+mode+'-'+label+'.png')});
        if(geom.scroll>geom.width+2) failures.push(label+' horizontal overflow at '+width);
        return;
      }
      const axe=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
      const result={engine,width,mode,label,geometry:geom,violations:axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))};
      evidence.push(result);console.log(JSON.stringify(result));
      await page.screenshot({path:join(out,engine+'-'+width+'-'+mode+'-'+label+'.png')});
      if(geom.scroll>geom.width+2) failures.push(label+' horizontal overflow at '+width);
      if(result.violations.length) failures.push(label+' axe '+result.violations.map(v=>v.id).join(',')+' at '+width);
    }
    // Seed an unrelated unpaid item in this isolated browser. The explicit
    // contribution link replaces it immediately, before sign-in or prepare.
    await page.addInitScript(() => {
      if (sessionStorage.getItem('qa-contribution-seeded')) return;
      sessionStorage.setItem('qa-contribution-seeded','1');
      localStorage.setItem('wecare.cart.v1',JSON.stringify([{productId:'native:commerce-test-1',variantId:'WCTEST1R26',ref:'native:commerce-test-1:WCTEST1R26',slug:'',name:'Commerce Test - Rs 1',formattedPrice:'₹0.99',quantity:1}]));
    });
    // Fail only cart writes in this isolated document, never a real provider.
    await page.addInitScript(() => {
      if (sessionStorage.getItem('qa-contribution-storage-restored')) return;
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key,value) {
        if (this === window.localStorage && key === 'wecare.cart.v1' && JSON.parse(value).some(item => item.productId !== 'native:commerce-test-1')) {
          throw new DOMException('Synthetic cart write denial','QuotaExceededError');
        }
        return write.call(this,key,value);
      };
    });
    phase='contribution storage denial';
    await page.goto(new URL('/checkout/?contribute=1',origin).href,{waitUntil:'domcontentloaded'});
    await page.getByText('Could not update your cart. Check browser storage and reload.',{exact:true}).waitFor({state:'visible'});
    assert.equal(new URL(page.url()).searchParams.get('contribute'),'1','Failed selection must retain selector');
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1')||'[]').map(({productId,quantity})=>({productId,quantity}))),[{productId:'native:commerce-test-1',quantity:1}]);
    assert.equal(await page.locator('.cart-pay-website').count(),0,'Failed selection must not offer payment');
    assert.equal(prepare,0);
    assert.equal(await page.evaluate(()=>window.__qaRazorpayOpen||0),0);
    await page.evaluate(()=>sessionStorage.setItem('qa-contribution-storage-restored','1'));
    // Firefox may cancel the intermediate checkout navigation during URL
    // cleanup. Assert the destination document and its return path together.
    const waitForCheckoutSignIn = async () => {
      await page.locator('#auth-code').waitFor({state:'visible'});
      const url = new URL(page.url());
      assert.equal(url.origin,origin.origin);
      assert.equal(url.pathname.replace(/\/$/,''),'/auth');
      assert.equal(url.searchParams.get('return'),'/checkout/');
    };
    phase='contribution selection recovery';
    await page.waitForLoadState('load');
    await page.goto(new URL('/checkout/?contribute=1',origin).href,{waitUntil:'commit'});
    await waitForCheckoutSignIn();
    const selectedBasket=await page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1')||'[]'));
    assert.deepEqual(selectedBasket.map(({productId,variantId,quantity})=>({productId,variantId,quantity})),[{productId,variantId,quantity:1}]);
    assert.equal(selectedBasket[0].name,'Contribute','New contribution selection stores the canonical name');
    const assertSignedOutReviewHidden=async()=>{
      await waitForCheckoutSignIn();
      for(const part of ['.cart-review-grid','.cart-customer-summary','.cart-order-summary','.cart-row','.cart-name','.cart-sku','.cart-quote','.cart-payment-panel','.cart-pay-website','.checkout-profile-grid'])assert.equal(await page.locator(part).count(),0,part+' must not mount before sign-in');
      assert.equal(await page.locator('.cart-in').count(),0,'Checkout must not remain mounted as an intermediate sign-in screen');
      assert.doesNotMatch(await page.locator('.auth-card').innerText(),/₹|CNT5Q2M8|Amount payable/);
      assert.equal(events.filter(action=>action==='profile'||action==='quote'||action==='prepare').length,0,'No profile, price or payment call before authentication');
    };
    await assertSignedOutReviewHidden();
    assert.equal(new URL(page.url()).searchParams.has('contribute'),false,'Contribution selector consumed');
    assert.equal(await page.locator('.cart-contribution-review').count(),0);
    assert.equal(await page.getByRole('button',{name:/Review contribution|Keep current cart/i}).count(),0);
    assert.equal(await page.getByText('Your contribution',{exact:true}).count(),0);
    assert.equal(prepare,0,'Selection must never prepare payment');
    assert.equal(await page.evaluate(()=>window.__qaRazorpayOpen||0),0,'Selection must never open payment');
    // Reload a legacy price-bearing label: repair only its name, then reselect without increasing quantity.
    await page.evaluate(()=>{
      const key='wecare.cart.v1';
      const basket=JSON.parse(localStorage.getItem(key)||'[]');
      basket[0].name='Contribute \u20b91';
      localStorage.setItem(key,JSON.stringify(basket));
    });
    await page.waitForLoadState('load');
    await page.goto(new URL('/checkout/',origin).href,{waitUntil:'commit'});
    await waitForCheckoutSignIn();
    await assertSignedOutReviewHidden();
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1')||'[]')),selectedBasket,'Legacy display repair must preserve selection and metadata');
    assert.equal(prepare,0,'Repairing the name must never prepare payment');
    // Synthetic storage clearing models a removed selection without exposing a signed-out remove control.
    await page.evaluate(()=>localStorage.removeItem('wecare.cart.v1'));
    await page.waitForLoadState('load');
    await page.goto(new URL('/checkout/',origin).href,{waitUntil:'commit'});
    await page.getByText('Your cart is empty.',{exact:true}).waitFor({state:'visible'});
    assert.equal(await page.locator('.cart-row').count(),0,'Consumed contribution must not reappear after removal');
    await page.waitForLoadState('load');
    await page.goto(new URL('/checkout/?contribute=1',origin).href,{waitUntil:'commit'});
    await waitForCheckoutSignIn();
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1')||'[]')),selectedBasket);
    assert.equal(prepare,0);
    await assertSignedOutReviewHidden();
    await captureSnapshot('direct-contribution');
    assert.equal(await page.getByRole('button',{name:'Pay on WhatsApp',exact:true}).count(),0);
    assert.equal(await page.locator('.cart-pay-website').count(),0,'No Pay action without a verified quote');
    await captureSnapshot('signed-out');
    await page.locator('#auth-code').waitFor({state:'visible'});
    await captureSnapshot('auth');
    await page.evaluate(()=>{sessionStorage.setItem('qa-sign-in','yes');localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false}));});
    await page.locator('#auth-code').fill('000000');
    phase='auth verification and checkout navigation';
    await page.getByRole('button',{name:'Verify',exact:true}).click();
    await page.getByRole('region',{name:'Customer details',exact:true}).waitFor({state:'visible'});
    assert.equal(new URL(page.url()).pathname.replace(/\/$/,''),'/auth','OTP success reviews owned profile before navigating');
    if(mode==='profile'){
      phase='complete required profile in Auth';
      phase='enter synthetic profile name';
      const firstName=page.getByLabel('First name',{exact:true});
      const lastName=page.getByLabel('Last name',{exact:true});
      const nameField=page.locator('[data-public-integrated-field]').filter({has:firstName});
      const fieldState=()=>nameField.evaluate(el=>{
        const s=getComputedStyle(el),b=el.getBoundingClientRect();
        return {bg:s.backgroundColor,outline:[s.outlineWidth,s.outlineStyle,s.outlineColor],w:b.width,h:b.height};
      });
      await firstName.blur();
      const idleName=await fieldState();
      assert.equal(idleName.bg,'rgb(243, 249, 224)');
      assert.ok(idleName.h>=54);
      await firstName.fill('Synthetic');
      await page.waitForFunction(el=>getComputedStyle(el).backgroundColor==='rgb(235, 245, 210)',await nameField.elementHandle());
      const activeName=await fieldState();
      assert.deepEqual(activeName.outline,['2px','solid','rgb(209, 244, 112)']);
      await page.waitForFunction(el=>getComputedStyle(el).backgroundSize==='24px 2px',await firstName.elementHandle(),{timeout:3000});
      assert.equal(await firstName.evaluate(el=>getComputedStyle(el.parentElement.querySelector('span')).backgroundColor),'rgb(209, 244, 112)');
      assert.equal(activeName.w,idleName.w);
      assert.equal(activeName.h,idleName.h);
      await lastName.fill('Customer');
      await page.waitForFunction(el=>getComputedStyle(el).backgroundColor==='rgb(243, 249, 224)',await nameField.elementHandle());
      const layout=await page.locator('.checkout-profile-grid').evaluate(grid=>{
        const cells=[...grid.querySelectorAll('label')].map(label=>label.getBoundingClientRect());
        return {width:grid.getBoundingClientRect().width,columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          count:cells.length,
          nameSameRow:Math.abs(cells[0].top-cells[1].top)<2,
          contained:cells.every(cell=>cell.left>=grid.getBoundingClientRect().left-1&&cell.right<=grid.getBoundingClientRect().right+1)};
      });
      assert.equal(layout.columns,layout.width>=320?2:1,'Responsive profile columns follow available width');
      assert.ok(layout.count===5&&layout.contained,'Full customer details; no overflow');
      if(layout.columns===2)assert.ok(layout.nameSameRow,'Balanced desktop name row');
      assert.equal(await page.locator('[data-checkout-required] [aria-required="true"]').count(),11);
      assert.notEqual(await page.getByLabel('WhatsApp username',{exact:true}).getAttribute('aria-required'),'true');
      const action = page.getByRole('region',{name:'Customer details',exact:true}).getByRole('button',{name:'Save & continue',exact:true});
      assert.ok(await action.isDisabled(),'Name alone cannot pay');
      for(const [label,value] of [['Organization',profile.companyName],['Job title',profile.designation],['Street address',profile.address.addressLine1],['Apartment / suite / unit',profile.address.addressLine2],['Landmark / neighborhood',profile.address.locality],['City',profile.address.city],['Postal code',profile.address.postalCode]])await page.getByLabel(label,{exact:true}).fill(value);
      await page.getByRole('combobox',{name:'State / region',exact:true}).click();
      await page.getByRole('option',{name:'West Bengal',exact:true}).click();
      assert.equal(await page.getByLabel('WhatsApp username',{exact:true}).inputValue(),'');
      await captureSnapshot('complete-required-auth-profile');
      assert.equal(await action.count(),1,'One profile save action');
    } else {
      assert.equal(await page.getByLabel('First name',{exact:true}).inputValue(),profile.firstName);
      assert.equal(await page.getByLabel('Last name',{exact:true}).inputValue(),profile.lastName);
    }
    await page.getByRole('region',{name:'Customer details',exact:true}).getByRole('button',{name:'Save & continue',exact:true}).click();
    await page.waitForURL('**/checkout/');
    assert.ok(profileSaved);
    assert.equal(prepare,0,'Saving during Auth never starts payment');
    // Existing customers land on the same editable, outlined fields, not a summary.
    await page.getByRole('region',{name:'Checkout details'}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Sign in to continue',exact:true}).count(),0,'Authenticated checkout replaces the sign-in gate');
    assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1')||'[]')),selectedBasket,'Sign-in retains the selected contribution');
    assert.equal(await page.getByLabel('First name',{exact:true}).inputValue(),profile.firstName);
    assert.equal(await page.getByLabel('Last name',{exact:true}).inputValue(),profile.lastName);
    // Neutral role placeholders replaced the sample names in #3171 (56929aa49).
    assert.equal(await page.getByLabel('First name',{exact:true}).getAttribute('placeholder'),'First name');
    assert.equal(await page.getByLabel('Last name',{exact:true}).getAttribute('placeholder'),'Last name');
    assert.equal(await page.locator('.cart-name').textContent(),'Contribute','Signed-in contribution label contains no amount');
    assert.equal(await page.locator('.cart-sku').textContent(),'SKU: CNT5Q2M8','Contribution uses the catalogue SKU');
    assert.equal(await page.locator('.cart-row .cart-price').count(),0,'No duplicate row prices');
    await captureSnapshot('returning-checkout-profile');
    // Explicitly leave the unchanged editor for the existing payment-rail tests.
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    const pay=page.locator('.cart-pay-website');
    if(mode==='mismatch'){
      // Wait for the refusal produced by the mismatched authoritative quote,
      // not a transient disabled button before hydration has sent a quote.
      await page.getByText('Contributions cannot be taken right now. Nothing has been charged.',{exact:true}).waitFor({state:'visible'});
      assert.ok(events.includes('quote'),'A mismatched quote must actually have been requested');
      assert.equal(await pay.count(),0,'Wrong total must not offer payment');
      assert.equal(prepare,0);
      await captureSnapshot('wrong-quote');
      return;
    }
    // Wait for the authoritative quote region and its own enabled action,
    // then read the entire receipt in the same DOM observation. An enabled
    // button alone is not evidence that a remount has rendered the receipt.
    const reviewed=await page.waitForFunction(()=>{
      const panel=document.querySelector('.cart-payment-panel');
      const pay=panel?.querySelector('.cart-pay-website');
      const receipt=panel?.querySelector('[aria-label="Price breakdown"] .receipt-charges');
      if(!panel||panel.getAttribute('aria-busy')==='true'||!pay||pay.disabled||!receipt||!receipt.getClientRects().length)return false;
      return {labels:[...receipt.querySelectorAll('dt')].map(n=>n.textContent),
        total:receipt.querySelector('.receipt-total')?.textContent||'',
        receiptCount:panel.querySelectorAll('.receipt-charges').length};
    });
    const reviewedReceipt=await reviewed.jsonValue();await reviewed.dispose();
    assert.ok(events.includes('quote'),'Reviewed receipt requires a synthetic authoritative quote');
    assert.equal(prepare,0,'Review cannot initiate a payment');
    assert.equal(reviewedReceipt.receiptCount,1,'One authoritative receipt in the payment panel');
    assert.deepEqual(reviewedReceipt.labels,['Items Subtotal','Delight','Express','Convenience Fee','GST','Amount payable']);
    assert.match(reviewedReceipt.total,/413\.07/);
    assert.equal(await page.locator('.cart-payment-panel .receipt-items').count(),0,'Cart already lists items');
    assert.equal(await page.getByRole('button',{name:'Refresh prices',exact:true}).count(),0);
    assert.equal(await page.getByRole('link',{name:'Check existing payment',exact:true}).count(),0);
    assert.equal(await page.locator('.cart-assurance,footer.ft-footer,.public-share,details.wc-policy,.wc-langbar').count(),0);
    assert.ok(await page.evaluate(()=>{
      const total=document.querySelector('.cart-payment-panel .receipt-total');
      const pay=document.querySelector('.cart-pay-website');
      return !!total&&!!pay&&total.getBoundingClientRect().bottom<=pay.getBoundingClientRect().top+1;
    }),'Verified total is directly above Pay');
    await captureSnapshot('quoted');
    assert.match(await page.locator('.receipt-total').innerText(),/413\.07/);
    assert.equal(await page.getByRole('button',{name:'Pay on WhatsApp',exact:true}).count(),0);
    await pay.click();
    if (['prepared-race','malformed-options','prepared-amount-change'].includes(mode)) {
      await page.waitForURL(url=>url.pathname==='/checkout/'&&url.searchParams.get('a')===attempt);
      assert.equal(await page.evaluate(()=>window.__qaRazorpayOpen||0),0,'Unreviewed options must never open a payment window');
      assert.equal(await page.evaluate(()=>Number(sessionStorage.getItem('qa-checkout-sdk-open-count')||0)),0,'Unreviewed options must not open even across navigation');
      assert.equal(prepare,1);assert.equal(verify,0);
      console.log(JSON.stringify({engine,width,mode,preparedRecovery:true,prepare,verify,syntheticOnly:true}));
      return;
    }
    await page.waitForFunction(()=>window.__qaRazorpayOpen===1);
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('qa-checkout-sdk-open-count')),'1','Exactly one initial SDK opening');
    assert.deepEqual(await page.evaluate(()=>window.__qaRazorpayOptions),{amount:41307,currency:'INR'});
    assert.ok(await pay.isDisabled());
    assert.equal(prepare,1);
    if (mode==='failed-window') {
      assert.equal(await page.evaluate(()=>{window.__qaFail();window.__qaFail();return window.__qaRazorpayClosed||0;}),1,'Failed window must close once even on duplicate events');
    } else await page.evaluate(()=>window.__qaDismiss());
    await page.waitForURL(url=>url.pathname==='/checkout/'&&url.searchParams.get('a')===attempt);
    await page.getByRole('heading',{name:'Payment',exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Check payment status',exact:true}).count(),0);
    assert.equal(await page.locator('.cart-pay-website').count(),0);
    assert.equal(prepare,1);
    const breakdown = page.locator('.pay-breakdown');
    await breakdown.getByText('Price breakdown',{exact:true}).click();
    await breakdown.locator('.receipt-total').filter({hasText:'413.07'}).waitFor();
    await captureSnapshot('dismissed');
    // Standard Checkout cannot cancel an existing provider order. The exact
    // same order remains an exceptional explicit retry, not a new checkout.
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('qa-checkout-sdk-open-count')),'1','No SDK reopening before explicit retry');
    await page.getByRole('button',{name:/^Pay\s+₹\s*413\.07$/}).click();
    // Shallow navigation can retain window counters; full navigation resets
    // them. The tab-local count must prove exactly one additional SDK opening.
    await page.waitForFunction(()=>sessionStorage.getItem('qa-checkout-sdk-open-count')==='2'&&typeof window.__qaCapture==='function');
    assert.deepEqual(await page.evaluate(()=>window.__qaRazorpayOptions),{amount:41307,currency:'INR'});
    assert.equal(resumed,1);assert.equal(prepare,1);
    await page.evaluate(()=>window.__qaCapture());
    await page.waitForURL(url=>url.pathname==='/checkout/'&&url.searchParams.has('a'),{timeout:30000});
    await page.getByRole('heading',{name:'Payment successful',exact:true}).waitFor();
    assert.ok(statusRejected&&statusRefreshed,'A rejected status token must renew before displaying the receipt');
    assert.match(await page.locator('.pay-amount').innerText(),/413\.07/);
    const done = page.getByRole('link',{name:'Done',exact:true});
    await done.waitFor();
    assert.equal(await done.getAttribute('href'),'/');
    await captureSnapshot('payment-success');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('qa-checkout-sdk-open-count')),'2','No extra SDK opening after capture');
    assert.equal(resumed,1);assert.equal(prepare,1);assert.equal(verify,1);
    // Done exits to Home. Verify the same order separately in the signed-in history.
    await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
    await page.waitForURL('**/orders/**',{timeout:30000});
    const paidRow=page.locator('.ord-tr').filter({hasText:order});
    await paidRow.waitFor({state:'visible'});
    // Header is brand lime at rest; data rows remain neutral.
    await page.mouse.move(0,0);
    const headings = await page.locator('.ord-th').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor));
    assert.equal(headings.length,4,'Orders has exactly four columns at every width');
    assert.deepEqual(await page.locator('.ord-th').allTextContents(),['Order #','Amount','Status','Actions']);
    assert.ok(headings.every(bg=>bg==='rgb(209, 244, 112)'), 'Orders column headings default to brand lime');
    assert.equal(await paidRow.locator('.ord-subdate').count(),1,'One date per order');
    assert.ok(await paidRow.locator('.ord-id-text .ord-subdate').isVisible(),'Date is below the order reference');
    assert.equal(await paidRow.locator('.ord-amount').innerText(),'₹413.07','Paid order matches the verified total');
    const layout=await paidRow.evaluate(el=>{
      const id=el.querySelector('.ord-ordno').getBoundingClientRect(),date=el.querySelector('.ord-subdate').getBoundingClientRect();
      const copy=el.querySelector('.ord-copy').getBoundingClientRect(),more=el.querySelector('.orm-more').getBoundingClientRect();
      return {dateBelow:date.top>=id.bottom-1,amountAlign:getComputedStyle(el.querySelector('.ord-td-num')).textAlign,
        copyTarget:copy.width>=44&&copy.height>=44,moreTarget:more.width>=44&&more.height>=44,aligned:Math.abs((copy.top+copy.height/2)-(more.top+more.height/2))<=2};
    });
    assert.ok(layout.dateBelow&&['end','right'].includes(layout.amountAlign)&&layout.copyTarget&&layout.moreTarget&&layout.aligned,JSON.stringify(layout));
    // V6 primary sign-out and quiet row controls have distinct resting fills.
    const actionFill = el=>getComputedStyle(el).backgroundColor;
    assert.equal(await page.locator('.ord-signout').evaluate(actionFill),'rgb(209, 244, 112)');
    for(const control of ['.ord-copy','.orm-more']){
      assert.equal(await paidRow.locator(control).evaluate(actionFill),'rgb(255, 255, 255)');
    }
    const tableFrame=await page.locator('.ord-list').evaluate(el=>{
      const s=getComputedStyle(el);
      return {radius:s.borderRadius,background:s.backgroundColor,borders:[s.borderTopColor,s.borderRightColor,s.borderBottomColor,s.borderLeftColor],widths:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth]};
    });
    assert.equal(tableFrame.radius,'16px','Orders follows the approved shared card radius at every viewport');
    assert.equal(tableFrame.background,'rgb(255, 255, 255)');
    assert.ok(tableFrame.borders.every(color=>color==='rgb(209, 244, 112)'),'Orders outer border is lime');
    assert.ok(tableFrame.widths.every(width=>width==='1px'),'Orders outer border is a thin outline');
    assert.ok(await page.locator('.ord-tr').evaluate(el=>getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)'));
    await captureSnapshot('mock-paid-orders');
    // Keep brand lime on the headings through desktop hover, without tinting data rows.
    if(await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches)){
      const lime='rgb(209, 244, 112)',neutral='rgba(0, 0, 0, 0)';
      const row=page.locator('.ord-tr').first();
      const background=el=>getComputedStyle(el).backgroundColor;
      const headingColors=()=>page.locator('.ord-th').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor));
      const waitForHeadingColor=color=>page.waitForFunction(expected=>{
        const headings=document.querySelectorAll('.ord-th');
        return headings.length===4 && [...headings].every(el=>getComputedStyle(el).backgroundColor===expected);
      },color,{timeout:3000});
      await page.locator('.ord-th:visible').first().hover();
      await waitForHeadingColor(lime);
      const hoveredHeadings=await headingColors();
      assert.ok(hoveredHeadings.every(bg=>bg===lime),'Orders headings use the same brand lime as header hover: '+JSON.stringify({
        colors:hoveredHeadings,
        hover:await page.locator('.ord-table thead').evaluate(el=>({matches:el.matches(':hover'),token:getComputedStyle(el).getPropertyValue('--orders-heading-bg').trim()}))
      }));
      assert.equal(await row.evaluate(background),neutral,'Orders data rows stay neutral on heading hover');
      await page.mouse.move(0,0);
      await waitForHeadingColor(lime);
      assert.ok((await headingColors()).every(bg=>bg===lime),'Orders headings retain brand lime after hover');
      await row.locator('.ord-td-num').hover();
      assert.equal(await row.evaluate(background),neutral,'Orders data rows stay neutral on hover');
      assert.ok((await headingColors()).every(bg=>bg===lime),'Orders headings retain brand lime during data row hover');
      await page.mouse.move(0,0);
      // Each visible order-row control must retain its hover affordance.
      // Do not use .first() to hide an ambiguous invoice selector.
      const actions=[
        ['copy',row.locator('.ord-copy')],
        ['more',row.locator('.orm-more')],
      ];
      for(const [label,button] of actions){
        assert.equal(await button.count(),1,'Unique Orders action '+label);
        const handle=await button.elementHandle();
        try{
          await button.hover();
          await page.waitForFunction(el=>getComputedStyle(el).backgroundColor==='rgb(225, 228, 229)',handle);
          assert.equal(await button.evaluate(background),'rgb(225, 228, 229)','Quiet action hover '+label);
          await page.mouse.move(0,0);
          await page.waitForFunction(el=>getComputedStyle(el).backgroundColor==='rgb(255, 255, 255)',handle);
          assert.equal(await button.evaluate(background),'rgb(255, 255, 255)','Quiet action at rest '+label);
        }finally{await handle.dispose();}
      }
    }
    // A previous axe scan can destabilize Firefox's content process. Open the
    // menu in a fresh authenticated document; keep the menu scan and all assertions.
    if(engine==='firefox'){
      await page.close();
      page=await context.newPage();
      page.setDefaultTimeout(20000);
      page.on('crash',logCrash);
      await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
      await page.locator('.ord-tr').filter({hasText:order}).waitFor({state:'visible'});
    }
    const more = page.getByRole('button', {name: 'More actions for ' + order, exact: true});
    await more.click();
    const menu = page.getByRole('dialog', {name:'Order actions'});
    await menu.waitFor({state:'visible'});
    assert.equal(await page.locator('.ord-table .ord-inv').count(),0,'Invoices must not have separate table icons');
    assert.ok(await menu.getByRole('group',{name:'Receipts',exact:true}).getByRole('button',{name:'Order receipt',exact:true}).isEnabled());
    assert.ok(await menu.getByRole('group',{name:'Receipts',exact:true}).getByRole('button',{name:'Download all receipts (ZIP)',exact:true}).isEnabled());
    assert.equal(await menu.locator('.orm-section').count(),0,'No separate Request/Actions labels');
    assert.deepEqual(await menu.locator('.orm-title').allTextContents(),['Submit Request','Request Amendment','Drop Docs','Vault','Track','Pickup Request','Submit Application','Leave Review','Subscribe','Referral','View Response','Contribute','Order receipt','Download all receipts (ZIP)']);
    assert.deepEqual(await menu.locator('.orm-family-title span').allTextContents(),['Shipments','Receipts']);
    assert.equal(await menu.evaluate(el=>getComputedStyle(el).borderRadius),'8px','Orders menu panel radius');
    const searchActions = menu.getByRole('searchbox',{name:'Search order actions'});
    // The shared search shell and inner field have separate radius tokens.
    const searchGeometry=()=>searchActions.evaluate(el=>{
      const shell=el.closest('[data-public-search-field]');
      const corners=node=>{const s=getComputedStyle(node);return [s.borderTopLeftRadius,s.borderTopRightRadius,s.borderBottomLeftRadius,s.borderBottomRightRadius];};
      return {input:corners(el),shell:shell?corners(shell):null,underline:shell?getComputedStyle(shell).borderBottomWidth:null};
    });
    const assertRoundedOrderSearch=async()=>{
      const g=await searchGeometry();
      assert.deepEqual(g.input,['10px','10px','10px','10px'],'Orders search input rounded corners');
      assert.deepEqual(g.shell,['13px','13px','13px','13px'],'Orders unified search frame');
      assert.equal(g.underline,'2px','Orders stable frame edge');
    };
    await assertRoundedOrderSearch();
    await searchActions.focus();
    await assertRoundedOrderSearch();
    await searchActions.fill('Submit Request');
    const submitRequest = menu.getByRole('link',{name:/Submit Request/});
    assert.ok(await submitRequest.isVisible());
    assert.equal(await submitRequest.evaluate(el=>getComputedStyle(el).borderRadius),'6px','Submit Request row radius');
    // Check actual hit areas in the portalled panel, including the 280px fold.
    // The microphone is conditional on browser speech-recognition support.
    const controls = await menu.evaluate(panel => {
      const input=panel.querySelector('input[type="search"]');
      const buttons=[...panel.querySelectorAll('button.public-search-clear,button.voice-search-mic')].filter(b=>!b.disabled&&b.getClientRects().length);
      const elements=[input,...buttons].filter(Boolean);
      const panelRect=panel.getBoundingClientRect();
      const rects=elements.map(el=>({el,r:el.getBoundingClientRect()}));
      return buttons.map(el=>{
        const {r}=rects.find(v=>v.el===el);
        const target=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        const overlap=rects.some(other=>other.el!==el&&r.left<other.r.right-.5&&r.right>other.r.left+.5&&r.top<other.r.bottom-.5&&r.bottom>other.r.top+.5);
        return {label:el.getAttribute('aria-label'),width:r.width,height:r.height,inside:r.left>=panelRect.left-.5&&r.right<=panelRect.right+.5&&r.top>=panelRect.top-.5&&r.bottom<=panelRect.bottom+.5,hit:el.contains(target),overlap};
      });
    });
    for(const control of controls){
      assert.ok(control.width>=44&&control.height>=44&&control.inside&&control.hit&&!control.overlap,JSON.stringify(control));
    }
    await captureSnapshot('mock-orders-request-menu');
    await searchActions.press('Escape');
    await searchActions.press('Escape');
    assert.equal(await menu.count(),0);
    assert.ok(await more.evaluate(el=>document.activeElement===el));
    assert.equal(verify,1);
    assert.equal(native,0);
    assert.equal(await page.evaluate(()=>localStorage.getItem('wecare.cart.v1')),null);
    // The Firefox runner's accessibility scan can crash the original content
    // process when it subsequently mounts the invoice radio group. Keep every
    // preceding scan and assertion, and exercise the download on a fresh
    // document in the same signed-in, intercepted context. This also tests
    // session restoration on a paid order. A crash here is still a failure.
    let invoicePage=page;
    if(engine==='firefox'){
      await page.close();
      invoicePage=await context.newPage();
      invoicePage.setDefaultTimeout(20000);
      await invoicePage.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
      await invoicePage.getByText(order,{exact:true}).waitFor({state:'visible'});
    }
    // The distinct all-invoices action opens the chooser without fetching a
    // signed link or initiating a download. Cancel before testing direct download.
    const invoiceMore=invoicePage.getByRole('button',{name:'More actions for '+order,exact:true});
    await invoiceMore.click();
    const invoiceMenu=invoicePage.getByRole('dialog',{name:'Order actions'});
    const allInvoices=invoiceMenu.getByRole('button',{name:'Download all receipts (ZIP)',exact:true});
    await allInvoices.waitFor();
    assert.equal(await allInvoices.count(),1,'Paid row menu exposes invoice chooser');
    assert.ok(await allInvoices.isEnabled());
    await allInvoices.click();
    const chooser=invoicePage.getByRole('region',{name:'Choose receipts'});
    const originalInvoice=chooser.getByRole('checkbox',{name:/Order receipt/});
    await originalInvoice.waitFor({state:'visible'});
    assert.deepEqual(await chooser.evaluate(el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.borderTopWidth,s.borderTopLeftRadius];}),['rgba(0, 0, 0, 0)','0px','0px'],'Invoice chooser uses the borderless task panel');
    assert.ok(await originalInvoice.isChecked(),'Original invoice is initially selected');
    assert.ok(await chooser.getByRole('button',{name:'Download receipt',exact:true}).isEnabled());
    assert.ok(await chooser.getByRole('button',{name:'Download all receipts (ZIP)',exact:true}).isEnabled());
    assert.equal(events.filter(event=>event==='invoice:mock').length,0,'Opening the chooser must not request a signed link');
    await chooser.getByRole('button',{name:'Cancel',exact:true}).click();
    await chooser.waitFor({state:'detached'});
    await invoicePage.waitForURL(url=>url.pathname==='/orders/');
    assert.equal(events.filter(event=>event==='invoice:mock').length,0,'Cancel must not request a signed link');
    await invoiceMore.click();
    const invoice=invoiceMenu.getByRole('button',{name:'Order receipt',exact:true});
    await invoice.waitFor();
    assert.equal(await invoice.count(),1,'Paid row menu must expose invoice action');
    assert.ok(await invoice.isEnabled(),'Paid row must enable invoice action');
    // Exercise the signed-link client contract with an intercepted attachment.
    // The file is a fixture marker, not a generated invoice or real bearer URL.
    await invoice.click();
    await invoicePage.waitForURL(url=>url.pathname==='/orders/request/');
    const selectedInvoice=invoicePage.getByRole('region',{name:'Choose receipts'});
    await selectedInvoice.getByRole('checkbox',{name:/Order receipt/}).waitFor();
    assert.equal(await invoicePage.locator('.ord-table').count(),0);
    assert.equal(events.filter(event=>event==='invoice:mock').length,0,'Opening an invoice must not download it');
    const downloaded=invoicePage.waitForEvent('download',{timeout:15000});
    await selectedInvoice.getByRole('button',{name:'Download receipt',exact:true}).click();
    const attachment=await downloaded;
    assert.equal(attachment.suggestedFilename(),'synthetic-checkout-fixture.txt');
    assert.equal(events.filter(event=>event==='invoice:mock').length,1);
    console.log(JSON.stringify({engine,width,mode,events,prepare,verify,native,syntheticOnly:true,invoiceVerified:true}));
  } finally {await context.close();}
}
// Separate synthetic appointment request scenario; no hospital, patient or
// provider data is sent anywhere. Since #2531 the form is public and sign-in is
// checked only at submission, so a signed-out submit must keep the form filled,
// make no booking call and open the actual WhatsApp sign-in in a new tab.
async function verifyAppointmentGate(){
  return withIsolatedBrowser(runAppointmentGate);
}
async function runAppointmentGate(browser){
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block',ignoreHTTPSErrors:snapshot});
  let bookingCalls=0;
  try{
    if(typeof context.routeWebSocket==='function') await context.routeWebSocket('**/*',socket=>socket.close());
    await context.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if(method==='OPTIONS'&&(url.href===bookingEndpoint||isFixtureApi(url))) return route.fulfill({status:204,headers:cors});
      if(url.href===bookingEndpoint){bookingCalls++;return json(route,{error:'FIXTURE_REFUSED'},400);}
      if(method==='GET'&&allowedStatic(url)) return route.continue();
      return route.abort();
    });
    const page=await context.newPage();
    const path='/elsewhere/arogya-yatra/';
    await page.goto(new URL(path,origin).href,{waitUntil:'domcontentloaded'});
    const patient=page.locator('input[name="patientName"]');
    await patient.waitFor({state:'visible',timeout:20000});
    assert.equal(new URL(page.url()).pathname,path,'signed-out visitors stay on the public form');
    assert.equal(await page.locator('a[href*="apollohospitals.com/book-doctor-appointment"]').count(),0);
    assert.equal(await page.getByText(/Apollo/).count(),0,'Apollo is no longer offered on Arogya Yatra');
    const picker=page.locator('#ay-hospitalChoice');
    // Integrated controls paint the shell once, around the label and editor.
    const fields=page.locator('[data-public-field-group="appointment"] input:not([type="checkbox"]):not([type="hidden"]),[data-public-field-group="appointment"] textarea');
    assert.ok(await fields.count() >= 3);
    for (const field of [picker,...await fields.all()]) {
      const skin=await field.evaluate(el=>{
        const shell=el.closest('[data-public-integrated-field],.public-form-select');
        const read=node=>{
          const s=getComputedStyle(node);
          return [s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth,s.backgroundColor];
        };
        return {id:el.id,control:read(el),shell:read(shell),font:getComputedStyle(el).fontSize};
      });
      assert.deepEqual(skin.control,['0px','0px','0px','0px','rgba(0, 0, 0, 0)'],skin.id);
      assert.deepEqual(skin.shell,['0px','0px','0px','0px','rgb(243, 249, 224)'],skin.id);
      assert.equal(skin.font,'18px',skin.id);
    }
    await picker.click();
    const dropdown=page.locator('.ui-popover.public-checkout-select');
    const search=dropdown.locator('input');
    await search.waitFor({state:'visible'});
    assert.equal(await dropdown.evaluate(el=>getComputedStyle(el).borderRadius),'13px','Shared picker shell radius');
    assert.equal(await dropdown.evaluate(el=>getComputedStyle(el).borderTopWidth),'3px');
    const shell=dropdown.locator('[data-public-picker-search]');
    assert.equal(await shell.locator(':scope > svg').count(),0,'No leading search icon');
    await search.focus();
    // Measure the current connected search design, not the retired underline.
    // Some engines report a nonzero computed width with outline-style:none;
    // this is unpainted. Require real focus and no painted perimeter.
    const searchSkin=()=>shell.evaluate(el=>{const s=getComputedStyle(el),input=el.querySelector('input'),i=getComputedStyle(input);return {radius:s.borderRadius,bg:s.backgroundColor,bottom:s.borderBottomWidth,borderColor:s.borderTopColor,inputBg:i.backgroundColor,placeholder:getComputedStyle(input,'::placeholder').opacity};});
    try {
      await page.waitForFunction(el=>el===document.activeElement && el.parentElement.matches(':focus-within') && getComputedStyle(el.parentElement).borderTopColor==='rgb(209, 244, 112)',await search.elementHandle(),{timeout:5000});
    } catch (error) {
      const focusState=await shell.evaluate(el=>({focusWithin:el.matches(':focus-within'),inputFocused:el.querySelector('input')===document.activeElement,focusToken:getComputedStyle(el).getPropertyValue('--public-search-focus-underline').trim(),mutedToken:getComputedStyle(el).getPropertyValue('--text-muted').trim(),transition:getComputedStyle(el).transitionProperty}));
      throw new Error('Unified checkout search did not settle: '+JSON.stringify({skin:await searchSkin(),focusState}),{cause:error});
    }
    const expectedSearchSkin={radius:'13px',bg:'rgb(235, 245, 210)',bottom:'2px',borderColor:'rgb(209, 244, 112)',inputBg:'rgba(0, 0, 0, 0)',placeholder:'1'};
    assert.deepEqual(await searchSkin(),expectedSearchSkin,'Unified checkout search');

    await search.fill('not-a-real-option');
    assert.equal(await dropdown.getByRole('option').count(),0);
    assert.equal(await dropdown.getByText('No matching items').count(),1);
    await search.fill('Another');
    assert.deepEqual(await searchSkin(),expectedSearchSkin,'Unified checkout search stays focused while typing');
    assert.equal(await dropdown.getByRole('option').count(),1);
    assert.match(await dropdown.locator('.public-select-count').innerText(),/^1 of /);
    assert.match(await dropdown.getByRole('option').innerText(),/Another hospital/);
    const row=await dropdown.getByRole('option').evaluate(async el=>{await Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{})));const s=getComputedStyle(el);return {height:el.getBoundingClientRect().height,bg:s.backgroundColor};});
    assert.ok(row.height>=48,'Result remains a full-size touch target');
    assert.equal(row.bg,'rgb(235, 245, 210)','Keyboard-highlighted match is tonal, not committed selection lime');
    const highlighted=await dropdown.getByRole('option').evaluate(el=>({selected:el.getAttribute('aria-selected'),marker:getComputedStyle(el).backgroundImage,check:getComputedStyle(el.querySelector('[data-public-result-check]')).visibility}));
    assert.equal(highlighted.selected,'false');
    assert.match(highlighted.marker,/linear-gradient/);
    assert.equal(highlighted.check,'hidden','A highlighted match has no false selection check');
    await search.press('Enter');
    assert.match(await picker.textContent(),/Another hospital/);
    assert.equal(await page.locator('input[type="hidden"][name="hospitalChoice"]').inputValue(),'Another hospital');
    await picker.click();
    await search.fill('Help me choose');
    await search.press('Escape');
    assert.match(await picker.textContent(),/Another hospital/);
    assert.equal(await dropdown.count(),0);
    await picker.click();
    await search.fill('Help me choose');
    await search.press('Enter');
    assert.match(await picker.textContent(),/Help me choose/);
    assert.equal(bookingCalls,0,'selection and search must not submit an appointment');
    await page.locator('input[name="city"]').fill('Pune');
    await page.locator('input[name="preferredDate"]').fill(new Date(Date.now()+7*864e5).toISOString().slice(0,10));
    await patient.fill('QA Synthetic');
    await page.locator('input[name="mobile"]').fill('919999999999');
    await page.locator('#ay-consent').check();
    const opened=context.waitForEvent('page');
    await page.getByRole('button',{name:'Submit request',exact:true}).click();
    const signIn=await opened;
    await signIn.waitForURL(url=>url.pathname.replace(/\/$/,'')==='/auth'&&url.searchParams.get('return')===path,{waitUntil:'domcontentloaded'});
    assert.equal(await page.getByRole('heading',{name:'Sign in to submit your request',exact:true}).count(),0,'No intermediate sign-in prompt unless the browser blocks opening a tab');
    assert.equal(await signIn.evaluate(()=>window.opener===null),true,'The sign-in tab must not have access to the patient form');
    assert.equal(await patient.inputValue(),'QA Synthetic','the form stays filled while signing in');
    assert.equal(new URL(page.url()).pathname,path);
    assert.equal(bookingCalls,0);
    await page.screenshot({path:join(out,engine+'-arogya-signin-at-submit.png')});
    console.log(JSON.stringify({engine,appointmentGate:true,signInAtSubmit:true,syntheticOnly:true}));
  } finally {await context.close();}
}
async function verifyPaidRequestJourney(amendment = false) {
  await withIsolatedBrowser(async browser => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 }, serviceWorkers: 'block', acceptDownloads: true, ignoreHTTPSErrors:snapshot||localReceipt,
    });
    const service = amendment ? 'f005' : 'f004';
    const serviceTitle = amendment ? 'Request Amendment' : 'Submit Request';
    const sku = amendment ? 'RAM5Q8K4' : 'RSR7M2P9';
    const actionPrefix = amendment ? 'request-amendment-web-' : 'request-service-web-';
    const noteLabel = amendment ? 'Change requested' : 'Note';
    const draftHeading = amendment ? 'Request Amendment' : 'Add a note';
    const receivedHeading = amendment ? 'Amendment received' : 'Request received';
    const anotherLabel = amendment ? 'Submit another amendment' : 'Submit another request';
    const priceChanged = amendment ? 'Price changed. Enter the amendment again.' : 'Price changed. Enter a new note.';
    const amount = amendment ? 29099 : 10968;
    // Compare the captured synthetic quote, not an old hardcoded display price.
    const expectedPaidAmount = (amount / 100).toFixed(2);
    const payLabel = 'Checkout';
    const serviceContext = amendment ? { serviceCode: 'REQUEST_AMENDMENT' } : {};
    const number = 'WD-ORD-7ZTSG8X7', reference = (amendment ? 'WD-AMD-' : 'WD-SR-') + 'AB1234CD', requestKey = 'a'.repeat(32);
    const selection = '#action=' + (amendment ? 'request-amendment' : 'submit-request') + '&order=' + number;
    const legacyRequestPath = '/checkout/#order=' + number + (amendment ? '&service=request-amendment' : '');
    const requestPath = '/orders/request/' + selection;
    const freshKey = 'b'.repeat(32), secondKey = 'c'.repeat(32), thirdKey = 'd'.repeat(32);
    const paidReference = 'WD-PAY-FIXTURE', paidReference2 = 'WD-PAY-FIXTURE2', reference2 = (amendment ? 'WD-AMD-' : 'WD-SR-') + 'DC1234BA';
    const options = { keyId: 'rzp_test_fixture', orderId: 'order_'+service+'Fixture', amountPaise: amount,
      currency: 'INR', paymentAttemptId: 'qa-'+service+'-attempt' };
    const options2 = { ...options, orderId: 'order_'+service+'Fixture2', paymentAttemptId: 'qa-'+service+'-attempt2' };
    // Synthetic, reconciled quote values only; production prices remain server-owned.
    const requestQuote = { orderNumber: number, currency: 'INR', totalPayablePaise: amount,
      ...(amendment ? { itemSubtotalPaise: 19900, supplyGstPaise: 3582, delightPaise: 117,
        expressPaise: 4900, convenienceFeePaise: 707, convenienceGstPaise: 127 }
        : { itemSubtotalPaise: 4900, supplyGstPaise: 882, delightPaise: 28, expressPaise: 4900,
          convenienceFeePaise: 266, convenienceGstPaise: 48 }) };
    assert.equal(requestQuote.itemSubtotalPaise + requestQuote.supplyGstPaise - requestQuote.delightPaise + requestQuote.expressPaise + requestQuote.convenienceFeePaise + requestQuote.convenienceGstPaise, amount, 'Synthetic request quote reconciles exactly');
    let phase = 'idle', prepares = 0, verifies = 0, rechecks = 0, resumes = 0, quotes = 0, invoiceReads = 0, refusals = 0;
    let archiveMode = '', archiveReads = [];
    const linkedFixture=[{referenceId:'WD-PAY-LINKEDSUB',orderNumber:'WD-ORD-ABC23457',createdAt:1700001000,paidAt:1700000999,amountPaise:8067,currency:'INR',service:'Subscribe'},{referenceId:'WD-PAY-LINKEDCNT',orderNumber:'WD-ORD-ABC23458',createdAt:1700002000,paidAt:1700001999,amountPaise:30000,currency:'INR',service:'Contribute'}];
    const archiveUrl = new URL('/qa-fixture/archive-invoice.png?X-Amz-Signature=synthetic-only', origin).href;
    const archivePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1sAAAAASUVORK5CYII=', 'base64');
    let activeKey = requestKey, activeOptions = options, retryAllowed = false;
    const state = () => ({ ...serviceContext, state: phase, orderNumber: number, ...(phase === 'idle' ? {} : { requestKey: activeKey }),
      ...(phase === 'pending' ? { amountPaise: amount, resumeAvailable: retryAllowed, supportReference: 'WD-PAY-FIXTURE' } : {}),
      ...(phase === 'saving' ? { amountPaise: amount } : {}),
      ...(phase === 'received' ? { canSubmitAnother: true, amountPaise: amount } : {}) });
    try {
      if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*', socket => socket.close());
      await context.addInitScript(() => {
        if (sessionStorage.getItem('qa-sign-in')==='yes') localStorage.setItem('wecare.customer.sessionHint',
          JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false}));
      });
      await context.route('**/*', async route => {
        const req = route.request(), url = new URL(req.url()), method = req.method();
        if (url.href === 'https://checkout.razorpay.com/v1/checkout.js') {
          return route.fulfill({ contentType: 'application/javascript', body:
            'window.Razorpay=class{constructor(o){if(o.timeout!==900||o.retry?.enabled!==false)throw new Error("SINGLE_PAYMENT_WINDOW_REQUIRED");this.o=o;}on(){}open(){window.fixtureOrder=this.o.order_id;window.fixtureOpen=(window.fixtureOpen||0)+1;window.fixtureDismiss=()=>this.o.modal.ondismiss();window.fixtureCapture=()=>this.o.handler({razorpay_order_id:this.o.order_id,razorpay_payment_id:"pay_fixture",razorpay_signature:"fixture-only"});}};' });
        }
        if (method === 'OPTIONS' && isFixtureApi(url)) return route.fulfill({ status: 204, headers: cors });
        if (url.origin !== origin.origin && !isFixtureApi(url)) return route.abort();
        if (url.pathname === '/auth/state' && method === 'GET') return json(route,
          { phase: 'code', csrf: 'qa-csrf', website: true, returnPath: '/orders/', destination: 'synthetic fixture' });
        if (url.pathname === '/auth/step' && method === 'POST') return json(route, { redirect: '/orders/' });
        if (url.pathname === '/api/ecommerce/customer-session' && method === 'POST') return json(route,
          { accessToken: 'qa-only-not-a-real-token', expiresAt: Date.now()+3600000 });
        if (url.pathname === '/api/ecommerce/prepare-checkout' && method === 'POST' && req.postDataJSON().action === 'profile') return json(route,profile);
        if (url.pathname === '/api/customer/profile' && method === 'POST') return json(route,profile);
        if (url.pathname === '/api/ecommerce/my-orders' && method === 'POST') return json(route, { orders: [{
          orderNumber: number, referenceId: 'qa-order-ref', createdAt: 1700000000,
          amountPaise: 30000, currency: 'INR', currencyUnexpected: false, status: 'captured',
        }], cursor: '' });
        if (url.pathname === '/api/ecommerce/my-invoice' && method === 'POST') {
          if (archiveMode) {
            const payload=req.postDataJSON();
            const linked=linkedFixture.find(row=>row.referenceId===payload.referenceId);
            if(linked) {
              assert.deepEqual(payload,{referenceId:linked.referenceId,createdAt:linked.createdAt,format:'png'});
              archiveReads.push(linked.referenceId);
            } else {
              const expectedRef = ['', paidReference2, paidReference][archiveReads.length];
              assert.notEqual(expectedRef, undefined);
              assert.deepEqual(payload, {referenceId:'qa-order-ref',createdAt:1700000000,format:'png',
                ...(expectedRef ? {serviceReferenceId:expectedRef} : {})});
              archiveReads.push(expectedRef);
            }
            return json(route, archiveMode === 'missing' && archiveReads.length === 3
              ? {available:false} : {available:true,url:archiveUrl});
          }
          const expectedRef = invoiceReads === 0 ? paidReference : paidReference2;
          assert.deepEqual(req.postDataJSON(), { referenceId: 'qa-order-ref', createdAt: 1700000000,
            format: 'png', serviceReferenceId: expectedRef });
          invoiceReads++;
          return json(route, invoiceReads === 1 ? { available: false } : { available: true, url: invoiceUrl });
        }
        if (url.href === archiveUrl && method === 'GET') {
          assert.equal(req.headers().authorization, undefined);
          return route.fulfill({status:200,contentType:'image/png',headers:{'cache-control':'no-store'},body:archivePng});
        }
        if (url.href === invoiceUrl && method === 'GET') {
          if(snapshot||localReceipt)return route.continue({url:markerUrl});
          return route.fulfill({status:200,headers:{'content-type':'text/plain','content-disposition':'attachment; filename="synthetic-checkout-fixture.txt"'},body:'SYNTHETIC CHECKOUT QA ONLY - NOT AN INVOICE'});
        }
        if (url.pathname === '/api/ecommerce/verify-callback' && method === 'POST') {
          assert.equal(req.postDataJSON().razorpay_order_id, activeOptions.orderId);
          verifies++; phase = verifies === 1 ? 'saving' : 'received';
          return json(route, { status: 'VERIFIED_PAID' });
        }
        if (url.pathname === '/api/ecommerce/checkout' && method === 'POST') {
          const body = req.postDataJSON();
          if (body.action === 'customer-dues-list') {
            assert.deepEqual(body,{action:'customer-dues-list'});
            return json(route,{invoices:[]});
          }
          if(body.action==='request-linked-receipts') {
            assert.deepEqual(body,{action:'request-linked-receipts',orderNumber:number});
            return json(route,{orderNumber:number,linkedReceipts:linkedFixture,complete:true});
          }
          if (body.action === 'request-service-web-summaries') {
            assert.deepEqual(body.orderNumbers, [number]);
            const saved = [ { reference, paidReference }, { reference: reference2, paidReference: paidReference2 } ].slice(0, verifies);
            const track={reference:'WD-TRK-'+'A'.repeat(24),status:'in_progress',active:true,createdAt:1700007200,updatedAt:1700007200,updates:[{text:'Synthetic shipment reply from Workspace.',postedAt:1700007300}]};
            return json(route, { requestsByOrder: { [number]: [track,...saved.map((row,index) => ({
              reference: row.reference, status: 'in_progress', active: true, createdAt: 1700000000+index,
              updatedAt: 1700003600+index, updates: [{ text: 'We are reviewing your request.', postedAt: 1700003600+index }],
            })).reverse()] }, servicePaymentsByOrder: { [number]: saved.map((row,index) => ({
              referenceId: row.paidReference, sku, currency: 'INR', amountPaise: amount,
              paidAt: 1700000000+index, requestReference: row.reference, saved: true,
            })).reverse() } });
          }
          if (body.action === 'drop-docs-web-history') {
            assert.equal(body.orderNumber,number);
            return json(route,{contract:'F003-website-v1',orderNumber:number,documents:[],responses:[],cursor:''});
          }
          assert.equal(body.selectedOrderNumber, number);
          if (body.action === actionPrefix+'status') {
            if (body.reconcile && phase === 'pending') {
              rechecks++;
              return json(route, { ...state(), paymentCheck: retryAllowed ? 'not_captured' : 'recent' });
            }
            return json(route, state());
          }
          if (body.action === actionPrefix+'quote') {
            quotes++;
            return json(route, { ...serviceContext, quote: requestQuote, requestKey: verifies === 0 ? requestKey
              : verifies === 1 ? (refusals ? secondKey : freshKey) : thirdKey });
          }
          if (body.action === actionPrefix+'prepare') {
            assert.equal(body.expectedTotalPaise, amount);
            if (amendment) assert.equal(body.existingRequest, 'WD-SR-ABCDEF12');
            else assert.ok(!('existingRequest' in body));
            if (body.requestKey === freshKey) {
              assert.equal(body.note, 'Refused synthetic draft');
              refusals++;
              return json(route, { error: 'SERVICE_PRICE_CHANGED' }, 409);
            }
            assert.equal(body.requestKey, verifies === 0 ? requestKey : secondKey);
            assert.equal(body.note, verifies === 0 ? 'Synthetic request' : 'Second synthetic request');
            activeKey = body.requestKey;
            activeOptions = verifies === 0 ? options : options2;
            prepares++; phase = 'pending';
            return json(route, { ...state(), options: activeOptions });
          }
          if (body.action === actionPrefix+'resume') {
            assert.equal(body.requestKey, activeKey);
            assert.equal(body.expectedTotalPaise, amount);
            resumes++;
            return json(route, { ...state(), options: activeOptions, paymentCheck: 'not_captured' });
          }
          return json(route, { error: 'UNEXPECTED_F004_ACTION' }, 400);
        }
        if (method === 'GET' && allowedStatic(url)) return loadStatic(route);
        return route.abort();
      });
      const page = await context.newPage();
      await page.goto(new URL(legacyRequestPath, origin).href, { waitUntil: 'domcontentloaded' });
      await page.locator('#auth-code').waitFor();
      assert.equal(new URL(page.url()).hash, selection);
      await page.evaluate(() => {sessionStorage.setItem('qa-sign-in','yes');localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false}));});
      await page.locator('#auth-code').fill('000000');
      await page.getByRole('button', { name: 'Verify', exact: true }).click();
      await page.getByRole('region',{name:'Customer details',exact:true}).getByRole('button',{name:'Save & continue',exact:true}).click();
      await page.waitForURL(url => url.pathname === '/orders/request/' && url.hash === selection);
      await page.getByRole('textbox', { name: noteLabel }).fill('Synthetic request');
      await page.getByText('GST', { exact: true }).waitFor();
      assert.equal(await page.getByText('GST', { exact: true }).count(), 1);
      const form = page.locator('.sr-form');
      const payButton = form.getByRole('button', { name: payLabel, exact: true });
      await form.getByText(sku, { exact: true }).waitFor();
      assert.equal(await page.locator('h1.rh-head .rh-head-line').first().textContent(),'Your request, ready to');
      assert.equal(await page.locator('h1').count(),1,'One Home-style page headline');
      assert.equal(await page.locator('.rh-shell.uses-home-rhythm').count(),1);
      assert.equal(await form.locator('.receipt-items li > span').count(),0,'No duplicate item price');
      assert.deepEqual(await form.locator('.receipt-charges dt').allTextContents(),['Items Subtotal','Delight','Express','Convenience Fee','GST','Amount payable']);
      assert.equal(await payButton.count(),1);
      if (amendment) {
        const existing = form.getByRole('textbox', { name: 'Existing request' });
        assert.equal(await existing.getAttribute('maxlength'), '100');
        assert.equal(await form.getByRole('textbox', { name: noteLabel }).getAttribute('maxlength'), '300');
        assert.equal(await payButton.isEnabled(), false);
        await existing.fill('WD-SR-ABCDEF12');
      }
      assert.equal(await form.getByRole('button', { name: 'Cancel', exact: true }).count(), 0);
      assert.equal(await form.getByText('Secure website payment', { exact: true }).count(), 0);
      assert.equal(await form.getByText('A request is created only after confirmed payment.', { exact: false }).count(), 0);
      const formStyle = await form.evaluate(el => {
        const s = getComputedStyle(el), title = getComputedStyle(el.querySelector('.sr-title'));
        return { maxWidth:s.maxWidth, border:s.borderTopWidth, background:s.backgroundColor, radius:s.borderTopLeftRadius, shadow:s.boxShadow, font:s.fontFamily,
          bodySize:s.fontSize, sectionSize:title.fontSize, sectionToken:s.getPropertyValue('--public-mobile-section-size').trim() };
      });
      assert.equal(formStyle.border, '0px', 'Request task panel has no perimeter border');
      assert.equal(formStyle.background, 'rgba(0, 0, 0, 0)');
      assert.equal(formStyle.radius, '0px');
      assert.equal(formStyle.shadow, 'none');
      assert.match(formStyle.font, /Inter/i);
      assert.equal(formStyle.bodySize, '22px','Request panel uses the approved 390px narrative scale');
      assert.ok(Math.abs(parseFloat(formStyle.sectionSize)-31.2)<0.06,'Request section uses the approved 390px section scale: '+formStyle.sectionSize);
      assert.equal(await payButton.evaluate(el => getComputedStyle(el).borderRadius), '13px');
      assert.equal(await payButton.evaluate(el => getComputedStyle(el).fontSize), '18px','Request CTA uses the approved 390px action scale (--public-enlarged-cta-size)');
      assert.equal(await payButton.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(209, 244, 112)');
      assert.equal(await payButton.evaluate(el => getComputedStyle(el).color), 'rgb(26, 58, 42)');
      assert.ok(await payButton.evaluate(el => el.getBoundingClientRect().height >= 54));
      // Both forms use the exact Requests menu glyph, optical crop and fill mode.
      const serviceIcon = form.locator('.sr-service-icon');
      assert.equal(await serviceIcon.getAttribute('viewBox'), navIconViewBox(serviceTitle));
      assert.equal(await serviceIcon.locator('path').getAttribute('d'), NAV_ICON_PATHS[serviceTitle]);
      assert.equal(await serviceIcon.evaluate(el => el.classList.contains('sr-service-icon-fill')), FILLED_NAV_ICON_LABELS.has(serviceTitle));
      const fields = [form.getByRole('textbox', { name: noteLabel })];
      if (amendment) fields.push(form.getByRole('textbox', { name: 'Existing request' }));
      for (const field of fields) {
        // Shared V4 integrated field (see verify_public_design_reference.mjs): the
        // [data-public-integrated-field] frame owns fill and focus ring; the native
        // control is transparent, has no inner perimeter and shows the growing underline.
        assert.equal(await field.evaluate(el => el.parentElement.matches('.public-outlined-field[data-public-integrated-field]')), true, 'Request field sits in the shared integrated frame');
        const frameStyle = el => {
          const w = el.closest('[data-public-integrated-field]'), s = getComputedStyle(el), f = getComputedStyle(w), l = getComputedStyle(w.querySelector('label')), r = el.getBoundingClientRect();
          return { widths:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth], font:s.fontSize, bg:s.backgroundColor, shadow:s.boxShadow, outline:s.outlineStyle, image:s.backgroundImage, size:s.backgroundSize, width:r.width, height:r.height,
            frameWidths:[f.borderTopWidth,f.borderRightWidth,f.borderBottomWidth,f.borderLeftWidth], frameBg:f.backgroundColor, frameRadius:f.borderTopLeftRadius, frameShadow:f.boxShadow, frameOutline:f.outlineStyle, frameOutlineWidth:f.outlineWidth, frameOutlineColor:f.outlineColor, labelBg:l.backgroundColor };
        };
        const geometry = await field.evaluate(el => ({ width:el.getBoundingClientRect().width,height:el.getBoundingClientRect().height }));
        await field.focus();
        await page.waitForFunction(el => getComputedStyle(el.closest('[data-public-integrated-field]')).backgroundColor === 'rgb(235, 245, 210)', await field.elementHandle());
        await page.waitForFunction(el=>getComputedStyle(el).backgroundSize==='24px 2px',await field.elementHandle());
        const style = await field.evaluate(frameStyle);
        assert.deepEqual(style.widths, ['0px','0px','0px','0px'], 'Integrated field has no duplicate inner perimeter');
        assert.equal(style.font, '18px','Request fields use the approved 390px form scale');
        assert.equal(style.shadow, 'none');
        assert.equal(style.outline, 'none');
        assert.equal(style.bg, 'rgba(0, 0, 0, 0)', 'Native control shares its integrated frame');
        assert.match(style.image,/linear-gradient/);
        assert.equal(style.frameBg, 'rgb(235, 245, 210)');
        assert.equal(style.frameRadius, '13px');
        assert.deepEqual(style.frameWidths, ['0px','0px','0px','0px'], 'Integrated frame uses its focus ring, not a border');
        assert.equal(style.frameShadow, 'none');
        assert.equal(style.frameOutline, 'solid');assert.equal(style.frameOutlineWidth,'2px');assert.equal(style.frameOutlineColor,'rgb(209, 244, 112)');
        assert.equal(style.labelBg, 'rgb(209, 244, 112)', 'Connected label shares the focus state');
        assert.ok(Math.abs(style.width-geometry.width)<=1 && Math.abs(style.height-geometry.height)<=1,'Focus must not change field geometry');
        await field.blur();
        await page.waitForFunction(el => getComputedStyle(el.closest('[data-public-integrated-field]')).backgroundColor === 'rgb(243, 249, 224)', await field.elementHandle());
        await page.waitForFunction(el=>getComputedStyle(el).backgroundSize==='0px 2px',await field.elementHandle());
        const resting = await field.evaluate(frameStyle);
        assert.equal(resting.frameOutline, 'none', 'Normal focus ring clears on blur');
        assert.equal(resting.outline, 'none');
        assert.deepEqual(resting.widths, ['0px','0px','0px','0px']);
        assert.equal(resting.frameBg, 'rgb(243, 249, 224)');
        assert.deepEqual(resting.frameWidths, ['0px','0px','0px','0px']);
        assert.equal(resting.shadow, 'none');
        assert.equal(resting.frameShadow, 'none');
      }
      const borderedParts = await form.locator('.sr-mark,.sr-pricing,.receipt-items li,.receipt-charges > div:not(.receipt-total),.sr-action').evaluateAll(els => els.map(el => {
        const s = getComputedStyle(el);
        return [s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth];
      }));
      for (const widths of borderedParts) assert.deepEqual(widths, ['0px','0px','0px','0px']);
      const receiptBorders=await form.locator('.receipt-items,.receipt-total').evaluateAll(nodes=>nodes.map(el=>{const s=getComputedStyle(el);return [s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth]}));
      assert.deepEqual(receiptBorders,[['1px','0px','1px','0px'],['1px','0px','0px','0px']],'Only quiet receipt separators are added');
      await page.screenshot({ path: join(out, engine+'-'+service+'-single-screen.png') });
      await payButton.click();
      await page.waitForFunction(() => window.fixtureOpen === 1);
      const automaticRecheck = page.waitForResponse(response => {
        const req = response.request();
        if (req.method() !== 'POST' || new URL(req.url()).pathname !== '/api/ecommerce/checkout') return false;
        const body = req.postDataJSON();
        return body?.action === actionPrefix+'status' && body.reconcile === true;
      }, { timeout: 20000 });
      await page.evaluate(() => window.fixtureDismiss());
      await automaticRecheck;
      await page.getByRole('heading', { name: 'Verifying payment', exact: true }).waitFor();
      await page.getByText('WD-PAY-FIXTURE', { exact: true }).waitFor();
      await page.waitForFunction(() => window.fixtureOpen === 1);
      // The provider read happens without a customer action. A different tab
      // may read the existing attempt but cannot initiate a duplicate charge.
      const second = await context.newPage();
      await second.goto(new URL(requestPath, origin).href, { waitUntil:'domcontentloaded' });
      await second.getByRole('heading', { name: 'Verifying payment', exact: true }).waitFor();
      for (const candidate of [page, second]) {
        assert.equal(await candidate.getByRole('button',{name:/^Pay/}).count(),0);
        assert.equal(await candidate.getByRole('button', { name: /Check status|Check payment status|Continue payment|Refresh request status/ }).count(), 0);
        assert.equal(await candidate.getByRole('button', { name: payLabel, exact: true }).count(), 0);
      }
      await second.close();
      assert.equal(await page.evaluate(() => window.fixtureOrder), options.orderId);
      // Reopen the original provider order through the explicit recovery action,
      // never by preparing a replacement order.
      assert.equal(resumes,0);
      retryAllowed=true;
      await page.getByRole('button', { name: 'Pay ₹'+expectedPaidAmount, exact: true }).click();
      await page.waitForFunction(() => window.fixtureOpen === 2);
      assert.equal(await page.evaluate(() => window.fixtureOrder), options.orderId);
      assert.equal(prepares, 1);
      assert.equal(resumes, 1);
      await page.evaluate(() => window.fixtureCapture());
      await page.getByRole('heading', { name: 'Saving request', exact: true }).waitFor();
      assert.match(await page.locator('.sr-recovery').innerText(), /Amount paid/);
      assert.ok((await page.locator('.sr-recovery').innerText()).includes(expectedPaidAmount));
      assert.equal(await page.getByRole('button', { name: payLabel, exact: true }).count(), 0);
      phase = 'received';
      await page.getByRole('heading', { name: receivedHeading, exact: true }).waitFor();
      assert.equal(new URL(page.url()).pathname, '/orders/request/');
      await page.getByRole('heading', { name: 'Price breakdown', exact: true }).waitFor();
      await page.getByText('Amount paid', { exact: true }).waitFor();
      assert.ok((await page.locator('.receipt-total').innerText()).includes(expectedPaidAmount));
      // Reopening the same checkout after a durable capture must show the stored
      // paid amount, not silently open a new payable draft. No live provider call.
      const receiptPage = await context.newPage();
      try {
        await receiptPage.goto(new URL(requestPath, origin).href, { waitUntil:'domcontentloaded' });
        await receiptPage.getByRole('heading', { name: receivedHeading, exact: true }).waitFor();
        const reopened = receiptPage.locator('.sr-recovery');
        assert.match(await reopened.innerText(), /Amount paid/);
        assert.ok((await reopened.innerText()).includes(expectedPaidAmount));
        assert.equal(await receiptPage.getByRole('button', { name: payLabel, exact: true }).count(), 0);
        assert.equal(await receiptPage.getByRole('button', { name: anotherLabel, exact: true }).count(), 1);
        assert.equal(prepares, 1);
      } finally { await receiptPage.close(); }
      // A durable paid request unlocks an explicit fresh draft even while the staff request remains open.
      await page.getByRole('button', { name: anotherLabel, exact: true }).click();
      await page.getByRole('heading', { name: draftHeading, exact: true }).waitFor();
      assert.equal(await page.getByRole('textbox', { name: noteLabel }).inputValue(), '');
      await page.getByText('GST', { exact: true }).waitFor();
      assert.ok(quotes >= 2);
      assert.equal(await page.getByRole('button', { name: payLabel, exact: true }).isEnabled(), false);
      // A definitive pre-payment refusal expires the draft without opening a modal.
      if (amendment) {
        const existing = page.getByRole('textbox', { name: 'Existing request' });
        assert.equal(await existing.inputValue(), '');
        await existing.fill('WD-SR-ABCDEF12');
      }
      await page.getByRole('textbox', { name: noteLabel }).fill('Refused synthetic draft');
      await page.getByRole('button', { name: payLabel, exact: true }).click();
      await page.getByText(priceChanged, { exact: true }).waitFor();
      assert.equal(await page.getByRole('textbox', { name: noteLabel }).inputValue(), '');
      assert.equal(await page.evaluate(() => window.fixtureOpen), 2);
      await page.getByText('GST', { exact: true }).waitFor();
      if (amendment) {
        const existing = page.getByRole('textbox', { name: 'Existing request' });
        assert.equal(await existing.inputValue(), '');
        await existing.fill('WD-SR-ABCDEF12');
      }
      await page.getByRole('textbox', { name: noteLabel }).fill('Second synthetic request');
      await page.getByRole('button', { name: payLabel, exact: true }).click();
      await page.waitForFunction(() => window.fixtureOpen === 3);
      assert.equal(await page.evaluate(() => window.fixtureOrder), options2.orderId);
      await page.evaluate(() => window.fixtureCapture());
      await page.getByRole('heading', { name: receivedHeading, exact: true }).waitFor();
      await page.getByRole('button', { name: anotherLabel, exact: true }).click();
      await page.getByRole('heading', { name: draftHeading, exact: true }).waitFor();
      assert.equal(await page.getByRole('textbox', { name: noteLabel }).inputValue(), '');
      // Leaving a local, unpaid draft via site navigation creates no attempt.
      assert.equal(await page.locator('.sr-form').getByRole('button', { name: 'Cancel', exact: true }).count(), 0);
      await page.goto(new URL('/orders/', origin).href, { waitUntil:'domcontentloaded' });
      await page.getByText('View request', { exact: true }).click();
      await page.locator('.order-requests').getByText(reference, { exact: true }).waitFor();
      await page.getByText('We are reviewing your request.', { exact: true }).first().waitFor();
      await page.locator('.order-requests').getByText(reference2, { exact: true }).waitFor();
      await page.getByRole('button',{name:'More actions for '+number,exact:true}).click();
      await page.getByRole('dialog',{name:'Order actions'}).locator('.orm-item').filter({has:page.getByText('View Response',{exact:true})}).click();
      const responses=page.locator('.osf-frame').filter({has:page.getByRole('heading',{name:'Read your replies',exact:true})});
      await responses.getByText('Synthetic shipment reply from Workspace.',{exact:true}).waitFor();
      await responses.getByText('WD-TRK-'+'A'.repeat(24),{exact:true}).waitFor();
      assert.ok(await responses.getByText('Track',{exact:true}).isVisible());
      assert.ok(await responses.getByText(reference2,{exact:true}).isVisible());
      await responses.getByRole('button',{name:'Done',exact:true}).click();
      await responses.waitFor({state:'detached'});
      await page.waitForURL(url=>url.pathname==='/orders/');
      const paidRows = page.locator('.ord-service-row');
      await paidRows.nth(1).waitFor();
      assert.equal(await paidRows.count(), 2);
      for (const row of await paidRows.all()) {
        assert.equal(await row.getByText(number, { exact: true }).count(), 1);
        assert.equal(await row.getByText('Paid', { exact: true }).count(), 1);
        assert.ok((await row.innerText()).includes(expectedPaidAmount));
      }
      const requestMenu=page.getByRole('dialog',{name:'Order actions'});
      await paidRows.filter({ hasText: reference }).locator('.orm-more').click();
      await requestMenu.getByRole('button', { name: 'Download request receipt', exact:true }).click();
      const firstInvoice=page.getByRole('region',{name:'Choose receipts'});
      await firstInvoice.getByRole('button',{name:'Download receipt',exact:true}).click();
      await firstInvoice.getByText('This receipt is not available yet. Check again later.',{exact:true}).waitFor();
      assert.equal(invoiceReads, 1);
      assert.equal(new URL(page.url()).pathname,'/orders/request/');
      await firstInvoice.getByRole('button',{name:'Cancel',exact:true}).click();
      await page.waitForURL(url=>url.pathname==='/orders/');
      await paidRows.filter({hasText:reference2}).locator('.orm-more').click();
      await requestMenu.getByRole('button',{name:'Download request receipt',exact:true}).click();
      const secondInvoice=page.getByRole('region',{name:'Choose receipts'});
      await secondInvoice.getByRole('checkbox',{name:new RegExp(reference2)}).waitFor();
      assert.ok(await secondInvoice.getByRole('checkbox',{name:new RegExp(reference2)}).isChecked());
      const downloaded = page.waitForEvent('download', { timeout: 20000 });
      await secondInvoice.getByRole('button',{name:'Download receipt',exact:true}).click();
      const attachment = await downloaded;
      assert.equal(attachment.suggestedFilename(), 'synthetic-checkout-fixture.txt');
      assert.equal(invoiceReads, 2);
      await secondInvoice.getByRole('button',{name:'Cancel',exact:true}).click();
      await page.waitForURL(url=>url.pathname==='/orders/');
      // One action: original and both owner-scoped service invoices, never a partial archive.
      await page.getByRole('button',{name:'More actions for '+number,exact:true}).click();
      const nestedInvoices=requestMenu.getByRole('group',{name:'Receipts',exact:true});
      assert.equal(await nestedInvoices.locator('.orm-title').filter({hasText:serviceTitle+' receipt'}).count(),2,'Every paid request gets its own nested invoice item');
      assert.equal(await nestedInvoices.getByText(reference2,{exact:false}).count(),1);
      assert.equal(await nestedInvoices.getByText(reference,{exact:false}).count(),1);
      await nestedInvoices.getByRole('button',{name:'Download all receipts (ZIP)',exact:true}).click();
      const chooser = page.getByRole('region',{name:'Choose receipts'});
      const archiveButton = chooser.getByRole('button', {name:'Download all receipts (ZIP)',exact:true});
      archiveMode = 'missing';
      let unexpectedDownloads = 0;
      const countDownload = () => { unexpectedDownloads++; };
      page.on('download', countDownload);
      await archiveButton.click();
      await chooser.getByText('Not all receipts are available yet. Download available receipts individually.',{exact:true}).waitFor();
      assert.deepEqual(archiveReads,['',paidReference2,paidReference]);
      assert.equal(unexpectedDownloads,0);
      page.off('download',countDownload);
      archiveMode = 'complete';
      archiveReads = [];
      const bundleEvent = page.waitForEvent('download',{timeout:20000});
      await archiveButton.click();
      const bundle = await bundleEvent;
      assert.equal(bundle.suggestedFilename(),'receipts-'+number+'.zip');
      const zip = await readFile(await bundle.path());
      let at = 0;
      const entries = [];
      while (zip.readUInt32LE(at) === 0x04034b50) {
        assert.equal(zip.readUInt16LE(at+8),0);
        const size = zip.readUInt32LE(at+18), nameSize = zip.readUInt16LE(at+26), extra = zip.readUInt16LE(at+28);
        const dataAt = at+30+nameSize+extra;
        entries.push(zip.subarray(at+30,at+30+nameSize).toString());
        assert.deepEqual(zip.subarray(dataAt,dataAt+size),archivePng);
        at = dataAt+size;
      }
      assert.deepEqual(entries,['invoice-'+number+'.png','invoice-'+number+'-'+paidReference2+'.png','invoice-'+number+'-'+paidReference+'.png',...linkedFixture.map(row=>'invoice-'+row.orderNumber+'-'+row.referenceId+'.png')]);
      // Selected receipts use exactly the same verified archive rail, but omit
      // unselected grants. No download begins from selection alone.
      await chooser.getByRole('checkbox',{name:new RegExp(reference2)}).check();
      archiveReads = [];
      const selectionDownload=page.waitForEvent('download',{timeout:20000});
      await chooser.getByRole('button',{name:'Download selected receipts (ZIP)',exact:true}).click();
      assert.equal((await selectionDownload).suggestedFilename(),'receipts-'+number+'.zip');
      assert.deepEqual(archiveReads,['',paidReference2]);
      assert.equal(zip.readUInt32LE(zip.length-22),0x06054b50);
      assert.equal(zip.readUInt16LE(zip.length-12),5);
      assert.equal(zip.readUInt32LE(zip.length-6),at);
      assert.deepEqual(archiveReads,['',paidReference2]);
      await chooser.getByRole('checkbox',{name:/Order receipt/}).uncheck();
      await chooser.getByRole('checkbox',{name:new RegExp(reference2)}).uncheck();
      await chooser.getByRole('checkbox',{name:/Subscribe receipt/}).check();
      await chooser.getByRole('checkbox',{name:/Contribute receipt/}).check();
      archiveReads=[];
      const linkedBundle=page.waitForEvent('download',{timeout:20000});
      await chooser.getByRole('button',{name:'Download selected receipts (ZIP)',exact:true}).click();
      assert.equal((await linkedBundle).suggestedFilename(),'receipts-'+number+'.zip');
      assert.deepEqual(archiveReads,linkedFixture.map(row=>row.referenceId));
      archiveMode = '';
      await chooser.getByRole('button', { name: 'Cancel', exact: true }).click();
      await page.goto(new URL(requestPath, origin).href, { waitUntil:'domcontentloaded' });
      await page.getByRole('heading', { name: receivedHeading, exact: true }).waitFor();
      assert.match(await page.locator('.sr-recovery').innerText(), /Amount paid/);
      assert.ok((await page.locator('.sr-recovery').innerText()).includes(expectedPaidAmount));
      await page.getByRole('button', { name: anotherLabel, exact: true }).click();
      await page.getByRole('heading', { name: draftHeading, exact: true }).waitFor();
      assert.equal(await page.getByRole('textbox', { name: noteLabel }).inputValue(), '');
      assert.equal(prepares, 2);
      assert.equal(verifies, 2);
      assert.equal(refusals, 1);
      assert.ok(rechecks >= 1);
      await page.screenshot({ path: join(out, engine+'-'+service+'-paid-history.png') });
      console.log(JSON.stringify({ engine, service, f004: !amendment, f005: amendment, prepares, verifies, refusals, rechecks, quotes, invoiceReads, syntheticInvoiceDownloaded: true, syntheticArchiveDownloaded: true, syntheticOnly: true }));
    } finally { await context.close(); }
  });
}
async function verifyAccountRecovery() {
  return withIsolatedBrowser(async browser => {
    const first = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',ignoreHTTPSErrors:snapshot||localReceipt});
    const second = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',ignoreHTTPSErrors:snapshot||localReceipt,acceptDownloads:true});
    const recoveryAttempt='qa-recovery-attempt', providerOrder='order_fixtureRecovery', recoveryNumber='WD-ORD-QA0002';
    const authToken='qa-recovery-only-token', invoiceReference='qa-recovery-reference';
    let active=false, paid=false, resumed=0, prepares=0, verifies=0, discoveries=0, invoiceReads=0;
    let discoveryOverride=null, ambiguous=false;
    const recoverySdk='window.Razorpay=class{constructor(o){if(o.timeout!==900||o.retry?.enabled!==false)throw new Error("SINGLE_PAYMENT_WINDOW_REQUIRED");this.o=o;window.__recoveryOptions={orderId:o.order_id,amount:o.amount};}on(){}open(){window.__recoveryOpen=(window.__recoveryOpen||0)+1;window.__recoveryDismiss=()=>this.o.modal.ondismiss();window.__recoveryCapture=()=>this.o.handler({razorpay_payment_id:"pay_fixtureRecovery",razorpay_order_id:"order_fixtureRecovery",razorpay_signature:"qa-signature"});}};';
    async function wire(context) {
      if (typeof context.routeWebSocket==='function') await context.routeWebSocket('**/*',socket=>socket.close());
      await context.addInitScript(() => localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false})));
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),method=req.method();
        if(url.href==='https://checkout.razorpay.com/v1/checkout.js') return route.fulfill({status:200,contentType:'application/javascript',body:recoverySdk});
        if(method==='OPTIONS'&&isFixtureApi(url)) return route.fulfill({status:204,headers:cors});
        if(method==='POST'&&isFixtureApi(url)){
          const body=req.postDataJSON();
          if(url.pathname==='/api/ecommerce/customer-session') return json(route,{accessToken:authToken,expiresAt:Date.now()+3600000});
          assert.equal(req.headers().authorization,'Bearer '+authToken);
          if(url.pathname==='/api/customer/profile'||body.action==='profile') return json(route,profile);
          if(url.pathname==='/api/ecommerce/prepare-checkout'){
            if(body.action==='quote') return json(route,quote(0));
            assert.equal(body.action,'prepare');
            assert.equal(body.expectedTotalPaise,amount);
            prepares++;
            if(active) return json(route,{status:'CHECKOUT_AMBIGUOUS',reason:'CUSTOMER_PAYMENT_IN_FLIGHT'},409);
            active=true;
            return json(route,{status:'CHECKOUT_OPTIONS_READY',paymentAttemptId:recoveryAttempt,options:{keyId:'rzp_test_fixture',orderId:providerOrder,amountPaise:amount,currency:'INR'}});
          }
          if(url.pathname==='/api/ecommerce/checkout/status'){
            if(body.action==='active-checkout'){
              assert.deepEqual(body,{action:'active-checkout'});discoveries++;
              return json(route,discoveryOverride || (active&&!paid?{state:'active',paymentAttemptId:recoveryAttempt}:{state:'idle'}));
            }
            assert.equal(body.paymentAttemptId,recoveryAttempt);
            if(body.action==='resume-checkout'){
              resumed++;
              // Authorization/pending check must not open a new payment window.
              if(resumed===1) { ambiguous=true; return json(route,{status:'CHECKOUT_AMBIGUOUS'}); }
              return json(route,{status:'CHECKOUT_OPTIONS_READY',options:{paymentAttemptId:recoveryAttempt,keyId:'rzp_test_fixture',orderId:providerOrder,amountPaise:amount,currency:'INR'}});
            }
            assert.equal(body.action,'status');
            const paymentState=paid?'SUCCESS':ambiguous?'VERIFYING':'RETRY_ALLOWED';
            return json(route,{attempt:{paymentState,status:paid?'PAYMENT_PAID':'PAYMENT_PENDING',orderNumber:paid?recoveryNumber:null,amountPaise:amount,currency:'INR',receipt:quote(0).quote,resumeAvailable:paymentState==='RETRY_ALLOWED',...(paid?{invoiceIdentity:{referenceId:invoiceReference,createdAt:1700000000}}:{})}});
          }
          if(url.pathname==='/api/ecommerce/verify-callback'){
            assert.equal(body.action,'verify');assert.equal(body.razorpay_order_id,providerOrder);assert.equal(body.razorpay_payment_id,'pay_fixtureRecovery');
            verifies++;paid=true;return json(route,{status:'VERIFIED_PAID',paymentAttemptId:recoveryAttempt});
          }
          if(url.pathname==='/api/ecommerce/my-invoice'){
            assert.equal(paid,true);assert.deepEqual(body,{referenceId:invoiceReference,createdAt:1700000000,format:'png'});
            invoiceReads++;return json(route,{available:true,url:invoiceUrl});
          }
          return json(route,{error:'UNEXPECTED_FIXTURE_ACTION'},400);
        }
        if(url.href===invoiceUrl&&method==='GET') {
          if(snapshot||localReceipt)return route.continue({url:markerUrl});
          return route.fulfill({status:200,headers:{'content-type':'text/plain','content-disposition':'attachment; filename="synthetic-checkout-fixture.txt"'},body:'SYNTHETIC CHECKOUT QA ONLY - NOT AN INVOICE'});
        }
        if(method==='GET'&&allowedStatic(url)&&req.resourceType()!=='fetch'&&req.resourceType()!=='xhr') return loadStatic(route);
        if(method==='GET'&&url.pathname.startsWith('/_next/data/')&&allowedStatic(url)) return loadStatic(route);
        return route.abort();
      });
    }
    try {
      await wire(first);await wire(second);
      const a=await first.newPage(),b=await second.newPage();
      for(const page of [a,b])page.setDefaultTimeout(20000);
      await a.goto(new URL('/checkout/?contribute=1',origin).href,{waitUntil:'domcontentloaded'});
      await a.getByRole('button',{name:'Cancel',exact:true}).click();
      await a.waitForFunction(()=>{const btn=document.querySelector('.cart-pay-website');return btn&&!btn.disabled;});
      // A confirmed idle account returns to the existing basket, not an empty
      // recovery screen. A review hold remains on recovery and cannot offer Pay.
      const idleBasket=await a.evaluate(()=>localStorage.getItem('wecare.cart.v1'));
      assert.ok(idleBasket);
      await a.goto(new URL('/checkout/?active=1',origin).href,{waitUntil:'domcontentloaded'});
      await a.waitForURL(url=>url.pathname==='/checkout/'&&!url.search&&!url.hash);
      await a.getByRole('button',{name:'Cancel',exact:true}).click();
      await a.waitForFunction(()=>{const btn=document.querySelector('.cart-pay-website');return btn&&!btn.disabled;});
      assert.equal(await a.getByText('No active payment was found.',{exact:false}).count(),0);
      assert.equal(await a.getByRole('link',{name:'Review checkout',exact:true}).count(),0);
      assert.equal(await a.getByRole('link',{name:'View orders',exact:true}).count(),0);
      assert.equal(await a.evaluate(()=>localStorage.getItem('wecare.cart.v1')),idleBasket);
      assert.equal(prepares,0);
      discoveryOverride={state:'review'};
      await a.goto(new URL('/checkout/?active=1',origin).href,{waitUntil:'domcontentloaded'});
      await a.locator('.co-panel[aria-busy="false"]').waitFor();
      await a.getByRole('heading',{name:'Verifying payment',exact:true}).waitFor();
      assert.equal(await a.getByRole('button',{name:/Check again|^Pay/}).count(),0);
      const reviewReads=discoveries;
      assert.equal(new URL(a.url()).searchParams.get('active'),'1');
      assert.equal(await a.locator('.cart-pay-website').count(),0);
      assert.equal(await a.getByRole('link',{name:'View orders',exact:true}).count(),0);
      assert.equal(prepares,0);
      discoveryOverride=null;
      // The held checkout must discover idle automatically, without a customer click.
      await a.waitForURL(url=>url.pathname==='/checkout/'&&!url.search&&!url.hash);
      await a.getByRole('button',{name:'Cancel',exact:true}).click();
      await a.waitForFunction(()=>{const btn=document.querySelector('.cart-pay-website');return btn&&!btn.disabled;});
      assert.equal(await a.evaluate(()=>localStorage.getItem('wecare.cart.v1')),idleBasket);
      assert.equal(prepares,0);
      assert.ok(discoveries>reviewReads);
      console.log(JSON.stringify({engine,idleRecovery:true,reviewHoldPreserved:true,basketPreserved:true,noAutomaticPrepare:true,syntheticOnly:true}));
      await a.locator('.cart-pay-website').click();
      await a.waitForFunction(()=>window.__recoveryOpen===1);
      await a.evaluate(()=>window.__recoveryDismiss());
      assert.equal(prepares,1);
      // The second isolated browser has no attempt handoff from the first.
      await b.goto(new URL('/checkout/?contribute=1',origin).href,{waitUntil:'domcontentloaded'});
      await b.getByRole('button',{name:'Cancel',exact:true}).click();
      await b.waitForFunction(()=>{const btn=document.querySelector('.cart-pay-website');return btn&&!btn.disabled;});
      const basket=await b.evaluate(()=>localStorage.getItem('wecare.cart.v1'));
      assert.ok(basket);
      await b.locator('.cart-pay-website').click();
      await b.waitForURL(url=>url.pathname==='/checkout/'&&url.searchParams.get('a')===recoveryAttempt);
      const retry=b.getByRole('button',{name:'Pay ₹413.07',exact:true});
      await retry.waitFor({state:'visible'});
      assert.equal(await b.evaluate(()=>window.__recoveryOpen||0),0);
      assert.equal(await b.getByRole('button',{name:'Receipt',exact:true}).count(),0);
      await b.locator('.pay-breakdown summary').click();
      assert.match(await b.locator('.receipt-total').innerText(),/413\.07/);
      await retry.click();
      await b.locator('[data-payment-state="VERIFYING"]').waitFor();
      assert.equal(await retry.count(),0);
      assert.equal(resumed,1);
      ambiguous=false;
      assert.equal(await b.evaluate(()=>window.__recoveryOpen||0),0);
      await retry.click();
      await b.waitForFunction(()=>window.__recoveryOpen===1);
      assert.deepEqual(await b.evaluate(()=>window.__recoveryOptions),{orderId:providerOrder,amount});
      const paidStatus=b.waitForResponse(async response=>{
        if(new URL(response.url()).pathname!=='/api/ecommerce/checkout/status'||response.request().method()!=='POST')return false;
        const body=response.request().postDataJSON();
        return body.action==='status'&&body.paymentAttemptId===recoveryAttempt&&(await response.json()).attempt?.paymentState==='SUCCESS';
      });
      const [verifiedStatus]=await Promise.all([
        paidStatus,
        b.getByRole('heading',{name:'Payment successful',exact:true}).waitFor(),
        b.evaluate(()=>{void window.__recoveryCapture()}),
      ]);
      assert.equal((await verifiedStatus.json()).attempt.orderNumber,recoveryNumber);
      assert.equal(await b.locator('[data-payment-state="SUCCESS"]').count(),1);
      assert.equal(await retry.count(),0);
      assert.equal(await b.evaluate(()=>localStorage.getItem('wecare.cart.v1')),basket,'Another device must not clear its unrelated local basket');
      // Observe the exact account-owned grant request and actual download. Keep
      // both promises observed even if the click fails; an unhandled timeout
      // must not terminate the remaining independent synthetic scenarios.
      const invoiceButton=b.getByRole('button',{name:'Receipt',exact:true});
      const grant=b.waitForResponse(response=>new URL(response.url()).pathname==='/api/ecommerce/my-invoice'&&response.request().method()==='POST',{timeout:20000});
      const download=b.waitForEvent('download',{timeout:20000});
      const evidence=Promise.allSettled([grant,download]);
      let clickError=null;
      try { await invoiceButton.click(); } catch(e) { clickError=e; }
      const [grantResult,downloadResult]=await evidence;
      const grantStatus=grantResult.status==='fulfilled'?grantResult.value.status():null;
      const diagnostics={grantStatus,invoiceReads,downloadReceived:downloadResult.status==='fulfilled',
        signedInNotice:await b.getByText('Sign in to download your invoice from Orders.',{exact:true}).count(),
        unavailableNotice:await b.getByText('Your invoice is not available yet. Check again later.',{exact:true}).count(),
        retryNotice:await b.getByText('Could not download your invoice. Please try again.',{exact:true}).count()};
      console.log(JSON.stringify({engine,accountRecoveryInvoiceDiagnostics:diagnostics,syntheticOnly:true}));
      if(clickError)throw clickError;
      assert.equal(grantStatus,200,'Account recovery invoice grant: '+JSON.stringify(diagnostics));
      assert.equal(downloadResult.status,'fulfilled','Account recovery actual download: '+JSON.stringify(diagnostics));
      assert.equal(downloadResult.value.suggestedFilename(),'synthetic-checkout-fixture.txt');
      assert.equal(prepares,2);assert.equal(resumed,2);assert.equal(verifies,1);assert.equal(invoiceReads,1);assert.ok(discoveries>=1);
      const axe=await new AxeBuilder({page:b}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
      assert.equal(axe.violations.length,0,JSON.stringify(axe.violations.map(v=>({id:v.id,targets:v.nodes.map(n=>n.target)}))));
      await b.screenshot({path:join(out,engine+'-account-recovery-paid.png')});
      console.log(JSON.stringify({engine,accountRecovery:true,isolatedDevices:2,prepares,resumed,verifies,invoiceReads,syntheticOnly:true}));
    } finally {await first.close();await second.close();}
  });
}

/** A fully isolated original-invoice payment and receipt sequence.
 * The mock merchant never forwards a network call; one prepare, one same-order
 * resume and a verified status/receipt read are required. */
async function verifyDueJourney() {
  return withIsolatedBrowser(async browser => {
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',ignoreHTTPSErrors:snapshot||localReceipt,acceptDownloads:true});
    const invoiceId='qa-invoice', invoiceNumber='INV-QA-001', gatewayId='order_fixtureDue', aid='qa-due-attempt';
    const token='qa-due-only-token', dueAmount=12345;
    let prepared=0,resumed=0,verified=0,reads=0,downloads=0,paid=false,receipt=false,dueRetry=false;
    const progress=()=>({status:paid?'ORIGINAL_INVOICE_PAID':'DUES_PAYMENT_CONFIRMING',invoiceId,invoiceNumber,amountPaise:dueAmount,currency:'INR',resumeAvailable:!paid&&dueRetry,receiptAvailable:receipt,slotReleased:receipt});
    const options={status:'CHECKOUT_OPTIONS_READY',options:{keyId:'rzp_test_fixture',orderId:gatewayId,paymentAttemptId:aid,amountPaise:dueAmount,currency:'INR'}};
    try {
      if(typeof context.routeWebSocket==='function') await context.routeWebSocket('**/*',socket=>socket.close());
      await context.addInitScript(()=>localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false})));
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),method=req.method();
        if(url.href==='https://checkout.razorpay.com/v1/checkout.js') return route.fulfill({status:200,contentType:'application/javascript',body:'window.Razorpay=class{constructor(o){if(o.timeout!==900||o.retry?.enabled!==false)throw new Error("SINGLE_PAYMENT_WINDOW_REQUIRED");this.o=o;}on(){}open(){window.dueOpen=(window.dueOpen||0)+1;window.dueOrder=this.o.order_id;window.dueDismiss=()=>this.o.modal.ondismiss();window.dueCapture=()=>this.o.handler({razorpay_order_id:this.o.order_id,razorpay_payment_id:"pay_fixtureDue",razorpay_signature:"synthetic"});}};'});
        if(method==='OPTIONS'&&isFixtureApi(url)) return route.fulfill({status:204,headers:cors});
        if(method==='POST'&&isFixtureApi(url)){
          const body=req.postDataJSON();
          if(url.pathname==='/api/ecommerce/customer-session') return json(route,{accessToken:token,expiresAt:Date.now()+3600000});
          assert.equal(req.headers().authorization,'Bearer '+token);
          if(url.pathname==='/api/ecommerce/my-invoice'){
            assert.deepEqual(body,{dueInvoiceId:invoiceId,format:'png'});
            assert.equal(receipt,true);
            downloads++;return json(route,{available:true,url:invoiceUrl});
          }
          assert.equal(url.pathname,'/api/ecommerce/checkout');assert.equal(body.invoiceId,invoiceId);
          switch(body.action){
            case 'customer-dues-review':
              return json(route,{invoice:{invoiceId,invoiceNumber,amountPaise:dueAmount,currency:'INR',paymentAvailable:!prepared,collectionState:prepared?'REVIEW_REQUIRED':'READY',collectionSequence:0,breakdownPaise:null}});
            case 'customer-dues-payment-prepare':
              assert.equal(++prepared,1);assert.equal(body.expectedTotalPaise,dueAmount);assert.equal(body.collectionSequence,0);return json(route,options);
            case 'customer-dues-payment-status':reads++;return json(route,progress());
            case 'customer-dues-payment-resume':
              assert.equal(prepared,1);assert.equal(body.expectedTotalPaise,dueAmount);resumed++;return json(route,options);
            case 'customer-dues-payment-verify':
              assert.equal(body.razorpay_order_id,gatewayId);assert.equal(body.razorpay_payment_id,'pay_fixtureDue');assert.equal(++verified,1);paid=true;return json(route,progress());
            case 'customer-dues-payment-complete':
              assert.equal(paid,true);receipt=true;return json(route,progress());
            default: throw new Error('Unexpected due fixture action: '+body.action);
          }
        }
        if(url.href===invoiceUrl&&method==='GET'){
          if(snapshot||localReceipt)return route.continue({url:markerUrl});
          return route.fulfill({status:200,headers:{'content-type':'text/plain','content-disposition':'attachment; filename="synthetic-checkout-fixture.txt"'},body:'SYNTHETIC CHECKOUT QA ONLY - NOT AN INVOICE'});
        }
        if(method==='GET'&&allowedStatic(url)&&req.resourceType()!=='fetch'&&req.resourceType()!=='xhr')return loadStatic(route);
        if(method==='GET'&&url.pathname.startsWith('/_next/data/')&&allowedStatic(url))return loadStatic(route);
        return route.abort();
      });
      const page=await context.newPage();page.setDefaultTimeout(20000);
      await page.goto(new URL('/orders/request/#action=review-pay&invoice='+invoiceId,origin).href,{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:/^Pay /}).click();
      await page.waitForFunction(()=>window.dueOpen===1);
      await page.evaluate(()=>window.dueDismiss());
      await page.getByRole('heading',{name:'Verifying payment',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Check payment status',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:/^Pay/}).count(),0);
      assert.equal(resumed,0);
      const priorReads=reads;
      // An earlier poll can still be in flight. Only the response authorizing
      // this invoice may unlock the original provider order.
      const authorization=page.waitForResponse(async response=>{
        const req=response.request();
        if(req.method()!=='POST'||new URL(req.url()).pathname!=='/api/ecommerce/checkout')return false;
        const body=req.postDataJSON();
        return body.action==='customer-dues-payment-status'&&body.invoiceId===invoiceId&&
          (await response.json()).resumeAvailable===true;
      });
      dueRetry=true;
      await authorization;
      assert.ok(reads>priorReads,'Dues must automatically read the exact invoice without a customer status click');
      await page.getByRole('button',{name:'Pay ₹123.45',exact:true}).click();
      await page.waitForFunction(()=>window.dueOpen===2);
      assert.equal(await page.evaluate(()=>window.dueOrder),gatewayId);
      assert.equal(prepared,1);assert.equal(resumed,1);
      await page.evaluate(()=>window.dueCapture());
      await page.getByRole('heading',{name:'Payment successful',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:/Check receipt|^Pay/}).count(),0);
      const [download]=await Promise.all([
        page.waitForEvent('download',{timeout:20000}),
        page.getByRole('button',{name:'Receipt',exact:true}).click(),
      ]);
      assert.equal(download.suggestedFilename(),'synthetic-checkout-fixture.txt');
      assert.equal(downloads,1);assert.equal(verified,1);assert.ok(reads>=1);
      console.log(JSON.stringify({engine,duesJourney:true,prepared,resumed,verified,downloads,syntheticOnly:true}));
    } finally {await context.close();}
  });
}

// Verify the real product-page component with synthetic catalogue reads.
// No customer auth, live provider request or payment initiation is permitted.
async function verifyProductCataloguePrice() {
  return withIsolatedBrowser(async browser=>{
    const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block',ignoreHTTPSErrors:snapshot});
    let base=12300,sku='ETR6M3K8',reads=0,checkoutMutation=0;
    try {
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),method=req.method();
        if((url.origin===origin.origin||url.origin===canonicalOrigin.origin)&&url.pathname==='/api/ecommerce/service-prices'){
          if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
          if(method!=='GET')return route.abort();
          reads++;
          const gst=Math.floor((base*1800+5000)/10000),delight=Math.max(1,Math.floor((base+gst)*50/10000)),express=4900,collection=base+gst-delight+express,fee=Math.floor((collection*250+5000)/10000),feeGst=Math.floor((fee*1800+5000)/10000);
          return json(route,{currency:'INR',prices:{},shopPrices:{'elsewhere-trip':{available:true,sku,paise:base,breakdown:{itemSubtotalPaise:base,supplyGstPaise:gst,supplyGstBps:1800,delightPaise:delight,expressPaise:express,collectionBeforeConveniencePaise:collection,convenienceFeePaise:fee,convenienceGstPaise:feeGst,convenienceGstBps:1800,totalPayablePaise:collection+fee+feeGst}}}});
        }
        if(method!=='GET'&&method!=='HEAD'){if((url.origin===origin.origin||url.origin===canonicalOrigin.origin)&&url.pathname.startsWith('/api/ecommerce/'))checkoutMutation++;return route.abort();}
        return allowedStatic(url)?route.continue():route.abort();
      });
      const page=await context.newPage();
      const path=new URL('/elsewhere/trip/',origin).href;
      await page.goto(path,{waitUntil:'domcontentloaded'});
      const action=page.getByRole('button',{name:'Checkout',exact:true});
      await page.waitForFunction(()=>document.querySelector('.pbb-price')?.textContent==='Base price · ₹123.00');
      assert.equal(await action.isEnabled(),true);
      base=45600;
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(()=>document.querySelector('.pbb-price')?.textContent==='Base price · ₹456.00');
      assert.equal(await action.isEnabled(),true);
      sku='Z17MZGIL';
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(()=>document.querySelector('.pbb-price')?.textContent==='Price unavailable');
      assert.equal(await action.isDisabled(),true,'Mismatched catalogue identity cannot enter checkout');
      assert.ok(reads>=3);assert.equal(checkoutMutation,0);
      console.log(JSON.stringify({engine,productCataloguePrice:true,reads,syntheticOnly:true}));
    } finally {await context.close();}
  });
}

/** Verify both complete and incomplete profiles using only owned fixture reads. */
async function verifyPickupProfileReuse() {
  return withIsolatedBrowser(async browser=>{
    const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block',ignoreHTTPSErrors:snapshot});
    const token='qa-pickup-profile-only';
    const requestPath='/orders/request/#action=request-pickup&order='+order;
    let address=profile.address.fullAddress, ready=true, reads=0, mutations=0;
    try {
      await context.addInitScript(()=>localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false})));
      await context.route('**/*',async route=>{
        const req=route.request(), url=new URL(req.url()), method=req.method();
        if(method==='OPTIONS'&&isFixtureApi(url))return route.fulfill({status:204,headers:cors});
        if(isFixtureApi(url)&&method==='POST'){
          const body=req.postDataJSON();
          if(url.pathname==='/api/ecommerce/customer-session')return json(route,{accessToken:token,expiresAt:Date.now()+3600000});
          assert.equal(req.headers().authorization,'Bearer '+token);
          if(url.pathname==='/api/ecommerce/prepare-checkout'&&body.action==='profile'){
            reads++;
            assert.deepEqual(body,{action:'profile'});
            return json(route,ready?{...profile,address:{...profile.address,fullAddress:address}}:{status:'PROFILE_REQUIRED'});
          }
          if(url.pathname==='/api/ecommerce/checkout'){
            assert.equal(body.selectedOrderNumber,order);
            if(body.action==='request-pickup-web-status')return json(route,{serviceCode:'REQUEST_PICKUP',state:'idle',orderNumber:order});
            if(body.action==='request-pickup-web-quote')return json(route,{serviceCode:'REQUEST_PICKUP',requestKey:'a'.repeat(32),quote:{orderNumber:order,currency:'INR',itemSubtotalPaise:4900,supplyGstPaise:882,delightPaise:28,expressPaise:4900,convenienceFeePaise:266,convenienceGstPaise:48,totalPayablePaise:10968}});
          }
          mutations++;
          return route.abort();
        }
        if(['GET','HEAD'].includes(method)&&allowedStatic(url))return route.continue();
        return route.abort();
      });
      const page=await context.newPage();
      await page.goto(new URL(requestPath,origin).href,{waitUntil:'domcontentloaded'});
      const field=page.getByRole('textbox',{name:'Pickup address',exact:true});
      await field.waitFor();
      await page.waitForFunction(el=>el.value==='Synthetic street, Synthetic unit, Synthetic area, Kolkata',await field.elementHandle());
      address='Updated synthetic address';
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await page.waitForFunction(el=>el.value==='Updated synthetic address',await field.elementHandle());
      await field.fill('Customer-selected pickup location');
      address='Second synthetic profile update';
      const read=page.waitForResponse(res=>res.url().includes('/ecommerce/prepare-checkout')&&res.request().method()==='POST'&&res.request().postDataJSON()?.action==='profile');
      await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
      await (await read).finished();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await field.inputValue(),'Customer-selected pickup location','Profile refresh must not overwrite a manual edit');
      ready=false;
      await page.reload({waitUntil:'domcontentloaded'});
      await field.waitFor();
      assert.equal(await field.inputValue(),'','No address may be invented for an incomplete profile');
      assert.ok(reads>=3);
      assert.equal(mutations,0,'Address reuse never mutates a profile or starts payment');
      console.log(JSON.stringify({engine,pickupProfileReuse:true,reads,syntheticOnly:true}));
    } finally {await context.close();}
  });
}

// The primary menu gate and its legacy bookmarks require a verified session
// and owned profile. Exercise only intercepted synthetic requests.
async function verifyMenuAuthentication() {
  return withIsolatedBrowser(async browser=>{
    const staticContext=await browser.newContext({viewport:{width:390,height:844},javaScriptEnabled:false,serviceWorkers:'block',ignoreHTTPSErrors:snapshot});
    try {
      await staticContext.route('**/*',route=>['GET','HEAD'].includes(route.request().method())&&allowedStatic(new URL(route.request().url()))?route.continue():route.abort());
      const page=await staticContext.newPage();
      for(const query of ['return=%2Forders%2F&menu=%2Forders%2F','return=%2F&menu=%2Felsewhere%2Fvisa%2F','return=%2F&menu=%2F','return=%2F&menu=https%3A%2F%2Fexample.invalid','return=%2F&menu=%2F&menu=%2Felsewhere%2Fvisa%2F','return=%2F&menu=%2Felsewhere%2Fvisa%2F&client_id=qa-only']){
        await page.goto(new URL('/auth/?'+query,origin).href,{waitUntil:'domcontentloaded'});
        assert.equal(new URL(page.url()).pathname,'/auth/','Static Auth never bypasses sign-in');
        await page.locator('#auth-phone').waitFor({state:'visible'});
        assert.ok(await page.locator('#auth-phone').isVisible(),'Auth phone input is present in the static export');
        assert.ok(await page.locator('.auth-card button[type=submit]').isDisabled(),'Unhydrated sign-in cannot submit');
      }
    } finally {await staticContext.close();}
    for(const viewport of [{width:390,height:844},{width:1440,height:900}]){
      const context=await browser.newContext({viewport,serviceWorkers:'block',ignoreHTTPSErrors:snapshot,reducedMotion:'no-preference'});
      let authReads=0,ordersReads=0,mutations=0,profileReads=0,releaseState,authenticated=false;
      const visited=[], unexpectedOperations=[], refusedReadPaths=[];
      const stateGate=new Promise(resolve=>{releaseState=resolve;});
      try {
        await context.route('**/*',async route=>{
          const req=route.request(),url=new URL(req.url()),method=req.method();
          if(url.origin===origin.origin&&url.pathname==='/auth/state'&&method==='GET'){
            authReads++;
            const target=url.searchParams.get('return');
            assert.ok(['/','/orders/'].includes(target));
            assert.equal(url.searchParams.has('menu'),false,'Never forward menu metadata to the challenge API');
            if(target==='/orders/'&&++ordersReads===1){await stateGate;return json(route,{error:'synthetic startup failure'},503);}
            return json(route,{phase:'phone',csrf:'qa-csrf',message:'',website:true,returnPath:target,clientName:'WECARE.DIGITAL',destination:'synthetic'});
          }
          if(isFixtureApi(url)&&method==='OPTIONS')return route.fulfill({status:204,headers:cors});
          // A refresh is a POST because it is CSRF-protected, not a payment,
          // OTP or profile edit. A revoked synthetic session must receive 401
          // even if a final read races the signed-out navigation. Every
          // request is intercepted and unknown payloads still fail the test.
          if(isFixtureApi(url)&&method==='POST'&&!authenticated){
            const body=req.postDataJSON();
            const refresh=url.pathname==='/api/ecommerce/customer-session'&&body?.action==='refresh'&&Object.keys(body).length===1&&req.headers()['x-customer-csrf']==='qa-csrf';
            const readProfile=url.pathname==='/api/ecommerce/prepare-checkout'&&body?.action==='profile'&&Object.keys(body).length===1&&req.headers().authorization==='Bearer qa-menu-session-only';
            const ownProfile=url.pathname==='/api/customer/profile'&&body&&Object.keys(body).length===0&&req.headers().authorization==='Bearer qa-menu-session-only';
            if(refresh||readProfile||ownProfile){refusedReadPaths.push(url.pathname);return json(route,{error:'SYNTHETIC_SESSION_REVOKED'},401);}
          }
          if(isFixtureApi(url)&&method==='POST'&&authenticated){
            if(url.pathname==='/api/ecommerce/customer-session'){
              assert.deepEqual(req.postDataJSON(),{action:'refresh'});
              assert.equal(req.headers()['x-customer-csrf'],'qa-csrf');
              return json(route,{accessToken:'qa-menu-session-only',expiresAt:Date.now()+3600000});
            }
            if(url.pathname==='/api/ecommerce/prepare-checkout'&&req.postDataJSON()?.action==='profile'){
              assert.equal(req.headers().authorization,'Bearer qa-menu-session-only');
              profileReads++;
              return json(route,profile);
            }
            if(url.pathname==='/api/customer/profile'&&Object.keys(req.postDataJSON()||{}).length===0){
              assert.equal(req.headers().authorization,'Bearer qa-menu-session-only');
              return json(route,{...profile,phone:'+12025550123'});
            }
          }
          if((url.origin===origin.origin||url.origin===canonicalOrigin.origin)&&(url.pathname==='/auth/step'||url.pathname.startsWith('/api/ecommerce/')||url.pathname==='/api/customer/profile')&&!['GET','HEAD','OPTIONS'].includes(method)){
            mutations++;
            unexpectedOperations.push({method,path:url.pathname});
          }
          return ['GET','HEAD'].includes(method)&&allowedStatic(url)?route.continue():route.abort();
        });
        const page=await context.newPage();
        page.on('framenavigated',frame=>{if(frame===page.mainFrame())visited.push(new URL(frame.url()).pathname);});
        await page.addInitScript(()=>{
          window.__qaEntranceStarts=[];
          document.addEventListener('animationstart',event=>{if(/rp-shutter-enter|rp-dot-enter|brand-mark-reveal/.test(event.animationName))window.__qaEntranceStarts.push(event.animationName);},true);
        });
        const select=async label=>{
          await page.getByRole('button',{name:'Open navigation',exact:true}).click();
          const nav=page.getByRole('navigation',{name:'Public navigation'});
          await nav.getByRole('searchbox',{name:'Search navigation'}).fill(label);
          const href={Visa:'/elsewhere/visa/',Home:'/',Orders:'/orders/',Subscribe:'/orders/#service=subscribe'}[label];
          assert.ok(href,'Known synthetic menu target');
          const result=nav.locator('.nav-results a[href="'+href+'"]');
          await result.waitFor({state:'visible'});
          assert.equal(await result.count(),1,'Unique canonical search result');
          assert.equal((await result.locator('.nav-result-title').textContent()).trim(),label);
          assert.equal(await result.getAttribute('aria-labelledby'),await result.locator('.nav-result-title').getAttribute('id'));
          await result.click();
        };
        const home=()=>page.goto(new URL('/',origin).href,{waitUntil:'domcontentloaded'});
        const expectGate=async(target,backend)=>{
          await page.waitForURL(url=>url.pathname==='/auth/'&&url.searchParams.get('return')===backend&&url.searchParams.get('menu')===target);
          await page.locator('#auth-phone').waitFor({state:'visible'});
        };
        const signIn=page.getByRole('button',{name:'Send code',exact:true});
        const ready=()=>page.waitForFunction(()=>Array.from(document.querySelectorAll('button[type=submit]')).some(button=>button.textContent.trim()==='Send code'&&!button.disabled));
        await home();
        await page.waitForFunction(()=>window.__qaEntranceStarts.some(n=>n.includes('rp-shutter-enter'))&&window.__qaEntranceStarts.some(n=>n.includes('rp-dot-enter')));
        assert.equal(await page.locator('.cb.home-close .cb-cta').count(),1);
        await page.locator('.cb.home-close').scrollIntoViewIfNeeded();
        await page.waitForFunction(()=>{const el=document.querySelector('.cb.home-close .cb-cta');return el&&getComputedStyle(el).opacity==='1'&&getComputedStyle(el).pointerEvents!=='none';});
        await select('Visa');
        await page.waitForURL(url=>url.pathname==='/elsewhere/visa/');
        await page.locator('#visa-search').waitFor();
        await select('Home');
        await page.waitForURL(url=>url.pathname==='/');
        assert.equal(authReads,0,'Public browsing must not challenge visitors');
        assert.ok(!visited.includes('/auth/'));
        const legacy=new URL('/auth/?return=%2F&menu=%2Felsewhere%2Fvisa%2F',origin);
        await page.goto(legacy.href,{waitUntil:'domcontentloaded'});
        await expectGate('/elsewhere/visa/','/');await ready();
        await home();await select('Orders');
        await expectGate('/orders/','/orders/');
        const phone=page.getByRole('textbox',{name:'WhatsApp number',exact:true});
        assert.equal(await signIn.isDisabled(),true,'No submit until challenge');
        await phone.fill('9000000000');await phone.press('Enter');
        assert.equal(mutations,0,'Pending challenge cannot send an OTP');
        releaseState();
        const retry=page.getByRole('button',{name:'Try again',exact:true});
        await retry.waitFor({state:'visible'});
        assert.equal(await phone.inputValue(),'9000000000');
        await page.waitForFunction(()=>window.__qaEntranceStarts.some(n=>n.includes('rp-dot-enter')));
        const entrances=await page.evaluate(()=>window.__qaEntranceStarts.length);
        await retry.click();await ready();
        assert.equal(await phone.inputValue(),'9000000000');
        assert.equal(authReads,3,'Legacy sign-in and Orders challenge plus explicit retry');
        assert.equal(await page.evaluate(()=>window.__qaEntranceStarts.length),entrances,'Retry cannot restart the entrance');
        // Existing complete profile may continue only after the owned synthetic read.
        authenticated=true;
        await page.evaluate(()=>localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false})));
        await page.goto(legacy.href,{waitUntil:'domcontentloaded'});
        await page.waitForURL(url=>url.pathname==='/elsewhere/visa/');
        assert.ok(profileReads>=1,'Legacy destination waits for verified customer profile');
        await home();
        const before=profileReads, navigationStart=visited.length, challenges=authReads;
        await select('Visa');
        await page.waitForURL(url=>url.pathname==='/elsewhere/visa/');
        assert.equal(profileReads,before,'Public Visa does not request a private profile');
        assert.equal(authReads,challenges,'Already signed-in customer does not bootstrap Auth');
        assert.ok(!visited.slice(navigationStart).includes('/auth/'),'Already signed-in customer never visits Auth');
        await home();
        const subscribeStart=visited.length;
        await select('Subscribe');
        await page.waitForURL(url=>url.pathname==='/orders/request/'&&url.hash==='#action=subscribe');
        await page.getByRole('heading',{name:'Customer Information',exact:true}).waitFor();
        await page.getByText(/Subscribe · ₹25/).waitFor();
        await page.getByRole('button',{name:'Save details',exact:true}).waitFor();
        assert.ok(profileReads>before,'Protected service navigation verifies the owned profile');
        assert.ok(!visited.slice(subscribeStart).some(path=>path==='/auth/'||path==='/orders/'),'Signed-in Subscribe opens its exact request directly');
        await page.goto(new URL('/auth/?return=/orders/#action=subscribe',origin).href,{waitUntil:'domcontentloaded'});
        await page.waitForURL(url=>url.pathname==='/orders/request/'&&url.hash==='#action=subscribe');
        await page.getByRole('button',{name:'Save details',exact:true}).waitFor();
        assert.equal(await page.getByRole('button',{name:'Save & continue',exact:true}).count(),0,'Existing complete profile need not repeat Auth review');
        // Signed-out legacy Subscribe links go straight to Auth, not Request.
        authenticated=false;
        await page.evaluate(()=>localStorage.removeItem('wecare.customer.sessionHint'));
        await context.clearCookies();
        const signedOutStart=visited.length;
        await page.goto(new URL('/orders/#service=subscribe',origin).href,{waitUntil:'domcontentloaded'});
        await page.waitForURL(url=>url.pathname==='/auth/'&&url.hash==='#action=subscribe');
        assert.ok(!visited.slice(signedOutStart).includes('/orders/request/'),'No pre-auth subscription request navigation');
        await page.goto(new URL('/orders/request/#action=subscribe',origin).href,{waitUntil:'domcontentloaded'});
        await page.waitForURL(url=>url.pathname==='/auth/'&&url.hash==='#action=subscribe');
        assert.equal(await page.locator('.osf-frame').count(),0,'No request form on unauthenticated direct entry');
        console.log(JSON.stringify({engine,viewport,refusedReadPaths,unexpectedOperations,syntheticOnly:true}));
        assert.equal(mutations,0,'No real OTP, profile write or payment operation: '+JSON.stringify(unexpectedOperations));
        console.log(JSON.stringify({engine,viewport,menuAuthentication:true,firstPaintAuth:true,syntheticOnly:true}));
      } finally {releaseState();await context.close();}
    }
  });
}

try {
  if(snapshot && process.env.PUBLIC_QA_F004_ONLY !== '1'){
    try{await verifyMenuAuthentication();}catch(e){failures.push(engine+' menu authentication fixture: '+String(e.message).slice(0,500));}
    try{await verifyPickupProfileReuse();}catch(e){failures.push(engine+' pickup profile fixture: '+String(e.message).slice(0,500));}
    try{await verifyProductCataloguePrice();}catch(e){failures.push(engine+' product price fixture: '+String(e.message).slice(0,500));}
  }
  if((snapshot || process.env.PUBLIC_QA_ALL_CHECKOUT === '1') && process.env.PUBLIC_QA_F004_ONLY !== '1'){
    try{await verifyDueJourney();}catch(e){failures.push(engine+' dues fixture: '+String(e.message).slice(0,500));}
    try{await verifyAccountRecovery();}catch(e){failures.push(engine+' account recovery fixture: '+String(e.message).slice(0,500));}
  }
  if(snapshot || process.env.PUBLIC_QA_ALL_CHECKOUT === '1' || process.env.PUBLIC_QA_F004_ONLY === '1'){
    try{await verifyPaidRequestJourney();}catch(e){failures.push(engine+' F004 fixture: '+String(e.message).slice(0,500));}
    try{await verifyPaidRequestJourney(true);}catch(e){failures.push(engine+' F005 fixture: '+String(e.message).slice(0,500));}
  }
  if(snapshot && process.env.PUBLIC_QA_F004_ONLY !== '1'){
    try{await verifyAppointmentGate();}catch(e){failures.push(engine+' appointment fixture: '+String(e.message).slice(0,500));}
  }
  if ((snapshot || process.env.PUBLIC_QA_PREPARED_RECOVERY === '1') && process.env.PUBLIC_QA_F004_ONLY !== '1') {
    for (const mode of ['prepared-race','malformed-options','prepared-amount-change']) {
      try {await scenario(390,mode);} catch(e){failures.push(engine+' '+mode+': '+String(e.message).slice(0,500));}
    }
  }
  for(const width of process.env.PUBLIC_QA_F004_ONLY === '1' ? [] : [390,768,1440,280,160]) {
    for(const mode of width===390?['profile','mismatch','ready','failed-window']:['ready']) {
      try {await scenario(width,mode);} catch(e){failures.push(engine+' '+width+' '+mode+': '+String(e.message).slice(0,500));}
    }
  }
} finally {
  await publicAssets?.dispose();
  try {
    assert.equal(await verifyQaRevision(origin), expectedRevision, 'Checkout export revision changed');
    endFingerprint = await deploymentFingerprint();
    if (JSON.stringify(startFingerprint) !== JSON.stringify(endFingerprint)) failures.push('Deployment changed during checkout fixture; do not accept mixed revisions');
  } catch (error) { failures.push('Final deployment fingerprint unavailable: ' + error.message); }
  await writeFile(join(out,'checkout-fixture.json'),JSON.stringify({engine,revision:process.env.PUBLIC_QA_REVISION,mode:snapshot?'immutable-export':'live-observation',startFingerprint,endFingerprint,syntheticOnly:true,failures,evidence},null,2));
}
console.log('Checkout fixture summary: '+JSON.stringify({engine,failures,scenes:evidence.length,syntheticOnly:true}));
assert.equal(failures.length,0,failures.join('\n'));
if (engine === 'chromium' && process.env.PUBLIC_QA_F004_ONLY !== '1' && (snapshot || process.env.PUBLIC_QA_ALL_CHECKOUT === '1')) {
  // Focused transaction QA compares actual unmodified rendered Home and
  // transaction documents using the same approved responsive role tokens.
  await import('./verify_focused_transactions.mjs');
}
