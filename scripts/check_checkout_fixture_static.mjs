import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { initFocusedSessionHint } from './focused_fixture_session.mjs';
import { allowedCheckoutStatic } from './checkout_fixture_static.mjs';

import { createRequire as __cr } from 'module';
const { has } = __cr(import.meta.url)('./lib/source_match.cjs');
for (const base of ['https://wecare.digital/', 'https://127.0.0.1:4173/']) {
  const origin = new URL(base);
  test('public stylesheet loads from the approved origin: ' + base, () => {
    for (const path of ['/vendor/global-public.css','/vendor/global-public.'+'a'.repeat(64)+'.css','/fonts/inter-4.1.css','/fonts/InterVariable-4.1.woff2']) {
      assert.equal(allowedCheckoutStatic(new URL(path, origin), origin), true, path);
    }
  });
  test('existing checkout page, Next assets and data remain allowed: ' + base, () => {
    for (const path of ['/checkout/', '/orders/', '/orders/request/', '/_next/static/chunks/app.js', '/_next/data/qa/orders.json']) {
      assert.equal(allowedCheckoutStatic(new URL(path, origin), origin), true, path);
    }
  });
  test('exact Relay OS destination and route data only: '+base, () => {
    for(const path of ['/relay-os/','/_next/data/qa/relay-os.json']) assert.equal(allowedCheckoutStatic(new URL(path,origin),origin),true,path);
    for(const path of ['/relay-os/private/','/_next/data/qa/relay-os/private.json','/api/ecommerce/customer-session','https://example.invalid/relay-os/']) assert.equal(allowedCheckoutStatic(new URL(path,origin),origin),false,path);
  });
  test('no new provider, API, staff CSS or arbitrary vendor access: ' + base, () => {
    for (const path of ['/vendor/global-workspace.css', '/vendor/global-workspace.'+'b'.repeat(64)+'.css', '/vendor/global-public.bad.css', '/fonts/unknown.woff2', '/vendor/amplify-ui.css', '/vendor/global-public.css.bak', '/vendor/unknown.css', '/api/ecommerce/checkout', '/auth/state', '/auth/step', 'https://checkout.razorpay.com/v1/checkout.js', 'https://example.test/vendor/global-public.css']) {
      assert.equal(allowedCheckoutStatic(new URL(path, origin), origin), false, path);
    }
  });
}

import { REQUEST_ACTIONS, REQUEST_PATH, needsOrder, requestHref, parseRequestSelection, requestSignInHref } from '../src/lib/orderActionRoute.ts';

test('all sixteen Orders actions including Customer Information and legacy Invoice resolve to one private Request page', () => {
  assert.equal(REQUEST_ACTIONS.length, 16);
  assert.ok(has(REQUEST_ACTIONS, 'customer-information'));
  for (const action of REQUEST_ACTIONS) {
    const selection = {action, ...(needsOrder(action)?{order:'WD-ORD-ABC23456'}:{}), ...(action==='review-pay'?{invoice:'fixture-invoice'}:{}), ...(action==='invoice'?{ref:'WD-PAY-FIXTURE'}:{})};
    const url = new URL(requestHref(selection), 'https://wecare.digital');
    assert.equal(url.pathname, REQUEST_PATH);
    assert.deepEqual(parseRequestSelection(url.hash),selection);
    const auth = new URL(requestSignInHref(selection),'https://wecare.digital');
    assert.equal(auth.searchParams.get('return'),'/orders/');
    assert.deepEqual(parseRequestSelection(auth.hash),selection);
  }
});
test('ambiguous or injected Request selectors cannot mount any customer form', () => {
  for (const hash of ['#action=invoice&action=referral','#action=invoice&ref=foo','#action=customer-information&phone=123','#action=review-pay&invoice=../other','#action=invoice&order=WD-ORD-ABC23456&ref=https%3A%2F%2Fevil.test','#action=drop-docs&order=WD-ORD-ABC23456&amount=1','#action=unknown','#action=review-pay&invoice=x&invoice=y']) assert.equal(parseRequestSelection(hash),null,hash);
  assert.deepEqual(parseRequestSelection('#order=WD-ORD-ABC23456&service=request-amendment'),{action:'request-amendment',order:'WD-ORD-ABC23456'});
  assert.deepEqual(parseRequestSelection('#drop-docs=WD-ORD-ABC23456'),{action:'drop-docs',order:'WD-ORD-ABC23456'});
  assert.deepEqual(parseRequestSelection('#due=fixture-invoice'),{action:'review-pay',invoice:'fixture-invoice'});
  assert.deepEqual(parseRequestSelection('#service=referral'),{action:'referral'});
  for (const action of ['subscribe','customer-information','leave-review','referral','contribute','vault']) {
    const selection={action,order:'WD-ORD-ABC23456'};
    assert.deepEqual(parseRequestSelection(new URL(requestHref(selection),'https://wecare.digital').hash),selection);
  }
  const assignment={action:'submit-application',order:'WD-ORD-ABC23456',ref:'WD-SR-ABCDEF01~12345678-1234-4234-8234-123456789abc~'+'a'.repeat(64)};
  assert.deepEqual(parseRequestSelection(new URL(requestHref(assignment),'https://wecare.digital').hash),assignment);
  assert.equal(parseRequestSelection('#action=submit-application&order=WD-ORD-ABC23456&ref=invalid'),null);
  assert.equal(parseRequestSelection('#action=submit-application&ref='+encodeURIComponent(assignment.ref)),null);
  assert.deepEqual(parseRequestSelection('#action=vault&order=WD-ORD-ABC23456&ref=synthetic-file'),{action:'vault',order:'WD-ORD-ABC23456',ref:'synthetic-file'});
  assert.equal(parseRequestSelection('#action=vault&ref=synthetic-file'),null);
  assert.equal(parseRequestSelection('#action=vault&order=WD-ORD-ABC23456&ref=../foreign'),null);
  assert.deepEqual(parseRequestSelection('#action=receipts&order=WD-ORD-ABC23456&ref=WD-PAY-FIXTURE'),{action:'receipts',order:'WD-ORD-ABC23456',ref:'WD-PAY-FIXTURE'});
});


test('focused layout flow keeps Home/Auth anonymous and Checkout/Orders synthetic signed in', () => {
  const storage = new Map([['wecare.customer.sessionHint','stale'],['unrelated','retained']]);
  const key='wecare.customer.sessionHint';
  const execute = (pathname, layoutQA) => runInNewContext('('+initFocusedSessionHint.toString()+')(layoutQA)',{layoutQA,location:{pathname},localStorage:{setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
  execute('/',true); assert.equal(storage.has(key),false);
  storage.set(key,'stale'); execute('/auth/',true); assert.equal(storage.has(key),false);
  storage.set(key,'stale'); execute('/auth',true); assert.equal(storage.has(key),false);
  for(const path of ['/checkout/','/orders/request/']) { execute(path,true); const hint=JSON.parse(storage.get(key)); assert.equal(hint.csrfToken,'qa-csrf'); assert.equal(hint.persistent,false); assert.ok(hint.expiresAt>Date.now()); }
  execute('/auth/',false); assert.equal(JSON.parse(storage.get(key)).csrfToken,'qa-csrf');
  assert.equal(storage.get('unrelated'),'retained');
});
