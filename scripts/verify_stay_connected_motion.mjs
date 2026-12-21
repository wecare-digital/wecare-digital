// Read-only regression against the exact static export served by checkout CI.
import assert from 'node:assert/strict';
import { chromium, firefox, webkit } from 'playwright';

const engine=process.env.PUBLIC_QA_ENGINE || 'chromium';
const browserType={chromium,firefox,webkit}[engine];
assert.ok(browserType,'Supported QA engine');
const base=new URL(process.env.PUBLIC_QA_BASE || 'https://127.0.0.1:4173/');
const profiles=[
  {name:'zoom-narrow',width:160,height:653,touch:true},
  {name:'fold-cover',width:280,height:653,touch:true},
  {name:'small-phone',width:320,height:640,touch:true},
  {name:'phone',width:390,height:844,touch:true},
  {name:'large-phone',width:430,height:932,touch:true},
  {name:'phone-landscape',width:844,height:390,touch:true},
  {name:'fold-unfolded',width:768,height:882,touch:true},
  {name:'tablet-landscape',width:1024,height:768,touch:true},
  {name:'desktop',width:1440,height:900,touch:false}
];
const names=['contribute','subscribe','review','share'];
const browser=await browserType.launch({headless:true});
const near=(a,b,t=.05)=>Math.abs(a-b)<=t;
try{
  for(const d of profiles){
    const context=await browser.newContext({viewport:{width:d.width,height:d.height},hasTouch:d.touch,deviceScaleFactor:1,ignoreHTTPSErrors:true,reducedMotion:'no-preference',serviceWorkers:'block'});
    try{
      await context.route('**/*',route=>{
        const req=route.request();
        return new URL(req.url()).origin===base.origin&&['GET','HEAD'].includes(req.method())?route.continue():route.abort();
      });
      const page=await context.newPage();
      await page.goto(new URL('/',base).href,{waitUntil:'domcontentloaded'});
      const dock=page.locator('.public-share'),row=dock.locator('.ps-row');
      await row.scrollIntoViewIfNeeded();
      await page.waitForTimeout(1200);
      const layout=await row.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return [...el.querySelectorAll('[data-public-dock-action]')].map(a=>{
          const b=a.getBoundingClientRect();
          return {name:a.dataset.publicDockAction,w:a.offsetWidth,h:a.offsetHeight,inside:b.left>=r.left-2&&b.right<=r.right+2&&r.left>=-2&&r.right<=innerWidth+2};
        });
      });
      assert.deepEqual(layout.map(a=>a.name),names,engine+' '+d.name+' order');
      for(const a of layout)assert.ok(a.w===48&&a.h===48&&a.inside,engine+' '+d.name+' touch target / row overflow '+JSON.stringify(a));
      assert.equal(await row.locator('[data-public-dock-action="review"]').getAttribute('href'),'/orders/request/#action=leave-review');
      const fine=await page.evaluate(()=>matchMedia('(hover:hover) and (pointer:fine)').matches);
      if(!d.touch){
        assert.ok(fine,engine+' desktop pointer');
        for(const name of names){
          const action=row.locator('[data-public-dock-action="'+name+'"]');
          await action.hover();
          if(name==='subscribe'){
            await page.waitForFunction(()=>/ps-bell-swing/.test(getComputedStyle(document.querySelector('.ps-subscribe svg')).animationName));
          }
          await page.waitForTimeout(320);
          const transform=await action.evaluate(el=>{
            const s=getComputedStyle(el),v=getComputedStyle(el.querySelector('svg')),m=v.transform==='none'?new DOMMatrixReadOnly():new DOMMatrixReadOnly(v.transform);
            return {lift:parseFloat(s.translate.split(' ').at(-1)),scale:Math.hypot(m.a,m.b),angle:Math.atan2(m.b,m.a)*180/Math.PI};
          });
          assert.ok(near(transform.lift,-3),name+' hover lift '+JSON.stringify(transform));
          if(name==='review')assert.ok(near(transform.scale,1.14)&&near(transform.angle,12,.5),'Review rotation and scale '+JSON.stringify(transform));
          if(name==='contribute'||name==='share')assert.ok(near(transform.scale,1.12),name+' icon enlargement');
          const box=await action.boundingBox();
          await page.mouse.down();
          try{
            await page.waitForTimeout(240);
            assert.ok(near(parseFloat(await action.evaluate(el=>getComputedStyle(el).scale)),.94),name+' press scale');
          }finally{
            // Release away from the dock so the read-only test never follows a link.
            await page.mouse.move(Math.min(d.width-1,box.x+box.width+16),Math.max(0,box.y-25));
            await page.mouse.up();
          }
          await page.mouse.move(0,0);
          await page.waitForTimeout(300);
        }
      }else{
        // A real touch gesture on a menu-only control checks that touch does
        // not leave an animated hover behind. No subscription/review is sent.
        const contribute=row.locator('[data-public-dock-action="contribute"]');
        await contribute.tap();
        await dock.locator('#ps-contribute-menu').waitFor({state:'visible'});
        await page.waitForTimeout(300);
        if(!fine)assert.equal(await contribute.locator('svg').evaluate(el=>getComputedStyle(el).transform),'none','No touch-only hover transform');
        await contribute.tap();
        await dock.locator('#ps-contribute-menu').waitFor({state:'hidden'});
        // Exercise the explicit touch/pen pointer lifecycle on ALL four
        // controls in every engine without following their links.
        for(const name of names){
          const action=row.locator('[data-public-dock-action="'+name+'"]');
          await action.dispatchEvent('pointerdown',{pointerType:'touch',pointerId:21,isPrimary:true,button:0,buttons:1});
          await row.locator('[data-public-dock-action="'+name+'"][data-dock-pressed="true"]').waitFor({state:'attached',timeout:3000});
          await page.waitForTimeout(250);
          assert.ok(near(parseFloat(await action.evaluate(el=>getComputedStyle(el).scale)),.94),engine+' '+d.name+' '+name+' touch press scale');
          await action.dispatchEvent(name==='subscribe'||name==='share'?'pointerup':'pointercancel',{pointerType:'touch',pointerId:21,isPrimary:true,button:0,buttons:0});
          await row.locator('[data-public-dock-action="'+name+'"][data-dock-pressed="true"]').waitFor({state:'detached',timeout:3000});
          await page.waitForTimeout(220);
          const scale=await action.evaluate(el=>getComputedStyle(el).scale);
          assert.ok(scale==='none'||near(parseFloat(scale),1),name+' release must clear scale');
        }
        // Chromium can additionally hold/cancel a real touch press without activating a link.
        if(engine==='chromium'){
          await contribute.evaluate(el=>el.scrollIntoView({block:'center',inline:'center',behavior:'instant'}));
          const box=await contribute.boundingBox(),session=await context.newCDPSession(page);
          try{
            await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width/2,y:box.y+box.height/2}]});
            await row.locator('[data-public-dock-action="contribute"][data-dock-pressed="true"]').waitFor({state:'attached',timeout:3000});
            await page.waitForTimeout(200);
            assert.ok(near(parseFloat(await contribute.evaluate(el=>getComputedStyle(el).scale)),.94),engine+' '+d.name+' native touch press scale');
          }finally{
            await session.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
            await session.detach();
          }
          await row.locator('[data-public-dock-action="contribute"][data-dock-pressed="true"]').waitFor({state:'detached',timeout:3000});
        }
      }
      await page.emulateMedia({reducedMotion:'reduce'});
      const review=row.locator('[data-public-dock-action="review"]');
      await review.focus();
      if(!d.touch)await review.hover();
      const reduced=await review.evaluate(el=>{
        const a=getComputedStyle(el),i=getComputedStyle(el.querySelector('svg'));
        return {translate:a.translate,scale:a.scale,transform:i.transform,animation:i.animationName,transition:i.transitionDuration};
      });
      assert.deepEqual({translate:reduced.translate,scale:reduced.scale,transform:reduced.transform,animation:reduced.animation},{translate:'none',scale:'none',transform:'none',animation:'none'},engine+' '+d.name+' reduced motion');
      // Shared global accessibility rules may intentionally use 0.01ms to
      // settle transitions; treat this as no perceptible motion.
      assert.ok(reduced.transition.split(',').every(v=>Number.isFinite(parseFloat(v))&&parseFloat(v)<=.001),engine+' '+d.name+' zero-duration reduced motion '+reduced.transition);
      await review.dispatchEvent('pointerdown',{pointerType:'touch',pointerId:22,isPrimary:true,button:0,buttons:1});
      await row.locator('[data-public-dock-action="review"][data-dock-pressed="true"]').waitFor({state:'attached',timeout:3000});
      assert.equal(await review.evaluate(el=>getComputedStyle(el).scale),'none',engine+' '+d.name+' reduced-motion press stays static');
      await review.dispatchEvent('pointercancel',{pointerType:'touch',pointerId:22,isPrimary:true,button:0,buttons:0});
      await row.locator('[data-public-dock-action="review"][data-dock-pressed="true"]').waitFor({state:'detached',timeout:3000});
      console.log('STAY_CONNECTED_MOTION_PASS '+JSON.stringify({engine,view:d.name,width:d.width,height:d.height,touch:d.touch,fine,order:names}));
    }finally{await context.close();}
  }
}finally{await browser.close();}
