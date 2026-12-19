import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFlightQuery } from '../src/components/flight/parseQuery.ts';
const today = new Date(2026, 11, 19);
const parse = text => parseFlightQuery(text, today);
test('departure window, airline and price cap narrow results instead of becoming places', () => {
  const r = parse('Delhi to Mumbai 28 Jan, back 4 Feb, morning, IndiGo');
  assert.equal(r.trip, 'return');
  assert.equal(r.legs.length, 1);
  assert.equal(r.legs[0].to, 'Mumbai');
  assert.deepEqual(r.times, ['morning']);
  assert.deepEqual(r.airlines, ['6E']);
  assert.deepEqual(r.missing, []);
});
test('price cap reads plain numbers, k and rupee signs', () => {
  assert.equal(parse('goa to delhi 15/02 under 5k evening').maxPrice, 5000);
  assert.equal(parse('pune to dubai 3 march below ₹25,000 air india').maxPrice, 25000);
  assert.equal(parse('goa to delhi 15/02').maxPrice, undefined);
});
test('"1 way" is one way, not a place called way', () => {
  const r = parse('delhi to london 1st april, 1 way, first class');
  assert.equal(r.trip, 'oneway');
  assert.equal(r.legs.length, 1);
  assert.equal(r.cabin, 'FIRST');
});
test('a bare "thai" is not an airline', () => {
  assert.equal(parse('delhi to thai 3 feb').airlines, undefined);
  assert.deepEqual(parse('delhi to bkk 3 feb thai airways').airlines, ['TG']);
});
