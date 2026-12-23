import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { transformSync } = require('esbuild');
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
async function load(path) {
  const code = transformSync(read(path), { loader: 'ts', format: 'esm', target: 'es2020' }).code
    .replace(/from "\.\/searchReference"/, 'from "data:text/javascript,' + encodeURIComponent(
      transformSync(read('../src/lib/searchReference.ts'), { loader: 'ts', format: 'esm' }).code) + '"')
    .replace(/import [^\n]*(config\/constants|browserDeadline)[^\n]*\n/g, '')
    .replace(/^export const/m, 'const API_BASE = "";\nconst withBrowserDeadline = f => f();\nexport const');
  return import('data:text/javascript,' + encodeURIComponent('const API_BASE = "";const withBrowserDeadline = f => f();' + code));
}
const mod = await load('../src/lib/customerTravelRecords.ts');
const A = '3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b';
const B = '9a8b7c6d-1e2f-4a3b-9c4d-5e6f7a8b9c0d';
const CURSOR = '2026-12-22T10:00:00.000000+00:00#' + A;
test('parser keeps only valid typed rows', () => {
  const rows = mod.parseTravelRecords({ records: [
    { referenceId: A, kind: 'search', createdAt: '2026-12-22T10:00:00Z', status: 'results', itinerary: { origins: 'DEL', destinations: 'BOM', dates: '2026-12-25,2026-12-30' } },
    { referenceId: 'not-a-uuid', kind: 'search', createdAt: '2026-12-22T10:00:00Z' },
    { referenceId: B, kind: 'order', createdAt: '2026-12-22T10:00:00Z' },
    { referenceId: B, kind: 'booking_request', createdAt: 'nope' },
    { referenceId: B, kind: 'booking_request', channel: 'whatsapp', flightSearchId: A, createdAt: '2026-12-22T11:00:00Z', status: 'requested' },
    null,
  ] });
  assert.deepEqual(rows.map(r => r.referenceId), [A, B]);
  assert.equal(rows[0].route, 'DEL → BOM');
  assert.equal(rows[0].dates, '2026-12-25 · 2026-12-30');
  assert.equal(rows[0].channel, 'website');
  assert.equal(rows[1].channel, 'whatsapp');
  assert.equal(rows[1].flightSearchId, A);
});
test('parser tolerates malformed bodies and caps at 50 rows', () => {
  for (const body of [null, undefined, 'x', {}, { records: 'x' }]) assert.deepEqual(mod.parseTravelRecords(body), []);
  const many = Array.from({ length: 80 }, () => ({ referenceId: A, kind: 'search', createdAt: '2026-12-22T10:00:00Z' }));
  assert.equal(mod.parseTravelRecords({ records: many }).length, 50);
});
test('only a server-shaped cursor is accepted for the next page', () => {
  assert.equal(mod.parseTravelPage({ records: [], nextCursor: CURSOR }).nextCursor, CURSOR);
  for (const bad of ['', 'x', CURSOR + '&x=1', 5, null]) assert.equal(mod.parseTravelPage({ records: [], nextCursor: bad }).nextCursor, undefined);
});
test('Orders section is quiet, paged by cursor and refetches on token change', () => {
  const ui = read('../src/components/orders/CustomerTravelRecords.tsx');
  assert.match(ui, /rows\.length === 0 \) return null/);
  assert.match(ui, /\{ next && <Button[^\n]*>Show more<\/Button> \}/);
  assert.match(ui, /\}, \[ token \] \)/);
  assert.match(ui, /loaded\?\.token === token/);
  assert.doesNotMatch(ui, /No (flight|records)/i);
  const lib = read('../src/lib/customerTravelRecords.ts');
  assert.match(lib, /: \{ records: \[\], ok: false \}/);
  assert.match(lib, /catch \{ return \{ records: \[\], ok: false \}; \}/);
  assert.match(ui, /if \( !page\.ok \) return;\n\s*setLoaded/);
  assert.match(lib, /\/travel\/my-records\$\{ query \}/);
});
test('workspace tabs, search link and WhatsApp de-duplication', () => {
  const page = read('../src/pages/ws/commerce/index.tsx');
  for (const label of ['All orders', 'Flight searches', 'Booking requests']) assert.ok(page.includes('>' + label + '</Link>'), label);
  const staff = read('../src/components/workspace/commerce/TravelRecords.tsx');
  assert.match(staff, /rows\.some\( item => item\.referenceId === referenceId \)/);
  assert.match(staff, /new Map\( rows\.map\( row => \[row\.referenceId, row\]/);
  assert.match(staff, /view=bookings&search=/);
  assert.match(staff, /\/travel\/staff-records/);
});
test('failed fetch reports ok:false so Show more keeps rows and cursor; success reports ok:true', async () => {
  const orig = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
    assert.deepEqual(await mod.fetchTravelPage('t', CURSOR), { records: [], ok: false });
    globalThis.fetch = async () => { throw new Error('network'); };
    assert.equal((await mod.fetchTravelPage('t', CURSOR)).ok, false);
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ records: [] }) });
    const last = await mod.fetchTravelPage('t', CURSOR);
    assert.equal(last.ok, true);
    assert.equal(last.nextCursor, undefined);
  } finally { globalThis.fetch = orig; }
});
test('product is a server-side filter: staff tabs, customer fetch, and the signed-in assistant answer id', async () => {
  const staff = read('../src/components/workspace/commerce/TravelRecords.tsx');
  assert.match(staff, /query\.set\( 'product', product \)/);
  assert.match(staff, /!product \|\| product === 'flight'/);
  const page = read('../src/pages/ws/commerce/index.tsx');
  assert.match(page, /product=\{RECORD_PRODUCT\[view\]\}/);
  const orig = globalThis.fetch;
  const urls = [];
  try {
    globalThis.fetch = async url => { urls.push(url); return { ok: true, json: async () => ({ records: [] }) }; };
    await mod.fetchTravelPage('t', '', 'activities');
    await mod.fetchTravelPage('t', CURSOR, 'flight');
    await mod.fetchTravelPage('t', '', 'hotel');
    assert.deepEqual(urls, ['/travel/my-records?product=activities',
      '/travel/my-records?before=' + encodeURIComponent(CURSOR) + '&product=flight', '/travel/my-records']);
  } finally { globalThis.fetch = orig; }
  const assistant = read('../src/components/ElsewhereTravelAssistant.tsx');
  assert.match(assistant, /await customerSearchAccess\(\)/);
  assert.ok(assistant.indexOf('customerSearchAccess()') < assistant.indexOf('await searchTravel('), 'gate before provider call');
  assert.match(assistant, /<ReferenceId label="Answer ID" value=\{ answerId \}/);
  assert.match(assistant, /JSON\.stringify\( \{ mode: 'assistant', topic, titles \} \)/);
  assert.doesNotMatch(assistant.slice(assistant.indexOf('async function recordAnswer'), assistant.indexOf('const ElsewhereTravelAssistant')), /query|typed/);
});
test('request lifecycle: staff controls call the status route and reload; customer sees status, note and reference', () => {
  const staff = read('../src/components/workspace/commerce/TravelRecords.tsx');
  assert.match(staff, /travel\/staff-records\/status`, \{ method: 'POST'/);
  assert.match(staff, /import Select from '\.\.\/\.\.\/ui\/Select'/);
  assert.match(staff, /import Button from '\.\.\/\.\.\/ui\/Button'/);
  assert.match(staff, /requested: \[ \{ value: 'in_progress'/);
  assert.match(staff, /in_progress: \[ \{ value: 'booked'[^\n]*\{ value: 'cancelled'/);
  assert.match(staff, /if \( result\.ok \) \{ done\(\); return; \}/);
  assert.match(staff, /done=\{ \(\) => setRevision/);
  assert.match(staff, /maxLength=\{ 500 \}/);
  const ui = read('../src/components/orders/CustomerTravelRecords.tsx');
  for (const label of ['Request received', 'In progress', 'Booked', 'Cancelled']) assert.ok(ui.includes(`'${label}'`), label);
  assert.match(ui, /row\.staffNote &&/);
  assert.match(ui, /row\.bookingReference &&/);
  assert.equal((ui.match(/<Button/g) || []).length, 1, 'only the existing Show more button');
  assert.doesNotMatch(ui, /No (flight|records|travel)/i);
  const lib = read('../src/lib/customerTravelRecords.ts');
  assert.match(lib, /staffNote: text\( row\.staffNote, 500 \)/);
});
test('assistance fee checkout reuses the catalogue product, server stays price authority', () => {
  const booking = read('../src/components/flight/AssistedBooking.tsx');
  assert.match(booking, /<ProductBuyBox slug="elsewhere-flight"/);
  assert.match(booking, /Continue to WhatsApp/);
  assert.doesNotMatch(booking, /addItem\(|formattedPrice=/);
});
