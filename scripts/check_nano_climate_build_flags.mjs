import assert from 'node:assert/strict';
import { test } from 'node:test';

// The Next config must supply a literal build-time value even when the
// optional legacy rollback flag is absent. Preserve the existing exact-true
// opt-in; nothing else should enable the legacy layout.
const flag = 'NEXT_PUBLIC_NANO_CLIMATE_LEGACY_MAP';
const previous = process.env[flag];
const cases = [
  [undefined, 'false'],
  ['false', 'false'],
  ['true', 'true'],
  ['', 'false'],
  ['TRUE', 'false'],
  [' true ', 'false'],
];
for (const [index, [input, expected]] of cases.entries()) {
  test('legacy map build flag: ' + JSON.stringify(input), async () => {
    try {
      if (input === undefined) delete process.env[flag];
      else process.env[flag] = input;
      const { default: config } = await import('../next.config.js?fixture=' + index);
      assert.equal(config.env[flag], expected);
    } finally {
      if (previous === undefined) delete process.env[flag];
      else process.env[flag] = previous;
    }
  });
}
