#!/usr/bin/env node
// Read-only public commerce browser acceptance on an approved preview/site.
// No login, payment, submission or private Vault access. The allowlisted
// local QA basket does not initiate payment. All POSTs and cross-origin
// requests are blocked by the browser context.
import assert from 'node:assert/strict';
assert.ok(process.env.PUBLIC_QA_BASE, 'Set PUBLIC_QA_BASE to an approved preview or site');
const origin = new URL(process.env.PUBLIC_QA_BASE);
assert.ok(['http:', 'https:'].includes(origin.protocol));
const { chromium } = await import('playwright');
const browser = await chromium.launch();
const marker = '[data-public-auth-button-theme="active"]';
const scenarios = [
  ['/', '.home-close-cta'],
  ['/auth/', '.phone-control'],
  // Signed-out Checkout hands off to Auth since #3071 (8dc3ca4a2); a bare status URL
  // returns to Checkout recovery since #3592 (85d189746). Basket and status layout are
  // covered with synthetic sessions by verify_checkout_fixture / verify_public_task_containers.
  ['/checkout/?test=WCTEST2R26', '.phone-control', '/checkout/'],
  ['/checkout/?contribute=1', '.phone-control', '/checkout/'],
  ['/checkout/status/', '.phone-control', '/checkout/'],
  ['/orders/', '.phone-control', '/orders/'], // guest Orders must hand off to Auth
];
const failures = [];
try {
  for (const width of [1440, 768, 390, 280, 160]) {
    for (const [path, selector, authReturn] of scenarios) {
      const context = await browser.newContext({viewport: {width, height: 900}, reducedMotion: 'reduce', serviceWorkers: 'block', ignoreHTTPSErrors: origin.hostname === '127.0.0.1'});
      await context.route('**/*', route => {
        const r = route.request();
        if (r.method() !== 'GET' || new URL(r.url()).origin !== origin.origin || r.resourceType() === 'font') return route.abort();
        return route.continue();
      });
      const page = await context.newPage();
      try {
        const response = await page.goto(new URL(path, origin).href, {waitUntil:'domcontentloaded',timeout:30000});
        assert.ok(response?.ok(), path);
        await page.locator(selector).first().waitFor({state:'visible'});
        assert.equal(await page.locator(marker).count(), path === '/' ? 0 : 1, path + ' marker');
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2), path + ' document overflow');
        if (authReturn) {
          const url = new URL(page.url());
          assert.equal(url.pathname.replace(/\/$/, ''), '/auth');
          assert.equal(url.searchParams.get('return'), authReturn);
        }
        if (path === '/auth/' || authReturn) {
          // Since #3355 (67990b8ef) the connected field wrapper owns the tonal surface and the
          // focus perimeter; the phone control inside it stays transparent and borderless.
          const field = page.locator('.phone-control > input');
          const wrapper = page.locator('[data-public-integrated-field]:has(> .phone-control)');
          await field.blur();
          assert.equal(await wrapper.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(243, 249, 224)', 'Task field surface');
          assert.equal(await page.locator('.phone-control').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)', 'Phone control does not repaint the field');
          await field.focus();
          await page.waitForFunction(()=>{const s=getComputedStyle(document.querySelector('[data-public-integrated-field]:has(> .phone-control)'));return s.backgroundColor==='rgb(235, 245, 210)'&&s.outlineStyle==='solid';});
          const read = el => {const s=getComputedStyle(el);return {radius:s.borderRadius,shadow:s.boxShadow,outline:[s.outlineStyle,s.outlineWidth,s.outlineColor].join(' '),border:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth],background:s.backgroundColor};};
          const style = await wrapper.evaluate(read);
          assert.equal(style.radius, '13px');
          assert.equal(style.shadow, 'none');
          assert.equal(style.outline, 'solid 2px rgb(209, 244, 112)', 'Focused field perimeter');
          assert.equal(style.background,'rgb(235, 245, 210)');
          const control = await page.locator('.phone-control').evaluate(read);
          assert.deepEqual(control.border, ['0px','0px','0px','0px'], 'No second box inside the connected field');
          assert.equal(control.background, 'rgba(0, 0, 0, 0)');
          assert.equal(await page.locator('.country-trigger').evaluate(el => getComputedStyle(el).backgroundColor), 'rgba(0, 0, 0, 0)');
        }
        console.log('PASS',width,path);
      } catch (error) {
        failures.push({width,path,error:String(error)});
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
console.log(JSON.stringify({failures},null,2));
if (failures.length) process.exitCode = 1;
