import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CART_KEY, CART_CHANGED_EVENT, createCartBadgeSync } from '../src/lib/cartStorage.ts';

const tick = () => Promise.resolve();
function fixture(initial) {
  let raw = initial;
  let reads = 0;
  const values = [], pending = [];
  const reader = createCartBadgeSync(() => raw, () => {
    reads++;
    return new Promise((resolve, reject) => pending.push({resolve, reject}));
  }, count => values.push(count));
  return { ...reader, values, pending, set: value => { raw = value; }, reads: () => reads };
}

test('storage identity remains compatible', () => {
  assert.equal(CART_KEY, 'wecare.cart.v1');
  assert.equal(CART_CHANGED_EVENT, 'wecare:cart-changed');
});
test('missing and exact empty carts never load reconciliation', () => {
  for (const raw of [null, '', '[]']) {
    const f = fixture(raw);
    f.sync();
    assert.deepEqual(f.values, [0]);
    assert.equal(f.reads(), 0);
  }
});
test('nonempty, legacy and malformed storage use the canonical reader', async () => {
  for (const raw of ['[{"ref":"legacy","quantity":3}]', 'invalid', '[ ]']) {
    const f = fixture(raw);
    f.sync();
    assert.equal(f.reads(), 1);
    assert.deepEqual(f.values, []);
    f.pending[0].resolve(3);
    await tick();
    assert.deepEqual(f.values, [3]);
  }
});
test('an addition after an initially empty cart loads the reader', async () => {
  const f = fixture(null);
  f.sync();
  f.set('[{"ref":"new"}]');
  f.sync();
  f.pending[0].resolve(2);
  await tick();
  assert.deepEqual(f.values, [0, 2]);
});
test('clearing the cart wins over an in-flight stale read', async () => {
  const f = fixture('[{}]');
  f.sync();
  f.set('[]');
  f.sync();
  f.pending[0].resolve(9);
  await tick();
  assert.deepEqual(f.values, [0]);
});
test('only the newest asynchronous count is published', async () => {
  const f = fixture('[{}]');
  f.sync();
  f.sync();
  f.pending[1].resolve(4);
  f.pending[0].resolve(1);
  await tick();
  assert.deepEqual(f.values, [4]);
});
test('storage denial and failed imports remain unknown', async () => {
  const values = [];
  createCartBadgeSync(() => { throw Error('denied'); }, () => Promise.resolve(0), x => values.push(x)).sync();
  const f = fixture('[{}]');
  f.sync();
  f.pending[0].reject(Error('chunk failed'));
  await tick();
  assert.deepEqual(values, [null]);
  assert.deepEqual(f.values, [null]);
});
test('unmounted badge ignores late reads and future syncs', async () => {
  const f = fixture('[{}]');
  f.sync();
  f.dispose();
  f.pending[0].resolve(8);
  await tick();
  f.sync();
  assert.deepEqual(f.values, []);
  assert.equal(f.reads(), 1);
});
