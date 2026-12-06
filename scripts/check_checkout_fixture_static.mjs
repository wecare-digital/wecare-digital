import assert from 'node:assert/strict';
import { test } from 'node:test';
import { allowedCheckoutStatic } from './checkout_fixture_static.mjs';

for (const base of ['https://wecare.digital/', 'https://127.0.0.1:4173/']) {
  const origin = new URL(base);
  test('public stylesheet loads from the approved origin: ' + base, () => {
    for (const path of ['/vendor/global-public.css','/vendor/global-public.'+'a'.repeat(64)+'.css','/fonts/inter-4.1.css','/fonts/InterVariable-4.1.woff2']) {
      assert.equal(allowedCheckoutStatic(new URL(path, origin), origin), true, path);
    }
  });
  test('existing checkout page, Next assets and data remain allowed: ' + base, () => {
    for (const path of ['/checkout/', '/orders/', '/_next/static/chunks/app.js', '/_next/data/qa/orders.json']) {
      assert.equal(allowedCheckoutStatic(new URL(path, origin), origin), true, path);
    }
  });
  test('no new provider, API, staff CSS or arbitrary vendor access: ' + base, () => {
    for (const path of ['/vendor/global-workspace.css', '/vendor/global-workspace.'+'b'.repeat(64)+'.css', '/vendor/global-public.bad.css', '/fonts/unknown.woff2', '/vendor/amplify-ui.css', '/vendor/global-public.css.bak', '/vendor/unknown.css', '/api/ecommerce/checkout', '/auth/state', '/auth/step', 'https://checkout.razorpay.com/v1/checkout.js', 'https://example.test/vendor/global-public.css']) {
      assert.equal(allowedCheckoutStatic(new URL(path, origin), origin), false, path);
    }
  });
}
