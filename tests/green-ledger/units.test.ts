import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/lib/greenLedger/decimal.ts';
import { UNIT_IDS, canConvert, convert, isRegisteredUnit } from '../../src/lib/greenLedger/units.ts';

const d = D.parseDecimal;

test('unit registry holds exactly the seven v1 units', () => {
  assert.deepEqual([...UNIT_IDS], ['kWh', 'MWh', 'GJ', 'litre', 'kg', 'tonne', 'cubic metre']);
  assert.ok(!isRegisteredUnit('BTU'));
});

test('1 MWh = 1000 kWh (SI prefix relation)', () => {
  const r = convert(d('1'), 'MWh', 'kWh');
  assert.ok(r.ok && D.toString(r.value) === '1000');
  const back = convert(d('90000'), 'kWh', 'MWh');
  assert.ok(back.ok && D.toString(back.value) === '90');
  const frac = convert(d('1'), 'kWh', 'MWh');
  assert.ok(frac.ok && D.toString(frac.value) === '0.001');
});

test('same unit is identity for every registered unit', () => {
  for (const u of UNIT_IDS) {
    const r = convert(d('12.5'), u, u);
    assert.ok(r.ok && D.toString(r.value) === '12.5', u);
  }
});

test('no cross-carrier or physical-to-energy conversion', () => {
  const pairs: [string, string][] = [['litre', 'kWh'], ['kg', 'GJ'], ['GJ', 'kWh'], ['kWh', 'GJ'], ['kg', 'tonne'], ['cubic metre', 'litre']];
  for (const [from, to] of pairs) {
    const r = convert(d('1'), from, to);
    assert.ok(!r.ok && r.code === 'UNSUPPORTED_UNIT', `${from} -> ${to}`);
    assert.ok(!canConvert(from, to));
  }
});

test('unregistered unit gives UNSUPPORTED_UNIT', () => {
  const r = convert(d('1'), 'BTU', 'kWh');
  assert.ok(!r.ok && r.code === 'UNSUPPORTED_UNIT');
});
