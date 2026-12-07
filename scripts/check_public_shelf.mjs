import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shelfGeometry, shelfOffset } from '../src/lib/publicShelfGeometry.ts';

test('native shelf progress uses one tenth precision in either direction', () => {
  assert.deepEqual(shelfGeometry(400, 100, 100), {canScroll:true, progress:33.3});
  assert.deepEqual(shelfGeometry(400, 100, -100), {canScroll:true, progress:33.3});
  assert.deepEqual(shelfGeometry(400, 100, -900), {canScroll:true, progress:100});
});
test('no scroll travel or fractional one pixel overflow has no slider', () => {
  for (const width of [99,100,100.5,101]) assert.deepEqual(shelfGeometry(width,100,4), {canScroll:false,progress:0});
});
test('slider clamps to real travel and respects RTL', () => {
  assert.equal(shelfOffset(400,100,50,false),150);
  assert.equal(shelfOffset(400,100,50,true),-150);
  assert.equal(shelfOffset(400,100,120,false),300);
  assert.equal(shelfOffset(400,100,-20,false),0);
  assert.equal(shelfOffset(101,100,100,true),0);
});
