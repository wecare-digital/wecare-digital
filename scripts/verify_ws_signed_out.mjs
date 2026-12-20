/** Run after a full static export. No identity, backend or live host required. */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { sep } from 'node:path';
import { chromium } from 'playwright';

const files = dir => readdirSync(dir, {recursive:true, withFileTypes:true})
  .filter(entry => entry.isFile())
  .map(entry => (entry.parentPath + '/' + entry.name).split(sep).join('/'));
const pages = files('src/pages/ws').filter(file => file.endsWith('.tsx'))
  .map(file => file.slice('src/pages'.length).replace(/(?:\/index)?\.tsx$/, '/')).sort();
const exported = new Set(files('out').map(file => file.slice('out'.length)));
assert.ok(pages.includes('/ws/account/') && pages.includes('/ws/operations/payments/') &&
  pages.includes('/ws/operations/vault/'), 'Required workspace pages missing');
assert.deepEqual([...exported].filter(path => path.startsWith('/ws/') && path.endsWith('.html'))
  .map(path => path.replace(/index\.html$/, '')).sort(), pages);

const origin = 'http://127.0.0.1:49175';
const browser = await chromium.launch({executablePath:process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE || undefined});
try {
  for (const width of [320, 390, 768, 1440]) {
    const context = await browser.newContext({
      serviceWorkers:'block', viewport:{width, height:900},
      forcedColors:width === 1440 ? 'active' : 'none',
      reducedMotion:width === 320 ? 'reduce' : 'no-preference',
    });
    await context.route('**/*', route => {
      const request = route.request();
      const url = new URL(request.url());
      const file = url.pathname.replace(/\/$/, '/index.html');
      if (url.origin !== origin || request.method() !== 'GET' || !exported.has(file)) return route.abort();
      return route.fulfill({path:'out' + file});
    });
    const page = await context.newPage();
    // A final DOM snapshot would miss staff UI briefly mounted before sign-in.
    await page.addInitScript(() => {
      window.staffMounted = false;
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.addedNodes) {
            if (node.id === 'ws-main' || node.querySelector?.('#ws-main')) window.staffMounted = true;
          }
        }
      }).observe(document, {childList:true, subtree:true});
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    for (const path of pages) {
      const url = origin + path + '?tag=a&tag=b&item=INV%2B1#record';
      const label = width + ' ' + path;
      const response = await page.goto(url, {waitUntil:'domcontentloaded'});
      assert.equal(response?.status(), 200, label);
      const password = page.locator('input[type=password]').first();
      await password.waitFor({state:'visible', timeout:10000});
      if (width === 768) await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      assert.ok(await password.isEditable(), label);
      assert.equal(page.url(), url, label);
      assert.equal(await page.evaluate(() => window.staffMounted), false, label);
      assert.equal(await page.locator('#ws-main').count(), 0, label);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, label);
      assert.deepEqual(errors, [], label);
      console.log(label, 'PASS');
    }
    await context.close();
  }
} finally {
  await browser.close();
}
