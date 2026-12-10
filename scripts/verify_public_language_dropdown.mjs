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
        assert.equal(await chip.locator('.wc-chip-label').textContent(),'EN',tag+' compact code');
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
            search:{radius:s.borderRadius,bg:s.backgroundColor,bottom:s.borderBottomWidth,outlineStyle:s.outlineStyle,outline:s.outlineStyle==='none'?'0px':s.outlineWidth,shadow:s.boxShadow,inputShadow:i.boxShadow,focusSize:i.backgroundSize,focusImage:i.backgroundImage,top:s.borderTopWidth,left:s.borderLeftWidth,right:s.borderRightWidth,color:s.borderTopColor,focusVisible:input.matches(':focus-visible')},
            row:{radius:q.borderRadius,background:q.backgroundColor,height:b.height,inset:Math.min(b.left-r.left,r.right-b.right)},footer:{background:footer.backgroundColor}};
        });
        const tab = await field.evaluate(el=>{
          const parent=el.parentElement,label=parent.querySelector('[data-public-field-label]'),s=getComputedStyle(parent),r=parent.getBoundingClientRect(),l=label.getBoundingClientRect(),row=label.parentElement.getBoundingClientRect();
          return {top:l.top-r.top-parseFloat(s.borderTopWidth),start:s.direction==='rtl'?r.right-l.right-parseFloat(s.borderRightWidth):l.left-r.left-parseFloat(s.borderLeftWidth),below:row.bottom-l.bottom,radius:getComputedStyle(label).borderStartStartRadius};
        });
        assert.ok(Math.abs(tab.top)<=1&&Math.abs(tab.start)<=1&&Math.abs(tab.below)<=1,tag+' integrated tab meets search frame, no gap: '+JSON.stringify(tab));
        assert.equal(tab.radius,'11px',tag+' rounded tab follows inner frame');
        assert.equal(await field.evaluate(el=>getComputedStyle(el).minBlockSize),'44px',tag+' compact native field minimum');
        assert.equal(await panel.locator('[data-public-field-label]').evaluate(el=>getComputedStyle(el).paddingBlockStart),'2px',tag+' compact connected tab');
        assert.equal(layout.panel.radius,'13px',tag+' panel radius');
        assert.equal(layout.panel.background,'rgb(255, 255, 255)');
        assert.match(layout.panel.shadow,/rgba\(16, 32, 24, 0\.1\)/);
        assert.ok(layout.panel.inside,tag+' panel bounds');
        const {outlineStyle,outline,focusVisible,inputShadow,focusSize,focusImage,...searchSkin}=layout.search;
        assert.deepEqual(searchSkin,{radius:'13px',bg:'rgb(235, 245, 210)',bottom:'2px',shadow:'none',top:'2px',left:'2px',right:'2px',color:'rgb(209, 244, 112)'},tag+' tonal active search with lime perimeter');
        assert.equal(outlineStyle,'none');assert.equal(outline,'0px'); // existing shared inner focus mark, no redundant outline
        if(focusVisible){assert.equal(focusSize,'24px 2px');assert.match(focusImage,/linear-gradient/);}assert.equal(inputShadow,'none');
        assert.equal(await field.evaluate(el=>getComputedStyle(el,'::placeholder').opacity),'1',tag+' shared focused language prompt visible');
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
        const activeRow=await field.evaluate(el=>{const option=document.getElementById(el.getAttribute('aria-activedescendant')||'');const s=getComputedStyle(option);return {selected:option.getAttribute('aria-selected'),bg:s.backgroundColor,image:s.backgroundImage,check:getComputedStyle(option.querySelector('[data-public-result-check]')).visibility};});
        if(activeRow.selected==='false'){assert.equal(activeRow.bg,'rgb(235, 245, 210)',tag+' tonal active candidate');assert.match(activeRow.image,/linear-gradient/);assert.equal(activeRow.check,'hidden',tag+' no false selected check');}
        await field.press('Escape');
        await panel.waitFor({state:'hidden'});
        assert.ok(await chip.evaluate(el=>document.activeElement===el),tag+' focus recovery');
        assert.deepEqual(await pill.evaluate(el=>{const s=getComputedStyle(el),r=el.getBoundingClientRect();return {radius:s.borderRadius,width:r.width,height:r.height};}),pillStyle,tag+' original pill geometry unchanged');
        console.log('Language panel PASS',tag);
      }
      assert.equal(attemptedTranslation,false);
    }finally{await context.close();}
  }
  if(snapshot){
    // Translation-provider contract only. A failed language switch must
    // restore both English text and document language/direction.
    const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',serviceWorkers:'block',ignoreHTTPSErrors:true});
    let translations=0,privateTextSent=false,failedBengali=false;
    let releaseAlbanian;
    const albanianGate=new Promise(resolve=>{releaseAlbanian=resolve;});
    const fixtureCors={'access-control-allow-origin':origin.origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'content-type'};
    try{
      await context.route('**/*',async route=>{
        const req=route.request(),url=new URL(req.url()),method=req.method();
        if(url.pathname.endsWith('/site-language/languages')&&method==='GET')return route.fulfill({json:{languages},headers:fixtureCors});
        if(url.pathname.endsWith('/site-language/translate')){
          if(method==='OPTIONS')return route.fulfill({status:204,headers:fixtureCors});
          if(method!=='POST')return route.abort();
          const body=req.postDataJSON();
          assert.equal(body.sourceLanguage,'en');
          privateTextSent ||= body.texts.some(text=>text.includes('QA-PROTECTED-CUSTOMER')||text.includes('QA-PRIVATE-INPUT'));
          translations++;
          if(body.targetLanguage==='bn'){failedBengali=true;return route.fulfill({status:503,headers:fixtureCors,json:{error:'synthetic failure'}});}
          assert.ok(['ar','hi','sq'].includes(body.targetLanguage));
          if(body.targetLanguage==='sq')await albanianGate;
          assert.ok(body.texts.every(text=>Buffer.byteLength(text,'utf8')<=8500));
          assert.ok(body.texts.length<=30&&body.texts.reduce((n,t)=>n+Buffer.byteLength(t,'utf8'),0)<=20000);
          const map=body.targetLanguage==='sq'?{}:body.targetLanguage==='ar'?{'Translation probe label':'اختبار الترجمة','Translation probe placeholder':'نص تجريبي'}:{'Translation probe label':'अनुवाद परीक्षण','Translation probe placeholder':'परीक्षण पाठ'};
          return route.fulfill({headers:fixtureCors,json:{translations:body.texts.map(text=>({translatedText:map[text]||text}))}});
        }
        return url.origin===origin.origin&&['GET','HEAD'].includes(method)?route.continue():route.abort();
      });
      const page=await context.newPage();
      await page.goto(new URL('/',origin).href,{waitUntil:'domcontentloaded'});
      const chip=page.locator('.wc-pill .wc-chip');
      await chip.waitFor();
      await page.evaluate(()=>{
        const root=document.querySelector('#__next')||document.querySelector('main');
        const probe=document.createElement('section');probe.id='qa-translation-probe';
        const label=document.createElement('span');label.textContent='Translation probe label';
        const protectedText=document.createElement('span');protectedText.dataset.wcNoTranslate='true';protectedText.textContent='QA-PROTECTED-CUSTOMER';
        const input=document.createElement('input');input.placeholder='Translation probe placeholder';input.value='QA-PRIVATE-INPUT';
        probe.append(label,protectedText,input);root.append(probe);
      });
      const choose=async name=>{
        await page.waitForFunction(()=>document.querySelector('.wc-pill .wc-chip')?.getAttribute('aria-disabled')!=='true');
        await chip.click();
        const panel=page.locator('.wc-panel');
        await panel.getByRole('combobox',{name:'Search language'}).fill(name);
        await panel.locator('.wc-row').filter({hasText:name}).first().click();
      };
      const label=chip.locator('.wc-chip-label');
      const assertCode=async expected=>{
        assert.equal(await label.textContent(),expected);
        await page.waitForFunction(()=>{
          const bar=document.querySelector('.wc-langbar'),pill=bar?.querySelector('.wc-pill'),chip=pill?.querySelector('.wc-chip'),label=chip?.querySelector('.wc-chip-label'),wa=pill?.querySelector('.wc-wa');
          if(!pill||!label||!wa)return false;
          const p=pill.getBoundingClientRect(),c=chip.getBoundingClientRect(),l=label.getBoundingClientRect(),w=wa.getBoundingClientRect(),v=window.visualViewport;
          const x=v?.offsetLeft||0,width=v?.width||document.documentElement.clientWidth;
          const range=document.createRange();range.selectNodeContents(label);
          return p.left>=x-1&&p.right<=x+width+1&&l.left>=c.left-1&&l.right<=c.right+1&&w.width>=44&&w.height>=44&&c.width>=44&&c.height>=44&&
            [...range.getClientRects()].every(r=>r.left>=l.left-1&&r.right<=l.right+1&&r.top>=l.top-1&&r.bottom<=l.bottom+1)&&
            getComputedStyle(label).whiteSpace==='nowrap'&&getComputedStyle(label).textOverflow!=='ellipsis';
        },null,{timeout:5000});
      };
      try{
        await choose('Albanian');
        await page.waitForFunction(()=>document.querySelector('.wc-chip')?.getAttribute('aria-busy')==='true');
        for(const width of [390,280,160]){
          await page.setViewportSize({width,height:844});
          await assertCode('SQ');
          assert.equal(await chip.locator('.wc-sweep').count(),1,'Busy indicator remains separate from the language code');
        }
      }finally{releaseAlbanian();await page.setViewportSize({width:390,height:844});}
      await page.waitForFunction(()=>document.documentElement.lang==='sq'&&document.querySelector('.wc-chip')?.getAttribute('aria-busy')!=='true');
      await assertCode('SQ');
      assert.equal(await chip.locator('.wc-sweep').count(),0);
      await choose('Arabic');
      await page.waitForFunction(()=>document.documentElement.lang==='ar'&&document.documentElement.dir==='rtl');
      await assertCode('AR');
      const probe=page.locator('#qa-translation-probe');
      assert.equal(await probe.locator('span').first().textContent(),'اختبار الترجمة');
      assert.equal(await probe.locator('input').getAttribute('placeholder'),'نص تجريبي');
      assert.equal(await probe.locator('input').inputValue(),'QA-PRIVATE-INPUT');
      assert.equal(await probe.locator('span').last().textContent(),'QA-PROTECTED-CUSTOMER');
      await choose('Hindi');
      await page.waitForFunction(()=>document.documentElement.lang==='hi'&&document.documentElement.dir==='ltr');
      await assertCode('HI');
      assert.equal(await probe.locator('span').first().textContent(),'अनुवाद परीक्षण');
      assert.equal(await probe.locator('input').getAttribute('placeholder'),'परीक्षण पाठ');
      await choose('English');
      await page.waitForFunction(()=>document.documentElement.lang==='en'&&document.documentElement.dir==='ltr');
      await assertCode('EN');
      assert.equal(await probe.locator('span').first().textContent(),'Translation probe label');
      assert.equal(await probe.locator('input').getAttribute('placeholder'),'Translation probe placeholder');
      await choose('Arabic');
      await page.waitForFunction(()=>document.documentElement.lang==='ar'&&document.documentElement.dir==='rtl');
      await choose('Bengali');
      await page.waitForFunction(()=>document.documentElement.lang==='en'&&document.documentElement.dir==='ltr'&&document.querySelector('.wc-pill .wc-chip')?.getAttribute('aria-disabled')!=='true');
      assert.equal(failedBengali,true,'Recovery must follow the synthetic Bengali failure');
      await assertCode('EN');
      assert.equal(await probe.locator('span').first().textContent(),'Translation probe label');
      assert.equal(await probe.locator('input').getAttribute('placeholder'),'Translation probe placeholder');
      assert.equal(await probe.locator('input').inputValue(),'QA-PRIVATE-INPUT');
      assert.equal(privateTextSent,false,'Customer values must never enter translation requests');
      assert.ok(translations>=4);
      console.log('Synthetic language switch, protected values and failed-switch recovery PASS');
    }finally{await context.close();}
  }

}finally{await browser.close();}
