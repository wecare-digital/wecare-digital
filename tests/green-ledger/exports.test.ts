import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../../src/lib/greenLedger/report.ts';
import { csvCell, exportCsv, exportFileName, exportJson, MAX_IMPORT_CHARS, parseImport, toPlain } from '../../src/lib/greenLedger/exports.ts';
import { formToInput, inputToForm } from '../../src/lib/greenLedger/form.ts';
import { ENGINE_VERSION } from '../../src/lib/greenLedger/engine.ts';
import { canonicalJson } from '../../src/lib/greenLedger/sha256.ts';
import { caseInput } from './helpers.ts';

const AT = '2026-01-01T00:00:00.000Z';
const model = (id: string, steps = false) =>
  buildReport(caseInput(id), { generatedAt: AT, tariffSteps: steps ? ['-10', '0', '10'] : [], hoursSteps: steps ? ['0', '10'] : [] });

test('SYN-E13 JSON export re-imports and reproduces identical inputs hash and results', () => {
  for (const id of ['SYN-E01', 'SYN-E02', 'SYN-E03', 'SYN-E06a', 'SYN-E07', 'SYN-E08a', 'SYN-E09', 'SYN-E10', 'SYN-E11']) {
    const m = model(id, true);
    const text = exportJson(m);
    const out = parseImport(text);
    assert.ok(out.ok, `${id}: ${out.ok ? '' : out.message}`);
    if (!out.ok) {
      return;
    }
    assert.deepEqual(out.warnings, [], id);
    const again = buildReport(out.input, { generatedAt: AT, tariffSteps: out.tariffSteps, hoursSteps: out.hoursSteps });
    assert.equal(again.header.inputsHash, m.header.inputsHash, id);
    assert.equal(canonicalJson(toPlain(again.raw.result)), canonicalJson(toPlain(m.raw.result)), id);
    assert.equal(exportJson(again), text, `${id}: byte-identical re-export`);
    assert.equal(exportCsv(again), exportCsv(m), id);
  }
});

test('export record carries schema, engine, registry, factor and method version fields and the synthetic flag', () => {
  const rec = JSON.parse(exportJson(model('SYN-E01')));
  assert.equal(rec.schemaVersion, 'gl-energy-assessment/1');
  assert.equal(rec.versions.engine, ENGINE_VERSION);
  assert.equal(rec.versions.registryBundleVersion, '0.1.0-empty');
  assert.match(rec.versions.registryBundleHash, /^[0-9a-f]{64}$/);
  assert.deepEqual(rec.versions.factorVersions, []);
  assert.deepEqual(rec.versions.methodVersions, []);
  assert.equal(rec.synthetic, true);
  assert.equal(rec.inputsHash, rec.results.inputs_hash);
  assert.equal(rec.emissions.status, 'UNKNOWN');
  assert.equal(rec.emissions.code, 'NO_AUTHORISED_FACTOR');
  assert.equal(typeof rec.results.npv_inr.value, 'string'); // decimal text, not a float
  assert.equal(rec.results.npv_inr.value.startsWith('97370.39'), true);
});

test('SYN-E13 edited result is recomputed with a warning', () => {
  const rec = JSON.parse(exportJson(model('SYN-E01')));
  rec.results.net_annual_saving_inr.value = '999999';
  const out = parseImport(JSON.stringify(rec));
  assert.ok(out.ok);
  if (out.ok) {
    assert.deepEqual(out.warnings.map((w) => w.code), ['RESULTS_EDITED']);
    const again = buildReport(out.input, { generatedAt: AT });
    assert.equal(again.raw.result.net_annual_saving_inr.kind, 'KNOWN');
    assert.equal(again.summary.find((r) => r.label === 'Net annual saving')?.cell.text, '200,000.00 INR');
  }
});

test('edited inputs with the old hash are rejected', () => {
  const rec = JSON.parse(exportJson(model('SYN-E01')));
  rec.inputs.lines[0].tariff_inr_per_unit = '1000';
  const out = parseImport(JSON.stringify(rec));
  assert.ok(!out.ok && out.code === 'IMPORT_HASH_MISMATCH');
});

test('version mismatch is a warning and results are recomputed', () => {
  const rec = JSON.parse(exportJson(model('SYN-E01')));
  rec.versions.engine = 'gl-energy-engine/0.9.0';
  rec.results.net_annual_saving_inr.value = '1';
  const out = parseImport(JSON.stringify(rec));
  assert.ok(out.ok);
  if (out.ok) {
    assert.ok(out.warnings.some((w) => w.code === 'VERSION_MISMATCH'));
  }
});

test('import rejects bad files', () => {
  const good = JSON.parse(exportJson(model('SYN-E01')));
  const cases: [string, string, string][] = [
    ['not json', '{oops', 'IMPORT_NOT_JSON'],
    ['array root', '[]', 'IMPORT_SCHEMA_UNSUPPORTED'],
    ['wrong schema', JSON.stringify({ ...good, schemaVersion: 'x' }), 'IMPORT_SCHEMA_UNSUPPORTED'],
    ['too large', ' '.repeat(MAX_IMPORT_CHARS + 1), 'IMPORT_TOO_LARGE'],
    ['number instead of text', JSON.stringify({ ...good, inputs: { ...good.inputs, lines: [{ ...good.inputs.lines[0], baseline_qty: 5 }] } }), 'IMPORT_INVALID_FIELD'],
    ['unknown unit', JSON.stringify({ ...good, inputs: { ...good.inputs, lines: [{ ...good.inputs.lines[0], unit: 'barrel' }] } }), 'IMPORT_INVALID_FIELD'],
    ['bad mode', JSON.stringify({ ...good, inputs: { ...good.inputs, lines: [{ ...good.inputs.lines[0], mode: 'C' }] } }), 'IMPORT_INVALID_FIELD'],
    ['no lines', JSON.stringify({ ...good, inputs: { ...good.inputs, lines: [] } }), 'IMPORT_INVALID_FIELD'],
    ['long number text', JSON.stringify({ ...good, inputs: { ...good.inputs, project: { ...good.inputs.project, capex_inr: '1'.repeat(41) } } }), 'IMPORT_INVALID_FIELD'],
  ];
  for (const [name, text, code] of cases) {
    const out = parseImport(text);
    assert.ok(!out.ok && out.code === code, `${name}: ${JSON.stringify(out).slice(0, 120)}`);
  }
});

test('import ignores unknown keys and does not pollute prototypes', () => {
  const good = JSON.parse(exportJson(model('SYN-E01')));
  good.__proto__ = { polluted: true };
  const text = JSON.stringify(good).replace('"schemaVersion"', '"__proto__":{"polluted":true},"schemaVersion"');
  const out = parseImport(text);
  assert.ok(out.ok);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('SYN-E12 CSV writes UNKNOWN as the word UNKNOWN, never empty or 0', () => {
  const csv = exportCsv(model('SYN-E03'));
  const rows = csv.trim().split('\r\n');
  assert.equal(rows[0], 'section,line_id,item,value,display,unit,status,note');
  const net = rows.find((r) => r.startsWith('project_result,,Net annual saving,'));
  assert.ok(net?.startsWith('project_result,,Net annual saving,UNKNOWN,UNKNOWN,INR,UNKNOWN,'), net);
  const payback = rows.find((r) => r.startsWith('project_result,,Simple payback,'));
  assert.ok(payback?.includes(',UNKNOWN,'));
  const known = rows.find((r) => r.startsWith('line_result,L1,Annual saving,'));
  assert.ok(known?.startsWith('line_result,L1,Annual saving,20000,"20,000.000 kWh",kWh,KNOWN'), known);
  assert.ok(csv.includes('emissions,,emissions,UNKNOWN,'));
});

test('CSV neutralises spreadsheet formulas in user text but keeps negative numbers', () => {
  assert.equal(csvCell('=SUM(A1)', true), "'=SUM(A1)");
  assert.equal(csvCell('+1', true), "'+1");
  assert.equal(csvCell('@cmd', true), "'@cmd");
  assert.equal(csvCell('-8000', false), '-8000');
  assert.equal(csvCell('a,b', true), '"a,b"');
  assert.equal(csvCell('say "hi"', true), '"say ""hi"""');
  const input = caseInput('SYN-E01');
  input.project.project_name = '=HYPERLINK("http://x")';
  const csv = exportCsv(buildReport(input, { generatedAt: AT }));
  assert.ok(csv.includes(`"'=HYPERLINK(""http://x"")"`), csv.split('\r\n').find((r) => r.includes('HYPERLINK')));
  assert.ok(!/^[^,]*,[^,]*,Project name,=/m.test(csv));
});

test('file names come from the report id', () => {
  const m = model('SYN-E01');
  assert.equal(exportFileName(m, 'json'), `${m.header.reportId.toLowerCase()}-energy-estimate.json`);
  assert.equal(exportFileName(m, 'csv'), `${m.header.reportId.toLowerCase()}-energy-estimate.csv`);
});

test('form to input and back keeps blank as blank, 0 as 0, and the hash', () => {
  const form = inputToForm(caseInput('SYN-E01'));
  assert.equal(form.project.other_annual_cost_change_inr, '0');
  assert.equal(form.lines[0].tariff_inr_per_unit, '10');
  form.lines[0].tariff_inr_per_unit = '';
  const input = formToInput(form);
  assert.equal(input.lines[0].tariff_inr_per_unit, null);
  const zero = formToInput(inputToForm(caseInput('SYN-E06a')));
  assert.equal(zero.lines[0].post_qty, '25000');
  const back = buildReport(formToInput(inputToForm(caseInput('SYN-E01'))), { generatedAt: AT });
  assert.equal(back.header.inputsHash, model('SYN-E01').header.inputsHash);
});
