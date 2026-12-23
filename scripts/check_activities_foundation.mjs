import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { transformSync } = require('esbuild');
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const js = (path, swaps = []) => {
  let code = transformSync(read(path), { loader: 'ts', format: 'esm', target: 'es2020' }).code;
  for (const [from, to] of swaps) code = code.replace(from, to);
  return import('data:text/javascript,' + encodeURIComponent(code));
};
const generic = transformSync(read('../src/lib/searchResume.ts'), { loader: 'ts', format: 'esm' }).code;
const resume = await js('../src/lib/activityResume.ts', [[/import [^\n]*searchResume'?"?;?\n/, `import { saveSearchResume, takeSearchResume } from "data:text/javascript,${encodeURIComponent(generic)}";\n`]]);
const store = () => { const v = new Map(); globalThis.sessionStorage = { setItem: (k, x) => v.set(k, x), getItem: k => v.get(k) ?? null, removeItem: k => v.delete(k) }; return v; };
const jaipur = { name: 'Jaipur', countryCode: 'IN', iataCode: 'JAI' };
test('resume keeps only a validated city and filters, one use', () => {
  const values = store();
  resume.saveActivityResume({ city: { ...jaipur, token: 'secret' }, interest: 'art', traveler: 'solo', prompt: 'private', accessToken: 'secret' });
  assert.equal(values.size, 1);
  assert.doesNotMatch([...values.values()][0], /private|secret/);
  assert.deepEqual(resume.takeActivityResume(), { city: jaipur, interest: 'art', traveler: 'solo' });
  assert.equal(resume.takeActivityResume(), null);
});
test('resume rejects tampered, stale and unknown values', () => {
  for (const bad of [{ city: { ...jaipur, name: '<b>' }, interest: '', traveler: '' }, { city: jaipur, interest: 'x', traveler: '' },
    { city: { ...jaipur, iataCode: 'jai' }, interest: '', traveler: '' }, { city: { name: 'Goa', countryCode: 'IN', lat: 99, lon: 1 }, interest: '', traveler: '' }, null])
    assert.equal(resume.parseActivityResume(bad), null);
  const values = store();
  values.set('wecare.activities.pendingSearch.v1', JSON.stringify({ value: { city: jaipur, interest: '', traveler: '' }, at: Date.now() - 31 * 60000 }));
  assert.equal(resume.takeActivityResume(), null);
});
test('blocked storage is a manual fallback', () => {
  globalThis.sessionStorage = { setItem: () => { throw Error('blocked'); }, getItem: () => { throw Error('blocked'); }, removeItem: () => { throw Error('blocked'); } };
  assert.doesNotThrow(() => resume.saveActivityResume({ city: jaipur, interest: '', traveler: '' }));
  assert.equal(resume.takeActivityResume(), null);
});
test('finder gates search on customer access and shows the server id', () => {
  const ui = read('../src/components/ActivitiesFinder.tsx');
  assert.match(ui, /customerSearchAccess\(\)/);
  assert.match(ui, /access\.kind === 'auth' \) \{ signIn\(\); return; \}/);
  assert.match(ui, /\/travel\/activities\/search/);
  assert.match(ui, /Authorization: `Bearer \$\{ access\.accessToken \}`/);
  assert.match(ui, /error === 'VERIFICATION_REQUIRED'/);
  assert.match(ui, /label="Activity search ID"/);
  assert.match(ui, /searchReference\( reply\.data\.activitySearchId \)/);
  assert.doesNotMatch(ui, /travel\/activities\/recommend|travel\/activities\?/);
  assert.match(ui, /return=%2Felsewhere%2Factivities%2F/);
});
test('request form uses the task frame, shared radio and fixed choices', () => {
  const ui = read('../src/components/ActivityRequest.tsx');
  assert.match(ui, /data-public-task-frame="idle"/);
  assert.match(ui, /import Radio from '\.\/ui\/Radio'/);
  assert.doesNotMatch(ui, /<input|<textarea/);
  assert.match(ui, /activitySearchId: reference, productId: activity\.productId, preference/);
  assert.match(ui, /reply\.activitySearchId !== reference/);
});
test('both return allowlists contain activities', () => {
  assert.match(read('../src/lib/safeReturnPath.ts'), /'\/elsewhere\/activities\/'/);
  assert.match(read('../amplify/functions/auth/customer-web-auth/customer_oauth_config.py'), /'\/elsewhere\/activities\/'/);
});
test('Orders and staff views show the product', async () => {
  const lib = await js('../src/lib/customerTravelRecords.ts', [[/import [^\n]*\n/g, ''], [/^/, 'const API_BASE="",searchReference=v=>typeof v==="string"&&/^[0-9a-f-]{36}$/.test(v)?v:undefined,withBrowserDeadline=f=>f();\n']]);
  const A = '3f2b8c1e-5a4d-4e6f-8a9b-0c1d2e3f4a5b', B = '9a8b7c6d-1e2f-4a3b-9c4d-5e6f7a8b9c0d';
  const rows = lib.parseTravelRecords({ records: [
    { referenceId: A, kind: 'activity_search', createdAt: '2026-12-22T10:00:00Z', status: 'results', criteria: { place: 'city:jaipur', interest: 'art', travelerType: 'solo' } },
    { referenceId: B, kind: 'activity_request', activitySearchId: A, createdAt: '2026-12-22T11:00:00Z', status: 'requested' },
    { referenceId: B, kind: 'search', createdAt: '2026-12-22T11:00:00Z', itinerary: { origins: 'DEL', destinations: 'BOM' } }] });
  assert.deepEqual(rows.map(r => r.product), ['activities', 'activities', 'flight']);
  assert.equal(rows[0].route, 'jaipur'); assert.equal(rows[0].dates, 'art · solo'); assert.equal(rows[1].activitySearchId, A);
  assert.match(read('../src/components/orders/CustomerTravelRecords.tsx'), /Activity search/);
  const staff = read('../src/components/workspace/commerce/TravelRecords.tsx');
  assert.match(staff, /Product: \{ row\.product === 'activities'/);
  assert.match(staff, /\( !kind \|\| kind === 'search' \) &&/);
  const page = read('../src/pages/ws/commerce/index.tsx');
  for (const label of ['Activity searches', 'Activity requests']) assert.ok(page.includes('>' + label + '</Link>'), label);
  assert.match(read('../src/lib/wsCommerceView.ts'), /activity-searches/);
});
