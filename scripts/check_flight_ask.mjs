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


test('shared prompt works without AbortSignal.timeout in older browsers', async t => {
  const { sharedIntent } = await import('../src/components/flight/intent.ts');
  const descriptor = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
  Object.defineProperty(AbortSignal, 'timeout', { configurable: true, value: undefined });
  try {
    const text = 'दिल्ली से मुंबई 28 जनवरी दो वयस्क';
    t.mock.method(globalThis, 'fetch', async (_, request) => {
      assert.deepEqual(JSON.parse(request.body), {text});
      assert.ok(request.signal instanceof AbortSignal);
      return Response.json({trip:'One-way',legs:[['delhi','mumbai','2027-01-28']],pax:{adults:'2'},filters:{}});
    });
    const result = await sharedIntent('/travel/intent', text, parse(text));
    assert.deepEqual(result.legs, [{from:'delhi',to:'mumbai',date:'2027-01-28'}]);
    assert.equal(result.adults, 2);
  } finally {
    if (descriptor) Object.defineProperty(AbortSignal, 'timeout', descriptor);
    else delete AbortSignal.timeout;
  }
});

test('deadline also settles when the browser cannot abort a pending read', async () => {
  const { withBrowserDeadline } = await import('../src/lib/browserDeadline.ts');
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'AbortController');
  Object.defineProperty(globalThis, 'AbortController', {configurable:true,value:undefined});
  try {
    await assert.rejects(withBrowserDeadline(signal => {
      assert.equal(signal, undefined);
      return new Promise(() => {});
    }, 5), /timed out/);
    assert.equal(await withBrowserDeadline(async () => 'manual fallback usable', 50), 'manual fallback usable');
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'AbortController', descriptor);
    else delete globalThis.AbortController;
  }
});

test('invalid shared response leaves the local form editable', async t => {
  const { sharedIntent } = await import('../src/components/flight/intent.ts');
  const text = 'Delhi to Mumbai 28 Jan';
  const local = parse(text);
  t.mock.method(globalThis,'fetch',async () => Response.json({trip:'Return',legs:[['delhi','mumbai','2027-01-28']],pax:{},filters:{}}));
  assert.deepEqual(await sharedIntent('/travel/intent',text,local),local);
});

test('search reference accepts only canonical provider correlation UUIDs', async () => {
  const { searchReference } = await import('../src/lib/searchReference.ts');
  assert.equal(searchReference('6f976a2e-3bfe-4dac-b41e-085be3c1763c'),'6f976a2e-3bfe-4dac-b41e-085be3c1763c');
  assert.equal(searchReference('B212D248-BECC-57B2-B991-A60CA4F64DAB'),'b212d248-becc-57b2-b991-a60ca4f64dab');
  for(const bad of [undefined,'WD-FLT-12345678','<script>',{},'6f976a2e-3bfe-1dac-b41e-085be3c1763c']) assert.equal(searchReference(bad),undefined);
});
