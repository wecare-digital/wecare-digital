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

test('the website uses the shared itinerary and keeps partial fields editable', async t => {
  const { sharedIntent } = await import('../src/components/flight/intent.ts');
  const text = 'elhi kolkat tomoorw';
  t.mock.method(globalThis, 'fetch', async (_, request) => {
    assert.deepEqual(JSON.parse(request.body), {text});
    return Response.json({trip:'Return',legs:[['delhi','kolkata','2026-12-20'],['kolkata','delhi','']],pax:{children:'1'},filters:{times:['night']}});
  });
  const r = await sharedIntent('/travel/intent',text,parse(text));
  assert.deepEqual(r.legs,[{from:'delhi',to:'kolkata',date:'2026-12-20'}]);
  assert.deepEqual(r.missing,['Return date']);
  assert.equal(r.children,1);
  assert.deepEqual(r.times,['night']);
});

test('keep web dates when a shared interpretation of the same route omits them', async t => {
  const { sharedIntent } = await import('../src/components/flight/intent.ts');
  const text = 'Delhi to Mumbai next week';
  t.mock.method(globalThis, 'fetch', async () => Response.json({trip:'One-way',legs:[['delhi','mumbai','']],pax:{},filters:{}}));
  const r = await sharedIntent('/travel/intent',text,parse(text));
  assert.equal(r.legs[0].date, '2026-12-21');
});
