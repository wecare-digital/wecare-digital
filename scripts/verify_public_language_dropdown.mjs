#!/usr/bin/env node
// Read-only language panel style regression. The catalogue is synthetic; no
// translation, WhatsApp, login, payment or customer mutation is permitted.
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
assert.ok(process.env.PUBLIC_QA_BASE,'Set PUBLIC_QA_BASE');
const origin=new URL(process.env.PUBLIC_QA_BASE);
const snapshot=process.env.PUBLIC_QA_SNAPSHOT==='1';
const output=process.env.PUBLIC_QA_OUTPUT;
if(output)mkdirSync(output,{recursive:true});
const {chromium}=await import('playwright');
const browser=await chromium.launch();
const languages=[{code:'en',name:'English'},{code:'af',name:'Afrikaans'},{code:'sq',name:'Albanian'},{code:'am',name:'Amharic'},{code:'ar',name:'Arabic'},{code:'bn',name:'Bengali'},{code:'hi',name:'Hindi'},{code:'ta',name:'Tamil'}];
try{
  for(const [width,height] of [[1440,900],[390,844],[280,640],[160,640]]){
    const context=await browser.newContext({viewport:{width,height},locale:'en-US',reducedMotion:'reduce',ignoreHTTPSErrors:snapshot,serviceWorkers:'block'});
    let attemptedTranslation=false;
    await context.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.pathname.includes('/site-language/translate')){attemptedTranslation=true;return route.abort();}
      if(!['GET','HEAD'].includes(req.method()))return route.abort();
      if(url.pathname.endsWith('/site-language/languages'))return route.fulfill({json:{languages},headers:{'access-control-allow-origin':'*'}});
      if(url.origin!==origin.origin)return route.abort();
      return route.continue();
    });
    try{
      const page=await context.newPage();
      for(const path of ['/','/shop/']){
        const tag=width+(path==='/'?'-home':'-shop');
        await page.goto(new URL(path,origin).href,{waitUntil:'domcontentloaded'});
        const pill=page.locator('.wc-pill'),chip=pill.locator('.wc-chip'),wa=pill.locator('.wc-wa');
        await chip.waitFor({state:'visible',timeout:15000});
        await page.mouse.move(0,0);
        const pillStyle=await pill.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {radius:s.borderRadius,width:r.width,height:r.height};});
        assert.equal(pillStyle.radius,'9999px',tag+' original pill');
        assert.equal(await wa.evaluate(el=>getComputedStyle(el).borderRadius),'50%');
        assert.equal(await chip.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
        await chip.click();
        const panel=page.locator('.wc-panel'),field=panel.getByRole('combobox',{name:'Search language'});
        await field.waitFor({state:'visible'});
        await page.waitForFunction(()=>document.activeElement===document.querySelector('.wc-search input'));
        await page.mouse.move(0,0);
        // Shop transitions from its resting underline token to the widget's focus color.
        await panel.locator('.wc-search').evaluate(async el=>{
          void getComputedStyle(el).borderBottomColor;
          await Promise.allSettled(el.getAnimations().map(animation=>animation.finished));
        });
        const layout=await panel.evaluate(el=>{
          const p=getComputedStyle(el),r=el.getBoundingClientRect(),search=el.querySelector('.wc-search'),s=getComputedStyle(search),input=search.querySelector('input'),i=getComputedStyle(input),row=el.querySelector('.wc-row[aria-selected="true"]'),q=getComputedStyle(row),b=row.getBoundingClientRect(),footer=getComputedStyle(el.querySelector('.wc-more'));
          return {panel:{radius:p.borderRadius,background:p.backgroundColor,shadow:p.boxShadow,inside:r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1},
            search:{radius:s.borderRadius,bg:s.backgroundColor,bottom:s.borderBottomWidth,outlineStyle:s.outlineStyle,outline:s.outlineWidth,shadow:s.boxShadow,inputShadow:i.boxShadow,top:s.borderTopWidth,left:s.borderLeftWidth,right:s.borderRightWidth},
            row:{radius:q.borderRadius,background:q.backgroundColor,height:b.height,inset:Math.min(b.left-r.left,r.right-b.right)},footer:{background:footer.backgroundColor}};
        });
        assert.equal(layout.panel.radius,'13px',tag+' panel radius');
        assert.equal(layout.panel.background,'rgb(255, 255, 255)');
        assert.match(layout.panel.shadow,/rgba\(16, 32, 24, 0\.1\)/);
        assert.ok(layout.panel.inside,tag+' panel bounds');
        assert.match(layout.search.shadow,/inset/,tag+' recessed search');
        assert.deepEqual({...layout.search,shadow:undefined},{radius:'9px',bg:'rgb(242, 249, 222)',bottom:'0px',outlineStyle:'none',outline:'0px',shadow:undefined,inputShadow:'none',top:'0px',left:'0px',right:'0px'},tag+' quiet focus and recessed search');
        assert.equal(await field.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'0',tag+' focused language hint hidden');
        assert.equal(layout.row.radius,'6px');
        assert.equal(layout.row.background,'rgb(209, 244, 112)');
        assert.ok(layout.row.height>=48&&layout.row.inset>=6,tag+' selected language inset and target');
        assert.equal(layout.footer.background,'rgb(255, 255, 255)');
        if(output)await page.screenshot({path:join(output,tag+'-open.png')});
        await field.fill('zzzzzzzz');
        await panel.getByText('No language matches that.',{exact:true}).waitFor({state:'visible'});
        const clear=panel.getByRole('button',{name:'Clear search',exact:true});
        const target=await clear.evaluate(el=>{const r=el.getBoundingClientRect(),i=el.parentElement.querySelector('input').getBoundingClientRect(),p=el.closest('.wc-panel').getBoundingClientRect();return {width:r.width,height:r.height,inside:r.left>=p.left-1&&r.right<=p.right+1&&r.top>=p.top-1&&r.bottom<=p.bottom+1,overlap:r.left<i.right&&r.right>i.left&&r.top<i.bottom&&r.bottom>i.top};});
        assert.ok(target.width>=44&&target.height>=44&&target.inside&&!target.overlap,tag+' clear target fits');
        await clear.click();
        assert.equal(await field.inputValue(),'');
        await field.press('ArrowDown');
        assert.ok(await field.evaluate(el=>!!document.getElementById(el.getAttribute('aria-activedescendant')||'')));
        await field.press('Escape');
        await panel.waitFor({state:'hidden'});
        assert.ok(await chip.evaluate(el=>document.activeElement===el),tag+' focus recovery');
        assert.deepEqual(await pill.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {radius:s.borderRadius,width:r.width,height:r.height};}),pillStyle,tag+' original pill geometry unchanged');
        console.log('Language panel PASS',tag);
      }
      assert.equal(attemptedTranslation,false);
    }finally{await context.close();}
  }
}finally{await browser.close();}
