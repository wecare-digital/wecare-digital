import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/lib/greenLedger/decimal.ts';
import { sha256Hex, canonicalJson } from '../../src/lib/greenLedger/sha256.ts';
import { ROUNDING_POLICY } from '../../src/lib/greenLedger/rounding.ts';

const d = D.parseDecimal;

test('parse and canonical text round trip', () => {
  assert.equal(D.toString(d('12.50')), '12.5');
  assert.equal(D.toString(d('-0.0')), '0');
  assert.equal(D.toString(d('007')), '7');
  assert.equal(D.toString(d('-3.125')), '-3.125');
});

test('parse rejects exponent, plus sign, separators, empty, NaN and over-long text', () => {
  for (const bad of ['1e3', '+1', '1,000', '', ' 1', 'NaN', 'Infinity', '.5', '5.', '1'.repeat(41)]) {
    assert.throws(() => d(bad), RangeError, bad);
  }
});

test('0.1 + 0.2 is exactly 0.3 (no binary float)', () => {
  assert.equal(D.toString(D.add(d('0.1'), d('0.2'))), '0.3');
  assert.ok(D.equals(D.add(d('0.1'), d('0.2')), d('0.3')));
});

test('sub, mul, neg, abs', () => {
  assert.equal(D.toString(D.sub(d('1'), d('2.5'))), '-1.5');
  assert.equal(D.toString(D.mul(d('1.1'), d('1.1'))), '1.21');
  assert.equal(D.toString(D.neg(d('4'))), '-4');
  assert.equal(D.toString(D.abs(d('-4.2'))), '4.2');
});

test('pow is exact for integer exponents', () => {
  assert.equal(D.toString(D.pow(d('1.1'), 3)), '1.331');
  assert.equal(D.toString(D.pow(d('2'), 0)), '1');
  assert.throws(() => D.pow(d('2'), -1), RangeError);
  assert.throws(() => D.pow(d('2'), 1.5), RangeError);
});

test('div rounds half to even at the stated scale and rejects zero divisor', () => {
  assert.equal(D.toString(D.div(d('1'), d('3'), 4)), '0.3333');
  assert.equal(D.toString(D.div(d('2'), d('3'), 4)), '0.6667');
  assert.equal(D.toString(D.div(d('1'), d('8'), 2)), '0.12'); // 0.125 -> tie -> even 0.12
  assert.equal(D.toString(D.div(d('3'), d('8'), 2)), '0.38'); // 0.375 -> tie -> even 0.38
  assert.equal(D.toString(D.div(d('-1'), d('8'), 2)), '-0.12');
  assert.equal(D.toString(D.div(d('400000'), d('190000'), 6)), '2.105263');
  assert.throws(() => D.div(d('1'), d('0')), RangeError);
});

test('default division scale is 28 places', () => {
  assert.equal(D.DIVISION_SCALE, 28);
  assert.equal(D.div(d('1'), d('3')).scale, 28);
});

test('compare and predicates', () => {
  assert.equal(D.compare(d('1.10'), d('1.1')), 0);
  assert.equal(D.compare(d('-1'), d('0')), -1);
  assert.equal(D.compare(d('2'), d('1.999')), 1);
  assert.ok(D.isZero(d('0.000')));
  assert.ok(D.isNegative(d('-0.1')));
  assert.ok(D.isPositive(d('0.1')));
  assert.ok(D.isInteger(d('5.0')));
  assert.ok(!D.isInteger(d('5.1')));
});

test('formatFixed rounds half to even and groups thousands', () => {
  assert.equal(D.formatFixed(d('0.125'), 2), '0.12');
  assert.equal(D.formatFixed(d('0.135'), 2), '0.14');
  assert.equal(D.formatFixed(d('2.5'), 0), '2');
  assert.equal(D.formatFixed(d('3.5'), 0), '4');
  assert.equal(D.formatFixed(d('97370.398'), 2, true), '97,370.40');
  assert.equal(D.formatFixed(d('-1234567.891'), 2, true), '-1,234,567.89');
  assert.equal(D.formatFixed(d('5'), 3), '5.000');
  assert.equal(D.formatFixed(d('-0.001'), 2), '0.00'); // no negative zero
});

test('display rounding returns text, so it cannot feed a calculation', () => {
  assert.equal(typeof D.formatFixed(d('1.005'), 2), 'string');
});

test('rounding policy is stated and matches the code', () => {
  assert.equal(ROUNDING_POLICY.mode, 'half-even');
  assert.equal(ROUNDING_POLICY.internalDivisionScale, D.DIVISION_SCALE);
  assert.match(ROUNDING_POLICY.statement, /half to even/);
});

test('sha256 known vectors', () => {
  assert.equal(sha256Hex(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
  assert.equal(sha256Hex('a'.repeat(1000)), '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
});

test('canonical JSON sorts keys and drops undefined', () => {
  assert.equal(canonicalJson({ b: 1, a: [2, { d: null, c: undefined }] }), '{"a":[2,{"d":null}],"b":1}');
  assert.throws(() => canonicalJson({ x: Number.NaN }), RangeError);
});
