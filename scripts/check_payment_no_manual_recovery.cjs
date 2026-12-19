'use strict';
/**
 * Permanent guard: the ordinary payment journey has no manual recovery steps, and a stale or
 * ambiguous payment state can never return the customer to a payable state.
 * Offline. No network, credentials or payment side effects.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const ROOT = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const walk = dir => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })
  .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : []);

// 1. No customer-facing recovery control or label anywhere in the payment journeys.
const PROHIBITED = [
  'Continue existing payment', 'Check previous order', 'Check existing payment', 'Check payment status',
  'Open a new payment window', 'Check receipt', 'Check the existing payment', 'View orders', 'Next steps',
  'Resume payment', 'Check status', 'Check again', 'Back to orders',
];
// Receipt-availability messages ("Check again later.") are copy, not payment controls.
const MESSAGE_ONLY = new Set(['src/components/orders/OrderInvoiceChooser.tsx']);
const journeys = [...walk('src/components/cart'), ...walk('src/components/orders'), ...walk('src/pages/checkout'), ...walk('src/components/get')];
for (const file of journeys) {
  const source = read(file);
  for (const phrase of PROHIBITED) if (!MESSAGE_ONLY.has(file) || !['Check again', 'Back to orders'].includes(phrase)) assert.ok(!source.includes(phrase), `${file}: prohibited payment recovery copy "${phrase}"`);
}

// 2. Behaviour, not only text: no payment page reloads the window to recover, and no recovery
//    code path opens a payment window without a server-confirmed RETRY_ALLOWED.
for (const file of ['src/pages/checkout/status.tsx', 'src/components/cart/CheckoutActive.tsx', 'src/components/cart/CheckoutDue.tsx']) {
  assert.doesNotMatch(read(file), /location\.reload\(/, `${file}: payment recovery must not reload the page`);
}
const status = read('src/pages/checkout/status.tsx');
assert.match(status, /const payable = state === 'RETRY_ALLOWED' && resumeAvailable && !!receipt;/, 'Pay is offered only for a server-confirmed retry');
assert.match(status, /if \( payInFlight\.current \|\| state !== 'RETRY_ALLOWED' \|\| !resumeAvailable \|\| !receipt \) return;/, 'Pay re-checks server-confirmed retry and is single-flight');
assert.doesNotMatch(status, /RotatingHero|PUBLIC_TASK_HERO_WORDS/, 'No hero on payment status');
// Retry actions are one side-by-side Cancel/Pay row at every width (owner spec); Cancel has no glyph.
assert.match(status, /variant="secondary" glyph=\{ false \} type="button" disabled=\{ busy \}/, 'Retry Cancel is a glyph-less secondary action');
assert.match(status, /\.pay-actions\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/, 'Retry actions are one two-column row');
assert.doesNotMatch(status, /\.pay-actions\{grid-template-columns:minmax\(0,1fr\)\}/, 'Retry actions never stack');
// The same rule in the request and Drop Docs journeys: a server-confirmed retry is a two-column
// Cancel / Pay row; it must not fall back to the stacked single-column action grid.
const srForm = read('src/components/orders/SubmitRequestForm.tsx');
assert.match(srForm, /className=\{ !received && !starting && waiting && retry \? 'sr-actions sr-actions--pair' : 'sr-actions' \}/, 'Request retry uses the paired action row');
assert.match(srForm, /\.sr-actions--pair\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/, 'Request retry row is two columns');
assert.match(read('src/components/orders/DropDocsUploadJourney.tsx'), /className=\{ retry \? 'osf-actions osf-actions--pair' : 'osf-actions' \}/, 'Drop Docs retry uses the paired action row');
assert.match(read('src/components/orders/OrderServiceFrame.tsx'), /\.osf-frame \.osf-actions--pair\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/, 'Drop Docs retry row is two columns');
// The cart's Cancel / Pay row is one grid at every width (no stacking breakpoint).
const cart = read('src/components/cart/CartPage.tsx');
assert.match(cart, /\.cart-actions\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/, 'Cart Cancel/Pay is one two-column row');
assert.doesNotMatch(cart, /\.cart-actions\{grid-template-columns:minmax\(0,1fr\)\}/, 'Cart Cancel/Pay never stacks');
const hook = read('src/hooks/usePaymentVerification.ts') + read('src/lib/verificationSchedule.ts');
for (const needle of ['inFlight', 'AbortController', 'Math.min( MAX_DELAY_MS', 'visibilitychange', "'online'", 'totalMs']) assert.ok(hook.includes(needle), `verification hook is bounded and single-flight: ${needle}`);
assert.match(read('src/hooks/usePaymentVerification.ts'), /createVerificationLoop/, 'the hook delegates to the executable schedule (see check_verification_schedule.cjs)');
assert.doesNotMatch(hook.replace(/\/\*[\s\S]*?\*\//g, ''), /Razorpay|prepare|resume-checkout/, 'verification reads never prepare, resume or open a payment');

// 3. The state machine: a confirmed payment never becomes payable again; stale reads cannot downgrade it.
const compiled = esbuild.transformSync(read('src/lib/paymentState.ts'), { loader: 'ts', format: 'cjs', target: 'es2022' }).code;
const mod = { exports: {} };
new Function('module', 'exports', compiled)(mod, mod.exports);
const { mayTransition, parsePaymentState, PAYMENT_STATES } = mod.exports;
for (const confirmed of ['SUCCESS', 'FINALIZING']) {
  for (const later of ['READY', 'PAYMENT_OPEN', 'RETRY_ALLOWED', 'CANCELLED', 'PENDING', 'VERIFYING', 'UNAVAILABLE']) {
    if (confirmed === 'FINALIZING' && later === 'FINALIZING') continue;
    assert.equal(mayTransition(confirmed, later), false, `${confirmed} -> ${later} must be refused`);
  }
}
assert.equal(mayTransition('FINALIZING', 'SUCCESS'), true);
assert.equal(mayTransition('VERIFYING', 'PENDING'), true);
assert.equal(mayTransition('PENDING', 'SUCCESS'), true, 'a late capture confirms a pending payment');
assert.equal(mayTransition('VERIFYING', 'PAYMENT_OPEN'), false, 'verification never reopens a payment window');
assert.equal(mayTransition('PENDING', 'PAYMENT_OPEN'), false, 'pending never reopens a payment window');
assert.equal(parsePaymentState('anything-else'), 'UNAVAILABLE');
assert.equal(PAYMENT_STATES.length, 9);
console.log('payment no-manual-recovery contract passed');
