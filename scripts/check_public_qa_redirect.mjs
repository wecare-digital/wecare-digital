import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exactQaRedirectMatches } from './public_qa_origin.mjs';
for (const base of ['https://wecare.digital/', 'https://127.0.0.1:4173/']) {
  const origin = new URL(base);
  const recovery = '/checkout/?active=1';
  test('accept exact account recovery at ' + base, () => {
    assert.equal(exactQaRedirectMatches(new URL(recovery, origin), origin, recovery), true);
  });
  test('reject bare review, ambiguity and unexpected destination at ' + base, () => {
    for (const path of ['/checkout/', '/checkout/?active=0', '/checkout/?active=1&active=1', '/checkout/?active=1&a=attempt', '/checkout/?active=1#cart', '/checkout/status/?active=1', '/checkout?active=1', 'https://other.test/checkout/?active=1']) {
      assert.equal(exactQaRedirectMatches(new URL(path, origin), origin, recovery), false, path);
    }
  });
}
