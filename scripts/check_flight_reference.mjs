import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { searchReference } from '../src/lib/searchReference.ts';
const read = path => readFileSync(new URL(`../src/components/${path}`, import.meta.url), 'utf8');
const search = read('FlightSearch.tsx');
const booking = read('flight/AssistedBooking.tsx');
const reference = read('flight/ReferenceId.tsx');
test('only canonical UUIDs are accepted as references', () => {
  assert.equal(searchReference('3f2b8c1e-5d4a-4b7e-9c1d-0a1b2c3d4e5f'), '3f2b8c1e-5d4a-4b7e-9c1d-0a1b2c3d4e5f');
  for (const bad of ['', 'abc', '3f2b8c1e', undefined, null, 42, '<script>', 'ORD-123', '3f2b8c1e-5d4a-1b7e-9c1d-0a1b2c3d4e5f']) assert.equal(searchReference(bad), undefined);
});
test('reference component validates, is selectable and copyable', () => {
  assert.match(reference, /searchReference\( value \)/);
  assert.match(reference, /if \( !id \) return null/);
  assert.match(reference, /useActionCopy/);
  assert.match(reference, /user-select:all/);
});
test('results and confirmation show both IDs through the validated component', () => {
  assert.match(search, /<ReferenceId label="Flight search ID" value=\{ reply\?\.tflId \}/);
  assert.match(booking, /<ReferenceId label="Flight search ID"/);
  assert.match(booking, /<ReferenceId label="Booking request ID"/);
  assert.match(booking, /searchReference\( rawReference \)/);
  assert.match(booking, /searchReference\( reply\.requestId \)/);
});
test('confirmation takes focus after the submit button unmounts', () => {
  assert.match(booking, /confirmation\.current\?\.focus/);
});
