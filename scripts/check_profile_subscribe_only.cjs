'use strict';
/** Guard: a complete customer profile is never rendered as a website form again; changes go to Subscribe.
 * Offline source checks of the UI rule. The server lock is tested in tests/python/auth/test_profile_lock.py. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

const review = read('src/components/public/AuthCustomerProfileReview.tsx');
assert.ok(/if \( profile\?\.addressComplete && result\.reply\.profileComplete !== false && checkoutDetailsComplete\( profile \) \)/.test(review),
  'auth review must redirect a complete profile regardless of skipComplete');

const form = read('src/components/orders/OrderServiceForm.tsx');
assert.ok(form.includes("whatsappServiceLink( 'subscribe' )"), 'Customer Information must link to Subscribe');
assert.ok(/profile\.addressComplete && checkoutDetailsComplete\( profile \) && </.test(form), 'complete profile branch missing');
assert.ok(/!\( profile\.addressComplete && checkoutDetailsComplete\( profile \) \) && </.test(form),
  'CheckoutProfile form must render only for an incomplete profile');

const card = read('src/components/CheckoutIdentityCard.tsx');
assert.ok(card.includes('subscribeHref') && card.includes('!subscribeHref'), 'identity card must swap Edit for Subscribe');
const cart = read('src/components/cart/CartPage.tsx');
assert.ok(/subscribeHref=\{ profileStatus === 'ready' \? whatsappServiceLink\( 'subscribe' \)/.test(cart), 'cart must pass Subscribe link for a ready profile');

const subscribe = read('src/config/whatsappServiceEntries.ts');
assert.ok(/slug: 'subscribe'/.test(subscribe), 'Subscribe entry must exist');
console.log('check_profile_subscribe_only: ok');
