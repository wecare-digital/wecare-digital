// Run against a static export or the published origin. No orders or outbound actions.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import axe from 'axe-core';

const base = new URL(process.env.PUBLIC_QA_BASE || 'http://127.0.0.1:8743').origin;
const browser = await chromium.launch({executablePath:process.env.HOME_QA_CHROME,
  ...(process.env.HOME_QA_PROXY ? {proxy:{server:process.env.HOME_QA_PROXY}} : {})});
const links = ['/elsewhere/visa/', '/elsewhere/flight/', '/atmos/nano-climate/', '/shop/'];
try {
  for (const javaScriptEnabled of [false,true]) {
    const context = await browser.newContext({javaScriptEnabled, reducedMotion:'reduce',
      ignoreHTTPSErrors:process.env.PUBLIC_QA_SNAPSHOT==='1',serviceWorkers:'block'});
    await context.route('**/*',route=>{
      const request=route.request();
      if (process.env.HOME_QA_LOGO && request.url().endsWith('/wecaredigital-192-v1.svg')) {
        return route.fulfill({path:process.env.HOME_QA_LOGO,contentType:'image/svg+xml'});
      }
      return new URL(request.url()).origin===base && ['GET','HEAD'].includes(request.method()) ? route.continue() : route.abort();
    });
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    const response=await page.goto(base+'/',{waitUntil:'load',timeout:75000});
    assert.equal(response.status(),200);
    assert.equal(await page.locator('main #home-services, main #home-service-search, main [data-home-reference="services"]').count(),0);
    assert.equal(await page.locator('.home-layout > .home-hero').count(),1);
    for(const path of links)assert.ok(await page.locator('header a[href="'+path+'"]').count(),path);
    assert.equal(await page.locator('h1').count(),1);
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://wecare.digital/');
    const types=await page.locator('script[type="application/ld+json"]').evaluateAll(tags=>tags.map(t=>JSON.parse(t.textContent)['@type']));
    assert.ok(types.includes('WebPage') && types.includes('WebSite'));
    console.log('Home links and metadata',javaScriptEnabled,types);
    if(!javaScriptEnabled){await context.close();continue;}
    const failures=[];
    for(const width of [390,1280,160,200,240,280,320,350,375,430,540,720,768,820,1024,1040,1366,1920,3840]){
      await page.setViewportSize({width,height:width===160?200:width<=430?844:900});
      await page.waitForTimeout(180);
      if(process.env.PUBLIC_QA_OUTPUT && [160,320,390,768,1040,1280].includes(width))
        await page.screenshot({path:process.env.PUBLIC_QA_OUTPUT+'/home-'+width+'.png'});
      if(width<260){
        const pill=page.locator('.wc-langbar .wc-pill');
        await pill.waitFor({state:'attached'});
        assert.ok(await pill.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('footer.ft-footer').getBoundingClientRect().bottom-1),'Support must clear the entire Home reading area');
        await pill.scrollIntoViewIfNeeded();
        assert.ok(await pill.evaluate(el=>el.getBoundingClientRect().top>=document.querySelector('header.hdr').getBoundingClientRect().bottom-1),'Support must be reachable below the header');
        await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));
      }
      const bad=await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('.home-hero,.home-head,.home-sub')].filter(el=>{
        const box=el.getBoundingClientRect();
        return box.width && (box.right>innerWidth+1||box.left< -1||el.scrollWidth>el.clientWidth+2);
      }).map(el=>el.tagName+':'+el.clientWidth+'/'+el.scrollWidth));
      if(bad.length)failures.push([width,bad]);
      const gaps=await page.evaluate(()=>{
        const bounds=s=>document.querySelector(s).getBoundingClientRect();
        return [bounds('.home-sub').top-bounds('.home-head').bottom,
          bounds('.home-flow').top-bounds('.home-hero').bottom];
      });
      if(gaps[0]<15||gaps[1]<16)failures.push([width,'section spacing',gaps]);
      if(width===390||width===1280){
        if(width===390)await page.addScriptTag({content:axe.source});
        const scan=await page.evaluate(()=>window.axe.run({runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}}));
        if(scan.violations.length)failures.push([width,scan.violations.map(v=>[v.id,v.nodes[0].target])]);
      }
    }
    console.log('Layout and accessibility findings',JSON.stringify(failures));
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:844});
      await page.locator('.nav-trigger').click();
      await page.locator('header .nav-search').waitFor({state:'visible'});
      await page.keyboard.press('Escape');
      await page.locator('header .nav-search').waitFor({state:'hidden'});
    }
    assert.deepEqual(errors,[]);assert.deepEqual(failures,[]);
    await context.close();
  }
}finally{await browser.close();}
