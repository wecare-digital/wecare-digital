#!/usr/bin/env node
// Manual route contract check. No CI hook, network, storage or provider call.
import assert from 'node:assert/strict';
import { CHECKOUT_RECOVERY, checkoutStatusHref, legacyCheckoutHref, resolveCheckoutRoute } from '../src/lib/checkoutRoute.ts';

const cases = [
  ['', '', { kind: 'review', explicit: false }],
  ['?utm_source=example', '#cart', { kind: 'review', explicit: false }],
  ['?contribute=1', '', { kind: 'review', explicit: true }],
  ['?subscribe=1', '', { kind: 'review', explicit: true }],
  ['?subscribe=1&requestOrder=WD-ORD-TEST2345', '', { kind: 'review', explicit: true }],
  ['?basket=fixture-token', '', { kind: 'review', explicit: true }],
  ['?test=WCTEST1R26', '', { kind: 'review', explicit: true }],
  ['?active=1', '', { kind: 'active' }],
  ['', '#active=1', { kind: 'active' }],
  ['?a=attempt-fixture', '', { kind: 'status', attempt: 'attempt-fixture' }],
  ['?a=attempt-fixture&utm_source=example', '', { kind: 'status', attempt: 'attempt-fixture' }],
  ['', '#due=invoice-fixture', { kind: 'due', invoiceId: 'invoice-fixture' }],
  ['', '#order=WD-ORD-QA0001', { kind: 'request', number: 'WD-ORD-QA0001', service: 'submit-request' }],
  ['', '#order=WD-ORD-QA0001&service=request-amendment', { kind: 'request', number: 'WD-ORD-QA0001', service: 'request-amendment' }],
  ['', '#order=WD-ORD-QA0001&service=request-pickup', { kind: 'request', number: 'WD-ORD-QA0001', service: 'request-pickup' }],
];
for (const [search, hash, expected] of cases) assert.deepEqual(resolveCheckoutRoute(search, hash), expected, search + hash);

const invalid = [
  ['?a=', ''], ['?a=../attempt', ''], ['?a=%20attempt', ''], ['?a=' + 'a'.repeat(129), ''],
  ['?a=one&a=two', ''], ['?active=0', ''], ['?active=1&active=1', ''],
  ['?a=one&active=1', ''], ['?a=one', '#due=inv'], ['?contribute=1', '#order=WD-ORD-QA0001'],
  ['?basket=token&test=WCTEST1R26', ''], ['?basket=', ''], ['?basket=' + 'b'.repeat(101), ''],
  ['?contribute=0', ''], ['?test=', ''], ['?due=inv', ''],
  ['?subscribe=0',''], ['?subscribe=1&contribute=1',''], ['?subscribe=1&requestOrder=../foreign',''],
  ['?subscribe=1&requestOrder=WD-ORD-TEST2345&requestOrder=WD-ORD-TEST2346',''],
  ['?subscribe=1','#requestOrder=WD-ORD-TEST2345'], ['?subscribe=1','#due=inv'],
  ['', '#due='], ['', '#due=one&due=two'], ['', '#due=one&order=WD-ORD-QA0001'],
  ['', '#order=bad'], ['', '#order=WD-ORD-QA0001&service=invalid'],
  ['', '#order=WD-ORD-QA0001&service=request-amendment&service=request-amendment'],
  ['', '#order=WD-ORD-QA0001&service=request-pickup&service=request-amendment'],
  ['', '#active=1&active=1'], ['', '#a=one'], ['', '#service=request-amendment'],
];
for (const [search, hash] of invalid) assert.deepEqual(resolveCheckoutRoute(search, hash), { kind: 'recover' }, search + hash);

assert.equal(checkoutStatusHref('attempt-fixture'), '/checkout/?a=attempt-fixture');
assert.equal(checkoutStatusHref(''), CHECKOUT_RECOVERY);
assert.equal(checkoutStatusHref('../attempt'), CHECKOUT_RECOVERY);
assert.equal(legacyCheckoutHref('?a=attempt-fixture', ''), '/checkout/?a=attempt-fixture');
for (const [search, hash] of [['', ''], ['?a=', ''], ['?contribute=1', ''], ['?a=one', '#due=inv']])
  assert.equal(legacyCheckoutHref(search, hash), CHECKOUT_RECOVERY, search + hash);
console.log('Checkout route contract:', cases.length + invalid.length + 8, 'checks passed');

assert.deepEqual(resolveCheckoutRoute('?contribute=1&requestOrder=WD-ORD-TEST2345',''),{kind:'review',explicit:true});
for (const query of ['?requestOrder=WD-ORD-TEST2345','?contribute=1&requestOrder=../foreign','?contribute=1&requestOrder=WD-ORD-TEST2345&requestOrder=WD-ORD-TEST2346','?a=attempt&requestOrder=WD-ORD-TEST2345']) assert.deepEqual(resolveCheckoutRoute(query,''),{kind:'recover'});
