'use strict';

// Run adversarial cases in a bounded process so a missing mitigation cannot hang CI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
let copies = 0;
for (const lockfile of ['package-lock.json']) {
  const base = path.dirname(path.join(root, lockfile));
  const lock = JSON.parse(fs.readFileSync(path.join(root, lockfile), 'utf8'));
  for (const [relative, meta] of Object.entries(lock.packages)) {
    if (!relative.endsWith('/minimatch')) continue;
    const directory = path.join(base, relative);
    if (!fs.existsSync(directory)) continue;
    const major = Number(meta.version.split('.')[0]);
    const probe = `
      const assert = require('node:assert/strict');
      const mm = require(${JSON.stringify(directory)});
      const match = typeof mm === 'function' ? mm : mm.minimatch;
      assert.equal(match('src/file.tsx', '**/*.tsx'), true);
      assert.equal(match('src/file.py', '**/*.tsx'), false);
      if (${major} >= 9) {
        // Bounded either way: <=11.0.7 truncates to braceExpandMax, >=11.0.8 throws RangeError.
        let limited = null;
        try {
          limited = new mm.Minimatch(Array(30).fill('**/../a/b').join('/'),
            {optimizationLevel: 2, braceExpandMax: 64});
        } catch (error) {
          assert.ok(error instanceof RangeError, String(error));
        }
        if (limited) assert.equal(limited.set.length, 64);
        const large = new mm.Minimatch('{x,*}/{0..999}', {optimizationLevel: 2});
        // <=11.0.7 expands to 2000 rows; >=11.0.8 merges them. Matching must be identical.
        assert.ok(large.set.length >= 1 && large.set.length <= 2000, String(large.set.length));
        assert.equal(large.match('y/999'), true);
        assert.equal(large.match('x/5'), true);
        assert.equal(large.match('x/abc'), false);
      }
    `;
    const result = spawnSync(process.execPath, ['-e', probe], {timeout: 8000, encoding: 'utf8'});
    assert.equal(result.status, 0, directory + ': ' + (result.error || result.stderr));
    copies++;
  }
}
assert.ok(copies > 0, 'No installed minimatch copies tested');
console.log('PASS: matching compatibility and bounded preprocessing for ' + copies + ' minimatch copies');
