/** Offline static-host simulation. Requires the separate Playwright QA environment. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const root = resolve('out');
const home = 'http://127.0.0.1:49175/';
const map = JSON.parse(readFileSync('config/retired-workspace.json', 'utf8'));
const fallback = resolve(root, '404.html');
assert.ok(existsSync(fallback) && !existsSync(resolve(root, 'workspace')));
const browser = await chromium.launch({executablePath: process.env.PUBLIC_QA_CHROMIUM_EXECUTABLE || undefined});
try {
  const context = await browser.newContext({serviceWorkers: 'block', reducedMotion: 'reduce'});
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== new URL(home).origin || request.method() !== 'GET') return route.abort();
    // The exported handoff must work even when application JS cannot load.
    if (request.resourceType() === 'script') return route.abort();
    const path = resolve(root, '.' + decodeURIComponent(url.pathname));
    if (path !== root && !path.startsWith(root + sep)) return route.abort();
    const file = existsSync(path) && statSync(path).isDirectory() ? resolve(path,'index.html') : path;
    if (existsSync(file)) return route.fulfill({path:file});
    return route.fulfill({status:404, path:fallback});
  });
  const page = await context.newPage();
  for (const path of [...Object.keys(map), '/workspace/missing/nested',
    '/elsewhere/air', '/relay-os', '/sutra', '/shop/missing-qa-detail', '/missing-qa-page', '/ws/missing-qa']) {
    for (const suffix of ['', '/?search=INV%2B1&tag=a&tag=b#record']) {
      const url = new URL(path + suffix, home);
      const response = await page.goto(url.href, {waitUntil:'commit'});
      assert.equal(response.status(), 404, url.pathname);
      await page.waitForURL(home, {timeout:10000, waitUntil:'commit'});
      assert.equal(page.url(), home);
    }
    console.log(path, '404 then Home, with and without a bookmark suffix');
  }
  await context.close();
} finally {
  await browser.close();
}
