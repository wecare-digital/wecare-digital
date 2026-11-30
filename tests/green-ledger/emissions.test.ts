import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculate } from '../../src/lib/greenLedger/engine.ts';
import { BLANK_EMISSIONS_CONTEXT, NO_FACTOR_MESSAGE, calculateEmissions } from '../../src/lib/greenLedger/emissions.ts';
import { PRODUCTION_BUNDLE } from '../../src/lib/greenLedger/registry/productionBundle.ts';
import { caseInput, loadSynRegistry } from './helpers.ts';

const CTX = { geography: 'ZZ', method_id: 'SYN-METHOD', method_version: '1', gwp_basis: 'SYN-GWP' };
const EMISSION_UNIT_TEXT = /tCO2e|kgCO2e|kg CO2|CO2e|CO2|tonnes? of CO|carbon dioxide/i;

test('SYN-E12 production bundle: emissions are UNKNOWN with NO_AUTHORISED_FACTOR', () => {
  for (const id of ['SYN-E01', 'SYN-E02', 'SYN-E10', 'SYN-E09']) {
    const input = caseInput(id);
    const r = calculate(input);
    const e = calculateEmissions(input, r, PRODUCTION_BUNDLE, null);
    assert.equal(e.status, 'UNKNOWN', id);
    assert.ok(e.status === 'UNKNOWN' && e.code === 'NO_AUTHORISED_FACTOR');
    assert.equal(e.message, 'No registered, reviewed emission factor is available in this version');
    assert.equal(e.message, NO_FACTOR_MESSAGE);
    assert.ok(!EMISSION_UNIT_TEXT.test(JSON.stringify(e)), `${id}: emission unit text found`);
    assert.ok(!EMISSION_UNIT_TEXT.test(JSON.stringify(r, (_k, v) => (typeof v === 'bigint' ? v.toString() : v))), `${id}: engine output has emission unit text`);
  }
});

test('production bundle stays UNKNOWN even when a full context is supplied', () => {
  const input = caseInput('SYN-E01');
  const e = calculateEmissions(input, calculate(input), PRODUCTION_BUNDLE, CTX);
  assert.ok(e.status === 'UNKNOWN' && e.code === 'NO_AUTHORISED_FACTOR');
});

test('SYN registry compute path records factor id, version, method id and version', () => {
  const input = caseInput('SYN-E01');
  const r = calculate(input);
  const syn = loadSynRegistry();
  const e = calculateEmissions(input, r, syn, CTX, { allowSynthetic: true });
  assert.equal(e.status, 'KNOWN');
  assert.ok(e.status === 'KNOWN');
  // Annual saving 20,000 kWh x artificial factor 2 = 40,000 avoided. Change is -40,000.
  assert.equal(e.lines[0].annual_change, '-40000');
  assert.equal(e.lines[0].unit_out, 'SYN-unit');
  assert.deepEqual(
    { id: e.lines[0].factor.factor_id, v: e.lines[0].factor.factor_version, m: e.lines[0].factor.method_id, mv: e.lines[0].factor.method_version },
    { id: 'SYN-F-ACTIVE', v: '1', m: 'SYN-METHOD', mv: '1' },
  );
  assert.equal(e.lines[0].factor.bundle_hash, syn.bundleHash);
  assert.deepEqual(e.total_annual_change, { value: '-40000', unit_out: 'SYN-unit' });
});

test('SYN entry is refused without the test option, so the SYN path cannot run in production', () => {
  const input = caseInput('SYN-E01');
  const e = calculateEmissions(input, calculate(input), loadSynRegistry(), CTX);
  assert.ok(e.status === 'UNKNOWN' && e.code === 'SYNTHETIC_NOT_ALLOWED');
});

test('expired, unlicensed and wrong-unit factors make emissions UNKNOWN with the named code', () => {
  const input = caseInput('SYN-E01');
  const r = calculate(input);
  const cases: [Record<string, unknown>, string][] = [
    [{ valid_to: '2023-12-31' }, 'FACTOR_EXPIRED'],
    [{ commercial_use_allowed: 'unknown' }, 'FACTOR_LICENCE_UNKNOWN'],
    [{ commercial_use_allowed: 'no' }, 'FACTOR_LICENCE_RESTRICTED'],
    [{ unit_in: 'litre' }, 'UNIT_INCOMPATIBLE'],
    [{ status: 'UNVERIFIED' }, 'NOT_ACTIVE'],
  ];
  for (const [override, code] of cases) {
    const e = calculateEmissions(input, r, loadSynRegistry([override]), CTX, { allowSynthetic: true });
    assert.ok(e.status === 'UNKNOWN' && e.code === code, code);
  }
});

test('historical factor is accepted for its own activity period', () => {
  const input = caseInput('SYN-E01');
  input.project.activity_period = { start: '2021-01-01', end: '2021-12-31' };
  const e = calculateEmissions(input, calculate(input), loadSynRegistry([{ valid_from: '2020-01-01', valid_to: '2021-12-31' }]), CTX, { allowSynthetic: true });
  assert.equal(e.status, 'KNOWN');
});

test('missing activity period or context gives EMISSIONS_CONTEXT_MISSING when candidates exist', () => {
  const input = caseInput('SYN-E01');
  input.project.activity_period = null;
  const e = calculateEmissions(input, calculate(input), loadSynRegistry(), CTX, { allowSynthetic: true });
  assert.ok(e.status === 'UNKNOWN' && e.code === 'EMISSIONS_CONTEXT_MISSING' && e.missing.includes('project.activity_period'));
});

test('an UNKNOWN energy saving gives UNKNOWN emissions, never zero', () => {
  const input = caseInput('SYN-E06b');
  input.project.activity_period = { start: '2024-01-01', end: '2024-12-31' };
  const e = calculateEmissions(input, calculate(input), loadSynRegistry(), CTX, { allowSynthetic: true });
  assert.ok(e.status === 'UNKNOWN' && e.code === 'ENERGY_UNKNOWN');
});

test('lines with different output units are never summed', () => {
  const input = caseInput('SYN-E10');
  input.project.activity_period = { start: '2024-01-01', end: '2024-12-31' };
  const syn = loadSynRegistry();
  const diesel = { ...syn.entries[0], id: 'SYN-F-DIESEL', activity_type: 'diesel', unit_in: 'litre', unit_out: 'SYN-other-unit' };
  const bundle = { ...syn, entries: [syn.entries[0], diesel] };
  const e = calculateEmissions(input, calculate(input), bundle, CTX, { allowSynthetic: true });
  assert.ok(e.status === 'KNOWN');
  assert.equal(e.total_annual_change, null);
  assert.equal(e.lines.length, 2);
});

test('the page context (all blank) with a registered factor gives UNKNOWN that names what is missing', () => {
  const input = caseInput('SYN-E01');
  input.project.activity_period = { start: '2024-01-01', end: '2024-12-31' };
  const e = calculateEmissions(input, calculate(input), loadSynRegistry(), BLANK_EMISSIONS_CONTEXT, { allowSynthetic: true });
  assert.ok(e.status === 'UNKNOWN' && e.code === 'EMISSIONS_CONTEXT_MISSING');
  if (e.status === 'UNKNOWN') {
    for (const f of ['geography', 'method_id', 'method_version', 'gwp_basis']) {
      assert.ok(e.missing.includes(`emissions_context.${f}`), f);
      assert.ok(e.message.includes(`emissions_context.${f}`), f);
    }
  }
});

test('the page context with the production bundle still gives NO_AUTHORISED_FACTOR', () => {
  const input = caseInput('SYN-E01');
  input.project.activity_period = { start: '2024-01-01', end: '2024-12-31' };
  const e = calculateEmissions(input, calculate(input), PRODUCTION_BUNDLE, BLANK_EMISSIONS_CONTEXT);
  assert.ok(e.status === 'UNKNOWN' && e.code === 'NO_AUTHORISED_FACTOR');
});
