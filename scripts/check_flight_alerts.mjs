import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const root = new URL('../src/components/', import.meta.url);
const flight = new URL('flight/', root);
const files = [new URL('FlightSearch.tsx', root), ...readdirSync(flight, { recursive: true })
  .filter(name => /\.[jt]sx?$/.test(name)).map(name => new URL(name, flight))];

test('flight search has no fare alert controls, signup or status requests', () => {
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /AlertMe|alertSearch|fare alerts?\b|travel\/alerts|flight-alert\b/i, file.pathname);
  }
});

test('WhatsApp sharing and further results remain available', () => {
  const search = readFileSync(files[0], 'utf8');
  assert.match(search, /<ShareToWhatsApp\b/);
  assert.match(search, /Share on WhatsApp/);
  assert.match(search, /setVisible\( v => v \+ PAGE_SIZE/);
});


test('flight prompts and searches use contextual feedback instead of browser popups', () => {
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, 'utf8'), /\b(?:window|globalThis|self)\.alert\s*\(|(?:^|[^.\w])alert\s*\(/m, file.pathname);
  }
  const search = readFileSync(files[0], 'utf8');
  const activities = readFileSync(new URL('ElsewhereTravelAssistant.tsx', root), 'utf8');
  assert.match(search, /<PublicNotice mode="inline" tone="error"/);
  assert.match(activities, /mode === 'flights' \? <FlightSearch\b/);
  assert.match(search, /tflId: searchReference\( body\.tflId \)/);
  assert.doesNotMatch(search, /crypto\.randomUUID|params\.set\( 'tfl_id'/);
});
