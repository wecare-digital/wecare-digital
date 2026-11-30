// UNKNOWN is not zero. Blank inputs never produce a numeric 0 anywhere in the result.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../../src/lib/greenLedger/engine.ts';
import type { AssessmentInput } from '../../src/lib/greenLedger/engine.ts';
import { caseInput, show } from './helpers.ts';

const knownZeros = (value: unknown): boolean => {
  const v = value as { kind?: string; value?: { units: bigint } };
  return v.kind === 'KNOWN' && v.value !== undefined && v.value.units === 0n;
};

test('no result is a known zero when the input behind it is blank', () => {
  const blankings: [string, (i: AssessmentInput) => void][] = [
    ['tariff', (i) => { i.lines[0].tariff_inr_per_unit = ''; }],
    ['baseline', (i) => { i.lines[0].baseline_qty = null; }],
    ['post', (i) => { i.lines[0].post_qty = undefined; }],
    ['periods', (i) => { i.project.periods_per_year = '   '; }],
    ['capex', (i) => { i.project.capex_inr = ''; }],
  ];
  for (const [name, mutate] of blankings) {
    const input = caseInput('SYN-E01');
    mutate(input);
    const r = calculate(input);
    const l = r.lines[0];
    const money = [l.annual_cost_saving_inr, r.net_annual_saving_inr, r.npv_inr, r.simple_payback_years];
    for (const v of money) {
      assert.ok(!knownZeros(v), `${name}: zero where an input was blank`);
    }
    if (name !== 'capex') {
      assert.equal(r.net_annual_saving_inr.kind, 'UNKNOWN', name);
    }
  }
});

test('typed zero tariff is a stated zero, not UNKNOWN', () => {
  const input = caseInput('SYN-E01');
  input.lines[0].tariff_inr_per_unit = '0';
  const r = calculate(input);
  assert.equal(show(r.lines[0].annual_cost_saving_inr, 0), '0');
});

test('other cost change blank without the flag is UNKNOWN; with the flag it is a stated zero', () => {
  const input = caseInput('SYN-E01');
  input.project.other_annual_cost_change_inr = '';
  input.project.no_other_cost_change = false;
  let r = calculate(input);
  assert.equal(r.net_annual_saving_inr.kind, 'UNKNOWN');
  assert.ok(r.missing.some((m) => m.field === 'project.other_annual_cost_change_inr'));
  input.project.no_other_cost_change = true;
  r = calculate(input);
  assert.equal(show(r.net_annual_saving_inr, 0), '200,000');
  assert.equal(r.other_cost_change_flag_used, true);
});

test('NOT_ACHIEVED is distinct from UNKNOWN', () => {
  const r = calculate(caseInput('SYN-E07'));
  assert.equal(r.simple_payback_years.kind, 'NOT_ACHIEVED');
  const u = calculate(caseInput('SYN-E03'));
  assert.equal(u.simple_payback_years.kind, 'UNKNOWN');
});

test('NOT_ACHIEVED needs a known capex: blank capex with zero saving is UNKNOWN', () => {
  const input = caseInput('SYN-E06a');
  input.project.capex_inr = '';
  assert.equal(calculate(input).simple_payback_years.kind, 'UNKNOWN');
});

test('invalid text is an error and UNKNOWN, never 0', () => {
  for (const bad of ['abc', '1e3', '-5', '1,000']) {
    const input = caseInput('SYN-E01');
    input.lines[0].baseline_qty = bad;
    const r = calculate(input);
    assert.equal(r.lines[0].period_saving.kind, 'UNKNOWN', bad);
    assert.ok(r.errors.length > 0, bad);
  }
});

test('load fraction bounds: 0 and 1 are valid, 1.0000001 and -0.1 are not', () => {
  const base = caseInput('SYN-E09');
  for (const [v, ok] of [['0', true], ['1', true], ['0.5', true], ['1.0000001', false], ['-0.1', false]] as const) {
    base.lines[0].load_fraction = v;
    const r = calculate(base);
    assert.equal(r.lines[0].period_saving.kind === 'KNOWN', ok, v);
    assert.equal(r.errors.some((e) => e.code === 'LOAD_FRACTION_OUT_OF_RANGE'), !ok, v);
  }
});

test('structural validation codes are stable', () => {
  const input = caseInput('SYN-E01');
  input.project.periods_per_year = '0';
  input.project.horizon_years = '2.5';
  input.lines.push({ ...input.lines[0] });
  input.lines[0].mode = 'C' as 'A';
  const codes = calculate(input).errors.map((e) => e.code);
  assert.ok(codes.includes('NOT_POSITIVE'));
  assert.ok(codes.includes('HORIZON_INVALID'));
  assert.ok(codes.includes('DUPLICATE_LINE_ID'));
  assert.ok(codes.includes('INVALID_MODE'));
});

test('mode B is electricity only', () => {
  const input = caseInput('SYN-E09');
  input.lines[0].carrier = 'diesel';
  input.lines[0].unit = 'litre';
  const r = calculate(input);
  assert.ok(r.errors.some((e) => e.code === 'B_REQUIRES_ELECTRICITY'));
  assert.equal(r.lines[0].period_saving.kind, 'UNKNOWN');
});

test('horizon resource guard', () => {
  const input = caseInput('SYN-E01');
  input.project.horizon_years = '1001';
  const r = calculate(input);
  assert.ok(r.errors.some((e) => e.code === 'INPUT_TOO_LARGE'));
  assert.equal(r.npv_inr.kind, 'UNKNOWN');
});

test('an assessment with no lines has UNKNOWN totals', () => {
  const input = caseInput('SYN-E01');
  input.lines = [];
  const r = calculate(input);
  assert.equal(r.net_annual_saving_inr.kind, 'UNKNOWN');
});
