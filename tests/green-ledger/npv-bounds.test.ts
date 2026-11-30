// NPV freeze fix: running discount factor must match the exact formula and stay inside a time budget.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/lib/greenLedger/decimal.ts';
import { calculate, MAX_HORIZON_YEARS } from '../../src/lib/greenLedger/engine.ts';
import { sensitivityGrid } from '../../src/lib/greenLedger/sensitivity.ts';
import { exportJson, parseImport } from '../../src/lib/greenLedger/exports.ts';
import { buildReport } from '../../src/lib/greenLedger/report.ts';
import { caseInput } from './helpers.ts';

const AT = '2026-01-01T00:00:00.000Z';
const exported = (): any => {
  const input = caseInput('SYN-E01');
  return JSON.parse(exportJson(buildReport(input, { generatedAt: AT })));
};

// The previous formula: exact power per year, each term rounded once. Kept here as the oracle.
const oldNpv = (net: string, capex: string, ratePct: string, years: number): D.Decimal => {
  const onePlusR = D.add(D.ONE, D.div(D.parseDecimal(ratePct), D.fromInteger(100)));
  let annuity = D.ZERO;
  for (let t = 1; t <= years; t += 1) {
    annuity = D.add(annuity, D.div(D.ONE, D.pow(onePlusR, t)));
  }
  return D.sub(D.mul(annuity, D.parseDecimal(net)), D.parseDecimal(capex));
};

test('NPV matches the exact-power formula at several horizons', () => {
  for (const years of [1, 3, 10, 25, 100, 250]) {
    for (const rate of ['0', '10', '7.5', '12.345']) {
      const input = caseInput('SYN-E01');
      input.project.horizon_years = String(years);
      input.project.discount_rate_pct = rate;
      const r = calculate(input);
      assert.equal(r.npv_inr.kind, 'KNOWN');
      if (r.npv_inr.kind !== 'KNOWN' || r.net_annual_saving_inr.kind !== 'KNOWN') {
        return;
      }
      const expected = oldNpv(D.toString(r.net_annual_saving_inr.value), input.project.capex_inr as string, rate, years);
      const diff = D.abs(D.sub(r.npv_inr.value, expected));
      assert.ok(D.compare(diff, D.parseDecimal('0.000000001')) < 0, `${years}y ${rate}%: diff ${D.toString(diff)}`);
      assert.equal(D.formatFixed(r.npv_inr.value, 2, true), D.formatFixed(expected, 2, true));
    }
  }
});

test('horizon cap is unchanged and 1000 years finishes quickly', () => {
  assert.equal(MAX_HORIZON_YEARS, 1000);
  const input = caseInput('SYN-E01');
  input.project.horizon_years = '1000';
  input.project.discount_rate_pct = '0.000000000000000000000000000000000001';
  const start = performance.now();
  const r = calculate(input);
  assert.ok(performance.now() - start < 500);
  assert.equal(r.npv_inr.kind, 'KNOWN');
  input.project.horizon_years = '1001';
  assert.ok(calculate(input).errors.some((e) => e.field === 'project.horizon_years'));
});

test('worst-case 49-cell grid at 1000 years with long decimals is under 2 s', () => {
  const input = caseInput('SYN-E01');
  input.project.horizon_years = '1000';
  input.project.discount_rate_pct = '3.3333333333333333333333333333333333333';
  const steps = ['-30', '-20', '-10', '0', '10', '20', '30'];
  const start = performance.now();
  const grid = sensitivityGrid(input, steps, steps);
  const ms = performance.now() - start;
  assert.equal(grid.cells.length, 49);
  assert.ok(ms < 2000, `grid took ${ms} ms`);
});

test('crafted import with a huge horizon or rate is rejected or bounded, never slow', () => {
  const rec = exported();
  rec.inputs.project.horizon_years = '999999999999';
  rec.inputs.project.discount_rate_pct = '9'.repeat(39);
  const start = performance.now();
  const out = parseImport(JSON.stringify(rec));
  assert.equal(out.ok, false);
  assert.ok(performance.now() - start < 2000);
});

test('import rejects numbers with more than 15 whole digits and names the field', () => {
  const rec = exported();
  rec.inputs.lines[0].tariff_inr_per_unit = '9'.repeat(16);
  const out = parseImport(JSON.stringify(rec));
  assert.ok(!out.ok && out.code === 'IMPORT_INVALID_FIELD');
  if (!out.ok) {
    assert.match(out.message, /tariff_inr_per_unit/);
    assert.match(out.message, /more than 15 digits/);
  }
});

test('import accepts a value at the limit', () => {
  const rec = exported();
  rec.inputs.project.capex_inr = '9'.repeat(15);
  const out = parseImport(JSON.stringify(rec));
  assert.ok(!(!out.ok && out.code === 'IMPORT_INVALID_FIELD'));
});
