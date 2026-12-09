'use strict';
// Source contract: Orders viewing needs a verified session only; checkout needs recorded,
// versioned Terms/Privacy acceptance; identity never comes from the request body.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const read = file => fs.readFileSync(file, 'utf8');

const menu = read('src/lib/customerMenuDestination.ts');
const viewOnlyAt = menu.indexOf('if ( ordersViewOnly( destination ) )');
assert.ok(viewOnlyAt > 0, 'Orders viewing bypasses profile completeness');
assert.ok(viewOnlyAt < menu.indexOf('checkoutDetailsComplete( profile )'), 'View-only branch precedes the completeness check');
assert.ok(menu.indexOf("if ( !session || controller.signal.aborted ) return signIn;") < viewOnlyAt, 'Verified session is still required');
assert.match(menu, /!parseRequestSelection\( url\.hash \)/, 'Request actions (appointment, Vault) keep the completeness gate');
assert.match(menu, /path === '\/orders' \|\| path === '\/orders\/request' \|\| path === '\/checkout'/, 'Auth stays required for Orders, Request and Checkout');

const checkout = read('amplify/functions/ecommerce/checkout/handler.py');
const prepare = checkout.slice(checkout.indexOf('def _website_prepare'));
assert.ok(prepare.indexOf('PROFILE_REQUIRED') < prepare.indexOf('_legal_accepted('), 'Legal gate follows customer information');
assert.ok(prepare.indexOf('_legal_accepted(') < prepare.indexOf('ATTRIBUTION, read once'), 'Legal gate precedes pricing and writes');
assert.match(checkout, /def _legal_accepted[\s\S]*?ConsistentRead=True/, 'Gate re-reads the contact consistently');
const gated = (checkout.match(/_legal_accepted\(identity, /g) || []).length;
assert.match(checkout, /website-nonpayment-submit":\s*\n?\s*if not _legal_accepted\(identity/, 'Non-payment submit is gated');
assert.ok(gated >= 6, 'Prepare, F003 payment, F004 prepare/start and generic create all apply the gate');

const profile = read('amplify/functions/auth/customer-profile/handler.py');
assert.ok(/def _legal_acceptance/.test(profile) && /customer_id=identity_session\.customer_id/.test(profile), 'Identity comes from the verified session');
assert.ok(!/body\.get\("customerId"\)/.test(profile), 'No identity read from the body');

const cart = read('src/components/cart/CartPage.tsx');
assert.ok(cart.includes("'LEGAL_ACCEPTANCE_REQUIRED'") && cart.includes('<LegalAcceptanceStep'), 'Cart opens the acceptance step on refusal');
assert.ok(cart.includes('<PrivacyNotice />'), 'Privacy notice precedes profile data collection');
console.log('Legal acceptance and Orders view gate contracts passed.');
