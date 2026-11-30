import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../../src/lib/greenLedger/decimal.ts';
import { calculate } from '../../src/lib/greenLedger/engine.ts';
import { sensitivityGrid } from '../../src/lib/greenLedger/sensitivity.ts';
import { caseInput, prng, show } from './helpers.ts';

test('centre cell (0 percent, 0 percent) equals the base result', () => {
  for (const id of ['SYN-E01', 'SYN-E02', 'SYN-E09', 'SYN-E10']) {
    const input = caseInput(id);
    if (id === 'SYN-E09') {
      input.project.capex_inr = '1000';
    }
    const base = calculate(input);
    const grid = sensitivityGrid(input, ['-20', '0', '20'], ['-10', '0', '10']);
    const centre = grid.cells.find((c) => c.tariff_pct === '0' && c.hours_pct === '0');
    assert.ok(centre, id);
    assert.deepEqual(centre.net_annual_saving_inr, base.net_annual_saving_inr, id);
    assert.deepEqual(centre.simple_payback_years, base.simple_payback_years, id);
    assert.deepEqual(centre.npv_inr, base.npv_inr, id);
  }
});

test('tariff steps change cost saving by the stated percent (SYN-E01)', () => {
  // Tariff 10 x 1.2 = 12 -> 20,000 kWh x 12 = 240,000. Tariff 10 x 0.8 = 8 -> 160,000.
  const grid = sensitivityGrid(caseInput('SYN-E01'), ['-20', '0', '20'], ['0']);
  const by = (t: string) => grid.cells.find((c) => c.tariff_pct === t);
  assert.equal(show(by('20')!.net_annual_saving_inr, 0), '240,000');
  assert.equal(show(by('-20')!.net_annual_saving_inr, 0), '160,000');
  assert.equal(grid.hours_axis_applies, false);
});

test('hours steps apply to mode B lines only (SYN-E09)', () => {
  // Saving 2,000 kWh at base hours; at +50 percent hours 3,000 kWh x 10 = 30,000 INR.
  const input = caseInput('SYN-E09');
  const g2 = sensitivityGrid(input, ['0'], ['0', '50']);
  assert.equal(g2.hours_axis_applies, true);
  assert.equal(show(g2.cells[0].net_annual_saving_inr, 0), '20,000');
  assert.equal(show(g2.cells[1].net_annual_saving_inr, 0), '30,000');
});

test('UNKNOWN propagates: a blank tariff stays blank in every cell', () => {
  const grid = sensitivityGrid(caseInput('SYN-E03'), ['-10', '0', '10'], ['0']);
  assert.equal(grid.cells.length, 3);
  for (const c of grid.cells) {
    assert.equal(c.net_annual_saving_inr.kind, 'UNKNOWN');
    assert.equal(c.npv_inr.kind, 'UNKNOWN');
    assert.notEqual(c.simple_payback_years.kind, 'KNOWN');
  }
});

test('invalid steps are reported and skipped', () => {
  const grid = sensitivityGrid(caseInput('SYN-E01'), ['abc', '-101', '10'], ['0']);
  assert.equal(grid.errors.length, 2);
  assert.ok(grid.errors.every((e) => e.code === 'SENSITIVITY_STEP_INVALID'));
  assert.deepEqual(grid.tariff_steps_pct, ['10']);
});

test('property: centre cell equals base for random inputs (seeded)', () => {
  const rand = prng(777);
  for (let i = 0; i < 100; i += 1) {
    const input = caseInput('SYN-E01');
    input.lines[0].baseline_qty = String(Math.floor(rand() * 100000));
    input.lines[0].post_qty = String(Math.floor(rand() * 100000));
    input.lines[0].tariff_inr_per_unit = (rand() * 20).toFixed(2);
    const base = calculate(input);
    const centre = sensitivityGrid(input, ['0'], ['0']).cells[0];
    assert.deepEqual(centre.net_annual_saving_inr, base.net_annual_saving_inr);
    assert.deepEqual(centre.npv_inr, base.npv_inr);
    assert.ok(D.isDecimalText(String(input.lines[0].tariff_inr_per_unit)));
  }
});
