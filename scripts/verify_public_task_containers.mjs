#!/usr/bin/env node
// Read-only layout smoke against the exact built export. No external network or customer operations.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { snapshotOrigin, verifyQaRevision } from './public_qa_origin.mjs';
const require = createRequire(import.meta.url);
const deps = process.env.PUBLIC_MOTION_QA_DEPS;
const { chromium } = deps ? require(join(deps,'node_modules/playwright')) : await import('playwright');
const revision = process.env.PUBLIC_QA_REVISION;
assert.match(revision || '', /^[a-f0-9]{40}$/);
await verifyQaRevision(snapshotOrigin, revision);
const routes = [
  ['/auth/', '.auth-card.public-auth-task-container', 'task'],
  ['/checkout/status/', '.co-card.public-auth-task-container', 'task'],
  ['/elsewhere/arogya-yatra/', '.ay-form .public-auth-task-container', 'appointment'],
  ['/elsewhere/activities/', '.eta-shell.public-unboxed-layout', 'travel'],
  ...['energy-calculator','cbam-supplier-pack','permit-tracker','scope-1-2-inventory'].map(name =>
    ['/atmos/mattercount/'+name+'/', '.gl-form.public-unboxed-layout', 'wide']),
];
const browser = await chromium.launch({headless:true});
try {
  for (const [width,dir] of [[1440,'ltr'],[768,'ltr'],[390,'ltr'],[390,'rtl'],[280,'ltr']]) {
    for (const [path,selector,role] of routes) {
      const context = await browser.newContext({viewport:{width,height:900},hasTouch:width<768,ignoreHTTPSErrors:true,reducedMotion:'reduce',serviceWorkers:'block'});
      try {
        await context.route('**/*', route => {
          const request=route.request(),url=new URL(request.url());
          return url.origin===snapshotOrigin.origin && ['GET','HEAD'].includes(request.method()) && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
        });
        const page=await context.newPage();
        const response=await page.goto(new URL(path,snapshotOrigin).href,{waitUntil:'domcontentloaded'});
        assert.ok(response?.ok(),path+' HTTP response');
        const container=page.locator(selector);
        await container.waitFor({state:'visible'});
        await page.evaluate(direction=>{document.documentElement.dir=direction;},dir);
        await page.evaluate(async()=>{await document.fonts.ready;});
        const result=await container.evaluate((el,role)=>{
          const s=getComputedStyle(el),r=el.getBoundingClientRect(),p=el.parentElement,ps=getComputedStyle(p);
          const available=p.clientWidth-parseFloat(ps.paddingLeft)-parseFloat(ps.paddingRight);
          const max=role==='travel'?940:role==='wide'?Infinity:720;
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
          assert.equal(await container.getByText('Privacy Policy',{exact:true}).count(),0,label+' no standalone privacy text');
          assert.equal(await container.locator('[data-legal-privacy-notice]').count(),0);
        }
        console.log('PASS',label,Math.round(result.width)+'px');
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
await verifyQaRevision(snapshotOrigin, revision);
