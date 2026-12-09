import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { nanoClimateHeroWords } from '../src/lib/nanoClimateHeroWords.ts';

for (const [mode, first] of [['air', 'Air'], ['weather', 'Weather']]) {
  test(`${mode} starts with its selected mode and has three further capability words`, () => {
    assert.deepEqual(nanoClimateHeroWords(mode).map(({ word }) => word),
      [first, 'Forecast', 'History', 'Daylight']);
  });
}

test('switching back restores Air without changing the Weather sequence', () => {
  const weather = nanoClimateHeroWords('weather');
  assert.equal(nanoClimateHeroWords('air')[0].word, 'Air');
  assert.equal(weather[0].word, 'Weather');
  assert.equal(nanoClimateHeroWords('weather')[0].word, 'Weather');
});

test('Nano Climate hero contains no visible catalogue SKU', () => {
  const page = readFileSync(new URL('../src/pages/atmos/nano-climate.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /vl-product-sku|productDisplaySku\s*\(/);
  assert.match(page, /productId="native:vayulok"/, 'preserve analytics identity');
});
