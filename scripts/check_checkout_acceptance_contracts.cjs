'use strict';
// Source contract for checkout acceptance behaviours introduced by PRs #3619 and #3621:
// pay-click consent evidence, legal version tracking, provider-confirmed retry, concurrent
// payment protection, dismissal reconciliation and late-capture handling. Each assertion fails
// if the behaviour is reverted. Backend behaviour is covered by pytest (see the map below).
//   pay-click / versions : tests/python/legal/test_legal_acceptance.py
//   provider retry       : tests/python/payments/test_status_retry_confirmation.py
//   concurrent guard     : scripts/acceptance/test_customer_checkout_slot.py
//   late capture         : tests/python/payments/test_razorpay_webhook_gaps.py, test_payment_state.py
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { has } = require('./lib/source_match.cjs');
const read = file => fs.readFileSync(file, 'utf8');

// Pay-click consent evidence: the field is sent, and only the two known methods exist.
const lib = read('src/lib/legalAcceptance.ts');
assert.match(lib, /SEND_ACCEPTANCE_METHOD = true/, 'acceptanceMethod is sent now that the backend records it');
assert.match(lib, /AcceptanceMethod = 'pay-click' \| 'checkbox'/, 'Frontend and backend share the method allowlist');
assert.ok(has(lib, 'documents: legalVersions()'), 'Every acceptance names the versions the customer saw');
const backend = read('amplify/functions/shared/lambda_utils/legal_acceptance.py');
assert.match(backend, /ACCEPTANCE_METHODS = frozenset\(\{"pay-click", "checkbox"\}\)/, 'Backend allowlist matches the frontend');

// Legal version tracking: both sides publish the same version for each document.
const docs = read('src/lib/legalDocuments.ts');
for (const id of ['terms', 'privacy']) {
  const front = docs.match(new RegExp(id + ": \\{ version: '([0-9-]+)'"));
  const back = backend.match(new RegExp('"' + id + '": "([0-9-]+)"'));
  assert.ok(front && back && front[1] === back[1], id + ' version is identical in frontend and backend');
}

// Dismissal reconciliation: closing the modal never counts as failure and never reopens it.
// Each paid journey re-reads the exact attempt from the server.
const cart = read('src/components/cart/CartPage.tsx');
assert.match(cart, /ondismiss: \(\) => \{[\s\S]{0,400}goToCheckoutStatus\( attemptId, reviewedBasket \)/, 'Cart dismissal hands off to the status screen');
assert.match(read('src/components/orders/DropDocsUploadJourney.tsx'), /ondismiss: \(\) => \{[\s\S]{0,300}refreshExisting\(\)/, 'Drop Docs dismissal re-reads the attempt');
assert.match(read('src/components/orders/RequestApplication.tsx'), /ondismiss: \(\) => \{[\s\S]{0,260}run\('status'\)/, 'Request application dismissal reads status');
assert.match(read('src/components/orders/SubmitRequestJourney.tsx'), /ondismiss: \(\) => \{[\s\S]{0,200}checkStatus\(/, 'Paid request dismissal reconciles');
assert.match(read('src/components/cart/CheckoutDue.tsx'), /ondismiss: \(\) => \{[\s\S]{0,400}checkStatus\(/, 'Dues dismissal reads status');

// Single payment window: no provider-side retry inside the modal; retry is a server decision.
const rzp = read('src/lib/razorpayCheckout.ts');
assert.match(rzp, /timeout: 900/, 'Payment window is bounded');
assert.match(rzp, /retry: Object\.freeze\( \{ enabled: false \} \)/, 'Provider-side retry stays disabled');

// Late capture: the success handler hands off to status and never claims a failed charge.
assert.match(cart, /goToCheckoutStatus\( attemptId, reviewedBasket \);\s*\} catch \{/, 'A failed verify request still hands off to server status');

// Concurrent payment protection: the cart reacts to the server slot refusal.
assert.ok(has(cart, "data.reason === 'CUSTOMER_PAYMENT_IN_FLIGHT'") && has(cart, "'CUSTOMER_PAYMENT_REVIEW_REQUIRED'"), 'Cart handles another payment in flight');

// Explicit authenticated handoff can replace a draft cart only after the
// server claim succeeds and only if no newer local selection has appeared.
assert.ok(has(cart, "outcome.kind === 'CLAIMED'") &&
  has(cart, 'JSON.stringify( readCart() ) !== previousCart') &&
  has(cart, 'mergeClaimedLines( outcome.lines, { replaceExisting: true } )'), 'Verified handoff replaces only the unchanged draft');
assert.ok(has(read('src/lib/cart.ts'), 'same || !options.replaceExisting'), 'Background handoff preserves unrelated cart by default');

// Magic Checkout stays retired in the public source.
for (const file of ['src/components/cart/CartPage.tsx', 'src/lib/razorpayCheckout.ts'])
  assert.doesNotMatch(read(file), /one_click_checkout|magic_checkout|checkoutVariant\s*[:=]\s*['"]magic/i, file + ' does not enable Magic Checkout');
console.log('Checkout acceptance contracts passed.');
