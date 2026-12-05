'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

async function until(predicate) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, 'CSS regeneration did not complete');
    await wait(25);
  }
}

test('development CSS rebuilds on source edits, retries after errors, and stops on cleanup', async () => {
  let watchGlobalCss;
  try { ({ watchGlobalCss } = require('./dev-with-global-css.cjs')); }
  catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
  assert.equal(typeof watchGlobalCss, 'function', 'development CSS watcher is missing');
  const root = mkdtempSync(join(tmpdir(), 'wecare-css-watch-'));
  const styles = join(root, 'src', 'styles');
  mkdirSync(styles, { recursive: true });
  const source = join(styles, 'tokens.css');
  const output = join(root, 'generated.css');
  const errors = [];
  const regenerate = () => {
    const css = readFileSync(source, 'utf8');
    if (css === 'invalid') throw new Error('invalid CSS fixture');
    writeFileSync(output, css);
  };
  writeFileSync(source, 'initial');
  regenerate();
  const stop = watchGlobalCss(root, ['tokens.css'], regenerate, {
    interval: 30, debounce: 25, onError: error => errors.push(error.message),
  });
  try {
    writeFileSync(source, 'updated CSS');
    await until(() => readFileSync(output, 'utf8') === 'updated CSS');
    writeFileSync(source, 'invalid');
    await until(() => errors.length === 1);
    assert.equal(readFileSync(output, 'utf8'), 'updated CSS');
    writeFileSync(source, 'corrected CSS');
    await until(() => readFileSync(output, 'utf8') === 'corrected CSS');
    stop();
    writeFileSync(source, 'after cleanup');
    await wait(200);
    assert.equal(readFileSync(output, 'utf8'), 'corrected CSS');
  } finally {
    stop();
    rmSync(root, { recursive: true, force: true });
  }
});
