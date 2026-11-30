// Permit and renewal tracker: renewal states, limit comparison, UNKNOWN handling, reminders, exports and import.
// All data here is SYNTHETIC. The limits and dates are test inputs, not real permit terms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  addDays,
  buildPermitRegister,
  compareToLimit,
  daysBetween,
  emptyAction,
  emptyChecklistRow,
  emptyCondition,
  emptyMeasurement,
  emptyParameter,
  emptyPermit,
  emptyPermitForm,
  exportPermitCsv,
  exportPermitIcs,
  exportPermitJson,
  findPermitBannedWords,
  MAX_ROWS,
  monitoringState,
  normalisePermitForm,
  parseIsoDate,
  parsePermitImport,
  PERMIT_LIMITS_TEXT,
  PERMIT_SCHEMA_VERSION,
  renewalState,
} from '../../src/lib/greenLedger/permits.ts';
import type { PermitForm } from '../../src/lib/greenLedger/permits.ts';
import { ACTION_FIELDS, CHECKLIST_FIELDS, CONDITION_FIELDS, MEASUREMENT_FIELDS, PARAMETER_FIELDS, PERMIT_FIELDS, STARTER_CHECKLIST } from '../../src/lib/greenLedger/permitFields.ts';
import { MAX_IMPORT_CHARS } from '../../src/lib/greenLedger/exports.ts';

const AT = '2026-03-01T10:20:30.000Z';
const TODAY = '2026-03-01';

const fullForm = (): PermitForm => {
  const f = emptyPermitForm();
  f.permits = [{ ...emptyPermit('P1'), authority: 'Synthetic Board', authority_type: 'state board', facility: 'Plant 1', permit_type: 'Consent type X', reference: 'SYN-001', issue_date: '2025-04-01', valid_from: '2025-04-01', valid_to: '2026-03-31', renewal_lead_days: '60', evidence_status: 'held' }];
  f.conditions = [{ ...emptyCondition('C1'), permit_id: 'P1', text: 'Keep a log.', evidence_status: 'missing' }];
  f.parameters = [{ ...emptyParameter('R1'), permit_id: 'P1', name: 'Param A', unit: 'mg/L', limit_type: 'maximum', limit: '100', limit_basis: 'single sample', monitoring_days: '30' }];
  f.measurements = [{ ...emptyMeasurement('M1'), parameter_id: 'R1', date: '2026-02-10', value: '120', unit: 'mg/L', lab_ref: 'LAB-1', evidence_status: 'held' }];
  f.actions = [{ ...emptyAction('A1'), measurement_id: 'M1', description: 'Check the unit', owner: 'Plant lead', due_date: '2026-02-28', status: 'open' }];
  f.checklist = [{ ...emptyChecklistRow('K1', 'P1', 'Gather documents'), done: true }];
  return f;
};

const permitWith = (change: Record<string, string>) => ({ valid_to: '', renewal_lead_days: '', renewal_target_date: '', ...change });

test('dates: real calendar dates only, leap day, no time zone drift', () => {
  assert.equal(parseIsoDate('2024-02-29') !== null, true);
  assert.equal(parseIsoDate('2025-02-29'), null);
  assert.equal(parseIsoDate('2026-13-01'), null);
  assert.equal(parseIsoDate('2026-1-1'), null);
  assert.equal(parseIsoDate(''), null);
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-02-29', 1), '2024-03-01');
  assert.equal(addDays('2025-02-28', 1), '2025-03-01');
  assert.equal(addDays('2025-12-31', 1), '2026-01-01');
  assert.equal(daysBetween('2024-02-28', '2024-03-01'), 2);
  assert.equal(daysBetween('2023-02-28', '2023-03-01'), 1);
  assert.equal(daysBetween('x', '2023-03-01'), null);
});

test('renewal window boundaries: lead 60 days, end 2026-03-31, window starts 2026-01-30', () => {
  const p = permitWith({ valid_to: '2026-03-31', renewal_lead_days: '60' });
  const at = (today: string) => renewalState(p, today);
  assert.equal(at('2026-01-29').state, 'NOT_OPEN');
  assert.equal(at('2026-01-30').state, 'DUE');
  assert.equal(at('2026-01-30').renewal_start, '2026-01-30');
  assert.equal(at('2026-03-31').state, 'DUE');
  assert.equal(at('2026-03-31').days_to_expiry, 0);
  assert.equal(at('2026-04-01').state, 'EXPIRED');
  assert.equal(at('2026-04-01').days_to_expiry, -1);
  assert.equal(at('2026-03-01').days_to_expiry, 30);
});

test('renewal window with lead 0 starts on the end date', () => {
  const p = permitWith({ valid_to: '2026-03-31', renewal_lead_days: '0' });
  assert.equal(renewalState(p, '2026-03-30').state, 'NOT_OPEN');
  assert.equal(renewalState(p, '2026-03-31').state, 'DUE');
});

test('renewal window across a leap day', () => {
  const p = permitWith({ valid_to: '2024-03-01', renewal_lead_days: '2' });
  assert.equal(renewalState(p, '2024-02-27').state, 'NOT_OPEN');
  assert.equal(renewalState(p, '2024-02-28').state, 'DUE');
  assert.equal(renewalState(p, '2024-02-28').renewal_start, '2024-02-28');
  const q = permitWith({ valid_to: '2024-03-01', renewal_lead_days: '1' });
  assert.equal(renewalState(q, '2024-02-28').state, 'NOT_OPEN');
  assert.equal(renewalState(q, '2024-02-29').state, 'DUE');
  const y = permitWith({ valid_to: '2025-03-01', renewal_lead_days: '1' });
  assert.equal(renewalState(y, '2025-02-28').state, 'DUE');
  assert.equal(renewalState(y, '2025-02-27').state, 'NOT_OPEN');
});

test('overdue is judged only against the target date the user entered', () => {
  const p = permitWith({ valid_to: '2026-03-31', renewal_lead_days: '60', renewal_target_date: '2026-02-15' });
  assert.equal(renewalState(p, '2026-02-15').state, 'DUE');
  assert.equal(renewalState(p, '2026-02-16').state, 'OVERDUE');
  assert.equal(renewalState(p, '2026-03-31').state, 'OVERDUE');
  assert.equal(renewalState(p, '2026-04-01').state, 'EXPIRED');
});

test('renewal state is UNKNOWN when the end date is missing, never a pass', () => {
  assert.equal(renewalState(permitWith({ renewal_lead_days: '30' }), TODAY).state, 'UNKNOWN');
  assert.equal(renewalState(permitWith({ renewal_lead_days: '30' }), TODAY).days_to_expiry, null);
  const noLead = renewalState(permitWith({ valid_to: '2026-06-01' }), TODAY);
  assert.equal(noLead.state, 'UNKNOWN');
  assert.equal(noLead.days_to_expiry, 92);
  assert.equal(renewalState(permitWith({ valid_to: '2026-06-01', renewal_lead_days: '30' }), 'not a date').state, 'UNKNOWN');
  assert.equal(renewalState(permitWith({ valid_to: '2026-01-01' }), TODAY).state, 'EXPIRED');
});

test('limit comparison: greater, equal, less for a maximum', () => {
  const p = { limit: '100', limit_type: 'maximum', unit: 'mg/L' };
  assert.equal(compareToLimit(p, { value: '100.0001', unit: 'mg/L' }).result, 'EXCEEDS');
  assert.equal(compareToLimit(p, { value: '100', unit: 'mg/L' }).result, 'NOT_EXCEEDED');
  assert.equal(compareToLimit(p, { value: '99.9999', unit: 'mg/L' }).result, 'NOT_EXCEEDED');
  assert.equal(compareToLimit(p, { value: '0', unit: 'mg/L' }).result, 'NOT_EXCEEDED');
});

test('limit comparison: a minimum is exceeded from below, decimals are exact', () => {
  const p = { limit: '6.5', limit_type: 'minimum', unit: 'pH' };
  assert.equal(compareToLimit(p, { value: '6.4', unit: 'pH' }).result, 'EXCEEDS');
  assert.equal(compareToLimit(p, { value: '6.5', unit: 'pH' }).result, 'NOT_EXCEEDED');
  assert.equal(compareToLimit(p, { value: '7', unit: 'pH' }).result, 'NOT_EXCEEDED');
  const q = { limit: '0.3', limit_type: 'maximum', unit: 'u' };
  assert.equal(compareToLimit(q, { value: '0.30000000000000001', unit: 'u' }).result, 'EXCEEDS');
  assert.equal(compareToLimit({ limit: '-5', limit_type: 'maximum', unit: 'C' }, { value: '-4.9', unit: 'C' }).result, 'EXCEEDS');
});

test('limit comparison: UNKNOWN when anything is blank or units differ', () => {
  const p = { limit: '100', limit_type: 'maximum', unit: 'mg/L' };
  const m = { value: '120', unit: 'mg/L' };
  assert.equal(compareToLimit(p, { ...m, unit: 'mg/l' }).result, 'UNKNOWN');
  assert.equal(compareToLimit(p, { ...m, unit: 'g/L' }).result, 'UNKNOWN');
  assert.equal(compareToLimit(p, { ...m, unit: '' }).result, 'UNKNOWN');
  assert.equal(compareToLimit(p, { ...m, value: '' }).result, 'UNKNOWN');
  assert.equal(compareToLimit({ ...p, limit: '' }, m).result, 'UNKNOWN');
  assert.equal(compareToLimit({ ...p, limit_type: '' }, m).result, 'UNKNOWN');
  assert.equal(compareToLimit({ ...p, unit: '' }, m).result, 'UNKNOWN');
  assert.equal(compareToLimit(undefined, m).result, 'UNKNOWN');
  assert.equal(compareToLimit(p, { value: '', unit: '' }).result, 'UNKNOWN');
  assert.match(compareToLimit(p, { value: '', unit: 'mg/L' }).reason, /measured value/);
  assert.equal(compareToLimit(p, { ...m, unit: ' mg/L ' }).result, 'EXCEEDS');
});

test('a blank measurement value is UNKNOWN, not zero and not a pass', () => {
  const f = fullForm();
  f.measurements[0].value = '';
  const reg = buildPermitRegister(f, TODAY, AT);
  assert.equal(reg.measurements[0].limit.result, 'UNKNOWN');
  assert.equal(reg.summary.exceedances, 0);
  assert.equal(reg.summary.unknown_comparisons, 1);
  assert.match(exportPermitCsv(reg, 'measurements'), /,UNKNOWN,/);
});

test('monitoring: on time, overdue, none recorded, interval blank, future dates ignored', () => {
  const param = { id: 'R1', monitoring_days: '30' };
  const ms = (date: string) => [{ parameter_id: 'R1', date }];
  assert.equal(monitoringState(param, ms('2026-02-01'), '2026-03-03').state, 'ON_TIME');
  assert.equal(monitoringState(param, ms('2026-02-01'), '2026-03-03').next_due, '2026-03-03');
  assert.equal(monitoringState(param, ms('2026-02-01'), '2026-03-04').state, 'OVERDUE');
  assert.equal(monitoringState(param, [], TODAY).state, 'NO_MEASUREMENT');
  assert.equal(monitoringState({ id: 'R1', monitoring_days: '' }, ms('2026-02-01'), TODAY).state, 'UNKNOWN');
  assert.equal(monitoringState(param, ms('2026-04-01'), TODAY).state, 'NO_MEASUREMENT');
  assert.equal(monitoringState(param, [{ parameter_id: 'R2', date: '2026-02-01' }], TODAY).state, 'NO_MEASUREMENT');
  assert.equal(monitoringState(param, [...ms('2025-01-01'), ...ms('2026-02-20')], TODAY).last_date, '2026-02-20');
});

test('register: derived states, open actions, exceedance without action', () => {
  const reg = buildPermitRegister(fullForm(), TODAY, AT);
  assert.deepEqual(reg.errors, []);
  assert.equal(reg.permits[0].renewal.state, 'DUE');
  assert.equal(reg.summary.exceedances, 1);
  assert.equal(reg.summary.open_actions, 1);
  assert.equal(reg.summary.actions_overdue, 1);
  assert.equal(reg.summary.exceedances_without_action, 0);
  assert.equal(reg.summary.evidence_missing, 1);
  assert.deepEqual(reg.measurements[0].action_ids, ['A1']);
  const f = fullForm();
  f.actions = [];
  assert.equal(buildPermitRegister(f, TODAY, AT).summary.exceedances_without_action, 1);
  f.actions = [{ ...emptyAction('A1'), measurement_id: 'M1', description: 'x', due_date: '2026-02-28', status: '' }];
  const unknownStatus = buildPermitRegister(f, TODAY, AT);
  assert.equal(unknownStatus.actions[0].status_text, 'UNKNOWN');
  assert.equal(unknownStatus.actions[0].overdue, null);
});

test('an empty register has no errors, no states and says so', () => {
  const reg = buildPermitRegister(emptyPermitForm(), TODAY, AT);
  assert.deepEqual(reg.errors, []);
  assert.equal(reg.permits.length, 0);
  assert.match(reg.statusText, /No permits entered/);
  assert.equal(reg.reminders.length, 0);
});

test('a blank permit is UNKNOWN in every derived field', () => {
  const f = emptyPermitForm();
  f.permits = [emptyPermit('P1')];
  const reg = buildPermitRegister(f, TODAY, AT);
  assert.equal(reg.permits[0].renewal.state, 'UNKNOWN');
  assert.equal(reg.permits[0].renewal.days_to_expiry, null);
  const csv = exportPermitCsv(reg, 'permits').split('\r\n')[1];
  assert.match(csv, /UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN,UNKNOWN$/);
  assert.equal(csv.includes(',0,'), false);
});

test('validation: bad dates, numbers, links, order and choices are errors, not guesses', () => {
  const f = fullForm();
  f.permits[0].valid_to = '2025-02-30';
  f.permits[0].renewal_lead_days = '-3';
  f.parameters[0].limit = '1e3';
  f.measurements[0].value = '12,5';
  f.measurements[0].parameter_id = 'R9';
  f.actions[0].measurement_id = '';
  f.conditions[0].permit_id = 'P9';
  f.checklist[0].permit_id = '';
  f.conditions[0].evidence_status = 'certified';
  const fields = buildPermitRegister(f, TODAY, AT).errors.map((e) => e.field);
  for (const k of ['permits.P1.valid_to', 'permits.P1.renewal_lead_days', 'parameters.R1.limit', 'measurements.M1.value', 'measurements.M1.parameter_id', 'actions.A1.measurement_id', 'conditions.C1.permit_id', 'checklist.K1.permit_id', 'conditions.C1.evidence_status']) {
    assert.ok(fields.includes(k), `missing error for ${k}`);
  }
  const g = fullForm();
  g.permits[0].valid_from = '2026-04-01';
  assert.ok(buildPermitRegister(g, TODAY, AT).errors.some((e) => e.field === 'permits.P1.valid_to'));
  assert.ok(buildPermitRegister(fullForm(), 'soon', AT).errors.some((e) => e.field === 'today'));
});

test('validation: row caps and repeated ids', () => {
  const f = emptyPermitForm();
  f.permits = [emptyPermit('P1'), emptyPermit('P1')];
  assert.ok(buildPermitRegister(f, TODAY, AT).errors.some((e) => /unique/.test(e.message)));
  const g = emptyPermitForm();
  g.permits = Array.from({ length: MAX_ROWS.permits + 1 }, (_, i) => emptyPermit(`P${i + 1}`));
  assert.ok(buildPermitRegister(g, TODAY, AT).errors.some((e) => e.field === 'permits'));
});

test('normalisation trims text and writes numbers in canonical form', () => {
  const f = fullForm();
  f.parameters[0].limit = ' 0100.50 ';
  f.parameters[0].monitoring_days = '030';
  f.permits[0].reference = '  SYN-001 ';
  const { inputs, errors } = normalisePermitForm(f);
  assert.deepEqual(errors, []);
  assert.equal(inputs.parameters[0].limit, '100.5');
  assert.equal(inputs.parameters[0].monitoring_days, '30');
  assert.equal(inputs.permits[0].reference, 'SYN-001');
});

test('reminders: renewal start, planned date, expiry, open action and monitoring; none in the past', () => {
  const f = fullForm();
  f.permits[0].renewal_target_date = '2026-03-10';
  f.actions[0].due_date = '2026-03-05';
  f.measurements[0].date = '2026-02-20';
  const reg = buildPermitRegister(f, '2026-03-01', AT);
  const kinds = reg.reminders.map((r) => r.kind);
  assert.deepEqual(kinds, ['ACTION_DUE', 'RENEWAL_TARGET', 'MONITORING_DUE', 'EXPIRY']);
  assert.ok(!kinds.includes('RENEWAL_START'), 'renewal start 2026-01-30 is in the past');
  assert.ok(reg.reminders.every((r) => r.date >= '2026-03-01'));
  const early = buildPermitRegister(f, '2026-01-01', AT);
  assert.ok(early.reminders.some((r) => r.kind === 'RENEWAL_START' && r.date === '2026-01-30'));
  assert.equal(reg.reminders.find((r) => r.kind === 'MONITORING_DUE')?.date, '2026-03-22');
  f.measurements[0].date = '2026-01-01';
  assert.ok(!buildPermitRegister(f, '2026-03-01', AT).reminders.some((r) => r.kind === 'MONITORING_DUE'), 'an overdue measurement is not a future reminder');
});

test('ics: one VEVENT per reminder, all-day, CRLF, no network content, escaped and folded', () => {
  const f = fullForm();
  f.permits[0].reference = 'A,B;C\\D\nBEGIN:VEVENT';
  f.permits[0].valid_to = '2026-12-31';
  const reg = buildPermitRegister(f, '2026-01-01', AT);
  const ics = exportPermitIcs(reg);
  const unfolded = ics.replace(/\r\n /g, '');
  const events = (unfolded.match(/\r\nBEGIN:VEVENT\r\n/g) ?? []).length;
  assert.equal(events, reg.reminders.length);
  assert.ok(events >= 2);
  assert.equal((unfolded.match(/\r\nEND:VEVENT\r\n/g) ?? []).length, events);
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261231'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20270101'));
  assert.ok(ics.includes('DTSTAMP:20260301T102030Z'));
  assert.equal(/https?:|ftp:|ATTACH|URL[:;]|ATTENDEE|ORGANIZER|VALARM/i.test(ics), false);
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, `long line: ${line}`);
  assert.ok(unfolded.includes('A\\,B\\;C\\\\D\\nBEGIN:VEVENT'));
});

test('ics: no reminders gives a valid empty calendar', () => {
  const ics = exportPermitIcs(buildPermitRegister(emptyPermitForm(), TODAY, AT));
  assert.equal(ics.includes('BEGIN:VEVENT'), false);
  assert.ok(ics.includes('END:VCALENDAR'));
});

test('ics output is deterministic for the same inputs', () => {
  assert.equal(exportPermitIcs(buildPermitRegister(fullForm(), '2026-01-01', AT)), exportPermitIcs(buildPermitRegister(fullForm(), '2026-01-01', AT)));
});

test('csv: formula guard on typed text, UNKNOWN as text, header per table', () => {
  const f = fullForm();
  f.permits[0].authority = '=HYPERLINK("http://x")';
  f.permits[0].reference = '+1';
  f.permits[0].facility = '-2';
  f.permits[0].notes = '@SUM(A1)';
  f.conditions[0].text = '\t=cmd';
  f.actions[0].description = '=1+1';
  f.measurements[0].lab_ref = '=A1';
  f.measurements[0].value = '-5';
  const reg = buildPermitRegister(f, TODAY, AT);
  const permits = exportPermitCsv(reg, 'permits');
  assert.ok(permits.includes(`"'=HYPERLINK(""http://x"")"`));
  assert.ok(permits.includes(`'+1`));
  assert.ok(permits.includes(`'-2`));
  assert.ok(permits.includes(`'@SUM(A1)`));
  assert.ok(exportPermitCsv(reg, 'conditions').includes(`'=cmd`));
  assert.ok(exportPermitCsv(reg, 'actions').includes(`'=1+1`));
  const meas = exportPermitCsv(reg, 'measurements');
  assert.ok(meas.includes(`'=A1`));
  assert.ok(meas.includes(',-5,'), 'a canonical negative number is kept as a number');
  for (const table of ['permits', 'conditions', 'parameters', 'measurements', 'actions', 'checklist', 'reminders'] as const) {
    const csv = exportPermitCsv(reg, table);
    assert.ok(csv.endsWith('\r\n'));
    assert.ok(csv.split('\r\n')[0].length > 0);
  }
});

test('csv: formula text cannot be smuggled through the ICS-style reminder title', () => {
  const f = fullForm();
  f.permits[0].reference = '=EVIL()';
  f.permits[0].valid_to = '2026-12-31';
  const reg = buildPermitRegister(f, TODAY, AT);
  const csv = exportPermitCsv(reg, 'reminders');
  for (const line of csv.split('\r\n').slice(1).filter(Boolean)) {
    assert.equal(/(^|,)"?[=+@\t-]/.test(line.replace(/^[^,]*,[^,]*,[^,]*,/, '')), false, line);
  }
});

test('json round trip keeps every entry and the hash', () => {
  const reg = buildPermitRegister(fullForm(), TODAY, AT);
  const json = exportPermitJson(reg);
  const record = JSON.parse(json);
  assert.equal(record.schemaVersion, PERMIT_SCHEMA_VERSION);
  assert.deepEqual(record.limits, PERMIT_LIMITS_TEXT);
  const out = parsePermitImport(json);
  assert.ok(out.ok);
  if (out.ok) {
    assert.deepEqual(out.form, reg.inputs);
    assert.equal(buildPermitRegister(out.form, TODAY, AT).inputsHash, reg.inputsHash);
  }
  const empty = parsePermitImport(exportPermitJson(buildPermitRegister(emptyPermitForm(), TODAY, AT)));
  assert.ok(empty.ok);
});

test('json holds no secrets or personal fields beyond what was typed', () => {
  const json = exportPermitJson(buildPermitRegister(fullForm(), TODAY, AT));
  assert.equal(/password|token|secret|apikey|cookie/i.test(json), false);
});

const tampered = (change: (rec: any) => void): string => {
  const rec = JSON.parse(exportPermitJson(buildPermitRegister(fullForm(), TODAY, AT)));
  change(rec);
  return JSON.stringify(rec);
};
const rejects = (text: string, pattern: RegExp): void => {
  const out = parsePermitImport(text);
  assert.equal(out.ok, false);
  if (!out.ok) assert.match(out.message, pattern);
};

test('import rejects: not JSON, wrong schema, too large, unknown fields, bad values, hash mismatch', () => {
  rejects('not json', /not valid JSON/);
  rejects('[]', /not a gl-permit-register\/1 record/);
  rejects(tampered((r) => { r.schemaVersion = 'gl-permit-register/2'; }), /not a gl-permit-register\/1 record/);
  rejects(' '.repeat(MAX_IMPORT_CHARS + 1), /larger than/);
  rejects(tampered((r) => { r.extra = 1; }), /file\.extra/);
  rejects(tampered((r) => { r.inputs.extra = []; }), /inputs\.extra/);
  rejects(tampered((r) => { r.inputs.permits[0].limit_hint = 'x'; }), /limit_hint/);
  rejects(tampered((r) => { r.inputs.parameters[0].default_limit = '5'; }), /default_limit/);
  rejects(tampered((r) => { delete r.inputs.measurements; }), /inputs\.measurements/);
  rejects(tampered((r) => { r.inputs.permits[0].valid_to = '2026-02-31'; }), /real date/);
  rejects(tampered((r) => { r.inputs.measurements[0].value = 'abc'; }), /plain digits/);
  rejects(tampered((r) => { r.inputs.measurements[0].parameter_id = 'R9'; }), /choose the parameter/);
  rejects(tampered((r) => { r.inputs.permits[0].evidence_status = 'certified'; }), /supported choices/);
  rejects(tampered((r) => { r.inputs.permits[0].authority = 5; }), /must be text/);
  rejects(tampered((r) => { r.inputs.checklist[0].done = 'yes'; }), /true or false/);
  rejects(tampered((r) => { r.inputs.permits[0].id = 'bad id!'; }), /letters, digits/);
  rejects(tampered((r) => { r.inputs.permits[0].authority = 'x'.repeat(500); }), /longer than/);
  rejects(tampered((r) => { r.inputs.permits = Array.from({ length: 51 }, (_, i) => ({ id: `P${i}` })); }), /at most 50 rows/);
  rejects(tampered((r) => { r.inputs.permits[0] = 'text'; }), /must be an object/);
  rejects(tampered((r) => { r.inputs.permits[0].authority = 'Edited Board'; }), /does not match/);
  rejects(tampered((r) => { r.inputsHash = '0'.repeat(64); }), /does not match/);
  rejects(tampered((r) => { r.inputs.parameters[0].limit = '1'.repeat(16); }), /digits before the decimal point/);
});

test('import ignores the stored summary and rebuilds it', () => {
  const out = parsePermitImport(tampered((r) => { r.summary = { exceedances: 0 }; }));
  assert.ok(out.ok);
  if (out.ok) assert.equal(buildPermitRegister(out.form, TODAY, AT).summary.exceedances, 1);
});

test('the register is deterministic: same inputs and dates give the same bytes', () => {
  const a = exportPermitJson(buildPermitRegister(fullForm(), TODAY, AT));
  const b = exportPermitJson(buildPermitRegister(fullForm(), TODAY, AT));
  assert.equal(a, b);
  assert.notEqual(buildPermitRegister(fullForm(), TODAY, AT).inputsHash, buildPermitRegister({ ...fullForm(), checklist: [] }, TODAY, AT).inputsHash);
});

test('wording: banned words are absent from fixed text, field text and starter steps; the detector works', () => {
  const texts = [
    ...PERMIT_LIMITS_TEXT,
    ...STARTER_CHECKLIST,
    ...[PERMIT_FIELDS, CONDITION_FIELDS, PARAMETER_FIELDS, MEASUREMENT_FIELDS, ACTION_FIELDS, CHECKLIST_FIELDS].flat().flatMap((f) => [f.label, f.help, f.collect, ...(f.options ?? []).map((o) => o.label)]),
  ];
  for (const t of texts) {
    assert.deepEqual(findPermitBannedWords(t), [], t);
    assert.equal(/[\u2014\u2013]/.test(t), false, `dash in: ${t}`);
  }
  assert.deepEqual(findPermitBannedWords('The site is compliant and certified, net zero, audit'), ['compliant', 'certified', 'net zero', 'audit']);
  assert.ok(PERMIT_LIMITS_TEXT.some((t) => /not legal advice/.test(t)));
  assert.ok(PERMIT_LIMITS_TEXT.some((t) => /acceptance from, any authority/.test(t)));
});

test('the library holds no default limit, validity period or category rule', () => {
  const src = readFileSync(new URL('../../src/lib/greenLedger/permits.ts', import.meta.url), 'utf8') + readFileSync(new URL('../../src/lib/greenLedger/permitFields.ts', import.meta.url), 'utf8');
  assert.equal(/\b(Red|Orange|White) category|five years|5 years|10 years|15 years/i.test(src), false);
  assert.equal(/\bfetch\b|localStorage|sessionStorage|XMLHttpRequest|Date\.now|new Date\(\)/.test(src), false);
});

test('starter checklist is neutral: no number of days, no legal duty', () => {
  assert.ok(STARTER_CHECKLIST.length >= 4);
  for (const s of STARTER_CHECKLIST) {
    assert.equal(/\d|must|required|legally|law\b|penalt|fine\b/i.test(s), false, s);
  }
});
