import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { nanoClimateHeroWords } from '../src/lib/nanoClimateHeroWords.ts';

test('hero words are one fixed list with air and weather together, no mode argument', () => {
  assert.equal(nanoClimateHeroWords.length, 0);
  assert.deepEqual(nanoClimateHeroWords().map(({ word }) => word),
    ['Air', 'Weather', 'Forecast', 'History', 'Daylight']);
});

test('the fifth word reuses the Home palette in order, with no new colours', () => {
  const words = nanoClimateHeroWords();
  assert.deepEqual({ tint: words[4].tint, dot: words[4].dot }, { tint: words[0].tint, dot: words[0].dot });
});

test('page has no Air/Weather mode state and passes no mode to the hero or live section', () => {
  const page = readFileSync(new URL('../src/pages/atmos/nano-climate.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /onModeChange|setMode|pillKey=\{ mode \}|mode=\{ mode \}/);
  const live = readFileSync(new URL('../src/components/NanoClimateLive.types.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(live, /onModeChange/);
});

test('Nano Climate hero contains no visible catalogue SKU', () => {
  const page = readFileSync(new URL('../src/pages/atmos/nano-climate.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /vl-product-sku|productDisplaySku\s*\(/);
  // native:vayulok is the live ProductsTable key and Meta retailer_id input; change only with a staged id migration.
  assert.match(page, /productId="native:vayulok"/, 'preserve analytics identity (live catalogue id)');
});
