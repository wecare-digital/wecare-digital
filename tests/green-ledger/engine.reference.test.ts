// Reference cases SYN-E01 to SYN-E11 from docs/green-ledger/stage-a/20-first-feature-decision.md 5.8.
// All inputs are SYNTHETIC (tests/fixtures/green-ledger/synthetic/energy-cases.json).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, show } from './helpers.ts';

test('SYN-E01 reference, mode A', () => {
  // Period saving 25,000 - 20,000 = 5,000 kWh. Annual 5,000 x 4 = 20,000 kWh. Cost 20,000 x 10 = 200,000 INR.
  // Payback 400,000 / 200,000 = 2 years.
  // Annuity 1/1.1 + 1/1.21 + 1/1.331 = 2.4868519909842...; x 200,000 = 497,370.398...; - 400,000 = 97,370.398...
  const r = run('SYN-E01');
  const l = r.lines[0];
  assert.equal(show(l.period_saving, 3), '5,000.000');
  assert.equal(show(l.annual_saving, 3), '20,000.000');
  assert.equal(show(l.annual_cost_saving_inr, 2), '200,000.00');
  assert.equal(show(r.net_annual_saving_inr, 2), '200,000.00');
  assert.equal(show(r.simple_payback_years, 2), '2.00');
  assert.equal(show(r.npv_inr, 2), '97,370.40');
  assert.equal(r.status.state, 'COMPLETE');
  assert.equal(r.status.label, 'ESTIMATED');
  assert.equal(r.synthetic, true);
  assert.deepEqual(r.errors, []);
});

test('SYN-E02 other cost change 10,000', () => {
  // Net 200,000 - 10,000 = 190,000. Payback 400,000 / 190,000 = 2.105263...
  // NPV 2.4868519909842 x 190,000 - 400,000 = 72,501.878...
  const r = run('SYN-E02');
  assert.equal(show(r.net_annual_saving_inr, 2), '190,000.00');
  assert.equal(show(r.simple_payback_years, 6), '2.105263');
  assert.equal(show(r.npv_inr, 2), '72,501.88');
});

test('SYN-E03 missing tariff: energy shown, money UNKNOWN, tariff named', () => {
  const r = run('SYN-E03');
  assert.equal(show(r.lines[0].annual_saving, 0), '20,000');
  for (const v of [r.lines[0].annual_cost_saving_inr, r.net_annual_saving_inr, r.simple_payback_years, r.npv_inr]) {
    assert.equal(v.kind, 'UNKNOWN');
    assert.ok(v.kind === 'UNKNOWN' && v.missing.includes('L1.tariff_inr_per_unit'));
  }
  assert.ok(r.missing.some((m) => m.field === 'L1.tariff_inr_per_unit'));
  assert.equal(r.partial_cost_saving_inr, null);
  assert.equal(r.status.state, 'INCOMPLETE');
});

test('SYN-E04 missing periods_per_year', () => {
  const r = run('SYN-E04');
  assert.equal(show(r.lines[0].period_saving, 0), '5,000');
  for (const v of [r.lines[0].annual_saving, r.lines[0].annual_cost_saving_inr, r.simple_payback_years, r.npv_inr]) {
    assert.equal(v.kind, 'UNKNOWN');
  }
  assert.ok(r.missing.some((m) => m.field === 'project.periods_per_year'));
});

test('SYN-E05 missing discount rate: payback shown, NPV UNKNOWN', () => {
  const r = run('SYN-E05');
  assert.equal(show(r.simple_payback_years, 2), '2.00');
  assert.equal(r.npv_inr.kind, 'UNKNOWN');
  assert.ok(r.npv_inr.kind === 'UNKNOWN' && r.npv_inr.missing.includes('project.discount_rate_pct'));
});

test('SYN-E06 stated zero is not UNKNOWN; blank post is UNKNOWN not 0', () => {
  const zero = run('SYN-E06a');
  assert.equal(show(zero.lines[0].period_saving, 0), '0');
  assert.equal(show(zero.lines[0].annual_cost_saving_inr, 0), '0');
  assert.equal(zero.simple_payback_years.kind, 'NOT_ACHIEVED');
  const blank = run('SYN-E06b');
  assert.equal(blank.lines[0].period_saving.kind, 'UNKNOWN');
  assert.equal(blank.lines[0].annual_saving.kind, 'UNKNOWN');
  assert.equal(blank.simple_payback_years.kind, 'UNKNOWN');
});

test('SYN-E07 measure increases use: negative kept, warning, NOT_ACHIEVED', () => {
  // -5,000 per period, x 4 = -20,000 kWh, x 10 = -200,000 INR.
  const r = run('SYN-E07');
  assert.equal(show(r.lines[0].period_saving, 0), '-5,000');
  assert.equal(show(r.lines[0].annual_saving, 0), '-20,000');
  assert.equal(show(r.lines[0].annual_cost_saving_inr, 0), '-200,000');
  assert.equal(show(r.net_annual_saving_inr, 0), '-200,000');
  assert.equal(r.simple_payback_years.kind, 'NOT_ACHIEVED');
  assert.ok(r.lines[0].warnings.some((w) => w.startsWith('INCREASE_IN_USE')));
});

test('SYN-E08a MWh and kWh in one line', () => {
  // Post 90,000 kWh = 90 MWh. Saving 100 - 90 = 10 MWh.
  const r = run('SYN-E08a');
  assert.equal(r.lines[0].unit, 'MWh');
  assert.equal(show(r.lines[0].energy_after, 0), '90');
  assert.equal(show(r.lines[0].period_saving, 0), '10');
});

test('SYN-E08b litre with kWh gives UNSUPPORTED_UNIT, other line still computed', () => {
  const r = run('SYN-E08b');
  // L1 diesel litre: 1,000 - 500 = 500 litre, x 100 = 50,000 INR.
  const l1 = r.lines.find((l) => l.id === 'L1');
  const l2 = r.lines.find((l) => l.id === 'L2');
  assert.ok(l1 && l2);
  assert.equal(show(l1.annual_cost_saving_inr, 0), '50,000');
  assert.equal(l2.period_saving.kind, 'UNKNOWN');
  assert.ok(l2.period_saving.kind === 'UNKNOWN' && l2.period_saving.missing.includes('L2.baseline_qty'));
  assert.ok(r.errors.some((e) => e.code === 'UNSUPPORTED_UNIT' && e.field === 'L2.baseline_qty'));
  assert.equal(r.net_annual_saving_inr.kind, 'UNKNOWN');
  assert.ok(r.partial_cost_saving_inr !== null);
});

test('SYN-E09 mode B equipment estimate', () => {
  // Before 10 x 2,000 x 0.5 = 10,000 kWh. After 8 x 2,000 x 0.5 = 8,000 kWh. Saving 2,000 kWh, x 10 = 20,000 INR.
  const r = run('SYN-E09');
  assert.equal(show(r.lines[0].energy_before, 0), '10,000');
  assert.equal(show(r.lines[0].energy_after, 0), '8,000');
  assert.equal(show(r.lines[0].annual_saving, 0), '2,000');
  assert.equal(show(r.lines[0].annual_cost_saving_inr, 0), '20,000');
  assert.equal(r.lines[0].estimated, true);
});

test('SYN-E09b load fraction 1.5 is a validation error and gives UNKNOWN', () => {
  const r = run('SYN-E09b');
  assert.ok(r.errors.some((e) => e.code === 'LOAD_FRACTION_OUT_OF_RANGE' && e.field === 'L1.load_fraction'));
  assert.equal(r.lines[0].period_saving.kind, 'UNKNOWN');
});

test('SYN-E09c blank load fraction is UNKNOWN, never a default', () => {
  const r = run('SYN-E09c');
  assert.equal(r.lines[0].period_saving.kind, 'UNKNOWN');
  assert.ok(r.missing.some((m) => m.field === 'L1.load_fraction'));
});

test('SYN-E10 two carriers, no cross-unit sum', () => {
  // L1 500 litre, 50,000 INR. L2 0 - 1,000 = -1,000 kWh, x 8 = -8,000 INR. Net 42,000 INR.
  const r = run('SYN-E10');
  assert.equal(show(r.lines[0].annual_saving, 0), '500');
  assert.equal(r.lines[0].unit, 'litre');
  assert.equal(show(r.lines[1].annual_saving, 0), '-1,000');
  assert.equal(show(r.lines[1].annual_cost_saving_inr, 0), '-8,000');
  assert.equal(show(r.net_annual_saving_inr, 0), '42,000');
  assert.equal(show(r.simple_payback_years, 2), '2.00');
  assert.ok(!('energy_total' in r));
});

test('SYN-E11 partial sum is labelled and never the total', () => {
  const r = run('SYN-E11');
  assert.equal(r.net_annual_saving_inr.kind, 'UNKNOWN');
  assert.equal(r.total_line_cost_saving_inr.kind, 'UNKNOWN');
  assert.equal(r.simple_payback_years.kind, 'UNKNOWN');
  assert.ok(r.partial_cost_saving_inr);
  assert.equal(r.partial_cost_saving_inr.label, 'known lines only, incomplete');
  assert.equal(r.partial_cost_saving_inr.value.units, 50000n);
  assert.deepEqual(r.partial_cost_saving_inr.included_line_ids, ['L1']);
  assert.deepEqual(r.partial_cost_saving_inr.excluded_line_ids, ['L2']);
});
