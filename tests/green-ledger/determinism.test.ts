// SYN-E13 determinism and hash, plus seeded property tests (seed fixed, so runs are reproducible).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/lib/greenLedger/decimal.ts';
import { ENGINE_VERSION, calculate, inputsHash } from '../../src/lib/greenLedger/engine.ts';
import type { AssessmentInput } from '../../src/lib/greenLedger/engine.ts';
import { convert } from '../../src/lib/greenLedger/units.ts';
import { caseInput, loadCases, prng } from './helpers.ts';

const SEED = 20261130;
const RUNS = 300;

const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? `${x.toString()}n` : x));

test('SYN-E13 same input gives the same hash and byte-identical results', () => {
  for (const id of loadCases().keys()) {
    const a = calculate(caseInput(id));
    const b = calculate(caseInput(id));
    assert.equal(a.inputs_hash, b.inputs_hash, id);
    assert.equal(stable(a), stable(b), id);
    assert.match(a.inputs_hash, /^[0-9a-f]{64}$/);
    assert.equal(a.engine_version, ENGINE_VERSION);
  }
});

test('SYN-E13 JSON round trip of the input gives the same hash and results', () => {
  const input = caseInput('SYN-E02');
  const again = JSON.parse(JSON.stringify(input)) as AssessmentInput;
  assert.equal(inputsHash(input), inputsHash(again));
  assert.equal(stable(calculate(input)), stable(calculate(again)));
});

test('hash ignores key order and blank spelling but changes with any value', () => {
  const input = caseInput('SYN-E01');
  const reordered: AssessmentInput = { lines: input.lines, project: input.project };
  assert.equal(inputsHash(input), inputsHash(reordered));
  const blankA = caseInput('SYN-E03');
  const blankB = caseInput('SYN-E03');
  blankB.lines[0].tariff_inr_per_unit = null;
  assert.equal(inputsHash(blankA), inputsHash(blankB));
  const changed = caseInput('SYN-E01');
  changed.lines[0].post_qty = '20001';
  assert.notEqual(inputsHash(input), inputsHash(changed));
  const flagged = caseInput('SYN-E01');
  flagged.project.synthetic = false;
  assert.notEqual(inputsHash(input), inputsHash(flagged));
});

const randomInt = (rand: () => number, max: number): number => Math.floor(rand() * (max + 1));
const randomDecimalText = (rand: () => number): string => {
  const whole = randomInt(rand, 1_000_000);
  const places = randomInt(rand, 6);
  return places === 0 ? String(whole) : `${whole}.${String(randomInt(rand, 10 ** places - 1)).padStart(places, '0')}`;
};

test('property: kWh to MWh to kWh round trip is exact', () => {
  const rand = prng(SEED);
  for (let i = 0; i < RUNS; i += 1) {
    const x = D.parseDecimal(randomDecimalText(rand));
    const mwh = convert(x, 'kWh', 'MWh');
    assert.ok(mwh.ok);
    const back = convert(mwh.value, 'MWh', 'kWh');
    assert.ok(back.ok && D.equals(back.value, x), D.toString(x));
  }
});

test('property: toString and parseDecimal round trip', () => {
  const rand = prng(SEED + 1);
  for (let i = 0; i < RUNS; i += 1) {
    const text = (rand() < 0.3 ? '-' : '') + randomDecimalText(rand);
    const d = D.parseDecimal(text);
    assert.ok(D.equals(D.parseDecimal(D.toString(d)), d), text);
  }
});

test('property: blank never becomes 0, whichever single required field is blank', () => {
  const rand = prng(SEED + 2);
  const fields = ['baseline_qty', 'post_qty', 'tariff_inr_per_unit'] as const;
  for (let i = 0; i < RUNS; i += 1) {
    const input = caseInput('SYN-E01');
    input.lines[0].baseline_qty = randomDecimalText(rand);
    input.lines[0].post_qty = randomDecimalText(rand);
    input.lines[0].tariff_inr_per_unit = randomDecimalText(rand);
    const blank = fields[randomInt(rand, fields.length - 1)];
    input.lines[0][blank] = rand() < 0.5 ? '' : null;
    const r = calculate(input);
    assert.equal(r.lines[0].annual_cost_saving_inr.kind, 'UNKNOWN', blank);
    assert.equal(r.net_annual_saving_inr.kind, 'UNKNOWN', blank);
    assert.equal(r.npv_inr.kind, 'UNKNOWN', blank);
    assert.notEqual(r.simple_payback_years.kind, 'KNOWN', blank);
    if (blank === 'tariff_inr_per_unit') {
      assert.equal(r.lines[0].annual_saving.kind, 'KNOWN');
    } else {
      assert.equal(r.lines[0].period_saving.kind, 'UNKNOWN');
    }
  }
});

test('property: identical baseline and post give saving 0 only when both are present', () => {
  const rand = prng(SEED + 3);
  for (let i = 0; i < RUNS; i += 1) {
    const q = randomDecimalText(rand);
    const both = caseInput('SYN-E01');
    both.lines[0].baseline_qty = q;
    both.lines[0].post_qty = q;
    const r = calculate(both);
    assert.ok(r.lines[0].period_saving.kind === 'KNOWN' && D.isZero(r.lines[0].period_saving.value), q);
    const one = caseInput('SYN-E01');
    one.lines[0].baseline_qty = q;
    one.lines[0].post_qty = rand() < 0.5 ? '' : null;
    assert.equal(calculate(one).lines[0].period_saving.kind, 'UNKNOWN');
  }
});

test('property: re-running the same random input gives the same hash and results', () => {
  const rand = prng(SEED + 4);
  for (let i = 0; i < RUNS; i += 1) {
    const input = caseInput('SYN-E01');
    input.lines[0].baseline_qty = randomDecimalText(rand);
    input.lines[0].post_qty = randomDecimalText(rand);
    input.lines[0].tariff_inr_per_unit = randomDecimalText(rand);
    input.project.capex_inr = randomDecimalText(rand);
    const a = calculate(input);
    const b = calculate(structuredClone(input));
    assert.equal(a.inputs_hash, b.inputs_hash);
    assert.equal(stable(a), stable(b));
  }
});

test('property: saving is baseline minus post, so swapping them negates it', () => {
  const rand = prng(SEED + 5);
  for (let i = 0; i < RUNS; i += 1) {
    const x = randomDecimalText(rand);
    const y = randomDecimalText(rand);
    const a = caseInput('SYN-E01');
    a.lines[0].baseline_qty = x;
    a.lines[0].post_qty = y;
    const b = caseInput('SYN-E01');
    b.lines[0].baseline_qty = y;
    b.lines[0].post_qty = x;
    const sa = calculate(a).lines[0].period_saving;
    const sb = calculate(b).lines[0].period_saving;
    assert.ok(sa.kind === 'KNOWN' && sb.kind === 'KNOWN' && D.equals(sa.value, D.neg(sb.value)));
  }
});
