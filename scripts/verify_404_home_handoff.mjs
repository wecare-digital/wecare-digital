#!/usr/bin/env node
// Read-only browser smoke against an approved Amplify preview or production deployment.
// Usage: PUBLIC_QA_BASE=https://wecare.digital node scripts/verify_404_home_handoff.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { missingPublicPaths } from './public_acceptance_contracts.mjs';
import { verifyMissingHome } from './public_missing_url_audit.mjs';
import { verifyAuthGate, verifyQaRevision } from './public_qa_origin.mjs';

const base = process.env.PUBLIC_QA_BASE;
assert.ok(base, 'Set PUBLIC_QA_BASE to an approved website URL');
const origin = new URL(base);
assert.ok(['http:', 'https:'].includes(origin.protocol), 'HTTP(S) base required');
const read = name => JSON.parse(readFileSync(new URL('../config/' + name, import.meta.url), 'utf8'));
const current = read('public-pages.json').pages.map(page => page.path.replace(/\/+$/, '') || '/');
const revision = await verifyQaRevision(origin);
const missing = missingPublicPaths(origin, randomUUID(), ['/elsewhere/air/', '/relay-os/', '/sutra/', ...process.argv.slice(2)]);
const valid = [...new Set(current.map(path => path === '/' ? '/' : path + '/'))];
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ serviceWorkers: 'block' });
const results = [];
try {
  if (typeof context.routeWebSocket === 'function') await context.routeWebSocket('**/*', socket => socket.close());
  await context.route('**/*', route => ['GET','HEAD','OPTIONS'].includes(route.request().method()) ? route.continue() : route.abort());
  for (const path of missing) {
    const page = await context.newPage();
    try {
      results.push({path,status:'pass',...await verifyMissingHome({page,context,origin,path})});
    } catch (error) {
      results.push({ path, status: 'fail', error: String(error) });
    } finally { await page.close(); }
  }
  for (const path of valid) {
    const page = await context.newPage();
    try {
      const url = new URL(path, origin).href;
      if (path === '/orders/') {
        const raw = await context.request.get(url,{maxRedirects:0,timeout:15000});
        try { assert.equal(raw.status(),200,path); } finally { await raw.dispose(); }
        await Promise.all([verifyAuthGate(page,origin,path),page.goto(url,{waitUntil:'domcontentloaded'}).catch(error => {
          if (!/ERR_ABORTED|NS_BINDING_ABORTED|interrupted by another navigation|frame was detached|cancelled/i.test(String(error.message))) throw error;
        })]);
        results.push({path,status:'pass',http:200,final:page.url(),gated:true});
        continue;
      }
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
      assert.equal(response?.status(), 200, path);
      await page.locator('header.hdr').waitFor({ state: 'visible' });
      assert.equal(page.url(), url, path + ': valid page must remain at its own URL');
      results.push({ path, status: 'pass', http: response.status(), final: page.url() });
    } catch (error) {
      results.push({ path, status: 'fail', error: String(error) });
    } finally { await page.close(); }
  }
} finally {
  await context.close();
  await browser.close();
}
assert.equal(await verifyQaRevision(origin),revision,'Revision changed during smoke');
console.log(JSON.stringify({ origin: origin.origin, revision, results }, null, 2));
if (results.some(row => row.status !== 'pass')) process.exitCode = 1;
