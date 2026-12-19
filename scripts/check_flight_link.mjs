import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datesStillValid, parseSearchToken } from '../src/components/flight/link.ts';
test('one-way, return and multi-city tokens parse', () => {
  const one = parseSearchToken('o~DEL-LHR-20270115~1.0.0.0~E');
  assert.deepEqual(one.legs, [{ from: 'DEL', to: 'LHR', date: '2027-01-15' }]);
  assert.equal(one.cabin, 'ECONOMY');
  const ret = parseSearchToken('r~DEL-LHR-20270115_LHR-DEL-20270122~2.1.1.0~B');
  assert.equal(ret.legs.length, 1);
  assert.equal(ret.returnDate, '2027-01-22');
  assert.equal(ret.children, 1);
  const multi = parseSearchToken('m~DEL-LHR-20270115_LHR-JFK-20270120_JFK-DEL-20270130~1.0.0.0~F');
  assert.equal(multi.legs.length, 3);
  const exact = parseSearchToken('o~lcy-DEL-20270115~1.0.0.0~E');
  assert.deepEqual(exact.legs[0], { from: 'LCY+', to: 'DEL', date: '2027-01-15' });
});
test('malformed tokens are ignored', () => {
  for (const bad of [null, undefined, '', ' ', 'x', 'o~DEL-LHR-20270115~1.0.0.0', 'z~DEL-LHR-20270115~1.0.0.0~E',
    'o~DEL-LHR-20270115~1.0.0.0~X', 'o~Del-LHR-20270115~1.0.0.0~E', 'o~DEL-DEL-20270115~1.0.0.0~E', 'o~lhr-LHR-20270115~1.0.0.0~E',
    'o~DEL-LHR-20270115~0.0.0.0~E', 'o~DEL-LHR-20270115~1.0.2.0~E', 'o~DEL-LHR-20270115~10.0.0.0~E',
    'o~DEL-LHR-20270115~1.0.0~E', 'o~DEL-LHR-20270115~a.0.0.0~E', 'r~DEL-LHR-20270115~1.0.0.0~E',
    'o~DEL-LHR-20270115_LHR-DEL-20270122~1.0.0.0~E', 'm~DEL-LHR-20270115~1.0.0.0~E', 'o' + '~'.repeat(300)]) {
    assert.equal(parseSearchToken(bad), null, String(bad));
  }
});
test('impossible calendar dates are ignored, real leap day is kept', () => {
  for (const d of ['20271301', '20270100', '20270132', '20270231', '20270229', '00000000']) {
    assert.equal(parseSearchToken(`o~DEL-LHR-${d}~1.0.0.0~E`), null, d);
  }
  assert.equal(parseSearchToken('o~DEL-LHR-20280229~1.0.0.0~E').legs[0].date, '2028-02-29');
});
test('past dates are detected, today is still valid', () => {
  const s = parseSearchToken('r~DEL-LHR-20270115_LHR-DEL-20270122~1.0.0.0~E');
  assert.equal(datesStillValid(s, '2027-01-15'), true);
  assert.equal(datesStillValid(s, '2027-01-16'), false);
  assert.equal(datesStillValid(s, '2027-01-23'), false);
  assert.equal(datesStillValid(s, '2026-12-19'), true);
});
test('return links reject inherited keys, reversed dates and mismatched airports', () => {
  const token = 'r~lcy-DEL-20280229_DEL-lcy-20280301~1.0.0.0~E';
  assert.equal(parseSearchToken(token).legs[0].from, 'LCY+');
  for (const [part, replacement] of [
    ['r~', 'constructor~'], ['~E', '~__proto__'], ['DEL', 'DE1'],
    ['20280301', '20280228'], ['_DEL', '_BOM'], ['-lcy-', '-LCY-'],
  ]) assert.equal(parseSearchToken(token.replace(part, replacement)), null, replacement);
});
