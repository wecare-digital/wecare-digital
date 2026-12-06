import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { qaOrigin, canonicalOrigin, verifyQaRevision } from './public_qa_origin.mjs';
import { allowedCheckoutStatic } from './checkout_fixture_static.mjs';

const {origin,snapshot}=qaOrigin();
const revision=await verifyQaRevision(origin);
assert.ok(revision,'Exact source/export revision is required');
const token='synthetic-focused-transactions';
const profile={status:'PROFILE_READY',contactId:'qa-only',name:'Synthetic Customer',firstName:'Synthetic',lastName:'Customer',profileComplete:true,addressComplete:true,phone:'',email:'',address:{addressLine1:'Synthetic street',addressLine2:'',locality:'',city:'Kolkata',state:'West Bengal',postalCode:'700001',country:'India',countryCode:'IN',fullAddress:'Synthetic street, Kolkata'}};
const quote={status:'QUOTE_READY',quote:{currency:'INR',items:[{name:'Commerce Test - Rs 1',quantity:1,unitPricePaise:99,totalPaise:99}],charges:{merchandisePaise:99,supplyGstPaise:0,deliveryPaise:0,discountPaise:1,convenienceFeePaise:2,convenienceGstPaise:0,totalPaise:100,discountLabel:'Delight'}}};
const cors={'access-control-allow-origin':origin.origin,'access-control-allow-methods':'POST, OPTIONS','access-control-allow-headers':'authorization, content-type, x-customer-csrf','cache-control':'no-store'};
const json=(route,data,status=200)=>route.fulfill({status,headers:cors,contentType:'application/json',body:JSON.stringify(data)});
const allowedApi=new Set(['/api/ecommerce/customer-session','/api/customer/profile','/api/ecommerce/prepare-checkout','/api/ecommerce/my-orders','/api/ecommerce/checkout']);
const browser=await chromium.launch({headless:true});
const failures=[];
async function run(name,width,fn,settings={}) {
  const context=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block',ignoreHTTPSErrors:snapshot,reducedMotion:'reduce'});
  const calls=[];
  let releaseQuote=()=>{};
  const quoteGate=new Promise(resolve=>{releaseQuote=resolve;});
  const check=async(label,work)=>{
    try{await work();console.log('FOCUSED_PASS',name,width,label);}
    catch(e){const msg=String(e.message).slice(0,500);failures.push(name+' '+width+' '+label+': '+msg);console.log('FOCUSED_FAIL',name,width,label,msg);}
  };
  try {
    if(typeof context.routeWebSocket==='function') await context.routeWebSocket('**/*',s=>s.close());
    await context.addInitScript(()=>localStorage.setItem('wecare.customer.sessionHint',JSON.stringify({csrfToken:'qa-csrf',expiresAt:Date.now()+3600000,persistent:false})));
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),method=req.method();
      const api=(url.origin===origin.origin||url.origin===canonicalOrigin.origin)&&allowedApi.has(url.pathname);
      if(api&&method==='OPTIONS')return route.fulfill({status:204,headers:cors});
      if(api&&method==='POST'){
        const body=req.postDataJSON()||{};
        calls.push({path:url.pathname,action:body.action||'',body});
        if(url.pathname==='/api/ecommerce/customer-session')return json(route,{accessToken:token,expiresAt:Date.now()+3600000});
        assert.equal(req.headers().authorization,'Bearer '+token);
        if(url.pathname==='/api/customer/profile'||body.action==='profile')return json(route,profile);
        if(url.pathname==='/api/ecommerce/prepare-checkout'&&body.action==='quote'){
          assert.equal(body.lineItems.length,1);
          assert.equal(body.lineItems[0].catalogReference.options.variantId,'WCTEST1R26');
          await quoteGate;
          return json(route,quote);
        }
        if(url.pathname==='/api/ecommerce/my-orders')return json(route,{orders:[],cursor:''},settings.ordersError?503:200);
        if(url.pathname==='/api/ecommerce/checkout'&&body.action==='customer-dues-list'){
          assert.deepEqual(body,{action:'customer-dues-list'});
          return json(route,{invoices:settings.dues||[]},settings.duesError?503:200);
        }
        if(url.pathname==='/api/ecommerce/checkout'&&body.action==='request-service-web-summaries')return json(route,{requestsByOrder:{}});
        throw Error('Unexpected fixture API action '+url.pathname+' '+body.action);
      }
      if(method==='GET'&&allowedCheckoutStatic(url,origin)&&(!['fetch','xhr'].includes(req.resourceType())||url.pathname.startsWith('/_next/data/')))return route.continue();
      return route.abort();
    });
    const page=await context.newPage();page.setDefaultTimeout(9000);
    await fn({page,calls,releaseQuote,check});
    assert.ok(!calls.some(c=>/prepare|verify|resume|payment-complete/.test(c.action)),'No payment initiation, verification or provider operation');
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
    await check('no wizard',async()=>assert.equal(await page.getByRole('navigation',{name:'Checkout progress'}).count(),0));
    await check('quiet pending quote',async()=>{
      for(const copy of ['Checking price…','Loading checkout…','Loading your cart…','Checking your checkout details.'])assert.equal(await page.getByText(copy,{exact:true}).count(),0,copy);
    });
    await check('no unverified Pay',async()=>assert.equal(await page.locator('.cart-pay-website').count(),0));
    releaseQuote();
    await page.waitForFunction(()=>{const b=document.querySelector('.cart-pay-website');return b&&!b.disabled;});
    await check('exact invoice rows',async()=>assert.deepEqual(await page.locator('.cart-payment-panel .receipt-charges > div').evaluateAll(rows=>rows.map(row=>[row.querySelector('dt').textContent.trim(),row.querySelector('dd').textContent.trim()])),[['Items Subtotal','₹0.99'],['Delight','−₹0.01'],['Convenience Fee','₹0.02'],['Amount payable','₹1.00']]));
    await check('one Pay action directly below total',async()=>{
      const button=page.getByRole('button',{name:'Pay ₹1.00',exact:true});
      assert.equal(await button.count(),1);
      assert.ok(await button.isEnabled());
      assert.ok(await page.evaluate(()=>document.querySelector('.receipt-total').getBoundingClientRect().bottom<=document.querySelector('.cart-pay-website').getBoundingClientRect().top+1));
    });
  });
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
      assert.equal(await page.locator('footer.ft-footer,.public-share,details.wc-policy,.wc-langbar').count(),0);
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
      const link=row.getByRole('link',{name:'Review & Pay',exact:true});
      assert.equal(await link.getAttribute('href'),'/checkout/#due=qa-invoice');
      assert.equal(await page.getByRole('heading',{name:'Outstanding dues'}).count(),0);
    });
  },{dues:[{invoiceId:'qa-invoice',invoiceNumber:'INV-QA-001',amountPaise:12345,currency:'INR'}]});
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
}finally{await browser.close();}
assert.equal(await verifyQaRevision(origin),revision);
console.log('FOCUSED_TRANSACTIONS',JSON.stringify({revision,failures,syntheticOnly:true,paymentInitiated:false}));
assert.equal(failures.length,0,failures.join('\n'));
