#!/usr/bin/env node
// Layout smoke against the exact built export. All customer responses are synthetic;
// no external network, real session, OTP, payment or customer operation.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { canonicalOrigin, snapshotOrigin, verifyQaRevision } from './public_qa_origin.mjs';
import { initFocusedSessionHint } from './focused_fixture_session.mjs';
const require = createRequire(import.meta.url);
const deps = process.env.PUBLIC_MOTION_QA_DEPS;
const { chromium } = deps ? require(join(deps,'node_modules/playwright')) : await import('playwright');
const revision = process.env.PUBLIC_QA_REVISION;
assert.match(revision || '', /^[a-f0-9]{40}$/);
await verifyQaRevision(snapshotOrigin, revision);
const output = process.env.PUBLIC_QA_OUTPUT;
if (output) await mkdir(output,{recursive:true});
const routes = [
  ['/auth/', '.auth-card.public-auth-task-container', 'single-field'],
  ['/vault/?file=fixture-private-doc', '.sf-card.public-auth-task-container', 'vault'],
  ['/checkout/status/?a=qa-task-layout', '.co-card.public-auth-task-container', 'status'],
  ['/elsewhere/arogya-yatra/', '.ay-form .public-auth-task-container', 'appointment'],
  ['/elsewhere/activities/', '.eta-shell.public-unboxed-layout', 'travel'],
  ...['energy-calculator','cbam-supplier-pack','permit-tracker','scope-1-2-inventory'].map(name =>
    ['/atmos/mattercount/'+name+'/', '.gl-form.public-unboxed-layout', 'wide']),
];
const cors={'access-control-allow-origin':snapshotOrigin.origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'authorization, content-type, x-customer-csrf','cache-control':'no-store'};
const fixtureToken='synthetic-task-layout-only';
const browser = await chromium.launch({headless:true});
try {
  for (const [width,dir] of [[1440,'ltr'],[768,'ltr'],[390,'ltr'],[390,'rtl'],[280,'ltr']]) {
    for (const [path,selector,role] of routes) {
      const context = await browser.newContext({viewport:{width,height:900},hasTouch:width<768,ignoreHTTPSErrors:true,reducedMotion:role==='single-field'&&width===1440?'no-preference':'reduce',serviceWorkers:'block'});
      let releaseAuth=()=>{};
      const authGate=new Promise(resolve=>{releaseAuth=resolve;});
      try {
        let statusReads=0, vaultReads=0;
        if(typeof context.routeWebSocket==='function') await context.routeWebSocket('**/*',socket=>socket.close());
        if(role==='status'||role==='vault') await context.addInitScript(initFocusedSessionHint,false);
        await context.route('**/*', route => {
          const request=route.request(),url=new URL(request.url()),method=request.method();
          const json=data=>route.fulfill({status:200,headers:cors,json:data});
          if(path==='/auth/'&&url.origin===snapshotOrigin.origin&&url.pathname==='/auth/state'&&method==='GET')
            return authGate.then(()=>json({phase:'phone',csrf:'synthetic-layout-only',message:'',website:true,returnPath:'/checkout/',clientName:'',destination:''}));
          if(role==='vault'&&(url.origin===snapshotOrigin.origin||url.origin===canonicalOrigin.origin)){
            if(url.pathname==='/api/ecommerce/customer-session'){
              if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
              if(method!=='POST')return route.abort();
              assert.equal(request.headers()['x-customer-csrf'],'qa-csrf');
              return json({accessToken:fixtureToken,expiresAt:Date.now()+3600000});
            }
            if(url.pathname==='/api/secure-files/mine'){
              if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
              if(method!=='GET')return route.abort();
              assert.equal(request.headers().authorization,'Bearer '+fixtureToken);
              assert.equal(url.searchParams.get('file'),'fixture-private-doc');
              vaultReads++;
              return json({count:1,files:[{fileId:'fixture-private-doc',displayName:'Synthetic-long-filename-'+ 'x'.repeat(120)+'.pdf',status:'active',accessState:'READY',sizeBytes:1024,contentType:'application/pdf',downloadCount:0}]});
            }
          }
          if(role==='status'&&(url.origin===snapshotOrigin.origin||url.origin===canonicalOrigin.origin)
            && ['/api/ecommerce/customer-session','/api/ecommerce/checkout/status'].includes(url.pathname)){
            if(method==='OPTIONS')return route.fulfill({status:204,headers:cors});
            if(method!=='POST')return route.abort();
            if(url.pathname==='/api/ecommerce/customer-session'){
              assert.equal(request.headers()['x-customer-csrf'],'qa-csrf');
              return json({accessToken:fixtureToken,expiresAt:Date.now()+3600000});
            }
            assert.equal(request.headers().authorization,'Bearer '+fixtureToken);
            assert.deepEqual(request.postDataJSON(),{action:'status',paymentAttemptId:'qa-task-layout'});
            statusReads++;
            return json({attempt:{status:'PAYMENT_FAILED',resumeAvailable:false}});
          }
          return url.origin===snapshotOrigin.origin && ['GET','HEAD'].includes(method) && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
        });
        const page=await context.newPage();
        const response=await page.goto(new URL(path,snapshotOrigin).href,{waitUntil:'domcontentloaded'});
        assert.ok(response?.ok(),path+' HTTP response');
        if(role==='status'){
          await page.waitForURL(url=>url.pathname==='/checkout/'&&url.searchParams.get('a')==='qa-task-layout');
          await page.getByRole('heading',{name:'Payment not confirmed',exact:true}).first().waitFor({state:'visible'});
          assert.ok(statusReads>0,'Canonical status must resolve from a synthetic read');
        }
        const container=page.locator(selector);
        if(role==='vault'){
          await container.locator('.sf-file-name').waitFor({state:'visible'});
          assert.ok(vaultReads>0,'Vault must resolve from synthetic exact-file read');
        }
        await container.waitFor({state:'visible'});
        if(path==='/auth/'){
          const checking=container.locator('[data-field-state="checking"] > [data-public-integrated-field]');
          await checking.waitFor({state:'visible'});
          const motion=await checking.evaluate(el=>{const s=getComputedStyle(el);return {focus:el.matches(':focus-within'),outline:s.outlineStyle,width:s.outlineWidth,shadow:s.boxShadow,animation:s.animationName};});
          assert.equal(motion.focus,false,'Startup does not focus the field');
          assert.ok(motion.outline==='none'||motion.width==='0px','Checking must not paint an unfocused field outline');
          assert.equal(motion.shadow,'none','Checking must not add a field glow');
          assert.equal(motion.animation,'none','Checking must not animate the field');
          const glyph=checking.locator('..').locator('[data-field-feedback-glyph="checking"] svg');
          await glyph.waitFor({state:'visible'});
          assert.equal(await glyph.evaluate(el=>getComputedStyle(el).animationName),width===1440?'field-glyph-spin':'none','Existing checking glyph respects reduced motion');
          if(output)await page.screenshot({path:join(output,'auth-checking-'+width+'-'+dir+'.png'),fullPage:true});
          releaseAuth();
          await checking.waitFor({state:'detached'});
          await container.locator('.phone-control').waitFor({state:'visible'});
        }
        await page.evaluate(direction=>{document.documentElement.dir=direction;},dir);
        await page.evaluate(async()=>{await document.fonts.ready;});
        const result=await container.evaluate((el,role)=>{
          const s=getComputedStyle(el),r=el.getBoundingClientRect(),p=el.parentElement,ps=getComputedStyle(p);
          const available=p.clientWidth-parseFloat(ps.paddingLeft)-parseFloat(ps.paddingRight);
          const max=role==='travel'?940:role==='wide'?Infinity:role==='single-field'?400:['compact','vault'].includes(role)?560:720;
          const grid=el.closest('.ay-layout');
          const gridWidth=grid?.clientWidth;
          const documentWidth=document.documentElement.clientWidth;
          return {width:r.width,expected:Math.min(max,available),gridWidth,
            padding:[s.paddingTop,s.paddingRight,s.paddingBottom,s.paddingLeft],
            borders:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],
            background:s.backgroundColor,radius:s.borderRadius,shadow:s.boxShadow,
            left:r.left,right:r.right,documentWidth,scroll:document.documentElement.scrollWidth};
        },role);
        const label=width+' '+dir+' '+path;
        assert.deepEqual(result.padding,['0px','0px','0px','0px'],label+' outer padding');
        assert.deepEqual(result.borders,['0px','0px','0px','0px'],label+' outer borders');
        assert.deepEqual([result.background,result.radius,result.shadow],['rgba(0, 0, 0, 0)','0px','none'],label+' outer surface');
        assert.ok(Math.abs(result.width-result.expected)<2,label+' available width '+JSON.stringify(result));
        if(role==='appointment'&&result.gridWidth>=1108) assert.ok(Math.abs(result.width-720)<2,label+' parent must permit full reading measure');
        assert.ok(result.left>=-2&&result.right<=result.documentWidth+2,label+' viewport containment');
        assert.ok(result.scroll<=result.documentWidth+2,label+' page reflow');
        if(path==='/auth/') {
          const phone=await container.locator('.phone-control').evaluate(el=>{const r=el.getBoundingClientRect(),input=el.querySelector('input[type="tel"]').getBoundingClientRect(),country=el.querySelector('.country-trigger').getBoundingClientRect();return {width:r.width,height:r.height,inside:input.left>=r.left-1&&input.right<=r.right+1&&country.left>=r.left-1&&country.right<=r.right+1,input:input.width,trigger:country.width};});
          assert.ok(phone.inside&&phone.width<=result.width+1&&phone.input>0&&phone.trigger>=44&&phone.height<60,label+' compact phone and calling-code control containment '+JSON.stringify(phone));
          const field=container.locator('[data-public-integrated-field]').first();
          assert.equal(await field.locator('label').innerText(),'WhatsApp number');
          assert.equal(await field.locator('input[type="tel"]').getAttribute('placeholder'),null,'No duplicate visible label');
          const type=await field.evaluate(el=>({input:getComputedStyle(el.querySelector('input[type="tel"]')).fontSize, country:getComputedStyle(el.querySelector('.country-trigger')).fontSize,label:getComputedStyle(el.querySelector('label')).fontSize,role:getComputedStyle(document.documentElement).getPropertyValue('--public-form-value-size').trim()}));
          const expected=width<768?'18px':'20px';
          assert.equal(type.input,expected,label+' connected form value typography');
          assert.equal(type.country,expected,label+' calling code uses form value role');
          assert.equal(type.label,'15px',label+' connected tonal label typography');
          const skin=await field.evaluate(el=>({background:getComputedStyle(el).backgroundColor,radius:getComputedStyle(el).borderTopLeftRadius,labelBackground:getComputedStyle(el.querySelector('label')).backgroundColor}));
          assert.equal(skin.radius,'13px',label+' connected field radius');
          assert.notEqual(skin.background,'rgba(0, 0, 0, 0)',label+' connected field surface');
          assert.notEqual(skin.labelBackground,'rgba(0, 0, 0, 0)',label+' tonal label surface');
          const input=field.locator('input[type="tel"]');
          await input.focus();
          const focus=await field.evaluate(el=>({focus:el.matches(':focus-within'),style:getComputedStyle(el).outlineStyle,width:getComputedStyle(el).outlineWidth}));
          assert.deepEqual(focus,{focus:true,style:'solid',width:'2px'},label+' ordinary accessible field focus preserved');
          await input.blur();
          assert.equal(await container.getByText('Privacy Policy',{exact:true}).count(),0,label+' no standalone privacy text');
          assert.equal(await container.locator('[data-legal-privacy-notice]').count(),0);
        }
        if(role==='vault'){
          const fits=await container.locator('.sf-file-name').evaluate(el=>el.scrollWidth<=el.clientWidth+1);
          assert.ok(fits,label+' long filename wraps');
          assert.equal(await page.locator('details.wc-policy').count(),1,label+' Vault policy preserved');
        }
        const actions = await container.locator('button[data-wc-action]:not([data-wc-action="icon"]):visible').evaluateAll(nodes=>nodes.map(el=>{
          const s=getComputedStyle(el),r=el.getBoundingClientRect();
          return {label:el.textContent.trim(),radius:s.borderTopLeftRadius,height:r.height,size:el.dataset.wcActionSize||'md'};
        }));
        for(const action of actions){
          assert.equal(action.radius,'13px',label+' V6 radius '+action.label);
          assert.ok(action.height>=({sm:44,md:54,lg:58}[action.size]||54)-.5,label+' V6 height '+action.label);
        }
        if(output)await page.screenshot({path:join(output,'task-'+width+'-'+dir+'-'+path.replace(/[^a-z0-9]+/gi,'-')+'.png'),fullPage:true});
        console.log('PASS',label,Math.round(result.width)+'px');
      } finally { releaseAuth(); await context.close(); }
    }
  }
} finally { await browser.close(); }
await verifyQaRevision(snapshotOrigin, revision);
