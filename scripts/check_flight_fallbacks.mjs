import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { withBrowserDeadline } from '../src/lib/browserDeadline.ts';
const src = readFileSync(new URL('../src/components/FlightSearch.tsx', import.meta.url), 'utf8');
test('every flight network read has a browser deadline', () => {
  const fetches = src.match(/await fetch\(/g) || [];
  const deadlines = src.match(/withBrowserDeadline\(/g) || [];
  assert.ok(deadlines.length >= fetches.length, `${fetches.length} fetches, ${deadlines.length} deadlines`);
  assert.doesNotMatch(src, /AbortSignal\.timeout/);
});
test('deadline works without AbortController', async () => {
  const original = globalThis.AbortController;
  globalThis.AbortController = undefined;
  try {
    assert.equal(await withBrowserDeadline(async () => 'ok', 50), 'ok');
    await assert.rejects(withBrowserDeadline(() => new Promise(() => {}), 10), /timed out/);
  } finally { globalThis.AbortController = original; }
});
test('geolocation, Intl and the prompt degrade without throwing', () => {
  assert.match(src, /!navigator\.geolocation/);
  assert.match(src, /catch \{ stop\( 'unavailable' \); \}/);
  assert.match(src, /const localDate = /);
  assert.match(src, /We could not read that\. Use the form below/);
  assert.match(src, /finally \{ setAsking\( false \); \}/);
});
test('shared pricing hook feature-detects AbortController', () => {
  const hook = readFileSync(new URL('../src/lib/productCataloguePrice.ts', import.meta.url), 'utf8');
  assert.match(hook, /typeof AbortController==='function'\?new AbortController\(\)/);
  assert.equal((hook.match(/new AbortController\(\)/g) || []).length, 1);
  assert.doesNotMatch(hook, /run\.signal\.aborted/);
});
