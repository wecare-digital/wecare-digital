import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { launchQaBrowser } from './launch_qa_browser.mjs';

test('other engines receive their original launch options', async () => {
  const options = { headless: true };
  const result = await launchQaBrowser({name: () => 'chromium', launch: opts => opts}, options);
  assert.equal(result, options);
});

test('failed Firefox launches clean up only the temporary macOS home', async () => {
  let home;
  const previous = process.env.HOME;
  const firefox = { name: () => 'firefox', launch: ({env}) => {
    assert.equal(env.QA_TEST, 'true');
    if (process.platform === 'darwin') {
      home = env.HOME;
      assert.notEqual(home, previous);
      assert.equal(home, env.CFFIXED_USER_HOME);
      assert.ok(existsSync(home));
    }
    throw new Error('fixture failure');
  }};
  await assert.rejects(launchQaBrowser(firefox, {env:{QA_TEST:'true'}}), /fixture failure/);
  if (home) assert.equal(existsSync(home), false);
  assert.equal(process.env.HOME, previous);
});

test('disconnect cleans up only its own Firefox home', {skip: process.platform !== 'darwin'}, async () => {
  const homes = [];
  const firefox = {
    name: () => 'firefox',
    launch: ({env}) => {
      homes.push(env.HOME);
      return {once(event, callback) {
        assert.equal(event, 'disconnected');
        this.disconnect = callback;
      }};
    },
  };
  const first = await launchQaBrowser(firefox);
  const second = await launchQaBrowser(firefox);
  try {
    assert.notEqual(homes[0], homes[1]);
    await first.disconnect();
    assert.equal(existsSync(homes[0]), false);
    assert.equal(existsSync(homes[1]), true);
  } finally {
    await second.disconnect();
  }
  assert.equal(existsSync(homes[1]), false);
});
