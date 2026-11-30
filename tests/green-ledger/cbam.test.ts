// CBAM supplier pack: checklist, UNKNOWN handling, exports, import bounds and wording.
// All data here is SYNTHETIC.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildCbamPack,
  CBAM_LIMITS_TEXT,
  CBAM_SCHEMA_VERSION,
  emptyCbamForm,
  energyRowsFromAssessment,
  exportCbamCsv,
  exportCbamJson,
  findCbamBannedWords,
  MAX_CBAM_ROWS,
  O3CI_GUIDE,
  parseCalculatorFile,
  parseCbamImport,
  TEMPLATE_REFERENCE,
} from '../../src/lib/greenLedger/cbam.ts';
import type { CbamForm } from '../../src/lib/greenLedger/cbam.ts';
import { MAX_IMPORT_CHARS } from '../../src/lib/greenLedger/exports.ts';
import { exportJson } from '../../src/lib/greenLedger/exports.ts';
import { buildReport } from '../../src/lib/greenLedger/report.ts';
import { caseInput } from './helpers.ts';

const AT = '2026-01-01T00:00:00.000Z';

const fullForm = (): CbamForm => {
  const f = emptyCbamForm();
  f.installation = { operator_name: 'Synthetic Works Ltd', installation_name: 'Plant 1', country: 'India', address: '1 Test Road', reporting_start: '2025-01-01', reporting_end: '2025-12-31' };
  f.products = [{ id: 'P1', name: 'Test bolts', cn_code: '7318', production_route: 'Cold forming', quantity_produced: '1200.50', quantity_unit: 'tonne', quantity_to_eu: '300' }];
  f.energy = [{ id: 'E1', carrier: 'electricity', carrier_label: '', quantity: '250000', unit: 'kWh', source_note: 'Meter 7' }];
  f.no_heat_exchange = true;
  f.no_precursors = true;
  f.verifier_status = 'none yet';
  return f;
};

test('an empty form lists every item as UNKNOWN with what to collect, and has no errors', () => {
  const pack = buildCbamPack(emptyCbamForm(), AT);
  assert.deepEqual(pack.errors, []);
  assert.equal(pack.entered, 0);
  assert.ok(pack.total > 10);
  for (const i of pack.items) {
    assert.equal(i.status, 'UNKNOWN');
    assert.equal(i.value, 'UNKNOWN');
    assert.ok(i.collect.length > 5, i.id);
  }
  assert.match(pack.statusText, /UNKNOWN/);
});

test('a complete form has an entry for every item and still claims nothing', () => {
  const pack = buildCbamPack(fullForm(), AT);
  assert.deepEqual(pack.errors, []);
  assert.equal(pack.entered, pack.total);
  assert.match(pack.statusText, /Nobody has checked it/);
  assert.deepEqual(findCbamBannedWords(pack.statusText), []);
});

test('a typed 0 is an entry, a blank is UNKNOWN', () => {
  const f = fullForm();
  f.products[0].quantity_to_eu = '0';
  f.products[0].quantity_produced = '';
  const pack = buildCbamPack(f, AT);
  const get = (id: string) => pack.items.find((i) => i.id === id)!;
  assert.equal(get('products.P1.quantity_to_eu').status, 'ENTERED');
  assert.equal(get('products.P1.quantity_to_eu').value, '0 tonne');
  assert.equal(get('products.P1.quantity_produced').status, 'UNKNOWN');
  assert.equal(get('products.P1.quantity_produced').value, 'UNKNOWN');
});

test('heat and precursors stay UNKNOWN until a value or a stated none is given', () => {
  const f = fullForm();
  f.no_heat_exchange = false;
  f.no_precursors = false;
  const pack = buildCbamPack(f, AT);
  assert.equal(pack.items.find((i) => i.id === 'heat')!.status, 'UNKNOWN');
  assert.equal(pack.items.find((i) => i.id === 'precursors')!.status, 'UNKNOWN');
  f.heat_imported = '0';
  f.heat_exported = '12.5';
  const again = buildCbamPack(f, AT);
  assert.equal(again.items.find((i) => i.id === 'heat')!.status, 'ENTERED');
});

test('verifier name and accreditation are required only when a verifier is appointed', () => {
  const f = fullForm();
  assert.ok(!buildCbamPack(f, AT).items.some((i) => i.id === 'verifier_name'));
  f.verifier_status = 'appointed';
  const pack = buildCbamPack(f, AT);
  assert.equal(pack.items.find((i) => i.id === 'verifier_name')!.status, 'UNKNOWN');
  assert.equal(pack.items.find((i) => i.id === 'verifier_accreditation')!.status, 'UNKNOWN');
});

test('invalid entries are errors, not guesses', () => {
  const f = fullForm();
  f.products[0].quantity_produced = '1,200';
  f.products[0].cn_code = '73';
  f.products[0].quantity_to_eu = '-5';
  f.installation.reporting_start = '2025-13-01';
  f.installation.reporting_end = '2024-01-01';
  const fields = buildCbamPack(f, AT).errors.map((e) => e.field);
  assert.ok(fields.includes('products.P1.quantity_produced'));
  assert.ok(fields.includes('products.P1.cn_code'));
  assert.ok(fields.includes('products.P1.quantity_to_eu'));
  assert.ok(fields.includes('installation.reporting_start'));
  const g = fullForm();
  g.installation.reporting_end = '2024-12-31';
  assert.ok(buildCbamPack(g, AT).errors.some((e) => e.field === 'installation.reporting_end'));
});

test('quantities with more than 15 whole digits are rejected, not clamped', () => {
  const f = fullForm();
  f.energy[0].quantity = '1234567890123456';
  assert.ok(buildCbamPack(f, AT).errors.some((e) => e.field === 'energy.E1.quantity'));
  f.energy[0].quantity = '123456789012345.25';
  assert.deepEqual(buildCbamPack(f, AT).errors, []);
});

test('the same inputs give the same hash and id, and a change gives a new one', () => {
  const a = buildCbamPack(fullForm(), AT);
  const b = buildCbamPack(fullForm(), '2030-01-01T00:00:00.000Z');
  assert.equal(a.inputsHash, b.inputsHash);
  assert.match(a.reportId, /^GL-CBAM-[0-9A-F]{8}$/);
  const f = fullForm();
  f.installation.country = 'Elsewhere';
  assert.notEqual(buildCbamPack(f, AT).inputsHash, a.inputsHash);
});

test('JSON export carries the limits, template note, hash and UNKNOWN; no emission fields', () => {
  const f = fullForm();
  f.products[0].production_route = '';
  const pack = buildCbamPack(f, AT);
  const rec = JSON.parse(exportCbamJson(pack));
  assert.equal(rec.schemaVersion, CBAM_SCHEMA_VERSION);
  assert.equal(rec.inputsHash, pack.inputsHash);
  assert.deepEqual(rec.limits, CBAM_LIMITS_TEXT);
  assert.equal(rec.templateReference, TEMPLATE_REFERENCE);
  assert.ok(rec.checklist.some((c: { status: string; value: string }) => c.status === 'UNKNOWN' && c.value === 'UNKNOWN'));
  assert.ok(!/emission_factor|embedded|tCO2|kgCO2|default_value/i.test(JSON.stringify(Object.keys(rec)) + JSON.stringify(rec.inputs)));
});

test('CSV export writes UNKNOWN as text, quotes cells and neutralises formulas in typed text', () => {
  const f = fullForm();
  f.installation.operator_name = '=HYPERLINK("x")';
  f.products[0].name = 'Bolts, "M8"';
  f.products[0].production_route = '';
  const csv = exportCbamCsv(buildCbamPack(f, AT));
  const lines = csv.split('\r\n');
  assert.equal(lines[0], 'section,item_id,item,value,status,note');
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv.includes('"Bolts, ""M8"""'));
  assert.ok(/products\.P1\.production_route,Product 1: Production route,UNKNOWN,UNKNOWN,/.test(csv));
  assert.ok(csv.endsWith('\r\n'));
});

test('export, then import, restores the same inputs and hash', () => {
  const f = fullForm();
  f.precursors = [{ id: 'R1', name: 'Pig iron', cn_code: '720110', quantity: '40', unit: 'tonne', origin_note: 'Supplier A' }];
  f.no_precursors = false;
  const pack = buildCbamPack(f, AT);
  const out = parseCbamImport(exportCbamJson(pack));
  assert.ok(out.ok);
  if (out.ok) {
    assert.equal(buildCbamPack(out.form, AT).inputsHash, pack.inputsHash);
    assert.equal(out.form.precursors[0].name, 'Pig iron');
  }
});

test('import rejects a changed file, a wrong schema, bad JSON and an oversize file', () => {
  const text = exportCbamJson(buildCbamPack(fullForm(), AT));
  const edited = JSON.parse(text);
  edited.inputs.installation.country = 'Changed';
  const r1 = parseCbamImport(JSON.stringify(edited));
  assert.ok(!r1.ok && /hash/.test(r1.message));
  assert.ok(!parseCbamImport('{"schemaVersion":"other/1"}').ok);
  assert.ok(!parseCbamImport('not json').ok);
  const big = parseCbamImport(' '.repeat(MAX_IMPORT_CHARS + 1));
  assert.ok(!big.ok && /larger/.test(big.message));
});

test('import enforces numeric digit limits, row limits and field lengths', () => {
  const base = JSON.parse(exportCbamJson(buildCbamPack(fullForm(), AT)));
  const withQty = structuredClone(base);
  withQty.inputs.energy[0].quantity = '1234567890123456';
  const a = parseCbamImport(JSON.stringify(withQty));
  assert.ok(!a.ok && /digits/.test(a.message));
  const many = structuredClone(base);
  many.inputs.products = Array.from({ length: MAX_CBAM_ROWS + 1 }, (_, i) => ({ id: `P${i + 1}`, name: 'x' }));
  const b = parseCbamImport(JSON.stringify(many));
  assert.ok(!b.ok && /at most/.test(b.message));
  const long = structuredClone(base);
  long.inputs.installation.operator_name = 'x'.repeat(500);
  assert.ok(!parseCbamImport(JSON.stringify(long)).ok);
  const dup = structuredClone(base);
  dup.inputs.products = [{ id: 'P1' }, { id: 'P1' }];
  assert.ok(!parseCbamImport(JSON.stringify(dup)).ok);
  const choice = structuredClone(base);
  choice.inputs.energy[0].carrier = 'plutonium';
  assert.ok(!parseCbamImport(JSON.stringify(choice)).ok);
});

test('energy lines can be taken from a calculator file: quantities stay blank', () => {
  const input = caseInput('SYN-E01');
  const rows = energyRowsFromAssessment(input);
  assert.equal(rows.length, input.lines.length);
  assert.ok(rows.every((r) => r.quantity === ''), 'calculator quantities are not copied as entries');
  assert.match(rows[0].source_note, /reporting period/);
  const modeB = structuredClone(input);
  modeB.lines[0].mode = 'B';
  assert.equal(energyRowsFromAssessment(modeB)[0].quantity, '');
  const file = exportJson(buildReport(input, { generatedAt: AT }));
  const out = parseCalculatorFile(file);
  assert.ok(out.ok);
  assert.ok(!parseCalculatorFile('{}').ok);
});

test('fixed wording and the O3CI guide contain no claim words', () => {
  const all = [...CBAM_LIMITS_TEXT, ...O3CI_GUIDE, TEMPLATE_REFERENCE].join(' ');
  assert.deepEqual(findCbamBannedWords(all), []);
  assert.ok(!/[\u2014\u2013]/.test(all));
  assert.match(O3CI_GUIDE.join(' '), /two-factor/);
  assert.match(CBAM_LIMITS_TEXT.join(' '), /1 January 2026/);
  assert.ok(findCbamBannedWords('Net Zero and Certified and audit').length >= 3);
});

test('the pack library and fields contain no emission factor or default number', () => {
  for (const f of ['cbam.ts', 'cbamFields.ts']) {
    const src = readFileSync(new URL(`../../src/lib/greenLedger/${f}`, import.meta.url), 'utf8');
    assert.ok(!/\btCO2e?\b|kgCO2|emission_factor|default value of/i.test(src.replace(/\/\/.*$/gm, '').replace(/'[^']*'/g, "''")), f);
  }
});

test('contradictory none flags are rejected, not exported', () => {
  const f = fullForm();
  f.precursors = [{ id: 'R1', name: 'Coke', cn_code: '2704', quantity: '5', unit: 'tonne', origin_note: '' }];
  assert.ok(buildCbamPack(f, AT).errors.some((e) => e.field === 'no_precursors'));
  const g = fullForm();
  g.heat_imported = '10';
  assert.ok(buildCbamPack(g, AT).errors.some((e) => e.field === 'no_heat_exchange'));
});

test('verifier text is dropped when no verifier is appointed', () => {
  const f = fullForm();
  f.verifier_status = 'none yet';
  f.verifier_name = 'Hidden Verifier';
  f.verifier_accreditation = 'ACC-1';
  const pack = buildCbamPack(f, AT);
  assert.equal(pack.inputs.verifier_name, '');
  assert.equal(pack.inputs.verifier_accreditation, '');
  assert.ok(!exportCbamJson(pack).includes('Hidden Verifier'));
});

test('hash mismatch message does not claim to prove tampering or integrity', () => {
  const pack = buildCbamPack(fullForm(), AT);
  const obj = JSON.parse(exportCbamJson(pack));
  obj.inputs.installation.operator_name = 'Other';
  const out = parseCbamImport(JSON.stringify(obj));
  assert.ok(!out.ok);
  if (!out.ok) {
    assert.match(out.message, /does not match/);
    assert.match(out.message, /consistency check only/);
  }
});
