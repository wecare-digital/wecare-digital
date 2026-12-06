#!/usr/bin/env node
/** Synthetic Vault handoff against the TLS snapshot. No real file/account or provider requests. */
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {isPublicStyleAsset} from './checkout_fixture_static.mjs';
import {qaOrigin,verifyQaRevision,authGateMatches} from './public_qa_origin.mjs';
const {origin,snapshot}=qaOrigin();
assert.ok(snapshot && process.env.PUBLIC_QA_REVISION,'Require an exact immutable QA export');
const revision=await verifyQaRevision(origin);
const out=process.env.PUBLIC_QA_OUTPUT;
assert.ok(out);
await mkdir(out,{recursive:true});
const file='qa-phase7-synthetic-file', key='wecare.vault.authReturnFile';
const scenarios=[
  {name:'bare',path:'/vault/',auth:false},
  {name:'invalid',path:'/vault/?file=invalid%2Ffile',auth:false},
  {name:'exact',path:'/vault/?file='+file,auth:true},
  {name:'return',path:'/vault/',auth:true,seed:true},
];
const rows=[];
const browser=await chromium.launch({headless:true});
try {
  for(const width of [1440,390,280]) for(const scenario of scenarios){
    const result={width,scenario:scenario.name,status:'fail'};
    rows.push(result);
    const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',hasTouch:width<768,serviceWorkers:'block',ignoreHTTPSErrors:true});
    try{
      if(typeof context.routeWebSocket==='function') await context.routeWebSocket('**/*',ws=>ws.close());
      await context.route('**/*',route=>{
        const req=route.request(),url=new URL(req.url());
        if(url.origin===origin.origin&&req.method()==='GET'&&url.pathname==='/auth/state')
          return route.fulfill({json:{phase:'phone',csrf:'qa-only',message:'',website:true,returnPath:'/vault/',clientName:'WECARE.DIGITAL',destination:''}});
        if(url.origin===origin.origin&&['GET','HEAD'].includes(req.method())&&
          (isPublicStyleAsset(url.pathname)||['/','/vault/','/auth','/auth/','/favicon.ico','/manifest.json'].includes(url.pathname)||
           url.pathname.startsWith('/_next/static/')||url.pathname.startsWith('/_next/data/'))) return route.continue();
        return route.abort();
      });
      const page=await context.newPage();
      if(scenario.seed) await page.addInitScript(({key,file})=>{
        if(location.pathname==='/vault/'&&!location.search&&!sessionStorage.getItem('qa.return.seeded')){
          sessionStorage.setItem('qa.return.seeded','1');
          sessionStorage.setItem(key,file);
        }
      },{key,file});
      await page.goto(new URL(scenario.path,origin).href,{waitUntil:'domcontentloaded'});
      if(scenario.auth){
        await page.waitForURL(url=>authGateMatches(url.href,origin,'/vault/'),{timeout:15000});
        assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),key),file,'Preserve exact-file return hint');
        await page.locator('#auth-phone').waitFor({state:'visible',timeout:15000});
      }else{
        await page.waitForURL(url=>url.origin===origin.origin&&url.pathname==='/'&&!url.search,{timeout:15000});
        await page.locator('h1').first().waitFor({state:'attached'});
        assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),key),null,'Invalid link must not set a file hint');
      }
      assert.equal(await page.locator('link[rel="stylesheet"][href^="/vendor/global-workspace"]').count(),0);
      await page.screenshot({path:join(out,'vault-'+width+'-'+scenario.name+'.png'),animations:'disabled'});
      result.status='pass';
    }catch(e){result.error=String(e.message||e).slice(0,500);}
    finally{await context.close();console.log(JSON.stringify(result));}
  }
}finally{
  await browser.close();
  await writeFile(join(out,'vault-handoff.json'),JSON.stringify({revision,syntheticOnly:true,rows},null,2));
  assert.equal(await verifyQaRevision(origin),revision);
}
assert.equal(rows.length,12);
assert.equal(rows.filter(r=>r.status!=='pass').length,0,'Vault handoff failures');
