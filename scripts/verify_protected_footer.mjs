import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {initFocusedSessionHint} from './focused_fixture_session.mjs';
import {allowedCheckoutStatic} from './checkout_fixture_static.mjs';
import {qaOrigin} from './public_qa_origin.mjs';

// Use isolated browser contexts. Only static frontend requests leave the browser.
const {origin,snapshot}=qaOrigin();
const token='synthetic-footer-session';
const cases=[
  ['/orders/', 'Your orders', 'Corrections'],
  ['/orders/request/#action=customer-information','Customer Information','Service requests'],
  ['/orders/request/#action=vault','Access your files','Document access'],
  ['/orders/request/#action=vault','Access your files','Document access','empty'],
  ['/checkout/status/?a=qa-replaced','Checkout replaced','Payment confirmation'],
  ['/vault/?file=fixture-private-doc','Footer fixture.pdf','Document access'],
  ['/checkout/status/?a=qa-task-layout','Payment pending','Payment confirmation'],
  ['/checkout/status/?a=qa-complete','Payment successful','Payment confirmation'],
  ['/checkout/success/?a=qa-task-layout','Payment successful','Payment confirmation'],
];
const browser=await chromium.launch({executablePath:process.env.HOME_QA_CHROME});
const failures=[];
try {
  for(const width of [390,1280]){
    for(const [path,marker,label,variant] of cases){
      const context=await browser.newContext({viewport:{width,height:844},isMobile:width===390,hasTouch:width===390,serviceWorkers:'block',reducedMotion:'reduce',ignoreHTTPSErrors:snapshot});
      try {
        await context.addInitScript(initFocusedSessionHint,false);
        const reads=new Set();
        await context.route('**/*',route=>{
          const request=route.request(),url=new URL(request.url()),key=url.pathname;
          if(request.method()==='GET' && (allowedCheckoutStatic(url,origin) ||
             (url.origin===origin.origin && key==='/vault/')))return route.continue();
          if(!key.startsWith('/api/'))return route.abort();
          const headers={'access-control-allow-origin':origin.origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization,content-type,x-customer-csrf'};
          if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
          const json=data=>route.fulfill({headers,json:data});
          if(key==='/api/ecommerce/customer-session')return json({accessToken:token,expiresAt:Date.now()+3600000});
          if(request.headers().authorization!=='Bearer '+token)return route.abort();
          reads.add(key);
          if(key==='/api/ecommerce/my-orders')return json({orders:[],cursor:''});
          if(key==='/api/secure-files/mine' && variant==='empty')return json({files:[],count:0});
          if(key==='/api/secure-files/mine')return json({files:[{fileId:'fixture-private-doc',displayName:'Footer fixture.pdf',status:'active',accessState:'READY',paidEntitlementId:'qa-footer',sizeBytes:1024,contentType:'application/pdf',downloadCount:0}],count:1});
          if(key==='/api/ecommerce/checkout/status'){
            if(marker==='Checkout replaced')return json({attempt:{status:'PAYMENT_PENDING',paymentState:'VERIFYING',checkoutReplaced:true}});
            const attempt=marker==='Payment pending'
              ? {status:'PAYMENT_PENDING',paymentState:'PENDING'}
              : {status:'PAYMENT_PAID',paymentState:'SUCCESS',orderNumber:'QA-TASK-LAYOUT',invoiceIdentity:{referenceId:'qa-task-layout',createdAt:1}};
            return json({attempt});
          }
          const action=request.postDataJSON()?.action;
          if(action==='customer-dues-list')return json({invoices:[]});
          if(action==='request-service-web-summaries')return json({requestsByOrder:{}});
          if(action==='profile'||key==='/api/customer/profile')return json({status:'PROFILE_READY',contactId:'qa-only',name:'Synthetic Customer',firstName:'Synthetic',lastName:'Customer',profileComplete:true,addressComplete:true,phone:'',email:''});
          return route.abort();
        });
        const page=await context.newPage();
        page.setDefaultTimeout(9000);
        // Headings can render before the account data finishes loading.
        await Promise.all([
          page.waitForResponse(response=>response.ok() && response.request().method()!=='OPTIONS' &&
            reads.has(new URL(response.url()).pathname)),
          page.goto(new URL(path,origin).href,{waitUntil:'domcontentloaded',timeout:30000}),
        ]);
        await page.getByText(marker,{exact:true}).first().waitFor();
        let bottom=0;
        for(const selector of ['details.wc-policy','.ps-kicker','footer.ft-footer']){
          const element=page.locator(selector);
          assert.equal(await element.count(),1,selector);
          await element.scrollIntoViewIfNeeded();
          const rect=await element.evaluate(el=>{const r=el.getBoundingClientRect();return {top:r.top+scrollY,bottom:r.bottom+scrollY,x:r.x,right:r.right}});
          assert.ok(await element.isVisible()&&rect.top>=bottom-1&&rect.x>=-1&&rect.right<=width+1,selector);
          bottom=rect.bottom;
        }
        assert.equal(await page.locator('.ps-kicker').innerText(),'Stay connected');
        assert.equal(await page.locator('[data-public-dock-action="subscribe"]').count(),1);
        assert.equal(await page.getByRole('link',{name:'Subscribe',exact:true}).count(),1);
        const policy=page.locator('details.wc-policy');
        await policy.locator('summary').click();
        const labels=await policy.locator('tbody th').allTextContents();
        console.log(width,path,new URL(page.url()).pathname,labels.join(', '));
        assert.ok(labels.includes(label),'Missing '+label);
        if(path.endsWith('#action=vault')){
          assert.equal(await page.title(),'Vault | WECARE.DIGITAL');
          assert.ok(labels.includes('Confidentiality') && !labels.includes('Service requests'));
          if(variant==='empty'){
            await page.getByText(/No files are listed for this account/).waitFor();
            assert.equal(await page.getByText('Open secure access').count(),0);
          }else await page.getByText('Footer fixture.pdf',{exact:true}).first().waitFor();
        }
        if(marker==='Checkout replaced'){
          assert.equal(await page.locator('.pay-panel').getAttribute('aria-busy'),'false');
          assert.equal(await page.locator('.pay-panel button').count(),0);
          assert.match(await page.locator('.pay-note').first().innerText(),/do not pay again/);
        }
        if(marker==='Payment pending'){
          assert.match(await page.locator('.pay-note').first().innerText(),/We haven’t received payment confirmation yet\. Please do not pay again\./);
        }
        if(path.startsWith('/checkout/')){
          assert.ok(reads.has('/api/ecommerce/checkout/status'));
          assert.equal(labels.includes('Your purchase'),marker==='Payment successful');
          assert.ok(!labels.includes('Payment authorisation'));
        }
        if(path.startsWith('/vault/'))assert.equal(await page.getByRole('button',{name:'Share Orders',exact:true}).count(),1);
        assert.ok(await policy.locator('.wc-policy-body').isVisible());
      }catch(e){failures.push([width,path,e.message.slice(0,190)])}
      finally{await context.close()}
    }
  }
}finally{await browser.close()}
assert.deepEqual(failures,[]);
