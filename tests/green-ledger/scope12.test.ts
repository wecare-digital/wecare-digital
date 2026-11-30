// Scope 1 and 2 inventory: arithmetic and rejection paths use SYNTHETIC registry entries only (SYN- ids, synthetic flag).
// The production bundle has zero factors, so every emission line there must be UNKNOWN with a reason.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  activityKey,
  buildScope12Inventory,
  emptyActivity,
  emptyScope12Form,
  exportScope12Csv,
  exportScope12Json,
  findScope12BannedWords,
  normaliseScope12Form,
  parseScope12Import,
  SCOPE12_LIMITS_TEXT,
  SCOPE12_SCHEMA_VERSION,
} from '../../src/lib/greenLedger/scope12.ts';
import type { ActivityRow, Scope12Form } from '../../src/lib/greenLedger/scope12.ts';
import { PRODUCTION_BUNDLE } from '../../src/lib/greenLedger/registry/productionBundle.ts';
import { loadSynRegistry } from './helpers.ts';

const AT = '2026-03-01T00:00:00.000Z';
const SYN = { allowSynthetic: true };

const form = (lines: Partial<ActivityRow>[], context: Partial<Scope12Form['context']> = {}): Scope12Form => ({
  context: { organisation: 'SYN Org', period_start: '2025-04-01', period_end: '2025-06-30', geography: 'ZZ', method_id: 'SYN-METHOD', method_version: '1', gwp_basis: 'SYN-GWP', ...context },
  lines: lines.map((l, i) => ({ ...emptyActivity(`L${i + 1}`), ...l })),
});

const elec = (extra: Partial<ActivityRow> = {}): Partial<ActivityRow> => ({
  facility: 'Plant A', category: 'purchased_electricity', energy_type: 'grid electricity', period_start: '2025-04-01', period_end: '2025-06-30', quantity: '1000', unit: 'kWh', data_source: 'SYN bill', evidence_status: 'held', ...extra,
});
const fuel = (extra: Partial<ActivityRow> = {}): Partial<ActivityRow> => ({
  facility: 'Plant A', category: 'stationary_combustion', energy_type: 'Diesel', period_start: '2025-04-01', period_end: '2025-06-30', quantity: '10', unit: 'tonne', data_source: 'SYN register', evidence_status: 'held', ...extra,
});
const instrument: Partial<ActivityRow> = {
  instrument_type: 'rec', instrument_id: 'SYN-REC-1', instrument_volume: '1000', instrument_vintage: '2025', instrument_period_start: '2025-04-01', instrument_period_end: '2025-06-30', instrument_ownership: 'SYN note: held by us, retired',
};

const entry = (over: Record<string, unknown>): Record<string, unknown> => ({
  id: 'SYN-F', unit_in: 'kWh', unit_out: 'SYN-unit', factor_value: '2', geography: 'ZZ', scope: '2', ...over,
});
const LOC = entry({ id: 'SYN-LOC', activity_type: 'scope2_location/purchased_electricity', factor_value: '2' });
const MKT = entry({ id: 'SYN-MKT', activity_type: 'scope2_market/purchased_electricity', factor_value: '0.5' });
const FUEL = entry({ id: 'SYN-FUEL', activity_type: 'scope1/stationary_combustion/diesel', scope: '1', unit_in: 'tonne', factor_value: '3' });
const registry = (...entries: Record<string, unknown>[]) => loadSynRegistry(entries);

test('activity key is explicit and lower-cases the fuel name', () => {
  assert.equal(activityKey('scope1', { category: 'stationary_combustion', energy_type: ' Diesel ' }), 'scope1/stationary_combustion/diesel');
  assert.equal(activityKey('scope2_location', { category: 'purchased_electricity', energy_type: 'x' }), 'scope2_location/purchased_electricity');
  assert.equal(activityKey('scope2_market', { category: 'purchased_steam', energy_type: 'x' }), 'scope2_market/purchased_steam');
});

test('production bundle: every emission line and every total is UNKNOWN with a reason, never 0', () => {
  assert.equal(PRODUCTION_BUNDLE.entries.length, 0);
  const inv = buildScope12Inventory(form([elec({ instrument_type: 'rec', ...instrument }), fuel()]), AT);
  assert.equal(inv.errors.length, 0);
  assert.equal(inv.lines.length, 2);
  for (const l of inv.lines) {
    for (const r of l.results) {
      assert.equal(r.status, 'UNKNOWN');
      assert.equal(r.value, null);
      assert.ok(r.reason.length > 0 && r.code.length > 0);
    }
  }
  const codes = inv.lines.flatMap((l) => l.results.map((r) => `${r.basis}:${r.code}`)).sort();
  assert.deepEqual(codes, ['scope1:NO_AUTHORISED_FACTOR', 'scope2_location:NO_AUTHORISED_FACTOR', 'scope2_market:NO_AUTHORISED_FACTOR']);
  assert.equal(inv.totals.length, 3);
  for (const t of inv.totals) {
    assert.equal(t.status, 'UNKNOWN');
    assert.equal(t.value, null);
  }
  assert.ok(/UNKNOWN/.test(inv.statusText));
});

test('production bundle: empty inventory has UNKNOWN totals with NO_LINES, not zero', () => {
  const inv = buildScope12Inventory(emptyScope12Form(), AT);
  assert.deepEqual(inv.totals.map((t) => t.code), ['NO_LINES', 'NO_LINES', 'NO_LINES']);
  assert.ok(inv.totals.every((t) => t.value === null));
});

test('SYN registry: location-based and Scope 1 arithmetic, separate totals, no combined figure', () => {
  const reg = registry(LOC, FUEL);
  const inv = buildScope12Inventory(form([elec(), fuel()]), AT, reg, SYN);
  const byBasis = Object.fromEntries(inv.lines.flatMap((l) => l.results).map((r) => [r.basis, r]));
  assert.equal(byBasis.scope2_location.value, '2000');
  assert.equal(byBasis.scope1.value, '30');
  assert.equal(byBasis.scope2_location.factor?.factor_id, 'SYN-LOC');
  assert.equal(byBasis.scope2_location.factor?.bundle_hash, reg.bundleHash);
  assert.equal(byBasis.scope2_market.status, 'UNKNOWN');
  assert.equal(byBasis.scope2_market.code, 'MARKET_BASED_NO_INSTRUMENT');
  const totals = Object.fromEntries(inv.totals.map((t) => [t.basis, t]));
  assert.equal(totals.scope1.value, '30');
  assert.equal(totals.scope2_location.value, '2000');
  assert.equal(totals.scope2_market.status, 'UNKNOWN');
  assert.equal(inv.totals.length, 3, 'no combined total');
});

test('unit conversion: MWh quantity converts to the kWh factor input', () => {
  const inv = buildScope12Inventory(form([elec({ quantity: '2', unit: 'MWh' })]), AT, registry(LOC), SYN);
  assert.equal(inv.lines[0].results[0].value, '4000');
});

test('incompatible unit gives UNKNOWN UNIT_INCOMPATIBLE and no number', () => {
  const inv = buildScope12Inventory(form([elec({ quantity: '5', unit: 'litre' })]), AT, registry(LOC), SYN);
  const r = inv.lines[0].results[0];
  assert.equal(r.status, 'UNKNOWN');
  assert.equal(r.code, 'UNIT_INCOMPATIBLE');
});

test('blank quantity is UNKNOWN naming the field, never zero, and the total is UNKNOWN', () => {
  const inv = buildScope12Inventory(form([elec({ quantity: '' }), elec({ quantity: '1000' })]), AT, registry(LOC), SYN);
  const r = inv.lines[0].results[0];
  assert.equal(r.status, 'UNKNOWN');
  assert.equal(r.code, 'EMISSIONS_CONTEXT_MISSING');
  assert.ok(r.missing.includes('L1.quantity'));
  const loc = inv.totals.find((t) => t.basis === 'scope2_location');
  assert.equal(loc?.status, 'UNKNOWN');
  assert.equal(loc?.code, 'DEPENDS_ON_UNKNOWN');
  assert.equal(loc?.value, null);
  // A typed 0 is a stated zero and multiplies to 0.
  const zero = buildScope12Inventory(form([elec({ quantity: '0' })]), AT, registry(LOC), SYN);
  assert.equal(zero.lines[0].results[0].value, '0');
});

test('period mismatch: activity outside the factor validity window gives FACTOR_EXPIRED', () => {
  const reg = registry(entry({ ...LOC, valid_to: '2024-12-31' }));
  const r = buildScope12Inventory(form([elec()]), AT, reg, SYN).lines[0].results[0];
  assert.equal(r.status, 'UNKNOWN');
  assert.equal(r.code, 'FACTOR_EXPIRED');
});

test('GWP mismatch and blank GWP basis (UNSPECIFIED) never produce a number', () => {
  const reg = registry(LOC);
  const mismatch = buildScope12Inventory(form([elec()], { gwp_basis: 'OTHER-GWP' }), AT, reg, SYN).lines[0].results[0];
  assert.equal(mismatch.code, 'GWP_MISMATCH');
  const blank = buildScope12Inventory(form([elec()], { gwp_basis: '' }), AT, reg, SYN).lines[0].results[0];
  assert.equal(blank.code, 'EMISSIONS_CONTEXT_MISSING');
  assert.ok(blank.missing.includes('context.gwp_basis'));
  assert.equal(blank.value, null);
});

test('geography and method mismatches are refused with the registry code', () => {
  const reg = registry(LOC);
  assert.equal(buildScope12Inventory(form([elec()], { geography: 'QQ' }), AT, reg, SYN).lines[0].results[0].code, 'GEOGRAPHY_MISMATCH');
  assert.equal(buildScope12Inventory(form([elec()], { method_version: '9' }), AT, reg, SYN).lines[0].results[0].code, 'METHOD_MISMATCH');
});

test('synthetic entries are refused without the test option', () => {
  const r = buildScope12Inventory(form([elec()]), AT, registry(LOC)).lines[0].results[0];
  assert.equal(r.code, 'SYNTHETIC_NOT_ALLOWED');
});

test('location vs market stay separate: market uses only the market entry and needs the instrument', () => {
  const reg = registry(LOC, MKT);
  const inv = buildScope12Inventory(form([elec(instrument)]), AT, reg, SYN);
  const [loc, mkt] = inv.lines[0].results;
  assert.equal(loc.basis, 'scope2_location');
  assert.equal(loc.value, '2000');
  assert.equal(mkt.basis, 'scope2_market');
  assert.equal(mkt.value, '500');
  assert.equal(mkt.factor?.factor_id, 'SYN-MKT');
  const totals = Object.fromEntries(inv.totals.map((t) => [t.basis, t.value]));
  assert.equal(totals.scope2_location, '2000');
  assert.equal(totals.scope2_market, '500');
});

test('market-based without instrument evidence is UNKNOWN MARKET_BASED_NO_INSTRUMENT even with a market factor registered', () => {
  const reg = registry(LOC, MKT);
  const mkt = buildScope12Inventory(form([elec()]), AT, reg, SYN).lines[0].results[1];
  assert.equal(mkt.code, 'MARKET_BASED_NO_INSTRUMENT');
  assert.equal(mkt.value, null);
  assert.equal(mkt.missing.length, 7);
  // One missing detail is enough to refuse.
  const partial = buildScope12Inventory(form([elec({ ...instrument, instrument_ownership: '' })]), AT, reg, SYN).lines[0].results[1];
  assert.equal(partial.code, 'MARKET_BASED_NO_INSTRUMENT');
  assert.deepEqual(partial.missing, ['L1.instrument_ownership']);
});

test('instrument period must cover the activity period and volume must cover the quantity', () => {
  const reg = registry(LOC, MKT);
  const shortPeriod = buildScope12Inventory(form([elec({ ...instrument, instrument_period_end: '2025-05-31' })]), AT, reg, SYN).lines[0].results[1];
  assert.equal(shortPeriod.code, 'INSTRUMENT_PERIOD_MISMATCH');
  const shortVolume = buildScope12Inventory(form([elec({ ...instrument, instrument_volume: '999' })]), AT, reg, SYN).lines[0].results[1];
  assert.equal(shortVolume.code, 'INSTRUMENT_VOLUME_SHORT');
  assert.equal(shortVolume.value, null);
});

test('margin factors are never selectable for Scope 2, location or market, and are never netted', () => {
  const cases: Record<string, unknown>[] = [
    { name: 'SYN operating margin figure' },
    { id: 'SYN-OM' },
    { calculation_method: 'SYN METHOD BM' },
    { boundary: 'combined margin CM' },
  ];
  for (const over of cases) {
    const reg = registry(entry({ ...LOC, id: 'SYN-LOC-M', ...over }));
    const ctx = typeof over.calculation_method === 'string' ? { method_id: over.calculation_method } : {};
    const r = buildScope12Inventory(form([elec()], ctx), AT, reg, SYN).lines[0].results[0];
    assert.equal(r.status, 'UNKNOWN', JSON.stringify(over));
    assert.equal(r.code, 'MARGIN_FACTOR_NOT_ALLOWED', JSON.stringify(over));
  }
  // A margin entry is skipped even when a grid-average entry sits beside it, so it is never selected or netted.
  const both = registry(LOC, entry({ id: 'SYN-LOC-OM', name: 'SYN operating margin', activity_type: 'scope2_location/purchased_electricity', factor_value: '9' }));
  const r = buildScope12Inventory(form([elec()]), AT, both, SYN).lines[0].results[0];
  assert.equal(r.value, '2000');
  assert.equal(r.factor?.factor_id, 'SYN-LOC');
  const mkt = registry(entry({ id: 'SYN-MKT-BM', name: 'SYN build margin', activity_type: 'scope2_market/purchased_electricity' }));
  assert.equal(buildScope12Inventory(form([elec(instrument)]), AT, mkt, SYN).lines[0].results[1].code, 'MARGIN_FACTOR_NOT_ALLOWED');
});

test('a Scope 1 entry cannot be used for Scope 2 (scope mismatch)', () => {
  const reg = registry(entry({ ...LOC, scope: '1' }));
  assert.equal(buildScope12Inventory(form([elec()]), AT, reg, SYN).lines[0].results[0].code, 'SCOPE_MISMATCH');
});

test('missing category is UNKNOWN CATEGORY_MISSING', () => {
  const inv = buildScope12Inventory(form([{ quantity: '5', unit: 'kWh' }]), AT, registry(LOC), SYN);
  assert.equal(inv.lines[0].results[0].code, 'CATEGORY_MISSING');
});

test('completeness lists what is missing per line', () => {
  const inv = buildScope12Inventory(form([elec(), { category: 'stationary_combustion', quantity: '3' }, elec({ evidence_status: 'missing' })]), AT);
  assert.equal(inv.completeness.lines, 3);
  assert.equal(inv.completeness.scope1_lines, 1);
  assert.equal(inv.completeness.scope2_lines, 2);
  assert.equal(inv.completeness.complete_lines, 1);
  const l2 = inv.completeness.missing.find((m) => m.line_id === 'L2');
  assert.ok(l2 && ['facility', 'fuel, gas or energy type', 'activity period', 'unit', 'data source', 'supporting record state'].every((i) => l2.items.includes(i)));
  assert.deepEqual(inv.completeness.missing.find((m) => m.line_id === 'L3')?.items, ['supporting record (marked missing)']);
});

test('period coverage: gaps per facility and category, overlaps and outside-period lines noted', () => {
  const inv = buildScope12Inventory(
    form([
      elec({ period_start: '2025-04-01', period_end: '2025-04-30' }),
      elec({ period_start: '2025-05-11', period_end: '2025-05-31' }),
      elec({ facility: 'Plant B', period_start: '2025-04-01', period_end: '2025-06-30' }),
      fuel({ period_start: '2025-03-15', period_end: '2025-04-30' }),
      fuel({ period_start: '2025-04-20', period_end: '2025-05-31' }),
    ]),
    AT,
  );
  const gaps = inv.completeness.gaps.map((g) => `${g.facility}|${g.category}|${g.from}|${g.to}|${g.days}`);
  assert.deepEqual(gaps, [
    'Plant A|purchased_electricity|2025-05-01|2025-05-10|10',
    'Plant A|purchased_electricity|2025-06-01|2025-06-30|30',
    'Plant A|stationary_combustion|2025-06-01|2025-06-30|30',
  ]);
  assert.ok(inv.completeness.notes.some((n) => n.line_ids.join() === 'L4,L5'), 'overlap note');
  assert.ok(inv.completeness.notes.some((n) => n.line_ids.join() === 'L4' && /outside/.test(n.note)));
  // Without a reporting period there are no gap claims.
  const none = buildScope12Inventory(form([elec()], { period_start: '', period_end: '' }), AT);
  assert.equal(none.completeness.gaps.length, 0);
  assert.equal(none.completeness.reporting_period_known, false);
});

test('validation: bad dates, negative quantity, bad unit, bad vintage, duplicate id', () => {
  const bad = form([elec({ period_start: '2025-02-30', quantity: '-1', unit: 'bogus', instrument_vintage: '25' }), { ...emptyActivity('L1') }], { period_start: '2025-06-30', period_end: '2025-04-01' });
  const fields = normaliseScope12Form(bad).errors.map((e) => e.field);
  for (const f of ['context.period_end', 'lines.L1.period_start', 'lines.L1.quantity', 'lines.L1.unit', 'lines.L1.instrument_vintage']) {
    assert.ok(fields.includes(f), f);
  }
  assert.ok(fields.filter((f) => f === 'lines.L1.id').length === 1);
});

test('JSON export keeps blanks blank and UNKNOWN null; CSV writes UNKNOWN as text and guards formulas', () => {
  const f = form([elec({ quantity: '', data_source: '=SUM(A1)' }), elec()], {});
  const inv = buildScope12Inventory(f, AT);
  const json = JSON.parse(exportScope12Json(inv));
  assert.equal(json.schemaVersion, SCOPE12_SCHEMA_VERSION);
  assert.equal(json.inputs.lines[0].quantity, '');
  assert.equal(json.lines[0].results[0].value, null);
  assert.equal(json.totals[0].value, null);
  const csv = exportScope12Csv(inv, 'lines');
  const rows = csv.trim().split('\r\n');
  assert.equal(rows.length, 1 + 4, 'one row per line and basis');
  assert.ok(/,UNKNOWN,/.test(rows[1]));
  assert.ok(!/(^|,)=SUM/.test(rows[1]), 'formula text must be guarded');
  assert.ok(rows.slice(1).every((r) => /,(Scope 1|Scope 2 location-based|Scope 2 market-based),UNKNOWN,,/.test(r)), 'emission column is UNKNOWN text with no unit');
  const gaps = exportScope12Csv(buildScope12Inventory(form([elec({ period_end: '2025-04-30' })]), AT), 'gaps');
  assert.ok(/2025-05-01,2025-06-30,61/.test(gaps));
});

test('export then import round-trips the inputs, rebuilds results and refuses damage', () => {
  const f = form([elec(instrument), fuel()]);
  const inv = buildScope12Inventory(f, AT);
  const text = exportScope12Json(inv);
  const out = parseScope12Import(text);
  assert.ok(out.ok);
  if (out.ok) {
    assert.deepEqual(out.form, inv.inputs);
    assert.equal(buildScope12Inventory(out.form, AT).inputsHash, inv.inputsHash);
  }
  // Results written in the file are ignored: edit a result, still loads.
  const edited = JSON.parse(text);
  edited.totals[0].value = '5';
  assert.ok(parseScope12Import(JSON.stringify(edited)).ok);
  // Edited input without hash update is refused.
  const tampered = JSON.parse(text);
  tampered.inputs.lines[0].quantity = '1';
  const t = parseScope12Import(JSON.stringify(tampered));
  assert.ok(!t.ok && /hash/.test(t.message));
  const unknownField = JSON.parse(text);
  unknownField.inputs.lines[0].emission_factor = '2';
  assert.ok(!parseScope12Import(JSON.stringify(unknownField)).ok);
  const topExtra = JSON.parse(text);
  topExtra.extra = 1;
  assert.ok(!parseScope12Import(JSON.stringify(topExtra)).ok);
  assert.ok(!parseScope12Import('not json').ok);
  assert.ok(!parseScope12Import(JSON.stringify({ schemaVersion: 'other' })).ok);
  const badChoice = JSON.parse(text);
  badChoice.inputs.lines[0].category = 'nonsense';
  assert.ok(!parseScope12Import(JSON.stringify(badChoice)).ok);
  assert.ok(!parseScope12Import(' '.repeat(300000)).ok);
});

test('determinism: same inputs give the same id, hash and export', () => {
  const f = form([elec(), fuel()]);
  const a = exportScope12Json(buildScope12Inventory(f, AT));
  const b = exportScope12Json(buildScope12Inventory(JSON.parse(JSON.stringify(f)), AT));
  assert.equal(a, b);
});

test('fixed wording holds no banned word or dash and states UNKNOWN and no factor', () => {
  const text = SCOPE12_LIMITS_TEXT.join(' ');
  assert.deepEqual(findScope12BannedWords(text), []);
  assert.ok(!/[\u2014\u2013]/.test(text));
  assert.ok(/No emission factor is registered/.test(text) && /UNKNOWN/.test(text));
  assert.deepEqual(findScope12BannedWords('A net zero plan, audit and certified result'), ['certified', 'net zero', 'audit']);
});
