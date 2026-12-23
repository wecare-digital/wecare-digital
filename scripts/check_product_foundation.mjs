import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
test('Dastavez Sonnet review uses the shared customer access gate and server reference', () => {
  const ui = read('../src/components/dastavez/SonnetReview.tsx');
  assert.match(ui, /customerSearchAccess\(\)/);
  assert.doesNotMatch(ui, /restoreSession|getSession/);
  assert.match(ui, /searchReference\(result\.reference\)/);
  assert.match(ui, /<ReferenceId label="Review ID"/);
});
test('Dastavez pilot mints its reference on the server from reference_ids', () => {
  const handler = read('../scripts/dastavez_pilot/handler.py');
  assert.match(handler, /reference=derived_reference\(nonce, actor\)/);
  assert.match(handler, /valid_uuid\(nonce\)/);
  assert.match(read('../scripts/dastavez_pilot/stack.py'), /reference_ids\.py/);
});
test('Public tools stay anonymous', () => {
  for (const f of ['../src/components/NanoClimateReadingClient.ts', '../src/components/public/BharatSearchPage.tsx', '../src/components/ContactLocation.tsx']) {
    assert.doesNotMatch(read(f), /customerSearchAccess/, f);
  }
});
