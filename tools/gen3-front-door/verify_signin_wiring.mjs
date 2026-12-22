#!/usr/bin/env node
/**
 * Sign-in wiring check for a front-door hostname. Synthetic only: no real account, no OTP, no message.
 *   QA_BASE=https://gen3.wecare.digital/ node tools/gen3-front-door/verify_signin_wiring.mjs
 *
 * Customer: /auth/ must load, GET /auth/state must be 200 and set the __Host-wecare-connect cookie for this host.
 * Staff:    /ws/ must render the Amplify sign-in form, and a made-up username/password must reach Cognito
 *           (cognito-idp answers 400 NotAuthorizedException or UserNotFoundException), with no CSP violation.
 * Run from the repository root (needs the repo's Playwright install).
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

function isApexMedia(message) {
  const match = message.match(/(?:^|[\s'"])(https?:\/\/[^\s'"]+)/i);
  if (!match) return false;
  try {
    const url = new URL(match[1]);
    return url.origin === 'https://wecare.digital' && url.pathname.startsWith('/get/o/');
  } catch { return false; }
}

const base = new URL(process.env.QA_BASE || 'https://gen3.wecare.digital/');
const browser = await chromium.launch();
const out = { base: base.href, customer: {}, staff: {} };
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const violations = [];
  // The bundle links its media with absolute https://wecare.digital/get/... URLs. On a test hostname the CSP
  // (img-src 'self') blocks those; on wecare.digital itself they are same-origin. Reported, not counted.
  const apexMedia = [];
  page.on('console', (m) => {
    if (!(/Content Security Policy|Refused to/i.test(m.text()) && m.type() === 'error')) return;
    if (base.hostname !== 'wecare.digital' && isApexMedia(m.text())) apexMedia.push(m.text().slice(0, 110));
    else violations.push(m.text().slice(0, 200));
  });

  const states = [];
  page.on('response', (r) => { if (r.url() === new URL('/auth/state', base).href) states.push(r.status()); });
  await page.goto(new URL('/auth/', base).href, { waitUntil: 'networkidle' });
  const cookies = (await context.cookies(base.href)).filter((c) => c.name === '__Host-wecare-connect');
  out.customer = { title: await page.title(), authState: states, hostCookie: cookies.map((c) => ({ secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite, path: c.path, domain: c.domain })) };
  assert.ok(states.includes(200), 'GET /auth/state did not return 200 through the front door');
  assert.equal(cookies.length, 1, 'customer session cookie was not stored for this host');
  assert.equal(cookies[0].domain, base.hostname, '__Host- cookie must be host-only');

  const cognito = [];
  page.on('response', async (r) => {
    if (new URL(r.url()).origin === 'https://cognito-idp.us-east-1.amazonaws.com') {
      let type = '';
      try { type = (await r.json()).__type || ''; } catch { /* not JSON */ }
      cognito.push({ status: r.status(), type });
    }
  });
  await page.goto(new URL('/ws/', base).href, { waitUntil: 'networkidle' });
  const user = page.locator('input[name="username"]').first();
  await user.waitFor({ state: 'visible', timeout: 30000 });
  await user.fill('gen3-synthetic-user@example.invalid');
  await page.locator('input[name="password"]').first().fill('Synthetic-Password-0!');
  await page.getByRole('button', { name: /^sign in$/i }).first().click();
  await page.waitForResponse((r) => r.url().includes('cognito-idp') && r.request().method() === 'POST', { timeout: 30000 });
  await page.waitForTimeout(1500);
  out.staff = { cognito, cspViolations: violations, apexMediaBlockedOnTestHostOnly: apexMedia.length };
  assert.ok(cognito.some((c) => c.status === 400 && /NotAuthorized|UserNotFound/.test(c.type)), 'Cognito did not answer the synthetic sign-in');
  assert.deepEqual(violations, [], 'CSP violations on the sign-in pages');
  console.log(JSON.stringify({ ok: true, ...out }, null, 2));
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: String(error).slice(0, 500), ...out }, null, 2));
  process.exitCode = 1;
} finally {
  await browser.close();
}
