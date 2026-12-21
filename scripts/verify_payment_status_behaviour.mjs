/**
 * Browser behaviour scenarios for the automatic payment verification screens.
 * Not part of the required release list: it needs a running dev server and Playwright.
 *
 *   NEXT_PUBLIC_ENABLE_INVOICE_DOWNLOAD=true npm run dev -- -p 3113
 *   node scripts/verify_payment_status_behaviour.mjs [only-scenario-substring]
 *
 * Every network call is mocked (route-level). No AWS, no real payment, no real Razorpay.
 * Env: BASE (default http://localhost:3113), SHOTS (screenshots), QA_TOOLS (dir with playwright).
 */
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';

const BASE = process.env.BASE || 'http://localhost:3113';
const SHOTS = process.env.SHOTS || '/Users/wecaredigital/work/qa-shots/behaviour';
const QA_TOOLS = process.env.QA_TOOLS || '/Users/wecaredigital/.local/share/wecare-digital/qa-tools';
mkdirSync(SHOTS, { recursive: true });
let chromium;
try { ({ chromium } = await import('playwright')); }
catch { ({ chromium } = createRequire(QA_TOOLS + '/package.json')('playwright')); }

const ATT = 'att_1';
const receipt = { currency: 'INR', items: [ { name: 'Commerce Test - Rs 1', quantity: 1, unitPricePaise: 99, totalPaise: 99 } ],
  charges: { merchandisePaise: 99, supplyGstPaise: 0, deliveryPaise: 0, discountPaise: 1, convenienceFeePaise: 2, convenienceGstPaise: 0, totalPaise: 100, discountLabel: 'Delight' } };
const attempt = extra => ({ status: 'PAYMENT_PENDING', attempt: { paymentAttemptId: ATT, amountPaise: 100, currency: 'INR', receipt, status: 'PAYMENT_PENDING', ...extra } });
const VERIFYING = () => attempt({ paymentState: 'VERIFYING' });
const SUCCESS = (extra = {}) => attempt({ status: 'PAYMENT_PAID', paymentState: 'SUCCESS', orderNumber: 'WD-ORD-7ZTSG8X7', ...extra });
const RETRY = () => attempt({ paymentState: 'RETRY_ALLOWED', resumeAvailable: true });
const OPTIONS = { status: 'CHECKOUT_OPTIONS_READY', options: { paymentAttemptId: ATT, amountPaise: 100, currency: 'INR', orderId: 'order_ABC123', keyId: 'rzp_test_abc123' } };
const BANNED = [ 'Continue existing payment', 'Check payment status', 'Open a new payment window', 'Check again', 'View orders', 'Back to orders' ];
const STUB_SDK = `window.__rzpOpened = 0; window.Razorpay = function (o) { this.options = o; this.on = function () {}; this.open = function () { window.__rzpOpened++; }; };`;

const results = [];
const only = process.argv[2] || '';
const browser = await chromium.launch();

async function context (width = 390) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => {
    if (!sessionStorage.getItem('__seeded')) { sessionStorage.setItem('__seeded', '1'); }
    localStorage.setItem('wecare.customer.sessionHint', JSON.stringify({ csrfToken: 'x', expiresAt: Date.now() + 3600000, persistent: false }));
  });
  await ctx.route(u => !u.href.startsWith(BASE), r => r.fulfill({ status: 404, json: {} }));
  return ctx;
}
/** Mock every API call. `statusFor(body, n)` answers checkout/status; returns a Playwright fulfill object. */
async function mock (ctx, { statusFor, sessionFor, sdk = 'stub' }) {
  const log = { status: [], other: [], reads: 0, resume: 0, active: 0, sessions: 0 };
  await ctx.route('**/api/ecommerce/customer-session', r => {
    log.sessions += 1;
    r.fulfill(sessionFor ? sessionFor(log.sessions) : { json: { accessToken: 'tok', expiresAt: Date.now() + 3600000 } });
  });
  await ctx.route('**/ecommerce/checkout/status', async r => {
    const body = JSON.parse(r.request().postData() || '{}');
    log.status.push(body.action);
    if (body.action === 'resume-checkout') log.resume += 1;
    else if (body.action === 'active-checkout') log.active += 1;
    else log.reads += 1;
    const reply = await statusFor(body, body.action === 'status' ? log.reads : 0, log);
    if (reply === 'abort') return r.abort();
    r.fulfill(reply);
  });
  await ctx.route(/\/ecommerce\/(prepare-checkout|verify-callback)/, r => { log.other.push(r.request().url()); r.fulfill({ status: 404, json: {} }); });
  await ctx.route('https://checkout.razorpay.com/**', r => sdk === 'blocked' ? r.abort() : r.fulfill({ contentType: 'text/javascript', body: STUB_SDK }));
  return log;
}
const text = page => page.locator('main').innerText().then(t => t.replace(/\n+/g, ' | '));
const noBanned = body => { for (const word of BANNED) assert.ok(!body.includes(word), `banned control copy "${ word }" in: ${ body }`); };
async function scenario (name, fn) {
  if (only && !name.includes(only)) return;
  const started = Date.now();
  const ctx = await context();
  try { await fn(ctx); results.push({ name, ok: true, ms: Date.now() - started }); }
  catch (error) { results.push({ name, ok: false, error: String(error.message || error).slice(0, 600) }); }
  finally { await ctx.close(); }
}
const shot = (page, name) => page.screenshot({ path: `${ SHOTS }/${ name }.png` });
const open = async (ctx, url = `/checkout/?a=${ ATT }`) => { const page = await ctx.newPage(); await page.goto(BASE + url, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('main'); return page; };

await scenario('1 verifying -> success without reload', async ctx => {
  const log = await mock(ctx, { statusFor: (b, n) => ({ json: n >= 3 ? SUCCESS() : VERIFYING() }) });
  const page = await open(ctx);
  await page.evaluate(() => { window.__marker = 'same-document'; });
  await page.getByRole('heading', { name: 'Payment successful' }).waitFor({ timeout: 15000 });
  assert.equal(await page.evaluate(() => window.__marker), 'same-document', 'document was not reloaded');
  assert.ok(log.reads >= 3);
  const body = await text(page); noBanned(body); assert.match(body, /Done/);
  await shot(page, '01-success-after-verifying');
});

await scenario('2a dismissal -> server-confirmed retry shows Cancel + Pay row', async ctx => {
  await mock(ctx, { statusFor: (b, n) => ({ json: n >= 2 ? RETRY() : VERIFYING() }) });
  const page = await open(ctx);
  await page.getByRole('button', { name: /^Pay/ }).waitFor({ timeout: 15000 });
  const body = await text(page); noBanned(body);
  assert.match(body, /Payment not completed\. You can safely try again\./);
  assert.deepEqual(await page.locator('.pay-actions button').allInnerTexts(), [ 'Cancel', 'Pay ₹1.00' ]);
  await shot(page, '02a-retry-cancel-pay');
});

await scenario('2b retry with resume but unparseable receipt is not blank; keeps verifying', async ctx => {
  const log = await mock(ctx, { statusFor: () => ({ json: attempt({ paymentState: 'RETRY_ALLOWED', resumeAvailable: true, receipt: { broken: true } }) }) });
  const page = await open(ctx);
  await page.waitForTimeout(6500);
  const body = await text(page); noBanned(body);
  assert.match(body, /Verifying payment/); assert.match(body, /Please do not pay again/); assert.match(body, /Done/);
  assert.ok(log.reads >= 3, `polling continued (reads=${ log.reads })`);
  assert.equal(await page.getByRole('button', { name: /^Pay/ }).count(), 0, 'no Pay without a receipt');
  await shot(page, '02b-retry-no-receipt-verifying');
});

await scenario('3 Pay clicked 5x quickly -> exactly one resume-checkout', async ctx => {
  const log = await mock(ctx, { statusFor: async body => {
    if (body.action === 'resume-checkout') { await new Promise(r => setTimeout(r, 700)); return { json: OPTIONS }; }
    return { json: RETRY() };
  } });
  const page = await open(ctx);
  const pay = page.getByRole('button', { name: /^Pay/ });
  await pay.waitFor({ timeout: 15000 });
  await page.evaluate(() => { const b = [ ...document.querySelectorAll('button') ].find(x => /^Pay/.test(x.textContent)); for (let i = 0; i < 5; i++) b.click(); });
  await page.waitForTimeout(1800);
  assert.equal(log.resume, 1, `resume-checkout requests: ${ log.resume }`);
  assert.deepEqual(log.other, [], 'no prepare / verify requests');
  assert.equal(await page.evaluate(() => window.__rzpOpened), 1, 'exactly one provider window');
  await shot(page, '03-pay-5x');
});

await scenario('4 stale VERIFYING after SUCCESS does not downgrade; receipt appears without reload', async ctx => {
  const sequence = [ SUCCESS(), VERIFYING(), SUCCESS(), SUCCESS({ invoiceIdentity: { referenceId: 'REF1', createdAt: 1790000000 } }) ];
  const log = await mock(ctx, { statusFor: (b, n) => ({ json: sequence[ Math.min(n, sequence.length) - 1 ] }) });
  const page = await open(ctx);
  await page.evaluate(() => { window.__marker = 'same-document'; });
  const headings = new Set();
  const receiptButton = page.getByRole('button', { name: 'Receipt' });
  await page.getByRole('heading', { name: 'Payment successful' }).waitFor({ timeout: 15000 });
  for (let i = 0; i < 80 && !(await receiptButton.count()); i++) { headings.add(await page.locator('h1').innerText()); await page.waitForTimeout(250); }
  assert.ok(await receiptButton.count(), 'Receipt appeared');
  assert.deepEqual([ ...headings ], [ 'Payment successful' ], 'never downgraded');
  assert.equal(await page.evaluate(() => window.__marker), 'same-document');
  const settled = log.reads; await page.waitForTimeout(3500);
  assert.equal(log.reads, settled, 'reads stop once the invoice identity exists');
  await shot(page, '04-success-with-receipt');
});

await scenario('4b success without invoice stops after a bounded number of reads', async ctx => {
  const log = await mock(ctx, { statusFor: () => ({ json: SUCCESS() }) });
  const page = await open(ctx);
  await page.waitForTimeout(3000);
  assert.ok(log.reads >= 1 && log.reads < 10, `bounded reads so far: ${ log.reads }`);
  assert.equal(await page.getByRole('button', { name: 'Receipt' }).count(), 0);
  assert.match(await text(page), /Done/);
});

await scenario('5 two tabs converge', async ctx => {
  let paid = false;
  await mock(ctx, { statusFor: () => ({ json: paid ? SUCCESS() : VERIFYING() }) });
  const a = await open(ctx); const b = await open(ctx);
  await a.evaluate(() => { window.__marker = 'a'; }); await b.evaluate(() => { window.__marker = 'b'; });
  await a.waitForTimeout(2500); paid = true;
  await a.getByRole('heading', { name: 'Payment successful' }).waitFor({ timeout: 15000 });
  await b.getByRole('heading', { name: 'Payment successful' }).waitFor({ timeout: 15000 });
  assert.equal(await a.evaluate(() => window.__marker), 'a'); assert.equal(await b.evaluate(() => window.__marker), 'b');
  await shot(b, '05-two-tabs-b');
});

await scenario('6 SDK blocked: no new order, no provider window', async ctx => {
  const log = await mock(ctx, { sdk: 'blocked', statusFor: async body => body.action === 'resume-checkout' ? { json: OPTIONS } : { json: RETRY() } });
  const page = await open(ctx);
  await page.getByRole('button', { name: /^Pay/ }).click({ timeout: 15000 });
  await page.getByText('Payment is unavailable right now. Please try again shortly.').waitFor({ timeout: 15000 });
  assert.equal(log.resume, 1);
  assert.deepEqual(log.other, [], 'no prepare / new order');
  const body = await text(page); noBanned(body);
  assert.ok(!log.status.includes('prepare'), 'no prepare action');
  await shot(page, '06-sdk-blocked');
});

await scenario('7a failed status -> /checkout/ with one-shot notice, no loop (empty cart)', async ctx => {
  const log = await mock(ctx, { statusFor: body => body.action === 'active-checkout'
    ? { json: { state: 'active', paymentAttemptId: ATT } }
    : { json: attempt({ status: 'PAYMENT_FAILED', paymentState: 'RETRY_ALLOWED' }) } });
  const page = await open(ctx);
  await page.waitForURL(/\/checkout\/?$/, { timeout: 15000 });
  await page.waitForTimeout(6000);
  assert.match(page.url(), /\/checkout\/?$/, 'stayed on the ordinary Pay route: ' + page.url());
  assert.equal(log.active, 0, 'the empty-cart probe was skipped for the one-shot notice visit');
  assert.equal(await page.evaluate(() => sessionStorage.getItem('wecare.checkout.notice')), null, 'hint consumed');
  await shot(page, '07a-failed-returns-to-pay');
});

await scenario('7b recovery -> status -> pay -> recovery cannot repeat', async ctx => {
  const log = await mock(ctx, { statusFor: body => body.action === 'active-checkout'
    ? { json: { state: 'active', paymentAttemptId: ATT } }
    : { json: attempt({ status: 'PAYMENT_FAILED', paymentState: 'CANCELLED' }) } });
  const page = await open(ctx, '/checkout/?active=1');
  await page.waitForTimeout(9000);
  assert.match(page.url(), /\/checkout\/?$/, page.url());
  assert.ok(log.reads <= 1, `status reads: ${ log.reads }`);
  // A second recovery visit inside the guard window must show only the verifying copy and not route again.
  const before = log.reads;
  await page.goto(BASE + '/checkout/?active=1', { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(3000);
  assert.match(page.url(), /active=1/, 'blocked on the recovery route');
  assert.equal(log.reads, before, 'blocked: no second status hop');
  const body = await text(page);
  assert.match(body, /Verifying payment/); assert.match(body, /Please do not pay again/); noBanned(body);
  await shot(page, '07b-loop-guard-verifying-only');
});

await scenario('8a status 401 and no renewal -> auth redirect', async ctx => {
  await mock(ctx, { sessionFor: n => n === 1 ? { json: { accessToken: 'tok', expiresAt: Date.now() + 3600000 } } : { status: 401, json: {} },
    statusFor: () => ({ status: 401, json: {} }) });
  const page = await open(ctx);
  await page.waitForURL(/\/auth/, { timeout: 15000 });
  assert.match(decodeURIComponent(page.url()), /return=\/checkout\//);
});

await scenario('8b persistent 401 -> UNAVAILABLE with Done, wake events recover', async ctx => {
  let ok = false;
  await mock(ctx, { statusFor: () => ok ? { json: SUCCESS() } : { status: 401, json: {} } });
  const page = await open(ctx);
  await page.getByRole('heading', { name: 'Payment status unavailable' }).waitFor({ timeout: 15000 });
  const body = await text(page); noBanned(body);
  assert.match(body, /Done/); assert.match(body, /Please do not pay again/);
  assert.equal(await page.getByRole('link', { name: 'Done' }).getAttribute('href'), '/');
  await shot(page, '08b-unavailable-done');
  ok = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.getByRole('heading', { name: 'Payment successful' }).waitFor({ timeout: 8000 });
});

await scenario('9 offline -> online wake recovers', async ctx => {
  let online = false;
  const log = await mock(ctx, { statusFor: () => online ? { json: SUCCESS() } : 'abort' });
  const page = await open(ctx);
  await page.getByRole('heading', { name: 'Payment status unavailable' }).waitFor({ timeout: 20000 });
  const offlineReads = log.reads;
  online = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByRole('heading', { name: 'Payment successful' }).waitFor({ timeout: 5000 });
  assert.ok(log.reads > offlineReads);
  await shot(page, '09-online-wake');
});

const DUE = { invoiceId: 'INV1', invoiceNumber: 'INV-1', amountPaise: 100, currency: 'INR', breakdownPaise: null, paymentAvailable: true, collectionState: 'READY', collectionSequence: 0 };
async function dues (ctx, { prepare, status, invoice = DUE }) {
  const log = { prepare: 0, status: 0 };
  await ctx.route('**/api/ecommerce/customer-session', r => r.fulfill({ json: { accessToken: 'tok', expiresAt: Date.now() + 3600000 } }));
  await ctx.route('https://checkout.razorpay.com/**', r => r.fulfill({ contentType: 'text/javascript', body: STUB_SDK }));
  await ctx.route('**/ecommerce/checkout', r => {
    const x = JSON.parse(r.request().postData() || '{}');
    if (x.action === 'customer-dues-review') return r.fulfill({ json: { invoice } });
    if (x.action === 'customer-dues-payment-prepare') { log.prepare += 1; return r.fulfill(prepare); }
    if (x.action === 'customer-dues-payment-status') { log.status += 1; return r.fulfill(status); }
    r.fulfill({ status: 404, json: {} });
  });
  return log;
}
for (const [ label, statusReply ] of [ [ 'refused prepare + not confirming', { json: {} } ], [ 'refused prepare + failed status read', { status: 500, json: {} } ] ]) {
  await scenario(`10 dues ${ label } -> back to Pay, no stuck Verifying`, async ctx => {
    const log = await dues(ctx, { prepare: { status: 409, json: { error: 'REFUSED' } }, status: statusReply });
    const page = await open(ctx, '/orders/request/#action=review-pay&invoice=INV1');
    const pay = page.getByRole('button', { name: /^Pay/ });
    await pay.waitFor({ timeout: 15000 });
    await pay.click();
    await page.waitForTimeout(1500);
    assert.equal(log.prepare, 1);
    const body = await text(page);
    assert.ok(!/Verifying payment/.test(body), 'not stuck verifying: ' + body);
    await page.getByRole('button', { name: /^Pay/ }).waitFor({ timeout: 3000 });
    await shot(page, `10-dues-rollback-${ label.includes('failed') ? 'unread' : 'refused' }`);
  });
}
await scenario('10c dues confirming view has a Done exit', async ctx => {
  const log = await dues(ctx, { invoice: { ...DUE, paymentAvailable: false, collectionState: 'REVIEW_REQUIRED' }, prepare: { json: {} }, status: { json: { invoiceId: 'INV1', currency: 'INR', amountPaise: 100, status: 'DUES_PAYMENT_CONFIRMING', resumeAvailable: false } } });
  const page = await open(ctx, '/orders/request/#action=review-pay&invoice=INV1');
  await page.getByRole('heading', { name: 'Verifying payment' }).waitFor({ timeout: 15000 });
  assert.equal(await page.getByRole('link', { name: 'Done' }).getAttribute('href'), '/orders/');
  noBanned(await text(page));
  await shot(page, '10c-dues-confirming-done');
  void log;
});

const ORDER = 'WD-ORD-7ZTSG8X7';
/** Mocks the shared checkout endpoint for the request journeys; `answer(action, n)` decides each reply. */
async function journey (ctx, answer) {
  const log = { actions: [], resume: 0 };
  await ctx.route('**/api/ecommerce/customer-session', r => r.fulfill({ json: { accessToken: 'tok', expiresAt: Date.now() + 3600000 } }));
  await ctx.route('**/ecommerce/my-orders', r => r.fulfill({ json: { orders: [ { orderNumber: ORDER, referenceId: 'REF1', createdAt: 1790000000, amountPaise: 100, currency: 'INR', currencyUnexpected: false, status: 'PAYMENT_PAID' } ] } }));
  await ctx.route('https://checkout.razorpay.com/**', r => r.fulfill({ contentType: 'text/javascript', body: STUB_SDK }));
  await ctx.route(/\/ecommerce\/(checkout|prepare-checkout|verify-callback)(\?|$)/, async r => {
    const x = JSON.parse(r.request().postData() || '{}');
    log.actions.push(x.action);
    if (/-resume$/.test(x.action)) log.resume += 1;
    r.fulfill(await answer(x.action, log));
  });
  return log;
}
const SR_KEY = 'a'.repeat(32);
await scenario('11 SubmitRequest: server-confirmed retry shows Cancel + Pay; 5 clicks -> one resume', async ctx => {
  const pending = { state: 'pending', orderNumber: ORDER, requestKey: SR_KEY, amountPaise: 100, resumeAvailable: true };
  const log = await journey(ctx, async action => {
    if (/-resume$/.test(action)) { await new Promise(r => setTimeout(r, 600)); return { json: { ...pending, resumeAvailable: false, paymentCheck: 'not_captured', options: { ...OPTIONS.options, paymentAttemptId: ATT } } }; }
    if (/-status$/.test(action)) return { json: pending };
    return { status: 404, json: {} };
  });
  const page = await open(ctx, `/orders/request/#action=submit-request&order=${ ORDER }`);
  const pay = page.getByRole('button', { name: /^Pay/ });
  await pay.waitFor({ timeout: 20000 });
  const body = await text(page); noBanned(body);
  assert.match(body, /Payment not completed\. You can safely try again\./);
  assert.ok(await page.getByRole('button', { name: 'Cancel' }).count() >= 1);
  await shot(page, '11-submit-request-retry-row');
  await page.evaluate(() => { const b = [ ...document.querySelectorAll('button') ].find(x => /^Pay/.test(x.textContent)); for (let i = 0; i < 5; i++) b.click(); });
  await page.waitForTimeout(2000);
  assert.equal(log.resume, 1, `resume requests: ${ log.resume }`);
});
await scenario('12 DropDocs: server-confirmed retry shows Cancel + Pay; 5 clicks -> one resume', async ctx => {
  const pending = { contract: 'F003-website-v1', state: 'pending', orderNumber: ORDER, paymentAttemptId: ATT, amountPaise: 100, resumeAvailable: true };
  const log = await journey(ctx, async action => {
    if (action === 'drop-docs-web-resume') { await new Promise(r => setTimeout(r, 600)); return { json: { ...pending, resumeAvailable: false, options: OPTIONS.options } }; }
    if (action === 'drop-docs-web-payment-status') return { json: pending };
    return { status: 404, json: {} };
  });
  const page = await open(ctx, `/orders/request/#action=drop-docs&order=${ ORDER }`);
  await page.getByRole('button', { name: /^Pay/ }).waitFor({ timeout: 20000 });
  const body = await text(page); noBanned(body);
  assert.match(body, /Payment not completed\. You can safely try again\./);
  await shot(page, '12-dropdocs-retry-row');
  await page.evaluate(() => { const b = [ ...document.querySelectorAll('button') ].find(x => /^Pay/.test(x.textContent)); for (let i = 0; i < 5; i++) b.click(); });
  await page.waitForTimeout(2000);
  assert.equal(log.resume, 1, `resume requests: ${ log.resume }`);
});

const APP_REQ = 'WD-SR-ABCDEF12', APP_RESP = '11111111-2222-4333-8444-555555555555', APP_VER = 'a'.repeat(64);
/** Request application: mocks the history, the application ops and the profile acceptance record. */
async function application (ctx, { recorded, payReplies }) {
  const log = { ops: [], pays: 0, records: 0, recordBodies: [] };
  await ctx.route('**/api/ecommerce/customer-session', r => r.fulfill({ json: { accessToken: 'tok', expiresAt: Date.now() + 3600000 } }));
  await ctx.route('**/ecommerce/my-orders', r => r.fulfill({ json: { orders: [ { orderNumber: ORDER, referenceId: 'REF1', createdAt: 1790000000, amountPaise: 100, currency: 'INR', currencyUnexpected: false, status: 'PAYMENT_PAID' } ] } }));
  await ctx.route('https://checkout.razorpay.com/**', r => r.fulfill({ contentType: 'text/javascript', body: STUB_SDK }));
  await ctx.route('**/customer/profile', r => {
    const x = JSON.parse(r.request().postData() || '{}');
    if (x.action !== 'recordLegalAcceptance') return r.fulfill({ status: 404, json: {} });
    log.records += 1; log.recordBodies.push(x);
    r.fulfill(recorded);
  });
  await ctx.route(/\/ecommerce\/(checkout|prepare-checkout|verify-callback)(\?|$)/, r => {
    const x = JSON.parse(r.request().postData() || '{}');
    if (x.action === 'request-service-web-summaries') return r.fulfill({ json: { requestsByOrder: { [ ORDER ]: [ { reference: APP_REQ, status: 'OPEN', active: true, createdAt: 1790000000, updatedAt: 1790000000,
      updates: [ { id: APP_RESP, text: 'Please complete this form.', postedAt: 1790000000, forms: [ { title: 'Visa form', version: APP_VER, fields: [ { type: 'text', label: 'Full name', required: false, options: [] } ] } ] } ] } ] }, servicePaymentsByOrder: { [ ORDER ]: [] } } });
    if (x.action !== 'request-application') return r.fulfill({ status: 404, json: {} });
    log.ops.push(x.op);
    if (x.op === 'load') return r.fulfill({ json: { revision: 1, answers: [ '' ], documents: {}, quote: null } });
    if (x.op === 'quote') return r.fulfill({ json: { revision: 2, quote: { tax: 'GST', lines: [ { label: 'Application', paise: 19900 } ], totalPaise: 19900, quoteId: 'q1', expiresAt: 1999999999 } } });
    if (x.op === 'pay') { log.pays += 1; return r.fulfill(payReplies[ Math.min(log.pays, payReplies.length) - 1 ]); }
    r.fulfill({ status: 404, json: {} });
  });
  return log;
}
async function applicationToPay (ctx, log) {
  const page = await open(ctx, `/orders/request/#action=submit-application&order=${ ORDER }&ref=${ encodeURIComponent(`${ APP_REQ }~${ APP_RESP }~${ APP_VER }`) }`);
  await page.getByRole('button', { name: /^Submit Application/ }).click({ timeout: 20000 });
  await page.getByRole('button', { name: 'Review charges' }).click({ timeout: 10000 });
  const pay = page.getByRole('button', { name: /^Pay/ });
  await pay.waitFor({ timeout: 10000 });
  assert.ok(await page.locator('[data-checkout-legal-line]').count() >= 1, 'legal line beside the pay action');
  assert.equal(await page.locator('input[type=checkbox]:checked').count(), 0, 'nothing preselected');
  // Page load, form load and the charges review are not acceptance: nothing is recorded yet.
  assert.equal(log.records, 0, 'no acceptance recorded before the pay click: ' + log.records);
  return { page, pay };
}
await scenario('13 RequestApplication: 409 LEGAL_ACCEPTANCE_REQUIRED -> record once -> re-post once', async ctx => {
  const log = await application(ctx, { recorded: { json: { legalAccepted: true } },
    payReplies: [ { status: 409, json: { status: 'LEGAL_ACCEPTANCE_REQUIRED' } }, { json: { state: 'received', amountPaise: 19900 } } ] });
  const { page, pay } = await applicationToPay(ctx, log);
  await pay.click();
  await page.waitForFunction(() => /Payment verified/.test(document.body.innerText), null, { timeout: 10000 });
  assert.equal(log.records, 1, 'recorded once: ' + log.records);
  assert.equal(log.pays, 2, 'pay posted twice (original + one re-post): ' + log.pays);
  assert.equal(log.recordBodies[0].confirmations.termsAgreed, true);
  assert.equal(log.recordBodies[0].confirmations.privacyAcknowledged, true);
  assert.equal(log.recordBodies[0].acceptanceMethod, 'pay-click', 'the pay click is the recorded method');
  await shot(page, '13-request-application-legal-repost');
});
await scenario('13b RequestApplication: record fails -> nothing charged, no re-post, payable form kept', async ctx => {
  const log = await application(ctx, { recorded: { status: 500, json: {} },
    payReplies: [ { status: 409, json: { status: 'LEGAL_ACCEPTANCE_REQUIRED' } }, { json: { state: 'received' } } ] });
  const { page, pay } = await applicationToPay(ctx, log);
  await pay.click();
  await page.waitForFunction(() => /Nothing was charged/.test(document.body.innerText), null, { timeout: 10000 });
  assert.equal(log.records, 1);
  assert.equal(log.pays, 1, 'no re-post after a failed record: ' + log.pays);
  await page.getByRole('button', { name: /^Pay/ }).waitFor({ timeout: 3000 });
  assert.ok(!/Verifying payment/.test(await text(page)));
  await shot(page, '13b-request-application-legal-record-failed');
});
await scenario('13c RequestApplication: a second legal 409 does not loop', async ctx => {
  const log = await application(ctx, { recorded: { json: { legalAccepted: true } }, payReplies: [ { status: 409, json: { status: 'LEGAL_ACCEPTANCE_REQUIRED' } } ] });
  const { page, pay } = await applicationToPay(ctx, log);
  await pay.click();
  await page.waitForTimeout(2000);
  assert.equal(log.records, 1); assert.equal(log.pays, 2);
});
const CANCELLED = () => attempt({ paymentState: 'CANCELLED' });
const RETRY_NO_RESUME = () => attempt({ paymentState: 'RETRY_ALLOWED', resumeAvailable: false });
const PENDING = () => attempt({ paymentState: 'PENDING' });
const UNKNOWN = () => attempt({ paymentState: 'NOT_A_STATE' });
await scenario('14 distinct copy for pending, success, retry, cancelled and indeterminate states', async ctx => {
  const seen = {};
  for (const [ key, reply, heading ] of [ [ 'pending', PENDING, 'Payment pending' ], [ 'success', () => SUCCESS(), 'Payment successful' ],
    [ 'indeterminate', UNKNOWN, 'Payment status unavailable' ] ]) {
    const c = await context(); await mock(c, { statusFor: () => ({ json: reply() }) });
    const page = await open(c); await page.getByRole('heading', { name: heading }).waitFor({ timeout: 15000 });
    seen[ key ] = await text(page); await c.close();
  }
  await mock(ctx, { statusFor: () => ({ json: RETRY() }) });
  const retry = await open(ctx); await retry.getByRole('button', { name: /^Pay/ }).waitFor({ timeout: 15000 });
  seen.retry = await text(retry);
  assert.match(seen.pending, /We haven’t received payment confirmation yet\. Please do not pay again\./); assert.match(seen.success, /Your payment is complete/);
  assert.match(seen.indeterminate, /We will keep checking/); assert.match(seen.retry, /Payment not completed\. You can safely try again\./);
  assert.equal(new Set(Object.values(seen).map(v => v.split(' | ').slice(0, 1).join() + v.split(' | ').pop())).size, 4, 'four distinct screens');
});
for (const width of [ 320, 360, 390, 768, 1024, 1440 ]) {
  for (const [ label, reply ] of [ [ 'CANCELLED', CANCELLED ], [ 'RETRY_ALLOWED without resume', RETRY_NO_RESUME ] ]) {
    await scenario(`15 ${ label } never paints a blank panel before returning to Pay at ${ width }px`, async () => {
      const c = await context(width);
      try {
        await c.addInitScript(() => {
          window.__painted = [];
          // Record on every DOM commit as well as every frame. status.tsx renders the unpaid copy and
          // calls location.replace in the same task, so a frame-only sampler can miss that last state;
          // the observer also catches any intermediate blank state a frame sampler would skip.
          const record = () => { const h = document.querySelector('#pay-heading'), n = document.querySelector('.pay-note');
            if (h) { const t = h.innerText + '|' + ( n ? n.innerText : '' ); if (window.__painted[ window.__painted.length - 1 ] !== t) { window.__painted.push( t ); try { localStorage.setItem( '__painted', JSON.stringify( window.__painted ) ); } catch {} } } };
          const tick = () => { record(); requestAnimationFrame( tick ); };
          new MutationObserver( record ).observe( document, { subtree: true, childList: true, characterData: true } );
          tick();
        });
        await mock(c, { statusFor: () => ({ json: reply() }) });
        const page = await open(c);
        await page.waitForFunction(() => !document.querySelector('#pay-heading') || document.querySelector('#pay-heading').innerText !== 'Verifying payment', null, { timeout: 15000 }).catch(() => {});
        await page.waitForTimeout(1500);
        const painted = JSON.parse(await page.evaluate(() => localStorage.getItem('__painted') || '[]'));
        const blank = painted.filter(t => t.endsWith('|'));
        assert.deepEqual(blank, [], `blank panel painted: ${ JSON.stringify(painted) }`);
        assert.ok(painted.some(t => t.startsWith('Payment not completed|Payment not completed.')), `unpaid copy painted: ${ JSON.stringify(painted) }`);
      } finally { await c.close(); }
    });
  }
}
await browser.close();
for (const r of results) console.log(r.ok ? 'PASS' : 'FAIL', r.name, r.ok ? `(${ r.ms }ms)` : '\n     ' + r.error);
const failed = results.filter(r => !r.ok);
console.log(`\n${ results.length - failed.length }/${ results.length } scenarios passed. Screenshots: ${ SHOTS }`);
process.exit(failed.length ? 1 : 0);
