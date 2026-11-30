import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, findBannedWords, LIMITS_TEXT, reportStrings, STATUS_SENTENCE } from '../../src/lib/greenLedger/report.ts';
import type { ReportModel } from '../../src/lib/greenLedger/report.ts';
import { exportCsv, exportJson } from '../../src/lib/greenLedger/exports.ts';
import { PRODUCT_NAME } from '../../src/lib/greenLedger/productName.ts';
import { caseInput, loadSynRegistry } from './helpers.ts';

const AT = '2026-01-01T00:00:00.000Z';
const EMISSION_UNIT_TEXT = /tCO2e|kgCO2e|kg CO2|CO2e|CO2|tonnes? of CO|carbon dioxide/i;
const CASES = ['SYN-E01', 'SYN-E02', 'SYN-E03', 'SYN-E04', 'SYN-E05', 'SYN-E06a', 'SYN-E06b', 'SYN-E07', 'SYN-E08a', 'SYN-E08b', 'SYN-E09', 'SYN-E09b', 'SYN-E09c', 'SYN-E10', 'SYN-E11'];

const report = (id: string, extra: Partial<Parameters<typeof buildReport>[1]> = {}): ReportModel => buildReport(caseInput(id), { generatedAt: AT, ...extra });

test('SYN-E01 report shows the reference numbers and the header ids', () => {
  const m = report('SYN-E01');
  const byLabel = new Map(m.summary.map((r) => [r.label, r.cell]));
  assert.equal(byLabel.get('Net annual saving')?.text, '200,000.00 INR');
  assert.equal(byLabel.get('Simple payback')?.text, '2.00 years');
  assert.equal(byLabel.get('NPV')?.text, '97,370.40 INR');
  assert.equal(m.header.engineVersion, 'gl-energy-engine/1.0.0');
  assert.match(m.header.reportId, /^GL-[0-9a-f]{12}$/);
  assert.match(m.header.inputsHash, /^[0-9a-f]{64}$/);
  assert.equal(m.header.productName, PRODUCT_NAME);
  assert.equal(m.status.state, 'COMPLETE');
  assert.equal(m.status.text, 'COMPLETE (all required inputs present)');
  assert.equal(report('SYN-E03').status.text, 'INCOMPLETE (1 inputs missing)');
  assert.ok(m.headline.startsWith('Estimated net annual saving: 200,000.00 INR'));
});

test('SYN-E02 report shows 72,501.88 NPV', () => {
  const m = report('SYN-E02');
  assert.equal(new Map(m.summary.map((r) => [r.label, r.cell])).get('NPV')?.text, '72,501.88 INR');
});

test('SYN-E03 missing tariff: UNKNOWN cells are text and name the field, energy saving still shown', () => {
  const m = report('SYN-E03');
  const cells = new Map(m.summary.map((r) => [r.label, r.cell]));
  assert.equal(cells.get('Line 1 (electricity) annual saving')?.text, '20,000.000 kWh');
  const cost = cells.get('Net annual saving');
  assert.equal(cost?.kind, 'UNKNOWN');
  assert.match(cost?.text ?? '', /^UNKNOWN: needs .*Price paid per unit/);
  assert.ok(m.headline.startsWith('Net annual saving cannot be calculated yet.'));
  assert.ok(m.missing.some((x) => /Price paid per unit/.test(x.label) && x.collect.length > 0));
  for (const r of m.summary) {
    assert.notEqual(r.cell.text.trim(), '', r.label);
    assert.notEqual(r.cell.text.trim(), '0', r.label);
  }
});

test('SYN-E06 payback is NOT ACHIEVED, not UNKNOWN; SYN-E11 partial sum is labelled', () => {
  const m6 = report('SYN-E06a');
  assert.equal(new Map(m6.summary.map((r) => [r.label, r.cell])).get('Simple payback')?.kind, 'NOT_ACHIEVED');
  const m11 = report('SYN-E11');
  const partial = m11.summary.find((r) => r.label.includes('known lines only, incomplete'));
  assert.ok(partial);
  assert.equal(partial?.cell.text, '50,000.00 INR');
  assert.equal(new Map(m11.summary.map((r) => [r.label, r.cell])).get('Net annual saving')?.kind, 'UNKNOWN');
});

test('SYN-E12 emissions are UNKNOWN with the fixed sentence and no emission unit text anywhere', () => {
  for (const id of CASES) {
    const m = report(id);
    assert.equal(m.emissions.status, 'UNKNOWN', id);
    assert.equal(m.emissions.code, 'NO_AUTHORISED_FACTOR', id);
    assert.ok(m.emissions.lines[0].includes('No registered, reviewed emission factor is available in this version'), id);
    const all = [...reportStrings(m), exportCsv(m), exportJson(m)].join('\n');
    assert.ok(!EMISSION_UNIT_TEXT.test(all), `${id}: emission unit text found`);
  }
});

test('SYN registry path shows factor and method versions in the report', () => {
  const m = report('SYN-E01', {
    registry: loadSynRegistry(),
    emissionsContext: { geography: 'ZZ', method_id: 'SYN-METHOD', method_version: '1', gwp_basis: 'SYN-GWP' },
  });
  // Without allowSynthetic the registry refuses the SYN entry, so the report stays UNKNOWN.
  assert.equal(m.emissions.status, 'UNKNOWN');
  const k = report('SYN-E01', {
    registry: loadSynRegistry(),
    emissionsContext: { geography: 'ZZ', method_id: 'SYN-METHOD', method_version: '1', gwp_basis: 'SYN-GWP' },
    emissionsOptions: { allowSynthetic: true },
  });
  assert.equal(k.emissions.status, 'KNOWN');
  assert.ok(k.emissions.lines.some((l) => /Factor SYN-.* version .*method .* version/.test(l)), k.emissions.lines.join('|'));
  assert.ok(k.reproduction.some((l) => /Registry bundle: SYN-test-1/.test(l)));
});

test('SYN-E15 wording: no banned words, section 10 text verbatim, no em dash', () => {
  for (const id of CASES) {
    const m = report(id, { tariffSteps: ['-10', '0', '10'], hoursSteps: ['0', '10'] });
    const text = [...reportStrings(m), exportCsv(m), exportJson(m)].join('\n');
    assert.deepEqual(findBannedWords(text), [], id);
    assert.ok(!text.includes('\u2014'), `${id}: em dash`);
    assert.ok(!text.includes('\u2013'), `${id}: en dash`);
    assert.deepEqual(m.limits, [...LIMITS_TEXT]);
    assert.equal(m.status.sentence, STATUS_SENTENCE);
  }
  assert.equal(LIMITS_TEXT[0], 'This is a calculation from the numbers you entered. It was not checked by any person or authority.');
  assert.equal(LIMITS_TEXT[1], 'It does not state savings will be achieved, and is not an energy audit, equipment sizing, a subsidy or loan assessment, or a statement about any law.');
});

test('banned word finder catches the listed words and not unverified', () => {
  for (const w of ['compliant', 'certified', 'verified', 'audit-grade', 'guaranteed', 'approved', 'eligible', 'meets']) {
    assert.deepEqual(findBannedWords(`this is ${w} here`).length, 1, w);
  }
  assert.deepEqual(findBannedWords('UNVERIFIED and not a guarantee'), []);
});

test('every section is present even when empty, and mode B adds the estimate assumption', () => {
  const m = report('SYN-E09');
  assert.ok(m.assumptions.some((a) => /Nameplate/.test(a)));
  assert.ok(m.nextActions.length >= 3);
  assert.ok(m.reproduction.length >= 6);
  assert.equal(m.trace.length, 2);
  assert.ok(m.lineDetail[0].rows.some((r) => /ESTIMATED/.test(r.cell.text)));
  const m1 = report('SYN-E01');
  assert.ok(!m1.assumptions.some((a) => /Nameplate/.test(a)));
});

test('SYN-E14 synthetic flag is carried to the header', () => {
  assert.equal(report('SYN-E01').header.synthetic, true);
});

test('sensitivity section appears only with steps on both axes and centre equals base', () => {
  assert.equal(report('SYN-E01').sensitivity, null);
  const m = report('SYN-E01', { tariffSteps: ['-10', '0', '10'], hoursSteps: ['0'] });
  assert.equal(m.sensitivity?.rows.length, 3);
  const centre = m.sensitivity?.rows.find((r) => r.tariff_pct === '0');
  assert.equal(centre?.net.text, '200,000.00 INR');
  assert.equal(centre?.npv.text, '97,370.40 INR');
  assert.ok(m.sensitivity?.notes.some((n) => /mode B/.test(n)));
});
