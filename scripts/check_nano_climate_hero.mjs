import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nanoClimateHeroWords } from '../src/lib/nanoClimateHeroWords.ts';

for (const [mode, first] of [['air', 'Air'], ['weather', 'Weather']]) {
  test(`${mode} starts with its selected mode and has four further capability words`, () => {
    assert.deepEqual(nanoClimateHeroWords(mode).map(({ word }) => word),
      [first, 'Forecast', 'Conditions', 'History', 'Daylight']);
  });
}

test('switching back restores Air without changing the Weather sequence', () => {
  const weather = nanoClimateHeroWords('weather');
  assert.equal(nanoClimateHeroWords('air')[0].word, 'Air');
  assert.equal(weather[0].word, 'Weather');
  assert.equal(nanoClimateHeroWords('weather')[0].word, 'Weather');
});
