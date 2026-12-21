import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { qaOrigin, canonicalOrigin, verifyQaRevision } from './public_qa_origin.mjs';
import { allowedCheckoutStatic } from './checkout_fixture_static.mjs';
import { initFocusedSessionHint } from './focused_fixture_session.mjs';

const {origin,snapshot}=qaOrigin();
const revision=await verifyQaRevision(origin);
assert.ok(revision,'Exact source/export revision is required');
const token='synthetic-focused-transactions';
const profile={status:'PROFILE_READY',contactId:'qa-only',name:'Synthetic Customer',firstName:'Synthetic',lastName:'Customer',profileComplete:true,companyName:'Synthetic organisation',designation:'Tester',addressComplete:true,phone:'',email:'',address:{addressLine1:'Synthetic street',addressLine2:'Synthetic unit',locality:'Synthetic area',city:'Kolkata',state:'West Bengal',postalCode:'700001',country:'India',countryCode:'IN',fullAddress:'Synthetic street, Kolkata'}};
const quote={status:'QUOTE_READY',quote:{currency:'INR',items:[{name:'Commerce Test - Rs 1',quantity:1,unitPricePaise:99,totalPaise:99}],charges:{merchandisePaise:99,supplyGstPaise:0,deliveryPaise:0,discountPaise:1,convenienceFeePaise:2,convenienceGstPaise:0,totalPaise:100,discountLabel:'Delight'}}};
const cors={'access-control-allow-origin':origin.origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type, x-customer-csrf','cache-control':'no-store'};
const json=(route,data,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(data)});
const allowedApi=new Set(['/api/ecommerce/customer-session','/api/customer/profile','/api/ecommerce/prepare-checkout','/api/ecommerce/my-orders','/api/ecommerce/checkout','/api/secure-files/mine']);
const browser=await chromium.launch({headless:true});
const failures=[];

// One shared shell paints the label and editor. Verify both layers.
async function checkIntegratedField(field, focused=false) {
  const shell=field.locator('xpath=ancestor::*[@data-public-integrated-field][1]');
  await shell.waitFor();
  const expected=await field.isDisabled()?'rgb(232, 238, 215)':focused?'rgb(235, 245, 210)':'rgb(243, 249, 224)';
  await field.page().waitForFunction(([node,color])=>getComputedStyle(node).backgroundColor===color,[await shell.elementHandle(),expected]);
  const skin=await shell.evaluate(el=>{
    const s=getComputedStyle(el);
    return {edges:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],outline:[s.outlineWidth,s.outlineStyle,s.outlineColor]};
  });
  assert.deepEqual(skin.edges,['0px','0px','0px','0px']);
  if(focused)assert.deepEqual(skin.outline,['2px','solid','rgb(209, 244, 112)']);
  assert.deepEqual(await field.evaluate(el=>{
    const s=getComputedStyle(el);
    return [s.backgroundColor,s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth];
  }),['rgba(0, 0, 0, 0)','0px','0px','0px','0px']);
}

async function run(name,width,fn,settings={}) {
  const context=await browser.newContext({viewport:{width,height:settings.height||900},hasTouch:Boolean(settings.touch),serviceWorkers:'block',ignoreHTTPSErrors:snapshot,reducedMotion:'reduce'});
  const calls=[];
  let profileSaved=!settings.needsDetails;
  let releaseQuote=()=>{};
  const quoteGate=new Promise(resolve=>{releaseQuote=resolve;});
  const check=async(label,work)=>{
    try{await work();console.log('FOCUSED_PASS',name,width,label);}
    catch(e){const msg=String(e.message).slice(0,500);failures.push(name+' '+width+' '+label+': '+msg);console.log('FOCUSED_FAIL',name,width,label,msg);}
  };
  try {
    if(typeof context.routeWebSocket==='function') await context.routeWebSocket('**/*',s=>s.close());
    await context.addInitScript(initFocusedSessionHint,Boolean(settings.layoutQA));
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      if(settings.layoutQA && url.origin===origin.origin && url.pathname==='/auth/state' && method==='GET') {
        calls.push({path:url.pathname,action:'auth-state',body:{}});
        return json(route,{phase:'phone',csrf:'synthetic-layout-only',message:'',website:true,returnPath:'/checkout/',clientName:'',destination:''});
      }
      if(settings.allowPrepare&&url.href==='https://checkout.razorpay.com/v1/checkout.js')return route.fulfill({
        status:200,contentType:'application/javascript',
        body:'window.Razorpay=class{constructor(o){this.o=o}on(){}open(){window.__focusedPaymentAmount=this.o.amount;window.__focusedPaymentOpens=(window.__focusedPaymentOpens||0)+1}};'
      });
      const api=(url.origin===origin.origin||url.origin===canonicalOrigin.origin)&&allowedApi.has(url.pathname);
      if(api&&method==='OPTIONS')return route.fulfill({status:204,headers:cors});
      if(api&&method==='GET'&&settings.orderForms&&url.pathname==='/api/secure-files/mine'){
        assert.equal(req.headers().authorization,'Bearer '+token);
        calls.push({path:url.pathname,action:'vault-list',body:{}});
        return json(route,{count:2,files:[
          {fileId:'fixture-private-doc',displayName:'Synthetic file',status:'active',accessState:'UNPAID',linkedOrderNumber:'WD-ORD-QA0001'},
          {fileId:'fixture-unrelated',displayName:'Other order file',status:'active',accessState:'READY',linkedOrderNumber:'WD-ORD-QA0002'}
        ]});
      }
      if(api&&method==='POST'){
        const body=req.postDataJSON()||{};
        calls.push({path:url.pathname,action:body.action||'',body});
        if(url.pathname==='/api/ecommerce/customer-session')return json(route,{accessToken:token,expiresAt:Date.now()+3600000});
        assert.equal(req.headers().authorization,'Bearer '+token);
        if(url.pathname==='/api/customer/profile'){
          if(settings.needsDetails){
            assert.ok(!('username' in body),'Blank optional username is preserved');
            assert.equal(body.companyName,profile.companyName);
            assert.equal(body.designation,profile.designation);
            assert.equal(body.address.addressLine2,profile.address.addressLine2);
            assert.equal(body.address.locality,profile.address.locality);
            assert.equal(body.address.addressLine1,'Synthetic street');
            assert.equal(body.address.postalCode,'700001');
            if(settings.needsDetails==='PROFILE_REQUIRED')assert.equal(body.fullName,'Synthetic Customer');
            profileSaved=true;
          }
          return json(route,settings.orderForms?{...profile,phone:'+12025550123',username:'',companyName:'',designation:''}:profile);
        }
        if(body.action==='profile')return json(route,profileSaved?profile:{status:'PROFILE_REQUIRED'});
        if(url.pathname==='/api/ecommerce/prepare-checkout'&&body.action==='quote'){
          assert.equal(body.lineItems.length,1);
          assert.equal(body.lineItems[0].quantity,1,'Only one unit may be quoted');
          assert.equal(body.lineItems[0].catalogReference.options.variantId,settings.variantId||'WCTEST1R26');
          await quoteGate;
          if(!profileSaved)return json(route,{error:settings.needsDetails,quote:quote.quote},409);
          if(settings.variantId==='GOS7K4M2')return json(route,{status:'QUOTE_READY',quote:{currency:'INR',items:[{name:'Hilos',quantity:1,unitPricePaise:89900,totalPaise:89900}],charges:{merchandisePaise:89900,supplyGstPaise:0,deliveryPaise:0,discountPaise:0,convenienceFeePaise:0,convenienceGstPaise:0,totalPaise:89900}}});
          if(settings.changedPrice)return json(route,{...quote,quote:{...quote.quote,charges:{...quote.quote.charges,convenienceFeePaise:3,totalPaise:101}}});
          return json(route,quote);
        }
        if(url.pathname==='/api/ecommerce/prepare-checkout'&&body.action==='prepare'&&settings.allowPrepare){
          assert.ok(profileSaved,'Profile must be saved before any prepare');
          assert.equal(body.expectedTotalPaise,100,'Prepare must match the amount explicitly reviewed');
          return json(route,{status:'CHECKOUT_OPTIONS_READY',paymentAttemptId:'qa-focused-attempt',options:{
            keyId:'rzp_test_fixture',orderId:'order_focusedFixture',amountPaise:100,currency:'INR'
          }});
        }
        if(url.pathname==='/api/ecommerce/my-orders')return json(route,{orders:settings.orders||[],cursor:''},settings.ordersError?503:200);
        if(url.pathname==='/api/ecommerce/checkout'&&body.action==='customer-dues-list'){
          assert.deepEqual(body,{action:'customer-dues-list'});
          return json(route,{invoices:settings.dues||[]},settings.duesError?503:200);
        }
        if(url.pathname==='/api/ecommerce/checkout'&&body.action==='request-service-web-summaries')return json(route,{requestsByOrder:{}});
        if(url.pathname==='/api/ecommerce/checkout'&&settings.requestForms){
          const match=body.action?.match(/^(request-service-web-|request-amendment-web-|request-pickup-web-)(status|quote)$/);
          if(match){
            assert.equal(body.selectedOrderNumber,'WD-ORD-QA0001');
            const serviceContext=match[1]==='request-amendment-web-'?{serviceCode:'REQUEST_AMENDMENT'}:match[1]==='request-pickup-web-'?{serviceCode:'REQUEST_PICKUP'}:{};
            if(match[2]==='status')return json(route,{...serviceContext,state:'idle',orderNumber:body.selectedOrderNumber});
            return json(route,{...serviceContext,requestKey:'a'.repeat(32),quote:{orderNumber:body.selectedOrderNumber,currency:'INR',itemSubtotalPaise:4900,supplyGstPaise:882,delightPaise:28,expressPaise:4900,convenienceFeePaise:266,convenienceGstPaise:48,totalPayablePaise:10968}});
          }
        }
        if(url.pathname==='/api/ecommerce/checkout'&&settings.orderForms){
          if(body.action==='website-nonpayment-readiness'){
            assert.ok(['leave-review','shipments-track'].includes(body.service));
            return json(route,{contract:body.service==='leave-review'?'F002-website-v1':'F006-website-v1',available:true});
          }
          if(body.action==='drop-docs-web-payment-status'){
            assert.equal(body.orderNumber,'WD-ORD-QA0001');
            return json(route,{contract:'F003-website-v1',orderNumber:body.orderNumber,state:'idle'});
          }
          if(body.action==='drop-docs-web-readiness')return json(route,{contract:'F003-website-v1',available:true,maxFiles:50,maxFileBytes:10485760,maxTotalBytes:262144000});
          if(body.action==='drop-docs-web-history'){
            assert.equal(body.orderNumber,'WD-ORD-QA0001');
            return json(route,{contract:'F003-website-v1',orderNumber:body.orderNumber,documents:[],responses:[],cursor:''});
          }
        }
        if(url.pathname==='/api/ecommerce/checkout'&&body.action==='website-nonpayment-readiness'&&settings.referral!==undefined){
          assert.deepEqual(body,{action:'website-nonpayment-readiness',service:'referral'});
          return json(route,{contract:'F008-website-v1',available:settings.referral});
        }
        if(url.pathname==='/api/ecommerce/checkout'&&body.action==='website-nonpayment-submit'&&settings.referral===true){
          assert.equal(body.service,'referral');
          assert.match(body.clickKey,/^[a-f0-9]{32}$/);
          assert.deepEqual(body,{action:'website-nonpayment-submit',service:'referral',clickKey:body.clickKey,
            referred_name:'Synthetic referral',referred_whatsapp:'+12025550123',referral_details:'Synthetic fixture only',
            permission_confirmed:true,consentVersion:'F008-website-sharing-consent-v2'});
          const attempts=calls.filter(c=>c.action==='website-nonpayment-submit');
          if(attempts.length===1)return json(route,{error:'SERVICE_UNAVAILABLE'},503);
          assert.equal(attempts.length,2);
          assert.deepEqual(attempts[0].body,body,'Retry must retain the exact click key and immutable payload');
          return json(route,{contract:'F008-website-v1',status:'SUBMITTED',reference:'WD-REF-0123456789ABCDEF01234567'});
        }
        throw Error('Unexpected fixture API action '+url.pathname+' '+body.action);
      }
      if(method==='GET'&&allowedCheckoutStatic(url,origin)&&(!['fetch','xhr'].includes(req.resourceType())||url.pathname.startsWith('/_next/data/')))return route.continue();
      return route.abort();
    });
    const page=await context.newPage();page.setDefaultTimeout(9000);
    await fn({page,calls,releaseQuote,check});
    assert.equal(calls.filter(c=>c.action==='prepare').length,settings.allowPrepare?1:0,'Only the explicit matching Save & Pay case may prepare once');
    assert.ok(!calls.some(c=>/verify|resume|payment-complete/.test(c.action)),'No capture, verification or recovery writes');
  } catch(e){failures.push(name+' '+width+' harness: '+String(e.message).slice(0,400));console.log('FOCUSED_FAIL',name,width,String(e.message).slice(0,400));}
  finally {releaseQuote();await context.close();}
}
const widths=process.env.FOCUSED_QA_WIDTHS==='desktop-only'?[1440]:[1440,390];
try{
 for(const width of widths){
  await run('checkout',width,async({page,calls,releaseQuote,check})=>{
    await page.goto(new URL('/checkout/?test=WCTEST1R26',origin).href,{waitUntil:'domcontentloaded'});
    await page.locator('.cart-order-summary').waitFor();
    await page.waitForFunction(()=>!!document.querySelector('.cart-payment-panel'));
    for(let i=0;i<80&&!calls.some(c=>c.action==='quote');i++)await new Promise(r=>setTimeout(r,50));
    assert.ok(calls.some(c=>c.action==='quote'));
    // Let the pending request render once; keep the quote unresolved until
    // these checks establish that nothing payable or verbose is shown.
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await check('shared Checkout review hero',async()=>{
      const hero=page.locator('h1.rh-head');
      assert.equal(await hero.count(),1);
      assert.notEqual(await hero.getAttribute('data-public-static-heading'),'true');
      assert.equal(await hero.locator('.rp-mark').count(),1);
      assert.deepEqual((await hero.locator('.rp-cyc-word').allTextContents()).map(word=>word.trim()),['review','confirm','pay','continue']);
      assert.equal(await hero.locator('.rh-head-line').first().textContent(),'Your order, ready to');
      assert.equal(await page.locator('.rh-sub').textContent(),'Clear pricing, secure payments.');
      assert.equal(await page.locator('.rh-eyebrow').count(),1,'One canonical badge above Home-style heading');
      const geometry=await page.locator('.rh-shell.uses-home-rhythm').evaluate(root=>{
        const layout=root.querySelector('.rh-layout'),s=getComputedStyle(layout),first=layout.firstElementChild,next=first.nextElementSibling;
        return {top:parseFloat(s.paddingTop),bottom:parseFloat(s.paddingBottom),gap:parseFloat(s.rowGap),actualGap:next.getBoundingClientRect().top-first.getBoundingClientRect().bottom,descriptionGap:parseFloat(getComputedStyle(root.querySelector('.rh-sub')).marginTop)};
      });
      // PublicPageFoundation tightens only the first desktop fine-pointer gap.
      // Assert the media query and the painted distance separately from row-gap.
      const desktop=width>=1025;
      assert.equal(await page.evaluate(()=>matchMedia('(min-width:1025px) and (pointer:fine)').matches),desktop);
      assert.deepEqual(geometry,{
        top:desktop||width<768?48:80,
        bottom:width<768?40:48,
        gap:width<768?64:96,
        actualGap:desktop||width<768?64:96,
        descriptionGap:24,
      },'Checkout must use Home geometry even when content-fit');
    });
    await check('no wizard',async()=>assert.equal(await page.getByRole('navigation',{name:'Checkout progress'}).count(),0));
    await check('single item without quantity controls',async()=>{
      assert.equal(await page.locator('.cart-row').count(),1);
      assert.equal(await page.locator('.cart-row .cart-qty,.cart-select-single').count(),0);
      assert.equal(await page.getByRole('button',{name:/Increase .* quantity|Decrease .* quantity/}).count(),0);
    });
    await check('quiet pending quote',async()=>{
      for(const copy of ['Checking price…','Loading checkout…','Loading your cart…','Checking your checkout details.'])assert.equal(await page.getByText(copy,{exact:true}).count(),0,copy);
    });
    await check('no unverified Pay',async()=>assert.equal(await page.locator('.cart-pay-website').count(),0));
    releaseQuote();
    await page.getByRole('region',{name:'Checkout details'}).waitFor();
    await check('returning customer sees editable saved details',async()=>{
      assert.equal(await page.getByLabel('First name',{exact:true}).inputValue(),profile.firstName);
      assert.equal(await page.getByLabel('Last name',{exact:true}).inputValue(),profile.lastName);
      assert.equal(await page.getByLabel('Organization',{exact:true}).inputValue(),profile.companyName);
      assert.equal(await page.getByLabel('Street address',{exact:true}).inputValue(),profile.address.addressLine1);
      assert.equal(calls.filter(c=>c.action==='prepare').length,0);
    });
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.waitForFunction(()=>{const b=document.querySelector('.cart-pay-website');return b&&!b.disabled;});
    await check('exact invoice rows',async()=>assert.deepEqual(await page.locator('.cart-payment-panel .receipt-charges > div').evaluateAll(rows=>rows.map(row=>[row.querySelector('dt').textContent.trim(),row.querySelector('dd').textContent.trim()])),[['Items Subtotal','₹0.99'],['Delight','−₹0.01'],['Convenience Fee','₹0.02'],['Amount payable','₹1.00']]));
    await check('one Pay action with the exact reviewed amount below total',async()=>{
      const button=page.getByRole('button',{name:'Pay ₹1.00',exact:true});
      assert.equal(await button.count(),1);
      assert.ok(await button.isEnabled());
      assert.equal(await page.getByRole('heading',{name:'Customer details',exact:true}).count(),1);
      assert.equal(await page.getByText('Checkout saves your details and opens secure payment.',{exact:true}).count(),0);
      assert.equal(await page.getByText('Checkout verifies your details before you review the total.',{exact:true}).count(),0);
      assert.ok(await page.evaluate(()=>document.querySelector('.receipt-total').getBoundingClientRect().bottom<=document.querySelector('.cart-pay-website').getBoundingClientRect().top+1));
      assert.ok(await page.evaluate(()=>{
        const total=document.querySelector('.receipt-total').getBoundingClientRect();
        const action=document.querySelector('.cart-pay-website').getBoundingClientRect();
        const cancel=document.querySelector('.cart-actions a[href="/shop/"]').getBoundingClientRect();
        return Math.abs(total.left-cancel.left)<2&&Math.abs(total.right-action.right)<2&&
          Math.abs(action.width-cancel.width)<2&&Math.abs(action.left-cancel.right-10)<2&&
          Math.abs(action.top-cancel.top)<2&&action.height>=54&&cancel.height>=54;
      }),'Total and the Cancel/Pay row share the same content edges');
      const container=page.locator('section.cart-in.public-auth-task-container');
      assert.equal(await container.count(),1);
      assert.equal(await container.getAttribute('data-public-task-frame'),'idle','Checkout has a resting section frame when its quote is ready');
      const perimeter=await container.evaluate(el=>{const s=getComputedStyle(el,'::before');return {width:s.borderTopWidth,color:s.borderTopColor,radius:s.borderRadius,events:s.pointerEvents}});
      assert.deepEqual(perimeter,{width:'1px',color:'rgb(227, 239, 198)',radius:'16px',events:'none'},'Checkout shares the approved Auth/Vault perimeter without resizing');
      for(const part of ['.cart-customer-summary','.cart-order-summary','.cart-payment-panel','.receipt-total','.cart-pay-website']){
        assert.equal(await container.locator(part).count(),1,part+' must be inside the same container');
      }
      const geometry=await container.evaluate(el=>{const s=getComputedStyle(el);const parent=el.parentElement,ps=getComputedStyle(parent);return {width:el.getBoundingClientRect().width,available:parent.clientWidth-parseFloat(ps.paddingLeft)-parseFloat(ps.paddingRight),padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],columns:getComputedStyle(el.querySelector('.cart-review-grid')).gridTemplateColumns.split(' ').length}});
      assert.equal(geometry.columns,1);
      assert.ok(Math.abs(geometry.width-Math.min(720,geometry.available))<2&&geometry.width<=width,'Task fills the available reading measure');
      const auth=await page.context().newPage();
      try{
        await auth.goto(new URL('/auth?return=/checkout/',origin).href,{waitUntil:'domcontentloaded'});
        const authContainer=auth.locator('.auth-card.public-auth-task-container');
        await authContainer.waitFor();
        const details=authContainer.getByRole('region',{name:'Customer details',exact:true});
        await details.waitFor({state:'visible'});
        assert.equal(await details.count(),1,'Exactly one customer details region');
        assert.equal(await details.getByLabel('First name',{exact:true}).inputValue(),profile.firstName);
        assert.equal(await details.getByLabel('Organization',{exact:true}).inputValue(),profile.companyName);
        const authGeometry=await authContainer.evaluate(el=>{const s=getComputedStyle(el);return {width:el.getBoundingClientRect().width,padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft]}});
        assert.ok(Math.abs(geometry.width-authGeometry.width)<2,'Checkout width matches Auth');
        assert.deepEqual(geometry.padding,authGeometry.padding,'Checkout padding matches Auth');
      }finally{await auth.close();}
    });
    await check('public Hilos stays public and protected actions verify the saved profile',async()=>{
      const nav=await page.context().newPage();
      try {
        await nav.goto(new URL('/shop/',origin).href,{waitUntil:'domcontentloaded'});
        const before=calls.filter(c=>c.action==='profile').length;
        await nav.getByRole('button',{name:'Open navigation',exact:true}).click();
        await nav.locator('nav[aria-label="Public navigation"]').getByRole('link',{name:'Hilos',exact:true}).click();
        await nav.waitForURL(url=>url.pathname==='/hilos/');
        assert.equal(calls.filter(c=>c.action==='profile').length,before,'Public destinations do not require a profile');
        await nav.getByRole('button',{name:'Open navigation',exact:true}).click();
        await nav.getByRole('searchbox',{name:'Search navigation'}).fill('Subscribe');
        await nav.getByRole('searchbox',{name:'Search navigation'}).waitFor();
        assert.equal(await nav.locator('.nav-results a[href="/orders/#service=subscribe"]').count(),0);
        await nav.goto(new URL('/orders/request/#action=customer-information',origin).href,{waitUntil:'domcontentloaded'});
        await nav.getByRole('heading',{name:'Customer Information',exact:true}).waitFor();
        assert.ok(calls.filter(c=>c.action==='profile').length>before,'Protected service requires owned profile read');
        assert.equal(calls.filter(c=>c.action==='prepare').length,0);
      } finally { await nav.close(); }
    });
  });
  await run('Hilos SKU without repeated price',width,async({page,calls,releaseQuote,check})=>{
    await page.addInitScript(()=>localStorage.setItem('wecare.cart.v1',JSON.stringify([{productId:'2d5dff1a-2542-5839-9c6e-e65d10fcc643',variantId:'GOS7K4M2',ref:'2d5dff1a-2542-5839-9c6e-e65d10fcc643:GOS7K4M2',slug:'hilos',name:'Hilos',formattedPrice:'₹899.00',quantity:1}])));
    await page.goto(new URL('/checkout/',origin).href,{waitUntil:'domcontentloaded'});
    const row=page.locator('.cart-row');
    await row.waitFor();
    await check('exact item name and SKU, no duplicate price',async()=>{
      assert.equal(await row.count(),1);
      assert.equal(await row.locator('.cart-name').textContent(),'Hilos');
      assert.equal(await row.locator('.cart-sku').textContent(),'SKU: GOS7K4M2');
      assert.equal(await row.locator('.cart-price').count(),0);
      assert.doesNotMatch(await row.textContent(),/₹899|base/i);
      assert.deepEqual(await page.locator('.cart-in.public-auth-task-container').evaluate(el=>{const s=getComputedStyle(el);return [s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth]}),['0px','0px','0px','0px']);
    });
    releaseQuote();
    await page.locator('.receipt-total dd').waitFor();
    await check('synthetic verified quote remains authoritative',async()=>{
      assert.equal(await page.locator('.receipt-total dd').textContent(),'₹899.00');
      assert.ok(calls.some(c=>c.action==='quote'&&c.body.lineItems[0].catalogReference.options.variantId==='GOS7K4M2'));
    });
  },{variantId:'GOS7K4M2'});
  for(const legacy of ['quantity','multiple']){
    await run('legacy '+legacy,width,async({page,calls,releaseQuote,check})=>{
      const first={ref:'native:commerce-test-1:WCTEST1R26',productId:'native:commerce-test-1',variantId:'WCTEST1R26',slug:'',name:'Commerce Test - Rs 1',formattedPrice:'₹0.99',quantity:legacy==='quantity'?2:1};
      const other={ref:'native:commerce-test-2:WCTEST2R26',productId:'native:commerce-test-2',variantId:'WCTEST2R26',slug:'',name:'Commerce Test - Rs 2',formattedPrice:'₹2.00',quantity:1};
      await page.addInitScript(items=>{
        if(!sessionStorage.getItem('single-item-legacy-seeded')){
          localStorage.setItem('wecare.cart.v1',JSON.stringify(items));
          sessionStorage.setItem('single-item-legacy-seeded','1');
        }
      },legacy==='quantity'?[first]:[first,other]);
      await page.goto(new URL('/checkout/',origin).href,{waitUntil:'domcontentloaded'});
      await page.getByText('Choose one item to continue.',{exact:true}).waitFor();
      await check('legacy basket stays intact until explicit selection',async()=>{
        assert.equal(await page.locator('.cart-row').count(),legacy==='quantity'?1:2);
        assert.equal(await page.locator('.cart-qty').count(),0);
        assert.equal(await page.locator('.cart-pay-website').count(),0);
        assert.equal(await page.locator('.cart-profile-payment-actions .checkout-profile-primary').count(),0);
        assert.equal(calls.filter(c=>c.action==='quote'||c.action==='prepare').length,0);
        assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1'))[0].quantity),first.quantity);
      });
      releaseQuote();
      await page.getByRole('button',{name:'Keep one Commerce Test - Rs 1',exact:true}).click();
      await page.waitForFunction(()=>{const b=document.querySelector('.cart-pay-website');return b&&!b.disabled;});
      await check('repair returns one unit with authoritative amount',async()=>{
        assert.equal(await page.locator('.cart-row').count(),1);
        assert.equal(await page.locator('.cart-select-single').count(),0);
        assert.equal(await page.locator('.receipt-total dd').textContent(),'₹1.00');
        const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('wecare.cart.v1')));
        assert.equal(stored.length,1);assert.equal(stored[0].quantity,1);
        assert.equal(calls.filter(c=>c.action==='prepare').length,0);
      });
    });
  }
  for(const changedPrice of [false,true]){
    await run(changedPrice?'profile price changed':'profile one action',width,async({page,calls,releaseQuote,check})=>{
      await page.goto(new URL('/checkout/?test=WCTEST1R26',origin).href,{waitUntil:'domcontentloaded'});
      await page.locator('.cart-order-summary').waitFor();
      for(let i=0;i<80&&!calls.some(c=>c.action==='profile');i++)await new Promise(r=>setTimeout(r,50));
      releaseQuote();
      const button=page.locator('.cart-profile-payment-actions').getByRole('button',{name:'Checkout',exact:true});
      await button.waitFor();
      await check('incomplete details disable Checkout',async()=>{
        assert.ok(await button.isDisabled());
        assert.equal(calls.filter(c=>c.action==='prepare').length,0);
      });
      await page.getByLabel('First name',{exact:true}).fill('Synthetic');
      await page.getByLabel('Last name',{exact:true}).fill('Customer');
      await page.getByLabel('Organization',{exact:true}).fill(profile.companyName);
      await page.getByLabel('Job title',{exact:true}).fill(profile.designation);
      await page.getByLabel('Apartment / suite / unit',{exact:true}).fill(profile.address.addressLine2);
      await page.getByLabel('Landmark / neighborhood',{exact:true}).fill(profile.address.locality);
      await page.getByLabel('Street address',{exact:true}).fill('Synthetic street');
      await page.getByLabel('City',{exact:true}).fill('Kolkata');
      await page.getByRole('combobox',{name:'State / region',exact:true}).click();
      await page.getByRole('option',{name:'West Bengal',exact:true}).click();
      await page.getByLabel('Postal code',{exact:true}).fill('700001');
      await page.waitForFunction(()=>{const b=document.querySelector('.cart-profile-payment-actions .checkout-profile-primary');return b&&!b.disabled;});
      await check('amount and single action below order',async()=>{
        assert.equal(await page.getByRole('button',{name:'Save details',exact:true}).count(),0);
        assert.equal(await page.getByText('Checkout saves your details and opens secure payment.',{exact:true}).count(),0);
        assert.equal(await page.getByText('Checkout verifies your details before you review the total.',{exact:true}).count(),0);
        assert.ok(await page.evaluate(()=>{
          const total=document.querySelector('.receipt-total').getBoundingClientRect();
          const action=document.querySelector('.cart-profile-payment-actions .checkout-profile-primary').getBoundingClientRect();
          return Math.abs(total.left-action.left)<2&&Math.abs(total.width-action.width)<2&&action.top>=total.bottom-1&&action.height>=54;
        }),'Profile checkout action aligns with the amount');
        assert.equal(await page.locator('.cart-pay-website').count(),0);
        assert.equal(await page.locator('.cart-profile-payment-actions').getByRole('button',{name:'Checkout',exact:true}).count(),1);
        assert.equal(await page.locator('.cart-payment-panel .receipt-total dd').textContent(),'₹1.00');
        assert.ok(await button.isEnabled());
        assert.equal(calls.filter(c=>c.action==='prepare').length,0);
        assert.ok(await page.evaluate(()=>document.querySelector('.cart-order-summary').getBoundingClientRect().bottom<=document.querySelector('.cart-profile-payment-actions button').getBoundingClientRect().top));
      });
      await button.click();
      if(changedPrice){
        await page.getByText('The amount changed. Review the updated total before checkout.',{exact:true}).waitFor();
        assert.equal(await page.locator('.cart-payment-panel .receipt-total dd').textContent(),'₹1.01');
        assert.equal(await page.locator('.checkout-profile').count(),0);
        assert.ok(await page.locator('.cart-pay-website').isEnabled());
        assert.equal(calls.filter(c=>c.action==='prepare').length,0);
      }else{
        await page.waitForFunction(()=>window.__focusedPaymentOpens===1);
        assert.equal(await page.evaluate(()=>window.__focusedPaymentAmount),100);
        assert.equal(calls.filter(c=>c.action==='prepare').length,1);
        const saveAt=calls.findIndex(c=>c.path==='/api/customer/profile');
        const prepareAt=calls.findIndex(c=>c.action==='prepare');
        assert.ok(saveAt>=0&&prepareAt>saveAt);
        assert.ok(calls.slice(saveAt+1,prepareAt).some(c=>c.action==='quote'),'A new ready quote is mandatory after save');
      }
    },{needsDetails:'PROFILE_REQUIRED',changedPrice,allowPrepare:!changedPrice});
  }
  await run('empty orders',width,async({page,calls,check})=>{
    await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Sign out'}).waitFor();
    await check('empty real table',async()=>{
      const table=page.locator('table.ord-table');
      await table.waitFor({timeout:5000});
      assert.deepEqual(await table.locator('thead th').allTextContents(),['Order #','Amount','Status','Actions']);
      assert.equal(await table.locator('tbody tr').count(),0);
    });
    await check('no empty promotions',async()=>{
      assert.equal(await page.getByText('No orders yet',{exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:/Review & Pay/}).count(),0);
      assert.equal(await page.locator('.wc-langbar,.ord-list details.wc-policy').count(),0);
      for (const selector of ['footer.ft-footer','.public-share','details.wc-policy']) {
        assert.equal(await page.locator(selector).count(),1,selector);
      }
      assert.equal(await page.locator('.public-policy-tail details.wc-policy').count(),1);
    });
    await check('read dues without opening panel',async()=>{
      for(let i=0;i<80&&!calls.some(c=>c.action==='customer-dues-list');i++)await new Promise(r=>setTimeout(r,50));
      assert.ok(calls.some(c=>c.action==='customer-dues-list'));
    });
  });
  await run('verified unpaid invoice',width,async({page,check})=>{
    await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
    await check('verified invoice row',async()=>{
      const row=page.locator('.ord-table tbody tr').filter({hasText:'INV-QA-001'});
      await row.waitFor({timeout:9000});
      assert.equal(await row.locator('td').nth(0).innerText(),'₹123.45');
      assert.equal(await row.locator('td').nth(1).innerText(),'Unpaid');
      await row.locator('.orm-more').click();
      const menu=page.getByRole('dialog',{name:'Order actions'});
      const link=menu.getByRole('link',{name:'Review & Pay',exact:true});
      assert.equal(await link.getAttribute('href'),'/orders/request/#action=review-pay&invoice=qa-invoice');
      assert.equal(await page.getByRole('heading',{name:'Outstanding dues'}).count(),0);
    });
  },{dues:[{invoiceId:'qa-invoice',invoiceNumber:'INV-QA-001',amountPaise:12345,currency:'INR'}]});
  await run('verified dues in continuous paid order menu',width,async({page,check,calls})=>{
    await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
    await check('Review & Pay before Contribute; multiple dues require an exact choice',async()=>{
      await page.locator('.ord-due-row').filter({hasText:'INV-QA-002'}).waitFor();
      await page.getByRole('button',{name:'More actions for WD-ORD-QA0001',exact:true}).click();
      const menu=page.getByRole('dialog',{name:'Order actions'});
      await menu.getByRole('button',{name:'Review & Pay',exact:true}).waitFor();
      const labels=await menu.locator('.orm-title').allTextContents();
      assert.equal(labels[labels.indexOf('Review & Pay')+1],'Contribute');
      assert.equal(await menu.locator('.orm-section').count(),0);
      await menu.getByRole('button',{name:'Review & Pay',exact:true}).click();
      const chooser=page.locator('.osf-frame').filter({has:page.getByRole('heading',{name:'Choose invoice',exact:true})});
      await chooser.waitFor();
      const invoiceLinks=chooser.getByRole('link',{name:'Review & Pay',exact:true});
      assert.deepEqual(await invoiceLinks.evaluateAll(els=>els.map(el=>el.getAttribute('href'))),['/orders/request/#action=review-pay&invoice=qa-invoice-one','/orders/request/#action=review-pay&invoice=qa-invoice-two']);
      assert.equal(new URL(page.url()).pathname,'/orders/request/');
      assert.equal(await page.locator('.ord-table').count(),0,'Request has no order history table');
      assert.ok(!calls.some(c=>/prepare|verify|resume/.test(c.action)));
      await chooser.getByRole('button',{name:'Cancel',exact:true}).click();
      await chooser.waitFor({state:'detached'});
    });
  },{orders:[{orderNumber:'WD-ORD-QA0001',referenceId:'qa-layout-order',createdAt:1700000000,amountPaise:30000,currency:'INR',currencyUnexpected:false,status:'captured'}],dues:[
    {invoiceId:'qa-invoice-one',invoiceNumber:'INV-QA-001',amountPaise:12345,currency:'INR'},
    {invoiceId:'qa-invoice-two',invoiceNumber:'INV-QA-002',amountPaise:23456,currency:'INR'}
  ]});
  await run('dues failure',width,async({page,check})=>{
    await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
    await check('due error remains distinct from empty',async()=>{
      await page.getByText('Could not verify invoices.',{exact:true}).waitFor();
      assert.equal(await page.locator('.ord-table tbody tr').count(),0);
      assert.equal(await page.getByRole('link',{name:'Review & Pay',exact:true}).count(),0);
      assert.ok(await page.getByRole('button',{name:'Try again',exact:true}).isVisible());
    });
  },{duesError:true});
  await run('invalid unpaid invoice',width,async({page,check})=>{
    await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
    await check('malformed invoice cannot become payable',async()=>{
      await page.getByText('Could not verify invoices.',{exact:true}).waitFor();
      assert.equal(await page.locator('.ord-table tbody tr').count(),0);
      assert.equal(await page.getByRole('link',{name:'Review & Pay',exact:true}).count(),0);
    });
  },{dues:[{invoiceId:'../invalid',invoiceNumber:'INV-QA-INVALID',amountPaise:12345,currency:'INR'}]});
  await run('orders failure',width,async({page,check})=>{
    await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Try again',exact:true}).waitFor();
    await check('failure is not empty success',async()=>{
      assert.equal(await page.locator('.ord-table tbody tr').count(),0);
      assert.equal(await page.getByText('No orders yet',{exact:true}).count(),0);
      assert.ok(await page.getByRole('button',{name:'Try again',exact:true}).isVisible());
    });
  },{ordersError:true});
 }
 // Every Request page form uses the primary checkout task panel.
 // Exercise actual row actions with intercepted read-only fixture data.
 const orderPanelWidths=process.env.FOCUSED_QA_WIDTHS==='desktop-only'?[1440]:[1440,390,280];
 const panelOrder={orderNumber:'WD-ORD-QA0001',referenceId:'qa-layout-order',createdAt:1700000000,amountPaise:30000,currency:'INR',currencyUnexpected:false,status:'captured'};
 const orderTypeProfiles=process.env.FOCUSED_QA_WIDTHS==='desktop-only'?[[1440,900,false]]:[[1440,900,false],[280,653,true],[320,800,true],[344,882,true],[390,844,true],[430,900,true],[720,900,true],[844,390,true],[900,1000,true],[740,900,true,'hinge']];
 for(const [width,height,touch,hinge] of orderTypeProfiles){
   await run('orders typography',width,async({page,calls,check})=>{
     if(hinge){
       const cdp=await page.context().newCDPSession(page);
       await cdp.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false,screenWidth:width,screenHeight:height,displayFeature:{orientation:'vertical',offset:358,maskLength:24}});
       await cdp.send('Emulation.setDevicePostureOverride',{posture:{type:'folded'}});
     }
     await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
     const row=page.locator('.ord-table tbody tr').filter({hasText:'WD-ORD-QA0001'}).first();
     await row.waitFor();
     const due=page.locator('.ord-due-row').filter({hasText:'INV-QA-TYPE'});
     await due.waitFor();
     const mobile=width>=280&&width<=1024;
     const expected=mobile?(width<=340?'20px':'22px'):'19px';
     await check('Order history table and heading use readable type with local scroll',async()=>{
       const sizes=await page.evaluate(()=>{
         const size=s=>getComputedStyle(document.querySelector(s)).fontSize;
         const t=document.querySelector('.ord-table'),wrap=document.querySelector('.ord-tablewrap');
         const headers=[...t.querySelectorAll('thead > tr > th')].map(n=>getComputedStyle(n).fontSize);
         const bodyCells=[...t.querySelectorAll('tbody > tr > :is(th,td)')].map(n=>getComputedStyle(n).fontSize);
         // Negative control: the old compact rule still applies to a plain legacy table.
         // This synthetic table is inert, invisible, out of flow and removed before geometry sampling.
         let legacy=null;
         if(matchMedia('(max-width: 768px)').matches){
           const fixture=document.createElement('table');
           fixture.inert=true;fixture.setAttribute('aria-hidden','true');
           fixture.style.cssText='position:fixed;visibility:hidden;inset:0 auto auto 0;pointer-events:none';
           fixture.innerHTML='<thead><tr><th>Fixture heading</th></tr></thead><tbody><tr><td>Fixture cell</td></tr></tbody>';
           document.body.append(fixture);
           try{
             legacy=[...fixture.querySelectorAll('th,td')].map(n=>{const s=getComputedStyle(n);return [s.fontSize,s.paddingTop,s.paddingLeft,s.whiteSpace];});
           }finally{fixture.remove();}
         }
         return {head:size('.rh-head'),order:size('.ord-ordno'),amount:size('.ord-amount'),status:size('.ord-status-label'),date:size('.ord-subdate'),header:size('.ord-th'),due:size('.ord-due-row .ord-status'),headers,bodyCells,legacy,scroll:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth,table:t.getBoundingClientRect().width,wrap:wrap.getBoundingClientRect().width,overflow:getComputedStyle(wrap).overflowX};
       });
       assert.equal(sizes.order,mobile?'18px':'16px');assert.equal(sizes.amount,mobile?'20px':'17px');
       assert.equal(sizes.status,mobile?'18px':'14px');assert.equal(sizes.date,mobile?'16px':'14px');assert.equal(sizes.header,mobile?'16px':'14px');
       assert.equal(sizes.headers.length,4,'All four semantic column headers exist');
       assert.ok(sizes.headers.every(s=>s===(mobile?'16px':'14px')),'Orders heading cells: '+JSON.stringify(sizes.headers));
       assert.ok(sizes.bodyCells.length>=8&&sizes.bodyCells.every(s=>s===(mobile?'18px':'16px')),'Orders data cells, including native row headers: '+JSON.stringify(sizes.bodyCells));
       if(sizes.legacy!==null)assert.deepEqual(sizes.legacy,[['12px','8px','10px','nowrap'],['12px','8px','10px','nowrap']],'Legacy mobile table retains its existing compact geometry');
       if(mobile){assert.equal(sizes.due,'18px');assert.ok(hinge?sizes.head==='34px':parseFloat(sizes.head)>=30&&parseFloat(sizes.head)<=44);}
       assert.ok(sizes.scroll<=sizes.viewport+1&&sizes.overflow==='auto'&&sizes.table>=sizes.wrap-1,JSON.stringify(sizes));
       assert.deepEqual(await page.locator('.ord-table thead th').allTextContents(),['Order #','Amount','Status','Actions']);
     });
     const inspect=async trigger=>{
       await trigger.click();
       const menu=page.getByRole('dialog',{name:'Order actions'});
       await menu.waitFor();
       const values=await menu.evaluate(el=>{
         const style=n=>{const s=getComputedStyle(n);return {label:n.textContent.trim(),size:s.fontSize,weight:s.fontWeight,case:s.textTransform,font:s.fontFamily};};
         const r=el.getBoundingClientRect();
         return {titles:[...el.querySelectorAll('.orm-title,.orm-family-title')].map(style),
           descriptions:[...el.querySelectorAll('.orm-sub')].map(style),search:getComputedStyle(el.querySelector('.orm-search')).fontSize,
           rows:[...el.querySelectorAll('.orm-item')].map(n=>n.getBoundingClientRect().height),left:r.left,right:r.right,viewport:document.documentElement.clientWidth};
       });
       assert.ok(values.titles.length>0&&values.titles.every(t=>t.size===expected&&t.weight==='600'&&t.case==='none'&&t.font.includes('Inter')),JSON.stringify(values));
       assert.ok(values.descriptions.length>0&&values.descriptions.every(t=>t.size===(mobile?'16px':'14px')&&t.weight==='400'),JSON.stringify(values.descriptions));
       assert.equal(values.search,mobile?'18px':'16px');
       assert.ok(values.rows.every(h=>h>=(mobile?52:46)-1));
       assert.ok(values.left>=-1&&values.right<=values.viewport+1);
       if(hinge)assert.ok(values.right<=359||values.left>=381,'Order Actions must not cross the fold hinge');
       return menu;
     };
     await check('Every paid-order action and submenu uses shared menu roles',async()=>{
       const menu=await inspect(row.locator('.orm-more'));
       const labels=await menu.locator('.orm-title').allTextContents();
       for(const label of ['Submit Request','Request Amendment','Drop Docs','Vault','Track','Pickup Request','Leave Review','Referral','View Response','Review & Pay','Contribute'])assert.ok(labels.includes(label),label);
       assert.ok(!labels.includes('Subscribe'));
       await menu.getByRole('searchbox',{name:'Search order actions'}).fill('Pickup Request');
       const pickup=menu.locator('.orm-title').filter({hasText:'Pickup Request'});await pickup.waitFor();
       assert.equal(await pickup.evaluate(el=>getComputedStyle(el).fontSize),expected);
       await page.keyboard.press('Escape');await page.keyboard.press('Escape');
       await menu.waitFor({state:'hidden'});
     });
     await check('Review-only due menu shares the scale and retains exact invoice target',async()=>{
       const menu=await inspect(due.locator('.orm-more'));
       assert.deepEqual(await menu.locator('.orm-title').allTextContents(),['Review & Pay']);
       assert.equal(await menu.getByRole('link',{name:'Review & Pay',exact:true}).getAttribute('href'),'/orders/request/#action=review-pay&invoice=qa-invoice-type');
       await page.keyboard.press('Escape');await menu.waitFor({state:'hidden'});
     });
     assert.ok(!calls.some(c=>/prepare|submit|verify-callback|upload|resume/.test(c.action)),'Menu typography inspection never starts a payment or write');
   },{orderForms:true,orders:[panelOrder],dues:[{invoiceId:'qa-invoice-type',invoiceNumber:'INV-QA-TYPE',amountPaise:12345,currency:'INR'}],touch,height});
 }
 for(const width of orderPanelWidths){
   await run('order form surfaces',width,async({page,calls,check})=>{
     const items=[
       ['Drop Docs','Upload documents','Upload & review'],
       ['Vault','Access your files','Open secure access'],
       ['Track','Tracking details','Submit request'],
       ['Leave Review',"What would you love us to make possible?",'Submit idea'],
       ['View Response','Read your replies','Done'],
       ['Contribute','Give back','Review & Pay'],
     ];
     for(const [item,heading,action] of items){
       await page.goto(new URL('/orders/',origin).href,{waitUntil:'domcontentloaded'});
       const more=page.getByRole('button',{name:'More actions for WD-ORD-QA0001',exact:true});
       await more.waitFor();
       await more.click();
       const menu=page.getByRole('dialog',{name:'Order actions'});
       await menu.locator('.orm-item').filter({has:page.getByText(item,{exact:true})}).click();
       const frame=page.locator('.osf-frame').filter({has:page.getByRole('heading',{name:heading,exact:true})});
       await frame.waitFor();
       const primary=frame.getByRole(item==='Vault'||item==='Contribute'?'link':'button',{name:action,exact:true});
       await primary.waitFor();
       await check(item+' uses the exact checkout panel',async()=>{
         if(item==='Vault'){
           assert.equal(await primary.getAttribute('href'),'/vault/?file=fixture-private-doc');
           assert.equal(await frame.getByText('Other order file',{exact:true}).count(),0);
           assert.equal(await frame.locator('a[href*="fixture-unrelated"]').count(),0);
         }
         const geometry=await frame.evaluate(el=>{
           const s=getComputedStyle(el),r=el.getBoundingClientRect();
           const table=document.querySelector('.ord-list'),parent=el.parentElement,ps=getComputedStyle(parent),available=parent.clientWidth-parseFloat(ps.paddingLeft)-parseFloat(ps.paddingRight);
           const controls=[...el.querySelectorAll('input:not([type="hidden"]),textarea,select,button,a')].filter(n=>n.getClientRects().length&&getComputedStyle(n).visibility!=='hidden');
           const fields=controls.filter(n=>n.matches('textarea,input:not([type="file"]):not([type="checkbox"]):not([type="radio"]),select,.public-form-select .ui-select-trigger')&&!n.matches(':focus'));
           return {surface:[s.backgroundColor,s.borderTopWidth,s.borderTopLeftRadius],
             separate:!table&&location.pathname==='/orders/request/',fit:Math.abs(r.width-Math.min(720,available))<2&&r.left>=-1&&r.right<=document.documentElement.clientWidth+1,
             controlsFit:controls.every(n=>{const b=n.getBoundingClientRect();return b.left>=r.left-1&&b.right<=r.right+1;}),
             fields:fields.map(n=>getComputedStyle(n).backgroundColor),scroll:document.documentElement.scrollWidth,viewport:document.documentElement.clientWidth};
         });
         assert.deepEqual(geometry.surface,['rgba(0, 0, 0, 0)','0px','0px']);
         assert.ok(geometry.separate&&geometry.fit&&geometry.controlsFit&&geometry.scroll<=geometry.viewport+1,JSON.stringify(geometry));
         assert.ok(await primary.evaluate(el=>el.getBoundingClientRect().height>=54));
         // Only ordinary text inputs are asserted: native consent/file/choice controls retain their roles.
         const inputs=frame.locator('.osf-field input[type="text"],.osf-field textarea,.checkout-profile-grid input:not([type="hidden"]),.address-fields input:not([type="hidden"])');
         for(const field of await inputs.all()){
           if(await field.isVisible()) {
             await checkIntegratedField(field);
           }
         }
       });
     }
     assert.ok(!calls.some(c=>/prepare|submit|verify-callback|upload|resume/.test(c.action)),'Panel preview must never initiate a write or payment');
   },{orderForms:true,orders:[panelOrder],touch:width<768,height:width===280?653:900});
 }
 // F008 uses a route-intercepted synthetic session; no referral or personal data reaches production.
 for(const width of process.env.FOCUSED_QA_WIDTHS==='desktop-only'?[1440]:[1440,390,280]){
  for(const enabled of [false,true]){
   await run('referral '+(enabled?'enabled':'disabled'),width,async({page,calls,check})=>{
    await page.goto(new URL('/orders/#service=referral',origin).href,{waitUntil:'domcontentloaded'});
    const frame=page.locator('.osf-frame').filter({has:page.getByRole('heading',{name:'Share a referral',exact:true})});
    await frame.waitFor();
    await check('Referral opens a single separate Request form',async()=>{
      assert.equal(new URL(page.url()).pathname,'/orders/request/');
      assert.equal(await page.locator('.ord-table').count(),0);
      assert.equal(await page.locator('.osf-frame').count(),1);
    });
    await check('Referral uses the same checkout panel and tonal field surface',async()=>{
      assert.deepEqual(await frame.evaluate(el=>{const s=getComputedStyle(el);return [s.backgroundColor,s.borderTopWidth,s.borderTopLeftRadius];}),['rgba(0, 0, 0, 0)','0px','0px']);
      await frame.getByLabel('Their name',{exact:true}).waitFor();
      const fields=frame.locator('.osf-field input:not([type="checkbox"]),.osf-field textarea');
      assert.equal(await fields.count(),3);
      for(const field of await fields.all())await checkIntegratedField(field);
    });
    const submit=frame.getByRole('button',{name:'Submit referral',exact:true});
    await submit.waitFor();
    await check('consent is never preselected or bypassed',async()=>{
      const consent=frame.getByRole('checkbox');
      assert.equal(await consent.isChecked(),false);
      assert.equal(await submit.isEnabled(),false);
      if(!enabled){
        assert.ok(await frame.getByText('Referral is not available on the website yet. No details have been collected.',{exact:true}).isVisible());
        assert.ok(await frame.getByLabel('Their name',{exact:true}).isDisabled());
        assert.equal(calls.filter(c=>c.action==='website-nonpayment-submit').length,0);
        return;
      }
      await frame.getByLabel('Their name',{exact:true}).fill('Synthetic referral');
      await frame.getByLabel('WhatsApp number',{exact:true}).fill('+12025550123');
      await frame.locator('textarea').fill('Synthetic fixture only');
      assert.equal(await submit.isEnabled(),false);
      await consent.check();
      assert.ok(await submit.isEnabled());
      await submit.click();
      const retry=frame.getByRole('button',{name:'Retry same submission',exact:true});
      await retry.waitFor();
      assert.ok(await frame.locator('textarea').isDisabled());
      assert.ok(await consent.isDisabled());
      await retry.click();
      await frame.getByText('Your referral has been shared privately with our team.',{exact:true}).waitFor();
      assert.ok(await frame.getByText('WD-REF-0123456789ABCDEF01234567',{exact:true}).isVisible());
      assert.equal(calls.filter(c=>c.action==='website-nonpayment-submit').length,2);
    });
   },{referral:enabled,orders:[{orderNumber:'WD-ORD-QA0001',referenceId:'qa-layout-order',createdAt:1700000000,amountPaise:30000,currency:'INR',currencyUnexpected:false,status:'captured'}],touch:width<768,height:width===280?653:900});
  }
 }
 // Focused visual matrix; no login, provider payment or customer write.
 if(process.env.FOCUSED_QA_WIDTHS!=='desktop-only'){
  const layoutDevices=[
    ['fold-cover-280',280,653],['fold-cover-320',320,800],['fold-cover-344',344,882],
    ['phone',390,844],['fold-unfolded',720,900],['fold-wide',884,1104],['phone-landscape',844,390],
    ['book-hinge',740,900]
  ];
  for(const [name,width,height] of layoutDevices){
    await run(name,width,async({page,calls,releaseQuote,check})=>{
      let hinge=false;
      if(name==='book-hinge'){
        const cdp=await page.context().newCDPSession(page);
        await cdp.send('Emulation.setDeviceMetricsOverride',{
          width,height,deviceScaleFactor:1,mobile:false,screenWidth:width,screenHeight:height,
          displayFeature:{orientation:'vertical',offset:358,maskLength:24}
        });
        await cdp.send('Emulation.setDevicePostureOverride',{posture:{type:'folded'}});
      }
      const homeUrl=new URL('/',origin).href;
      const homeResponse=await page.goto(homeUrl,{waitUntil:'domcontentloaded'});
      assert.equal(homeResponse?.status(),200,'Home export must return a real successful document');
      assert.equal(homeResponse.url(),homeUrl,'Reference must use the exact Home route');
      if(name==='book-hinge'){
        hinge=await page.evaluate(()=>matchMedia('(horizontal-viewport-segments:2)').matches);
        assert.ok(hinge && await page.evaluate(()=>innerWidth)===width,'Book hinge must expose two actual viewport segments at the requested width');
      }
      await page.locator('.home-close-panel').waitFor();
      const heroStyle = () => page.evaluate(()=>{
        const layout=document.querySelector('.home-layout,.rh-layout'),head=document.querySelector('h1.home-head,h1.rh-head'),sub=document.querySelector('.home-sub,.rh-sub');
        const a=getComputedStyle(layout),b=getComputedStyle(head),c=getComputedStyle(sub);
        return {layout:[a.paddingTop,a.paddingBottom,a.paddingLeft,a.paddingRight,a.rowGap,a.maxWidth],headline:[b.fontFamily,b.fontSize,b.fontWeight,b.lineHeight,b.letterSpacing,b.color],description:[c.fontFamily,c.fontSize,c.fontWeight,c.lineHeight,c.letterSpacing,c.color,c.marginTop]};
      });
      // Compare actual rendered Home and transaction documents without modifying CSS.
      await page.evaluate(async()=>{await document.fonts.ready;});
      const homeHeroStyle=await heroStyle();
      assert.equal(await page.locator('[data-public-type-scale="unified-v2"]').count(),1);
      assert.equal(await page.locator('main.home-shell[data-home-mobile-pilot="v1"]').count(),1);
      assert.equal(homeHeroStyle.description[1],'22px','Unified Home narrative reference');
      const expectedHero=hinge?34:Math.min(44,Math.max(30,width*.103));
      assert.ok(Math.abs(Number.parseFloat(homeHeroStyle.headline[1])-expectedHero)<.06,'Unified Home headline reference');
      const assertSharedHero=async()=>{
        await page.evaluate(async()=>{await document.fonts.ready;});
        assert.equal(await page.locator('[data-public-type-scale="unified-v2"]').count(),1);
        assert.equal(await page.locator('main.home-shell[data-home-mobile-pilot="v1"]').count(),0,'Home-specific layout marker must not leak');
        assert.deepEqual(await heroStyle(),homeHeroStyle,'Transaction headline, description and shell match actual Home');
      };
      const checkPanel=async selector=>{
        const panel=page.locator(selector);
        await panel.waitFor();
        const geometry=await panel.evaluate(el=>{
          const s=getComputedStyle(el),r=el.getBoundingClientRect(),parent=el.parentElement,p=parent.getBoundingClientRect(),ps=getComputedStyle(parent),available=parent.clientWidth-parseFloat(ps.paddingLeft)-parseFloat(ps.paddingRight);
          const controls=[...el.querySelectorAll('input:not([type="hidden"]),button,a,select')].filter(n=>n.getClientRects().length && getComputedStyle(n).visibility!=='hidden' && !n.closest('.country-panel'));
          return {surface:[s.backgroundColor,s.borderTopColor,s.borderTopWidth,s.borderTopLeftRadius],width:r.width,left:r.left,right:r.right,
            available,parentLeft:p.left,parentRight:p.right,viewport:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,
            padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],controlsFit:controls.every(n=>{const b=n.getBoundingClientRect();return b.left>=r.left-1&&b.right<=r.right+1;})};
        });
        assert.equal(geometry.surface[0],'rgba(0, 0, 0, 0)','Task layout has no outer background');
        assert.equal(geometry.surface[2],'0px','Task panel has no perimeter border');
        assert.equal(geometry.surface[3],'0px','Task layout has no decorative corner');
        const expectedPadding=await panel.evaluate(()=>window.innerWidth<360?'12px':(matchMedia('(max-width:767px), (max-width:1024px) and (any-pointer:coarse), (horizontal-viewport-segments:2)').matches?'16px':'24px'));
        assert.deepEqual(geometry.padding,Array(4).fill(expectedPadding),'Shared frame reserves breathing room inside the task measure');
        const single=selector.startsWith('.auth-card');
        assert.equal(await panel.getAttribute('data-public-task-size'),single?'single-field':null);
        assert.ok(Math.abs(geometry.width-Math.min(single?400:720,geometry.available))<2&&geometry.left>=geometry.parentLeft-1&&geometry.right<=geometry.parentRight+1,'Task fills available reading width');
        assert.ok(geometry.scroll<=geometry.viewport+1,'No horizontal page overflow');
        assert.ok(geometry.controlsFit,'Visible controls stay within the task panel');
        if(hinge)assert.ok(geometry.right<=359,'Task remains in the left pane, not across the hinge');
        return geometry;
      };
      const beforeAuth=calls.length;
      await page.goto(new URL('/auth/?return=/checkout/',origin).href,{waitUntil:'domcontentloaded'});
      // Verify the actual hydrated phone challenge rather than racing the static
      // shell against a session restore from the previous Home reference page.
      await page.waitForFunction(()=>document.querySelector('.auth-card form')?.getAttribute('aria-busy')==='false');
      assert.ok(calls.slice(beforeAuth).some(c=>c.action==='auth-state'),'Signed-out layout must bootstrap the intercepted phone challenge');
      assert.ok(!calls.slice(beforeAuth).some(c=>c.path==='/api/ecommerce/customer-session'),'Layout Auth must not restore a seeded session');
      await page.getByLabel('WhatsApp number',{exact:true}).waitFor();
      await check('Auth unboxed responsive form',async()=>{
        await checkPanel('.auth-card.public-auth-task-container');
        const phone=page.getByLabel('WhatsApp number',{exact:true});
        await phone.blur();
        await checkIntegratedField(phone);
        await phone.focus();
        await checkIntegratedField(phone,true);
        await phone.blur();
        const ordinaryTint=await page.evaluate(()=>{
          const fixture=document.createElement('div');
          fixture.className='sr-form'; fixture.inert=true; fixture.setAttribute('aria-hidden','true');
          fixture.style.cssText='position:absolute;left:-10000px;top:0';
          const field=document.createElement('input'); field.type='text';
          fixture.append(field); document.body.append(fixture);
          try{return getComputedStyle(field).backgroundColor;}finally{fixture.remove();}
        });
        assert.equal(ordinaryTint,'rgb(243, 249, 224)','Ordinary public request fields match checkout');
        await phone.fill('9000000000');
        await phone.blur();
        await checkIntegratedField(phone);
        await phone.fill('');
        await phone.blur();
        const button=page.locator('.auth-card').getByRole('button',{name:'Send code',exact:true});
        assert.ok(await button.isVisible());
        assert.ok(await button.evaluate(el=>el.getBoundingClientRect().height>=44));
        if(hinge){
          await page.getByRole('button',{name:/Calling code/}).click();
          await page.locator('.country-panel').waitFor();
          assert.ok(await page.locator('.country-panel').evaluate(el=>el.getBoundingClientRect().right<=359),'Country picker stays within pane');
          await page.keyboard.press('Escape');
        }
      });
      await page.goto(new URL('/checkout/?test=WCTEST1R26',origin).href,{waitUntil:'domcontentloaded'});
      releaseQuote();
      await page.locator('.cart-profile-payment-actions .checkout-profile-primary').waitFor();
      await page.locator('.receipt-total dd').waitFor();
      await check('Checkout unboxed surface, one item and responsive form',async()=>{
        await checkPanel('.cart-in.public-auth-task-container');
        await assertSharedHero();
        const fields=page.locator('.checkout-profile-grid input:not([type="hidden"]),.address-fields input:not([type="hidden"]),.address-fields .ui-select-trigger');
        const idleColors=()=>fields.evaluateAll(els=>els.filter(el=>el.getClientRects().length).map(el=>({name:el.getAttribute('autocomplete')||el.textContent||el.getAttribute('aria-label'),color:getComputedStyle(el.closest('[data-public-integrated-field],.public-form-select')).backgroundColor})));
        const idle=await idleColors();
        assert.ok(idle.length>=9,'Required form controls are open and visible');
        assert.equal(await page.getByLabel('WhatsApp username',{exact:true}).count(),1);
        assert.equal(await page.getByLabel('Organization',{exact:true}).count(),1);
        assert.equal(await page.getByLabel('Job title',{exact:true}).count(),1);
        assert.ok(idle.every(f=>f.color==='rgb(243, 249, 224)'),JSON.stringify(idle));
        assert.equal(await page.locator('[data-checkout-required] [aria-required="true"]').count(),11,'All eleven customer fields except username are required');
        assert.notEqual(await page.getByLabel('WhatsApp username',{exact:true}).getAttribute('aria-required'),'true');
        const first=page.getByLabel('First name',{exact:true});
        await first.fill('Synthetic');
        await first.blur();
        assert.ok((await idleColors()).every(f=>f.color==='rgb(243, 249, 224)'),'Filled fields retain the continuous surface');
        await first.fill('');
        await first.blur();
        assert.equal(await page.locator('.cart-row').count(),1);
        assert.equal(await page.locator('.cart-qty').count(),0);
        assert.equal(await page.locator('.receipt-total dd').textContent(),'₹1.00');
        const action=page.locator('.cart-profile-payment-actions .checkout-profile-primary');
        assert.equal(await action.textContent(),'Checkout');
        assert.ok(await action.isDisabled(),'Required details still gate payment');
        assert.ok(await action.evaluate(el=>el.getBoundingClientRect().height>=44));
        const grids=await page.locator('.checkout-profile-grid,.address-grid').evaluateAll(els=>els.map(el=>({width:el.getBoundingClientRect().width,columns:getComputedStyle(el).gridTemplateColumns.trim().split(/\s+/).length})));
        assert.ok(grids.length>=2);
        for(const g of grids)assert.equal(g.columns,g.width>=320?2:1,'Form columns follow available width');
        assert.equal(calls.filter(c=>c.action==='prepare').length,0);
      });
      for(const [service,note,sku] of [['submit-request','Note','RSR7M2P9'],['request-amendment','Change requested','RAM5Q8K4'],['request-pickup','Items to collect','SHP7Q4N9']]){
        // Default Submit Request has only the order selector; the two alternate
        // services append the explicit service. Keep the production parser strict.
        const selection='#action='+service+'&order=WD-ORD-QA0001';
        const firstCall=calls.length;
        await page.goto(new URL('/orders/request/'+selection,origin).href,{waitUntil:'domcontentloaded'});
        const form=page.locator('.sr-form');
        await form.getByRole('textbox',{name:note,exact:true}).waitFor();
        await form.locator('.receipt-total').waitFor();
        await check(service+' matches Checkout on '+name,async()=>{
          await checkPanel('.sr-form');
          await assertSharedHero();
          assert.equal(await page.locator('h1.rh-head .rh-head-line').first().textContent(),'Your request, ready to');
          assert.equal(new URL(page.url()).hash,selection,'Canonical request selection must survive navigation');
          const statusAction=service==='submit-request'?'request-service-web-status':service==='request-amendment'?'request-amendment-web-status':'request-pickup-web-status';
          assert.ok(calls.slice(firstCall).some(c=>c.action===statusAction&&c.body.selectedOrderNumber==='WD-ORD-QA0001'),'Exact synthetic service status was requested');
          const field=form.getByRole('textbox',{name:note,exact:true});
          assert.ok(await field.evaluate(el=>el.getBoundingClientRect().height>=116),'Request multiline control retains its minimum');
          await field.fill('Synthetic request details');
          await checkIntegratedField(field,true);
          assert.equal(await form.getByText(sku,{exact:true}).count(),1);
          assert.equal(await form.locator('.receipt-items li > span').count(),0);
          assert.deepEqual(await form.locator('.receipt-charges dt').allTextContents(),['Items Subtotal','Delight','Express','Convenience Fee','GST','Amount payable']);
          const action=form.getByRole('button',{name:'Checkout',exact:true});
          assert.equal(await action.count(),1);
          if(service==='request-amendment')await form.getByRole('textbox',{name:'Existing request'}).fill('WD-SR-QA0001');
          if(service==='request-pickup'){
            assert.ok(await action.isDisabled());
            const pickupAddress=form.getByRole('textbox',{name:'Pickup address'});
            // This responsive scenario deliberately has an unsaved profile.
            // The complete-profile case is covered independently in Checkout QA.
            assert.equal(await pickupAddress.inputValue(),'','No pickup default without saved details');
            await pickupAddress.fill('Synthetic address');
            const date=form.getByRole('textbox',{name:/Preferred date/});
            await date.fill('15/01/2027');
            await date.blur();
            assert.equal(await date.inputValue(),'15/01/2027');
            const picker=form.getByRole('combobox',{name:'Preferred pickup window'});
            await picker.click();
            await page.getByRole('option',{name:'Morning',exact:true}).click();
            assert.match(await picker.innerText(),/Morning/);
          }
          assert.ok(await action.isEnabled());
          assert.ok(await action.evaluate(el=>el.getBoundingClientRect().height>=54));
          assert.ok(!calls.some(c=>/request-.*-prepare/.test(c.action)),'No request payment initiated');
        });
      }
    },{layoutQA:true,needsDetails:'PROFILE_REQUIRED',requestForms:true,height,touch:true});
  }
 }
}finally{await browser.close();}
assert.equal(await verifyQaRevision(origin),revision);
console.log('FOCUSED_TRANSACTIONS',JSON.stringify({revision,failures,syntheticOnly:true,paymentInitiated:false,syntheticPaymentPrepareChecked:true}));
assert.equal(failures.length,0,failures.join('\n'));
