// Exercise the shared navigation without sending form submissions or analytics.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const base = new URL(process.env.PUBLIC_QA_BASE || 'http://127.0.0.1:8788').origin;
const browser = await chromium.launch({
  executablePath:process.env.HOME_QA_CHROME,
  ...(process.env.HOME_QA_PROXY ? {proxy:{server:process.env.HOME_QA_PROXY}} : {}),
});
try {
  const page = await browser.newPage({
    reducedMotion:'reduce', serviceWorkers:'block',
    ignoreHTTPSErrors:process.env.PUBLIC_QA_SNAPSHOT==='1',
  });
  await page.route('**/*', route => {
    const req=route.request();
    return new URL(req.url()).origin===base && ['GET','HEAD'].includes(req.method())
      ? route.continue() : route.abort();
  });
  for(const [path,width] of [['/',390],['/shop/',1280],['/elsewhere/visa/',280],['/blog/',768],['/dastavez/legal/templates/',1440]]){
    await page.setViewportSize({width,height:800});
    const response=await page.goto(base+path,{waitUntil:'load',timeout:80000});
    assert.equal(response.status(),200,path);
    const button=page.locator('header .nav-trigger');
    const nav=page.getByRole('navigation',{name:'Public navigation'});
    await button.focus();
    await button.press('Enter');
    await nav.waitFor({timeout:10000});
    assert.equal(await button.getAttribute('aria-expanded'),'true');
    const input=nav.getByLabel('Search navigation',{exact:true});
    await input.fill('Visa');
    const result=nav.locator('a[href="/elsewhere/visa/"]:visible').first();
    await result.waitFor({timeout:10000});
    assert.ok(await result.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.left>=-1 && rect.right<=window.innerWidth+1;
    }),path+' result outside screen');
    await input.press('Escape');
    assert.equal(await input.inputValue(),'');
    await page.keyboard.press('Escape');
    await nav.waitFor({state:'hidden',timeout:5000});
    assert.equal(await button.getAttribute('aria-expanded'),'false');
    assert.ok(await button.evaluate(el=>el===document.activeElement),path+' menu focus');
    console.log('Keyboard, search, dismissal and focus passed',path,width);
  }
} finally {await browser.close();}
