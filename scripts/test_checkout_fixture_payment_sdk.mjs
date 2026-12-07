import assert from 'node:assert/strict';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { sdk } from './checkout_fixture_payment_sdk.mjs';

const key = 'qa-checkout-sdk-open-count';
function storage() {
  const values = new Map();
  return {getItem: k => values.get(k) ?? null, setItem: (k,v) => values.set(k,String(v))};
}
function documentWith(sessionStorage) {
  const window = {};
  runInNewContext(sdk,{window,sessionStorage});
  let dismissals=0, captures=0;
  const options={timeout:900,retry:{enabled:false},amount:30000,currency:'INR',modal:{ondismiss:()=>dismissals++},handler:()=>captures++};
  return {window, options, open:()=>new window.Razorpay(options).open(), counts:()=>[dismissals,captures]};
}
for (const replaceDocument of [false,true]) {
  test(`one initial open and one retry (${replaceDocument?'full':'shallow'} navigation)`,()=>{
    const store=storage();
    const first=documentWith(store);
    assert.equal(store.getItem(key),null);
    first.open();
    assert.equal(store.getItem(key),'1');
    first.window.__qaDismiss();
    assert.deepEqual(first.counts(),[1,0]);
    const retry=replaceDocument?documentWith(store):first;
    assert.equal(store.getItem(key),'1');
    retry.open();
    assert.equal(store.getItem(key),'2');
    assert.equal(retry.window.__qaRazorpayOpen,replaceDocument?1:2);
    assert.equal(retry.window.__qaRazorpayOptions.amount,30000);
    assert.equal(retry.window.__qaRazorpayOptions.currency,'INR');
    retry.window.__qaCapture();
    assert.equal(retry.counts()[1],1);
    assert.equal(store.getItem(key),'2');
    retry.open();
    assert.equal(store.getItem(key),'3','An extra opening must not satisfy the exact-two assertion');
  });
}
test('fresh tab and invalid SDK options cannot inherit or increment the count',()=>{
  const first=storage(), second=storage();
  documentWith(first).open();
  const fresh=documentWith(second);
  assert.equal(second.getItem(key),null);
  assert.throws(()=>new fresh.window.Razorpay({...fresh.options,retry:{enabled:true}}),/SINGLE_PAYMENT_WINDOW_REQUIRED/);
  assert.equal(second.getItem(key),null);
  fresh.open();
  assert.equal(second.getItem(key),'1');
  assert.equal(first.getItem(key),'1');
});
