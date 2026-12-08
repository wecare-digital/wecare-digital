#!/usr/bin/env node
// Read-only, exact static export. Viewport changes approximate fold/IME resize;
// native keyboards and physical hinge sensors remain separate device evidence.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import * as playwright from 'playwright';
import {qaOrigin,verifyQaRevision} from './public_qa_origin.mjs';
const {origin,snapshot}=qaOrigin();
assert.ok(snapshot,'Synthetic interaction tests require the isolated export');
const revision=await verifyQaRevision(origin);
assert.ok(revision,'Exact revision required');
const engine=process.env.PUBLIC_QA_ENGINE||'chromium';
assert.ok(['chromium','webkit','firefox'].includes(engine));
const out=process.env.PUBLIC_QA_OUTPUT;
assert.ok(out);await mkdir(out,{recursive:true});
const browser=await playwright[engine].launch({headless:true});
const evidence={revision,engine,mode:'browser-emulated-resize-and-synthetic-network',sizes:[],authReads:0,mutationAttempts:0,failures:[]};
let releaseFailure;
try{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',ignoreHTTPSErrors:true,serviceWorkers:'block'});
  if(typeof context.routeWebSocket==='function')await context.routeWebSocket('**/*',socket=>socket.close());
  const interrupted=new Promise(resolve=>{releaseFailure=resolve;});
  let codeFixture=false;
  await context.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url()),method=req.method();
    if(u.origin===origin.origin&&u.pathname==='/auth/state'&&method==='GET'){
      evidence.authReads++;
      assert.equal(u.searchParams.get('return'),'/');
      assert.equal(u.searchParams.has('menu'),false);
      if(evidence.authReads===1){await interrupted;return route.abort('failed');}
      return route.fulfill({json:{phase:codeFixture?'code':'phone',csrf:'qa-csrf',message:'',website:true,returnPath:'/',clientName:'WECARE.DIGITAL',destination:'synthetic'},headers:{'cache-control':'no-store'}});
    }
    if(u.origin===origin.origin&&!['GET','HEAD'].includes(method))evidence.mutationAttempts++;
    if(u.origin!==origin.origin||!['GET','HEAD'].includes(method)||/^\/(api\/|auth\/(state|step)|site-language\/)/.test(u.pathname))return route.abort();
    return route.continue();
  });
  const page=await context.newPage();
  try{
    await page.goto(new URL('/',origin).href,{waitUntil:'domcontentloaded'});
    const skip=page.getByRole('link',{name:'Skip to main content',exact:true});
    await skip.focus();
    await page.waitForFunction(el=>document.activeElement===el&&el.getBoundingClientRect().height>=44,await skip.elementHandle());
    assert.ok(await skip.evaluate(el=>document.activeElement===el&&el.getBoundingClientRect().height>=44),'Keyboard-visible skip link');
    await skip.press('Enter');
    assert.ok(await page.evaluate(()=>document.activeElement?.tagName==='MAIN'||document.activeElement?.id==='public-content-start'),'Skip takes focus to content');
    evidence.skipNavigation=true;
    const trigger=page.getByRole('button',{name:'Open navigation',exact:true});
    await trigger.click();
    const nav=page.getByRole('navigation',{name:'Public navigation'});
    const search=nav.getByRole('searchbox',{name:'Search navigation'});
    await search.fill('Visa');
    const result=nav.locator('.nav-results a[href="/elsewhere/visa/"]');
    await result.waitFor({state:'visible'});
    assert.equal((await result.locator('.nav-result-title').textContent()).trim(),'Visa');
    for(const [width,height] of [[280,653],[720,900],[844,390],[390,360],[390,844]]){
      await page.setViewportSize({width,height});
      await page.waitForFunction(()=>{
        const nav=document.querySelector('.nav-menu.open'),field=nav?.querySelector('.nav-search-field');
        if(!nav||!field)return false;
        const r=nav.getBoundingClientRect(),s=field.getBoundingClientRect(),v=window.visualViewport;
        const left=v?.offsetLeft||0,top=v?.offsetTop||0,right=left+(v?.width||innerWidth),bottom=top+(v?.height||innerHeight);
        return r.left>=left-2&&r.right<=right+2&&r.top>=top-2&&r.bottom<=bottom+2&&s.left>=r.left-2&&s.right<=r.right+2&&s.bottom<=r.bottom+2;
      },undefined,{timeout:10000});
      assert.equal(await trigger.getAttribute('aria-expanded'),'true');
      assert.equal(await search.inputValue(),'Visa','Retain search through viewport transitions');
      await result.waitFor({state:'visible'});
      evidence.sizes.push({width,height,queryRetained:true,menuContained:true});
      await page.screenshot({path:join(out,'resize-'+width+'x'+height+'.png')});
    }
    await search.press('Escape');assert.equal(await search.inputValue(),'');
    await search.press('Escape');await nav.waitFor({state:'hidden'});
    assert.ok(await trigger.evaluate(el=>el===document.activeElement),'Menu restores keyboard focus');
    await trigger.click();await search.fill('Visa');await result.click();
    await page.waitForURL(u=>u.pathname==='/auth/'&&u.searchParams.get('return')==='/'&&u.searchParams.get('menu')==='/elsewhere/visa/');
    const phone=page.locator('#auth-phone'),signIn=page.getByRole('button',{name:'Send code',exact:true});
    await phone.waitFor({state:'visible'});assert.ok(await signIn.isDisabled());
    await phone.fill('9000000000');await phone.press('Enter');
    assert.equal(evidence.mutationAttempts,0,'Pending challenge cannot send OTP');
    releaseFailure();
    const retry=page.getByRole('button',{name:'Try again',exact:true});
    await retry.waitFor({state:'visible'});
    assert.equal(await phone.inputValue(),'9000000000');
    await retry.click();
    await page.waitForFunction(()=>[...document.querySelectorAll('button[type=submit]')].some(el=>el.textContent.trim()==='Send code'&&!el.disabled));
    assert.equal(await phone.inputValue(),'9000000000','Interrupted connection retains input');
    assert.equal(evidence.authReads,2,'Retry is explicit and single');
    assert.equal(evidence.mutationAttempts,0,'No OTP or customer mutation');
    evidence.recovery=true;
    // Synthetic code phase: no message, OTP request, or customer mutation.
    codeFixture=true;
    await page.goto(new URL('/auth/?return=/',origin).href,{waitUntil:'domcontentloaded'});
    const code=page.locator('#auth-code');
    await code.waitFor({state:'visible'});
    assert.equal(await code.getAttribute('autocomplete'),'one-time-code');
    await code.fill('12');
    await page.getByRole('button',{name:'Verify',exact:true}).click();
    await page.getByText('Enter or paste the complete six-digit code.',{exact:true}).waitFor();
    assert.equal(await code.getAttribute('aria-invalid'),'true');
    assert.ok(await code.evaluate(el=>document.activeElement===el),'Invalid code returns focus to the field');
    await code.evaluate(el=>{
      const data=new DataTransfer();data.setData('text/plain','123 456');
      const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
      // Some engines omit clipboardData on constructed (untrusted) events.
      // Supply the synthetic fixture data only if the constructor did not.
      if(event.clipboardData?.getData('text/plain')!=='123 456')Object.defineProperty(event,'clipboardData',{value:data});
      el.dispatchEvent(event);
    });
    await page.waitForFunction(el=>el.value==='123456'&&el.getAttribute('aria-invalid')==='false',await code.elementHandle());
    assert.equal(await code.inputValue(),'123456','Formatted six-digit paste works');
    assert.equal(await code.getAttribute('aria-invalid'),'false');
    assert.equal(evidence.mutationAttempts,0,'No real or simulated submission needed for paste test');
    evidence.codePaste=true;
    // 320 CSS px approximates the content viewport of a 1280px desktop at
    // 400% zoom. This is not a native browser zoom or device claim.
    await page.setViewportSize({width:320,height:640});
    await page.goto(new URL('/contact/#accessibility',origin).href,{waitUntil:'domcontentloaded'});
    const statement=page.locator('#accessibility');
    await statement.waitFor({state:'visible'});
    await page.addStyleTag({content:'main * {line-height:1.5 !important;letter-spacing:.12em !important;word-spacing:.16em !important} main p {margin-block-end:2em !important}'});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),'Text spacing at 320 CSS px does not overflow the page');
    await statement.getByRole('link',{name:'one@wecare.digital'}).focus();
    await page.waitForFunction(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();if(!r)return false;const x=(Math.max(0,r.left)+Math.min(innerWidth,r.right))/2,y=(Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2;if(x<0||y<0||x>=innerWidth||y>=innerHeight)return false;const hit=document.elementFromPoint(x,y);return hit===e||e.contains(hit);});
    evidence.textSpacingReflow=true;
    await page.screenshot({path:join(out,'accessibility-contact-320.png')});
  }finally{releaseFailure?.();await context.close();}
}catch(e){evidence.failures.push(String(e.message||e));throw e;}
finally{
  await browser.close();
  await writeFile(join(out,'responsive-recovery.json'),JSON.stringify(evidence,null,2));
}
assert.equal(await verifyQaRevision(origin),revision);
console.log(JSON.stringify(evidence));
