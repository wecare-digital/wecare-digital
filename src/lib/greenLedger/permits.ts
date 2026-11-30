// Permit and renewal tracker (GL-S03, GL-S04): a personal register of permits, limits, measurements and actions.
// Every date, limit, condition and value comes from the user's own entries. The tool holds no limit, no validity
// period, no category rule and no renewal rule, and it says nothing about whether a site is within a permit.
// A blank entry is UNKNOWN, never zero. Pure functions of the form text and an injected "today" date.
// No network, no storage, no clock (the caller supplies today and generatedAt).
import * as D from './decimal.ts';
import {
  bad,
  choiceField,
  csvCell,
  ImportError,
  isRecord,
  MAX_IMPORT_CHARS,
  numberField,
  textField,
} from './exports.ts';
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH } from './fields.ts';
import { ACTION_STATUS_OPTIONS, EVIDENCE_OPTIONS, LIMIT_TYPE_OPTIONS } from './permitFields.ts';
import { PRODUCT_NAME } from './productName.ts';
import { BANNED_WORD_PATTERNS } from './report.ts';
import { CBAM_EXTRA_BANNED } from './cbam.ts';
import { hashCanonical } from './sha256.ts';

export const PERMIT_SCHEMA_VERSION = 'gl-permit-register/1';
export const PERMIT_TRACKER_VERSION = '1.0.0';

export const MAX_ROWS = {
  permits: 50,
  conditions: 200,
  parameters: 100,
  measurements: 500,
  actions: 200,
  checklist: 300,
} as const;

/** Fixed wording shown with the register, in the exports and on the page. */
export const PERMIT_LIMITS_TEXT: readonly string[] = [
  'This is your own record of permits and dates. It is not legal advice.',
  'It is not a statement by, or an acceptance from, any authority. It does not say that a permit is valid, renewed or needed.',
  'Every date, limit, condition and measurement is exactly as you typed it. The tool supplies no limits, no validity periods and no renewal rules.',
  'A blank entry is UNKNOWN, never zero and never fine. A comparison with a limit is UNKNOWN unless the limit, its kind, the value and matching units are all entered.',
  'A value under your entered limit means only that your two numbers compare that way. It does not say the site is within its permit.',
  'Dates are counted as calendar days from the date shown as today, with no time zone shift. Reminders are worked out in your browser. The calendar file holds no links and nothing is sent anywhere.',
];

// ---------------------------------------------------------------- form state

export interface PermitRow {
  id: string;
  authority: string;
  authority_type: string;
  facility: string;
  permit_type: string;
  reference: string;
  issue_date: string;
  valid_from: string;
  valid_to: string;
  renewal_lead_days: string;
  renewal_target_date: string;
  evidence_status: string;
  notes: string;
}

export interface ConditionRow {
  id: string;
  permit_id: string;
  text: string;
  evidence_status: string;
}

export interface ParameterRow {
  id: string;
  permit_id: string;
  name: string;
  unit: string;
  limit_type: string;
  limit: string;
  limit_basis: string;
  monitoring_days: string;
}

export interface MeasurementRow {
  id: string;
  parameter_id: string;
  date: string;
  value: string;
  unit: string;
  lab_ref: string;
  evidence_status: string;
}

export interface ActionRow {
  id: string;
  measurement_id: string;
  description: string;
  owner: string;
  due_date: string;
  status: string;
}

export interface ChecklistRow {
  id: string;
  permit_id: string;
  text: string;
  done: boolean;
}

export interface PermitForm {
  permits: PermitRow[];
  conditions: ConditionRow[];
  parameters: ParameterRow[];
  measurements: MeasurementRow[];
  actions: ActionRow[];
  checklist: ChecklistRow[];
}

export type TableName = keyof PermitForm;
export const TABLE_PREFIX: Record<TableName, string> = { permits: 'P', conditions: 'C', parameters: 'R', measurements: 'M', actions: 'A', checklist: 'K' };

export const emptyPermit = (id: string): PermitRow => ({ id, authority: '', authority_type: '', facility: '', permit_type: '', reference: '', issue_date: '', valid_from: '', valid_to: '', renewal_lead_days: '', renewal_target_date: '', evidence_status: '', notes: '' });
export const emptyCondition = (id: string): ConditionRow => ({ id, permit_id: '', text: '', evidence_status: '' });
export const emptyParameter = (id: string): ParameterRow => ({ id, permit_id: '', name: '', unit: '', limit_type: '', limit: '', limit_basis: '', monitoring_days: '' });
export const emptyMeasurement = (id: string): MeasurementRow => ({ id, parameter_id: '', date: '', value: '', unit: '', lab_ref: '', evidence_status: '' });
export const emptyAction = (id: string): ActionRow => ({ id, measurement_id: '', description: '', owner: '', due_date: '', status: '' });
export const emptyChecklistRow = (id: string, permit_id: string = '', text: string = ''): ChecklistRow => ({ id, permit_id, text, done: false });

export const emptyPermitForm = (): PermitForm => ({ permits: [], conditions: [], parameters: [], measurements: [], actions: [], checklist: [] });

export const nextRowId = (table: TableName, rows: readonly { id: string }[]): string => {
  const used = new Set(rows.map((r) => r.id));
  const prefix = TABLE_PREFIX[table];
  for (let n = 1; n <= MAX_ROWS[table] + 1; n += 1) {
    if (!used.has(`${prefix}${n}`)) {
      return `${prefix}${n}`;
    }
  }
  return `${prefix}${rows.length + 1}`;
};

// ---------------------------------------------------------------- dates (no time zone)

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86400000;

/** Days since 1970-01-01 for a real calendar date written YYYY-MM-DD, or null. Pure calendar arithmetic in UTC. */
export const parseIsoDate = (text: string): number | null => {
  const m = DATE_PATTERN.exec(text);
  if (m === null) {
    return null;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const dt = new Date(ms);
  if (y < 1900 || y > 2200 || dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return ms / DAY_MS;
};

export const formatDayNumber = (day: number): string => {
  const dt = new Date(day * DAY_MS);
  const p = (n: number, w: number): string => String(n).padStart(w, '0');
  return `${p(dt.getUTCFullYear(), 4)}-${p(dt.getUTCMonth() + 1, 2)}-${p(dt.getUTCDate(), 2)}`;
};

/** Add whole days to a YYYY-MM-DD date. Returns null when the date is not a real date. */
export const addDays = (iso: string, days: number): string | null => {
  const n = parseIsoDate(iso);
  return n === null ? null : formatDayNumber(n + days);
};

/** Whole days from a to b (b minus a), or null if either is not a real date. */
export const daysBetween = (a: string, b: string): number | null => {
  const x = parseIsoDate(a);
  const y = parseIsoDate(b);
  return x === null || y === null ? null : y - x;
};

// ---------------------------------------------------------------- derivations

export type RenewalState = 'UNKNOWN' | 'NOT_OPEN' | 'DUE' | 'OVERDUE' | 'EXPIRED';

export const RENEWAL_STATE_TEXT: Record<RenewalState, string> = {
  UNKNOWN: 'UNKNOWN',
  NOT_OPEN: 'Renewal window not open yet',
  DUE: 'Renewal due: window open',
  OVERDUE: 'Renewal overdue against your own target date',
  EXPIRED: 'Past the end date you entered',
};

export interface RenewalView {
  state: RenewalState;
  /** Whole days from today to the end date. Negative after the end date. null when the end date is not entered. */
  days_to_expiry: number | null;
  /** valid_to minus the lead time you entered. null when either is missing. */
  renewal_start: string | null;
  reason: string;
}

/**
 * Renewal state from the user's own dates.
 * EXPIRED: today is after valid_to. OVERDUE: today is after your target date and not after valid_to.
 * NOT_OPEN: today is before valid_to minus the lead time. DUE: from that day to valid_to, both included.
 * UNKNOWN: valid_to missing, or the lead time missing when no earlier rule applies.
 */
export const renewalState = (p: Pick<PermitRow, 'valid_to' | 'renewal_lead_days' | 'renewal_target_date'>, today: string): RenewalView => {
  const t = parseIsoDate(today);
  const end = parseIsoDate(p.valid_to);
  if (t === null) {
    return { state: 'UNKNOWN', days_to_expiry: null, renewal_start: null, reason: 'Today is not a valid date.' };
  }
  if (end === null) {
    return { state: 'UNKNOWN', days_to_expiry: null, renewal_start: null, reason: 'Valid to is not entered.' };
  }
  const days = end - t;
  const lead = /^\d+$/.test(p.renewal_lead_days) ? Number(p.renewal_lead_days) : null;
  const start = lead === null ? null : formatDayNumber(end - lead);
  if (days < 0) {
    return { state: 'EXPIRED', days_to_expiry: days, renewal_start: start, reason: 'Today is after the end date you entered.' };
  }
  const target = parseIsoDate(p.renewal_target_date);
  if (target !== null && t > target) {
    return { state: 'OVERDUE', days_to_expiry: days, renewal_start: start, reason: 'Today is after the renewal date you planned.' };
  }
  if (lead === null) {
    return { state: 'UNKNOWN', days_to_expiry: days, renewal_start: null, reason: 'Renewal lead time is not entered.' };
  }
  return t < end - lead
    ? { state: 'NOT_OPEN', days_to_expiry: days, renewal_start: start, reason: 'Today is before the start of your renewal window.' }
    : { state: 'DUE', days_to_expiry: days, renewal_start: start, reason: 'Today is inside your renewal window.' };
};

export type LimitResult = 'EXCEEDS' | 'NOT_EXCEEDED' | 'UNKNOWN';

export interface LimitView {
  result: LimitResult;
  reason: string;
}

/**
 * Compare a measurement with the user's own limit. Units must be written exactly alike (after trimming).
 * Maximum: EXCEEDS when value is greater than the limit. Minimum: EXCEEDS when value is less than the limit.
 * A value equal to the limit is NOT_EXCEEDED. Anything missing gives UNKNOWN, never a pass.
 */
export const compareToLimit = (
  param: Pick<ParameterRow, 'limit' | 'limit_type' | 'unit'> | undefined,
  m: Pick<MeasurementRow, 'value' | 'unit'>,
): LimitView => {
  if (param === undefined) {
    return { result: 'UNKNOWN', reason: 'The parameter is not entered.' };
  }
  const missing: string[] = [];
  if (param.limit.trim() === '') missing.push('limit');
  if (param.limit_type === '') missing.push('kind of limit');
  if (param.unit.trim() === '') missing.push('unit of the limit');
  if (m.value.trim() === '') missing.push('measured value');
  if (m.unit.trim() === '') missing.push('unit of the measured value');
  if (missing.length > 0) {
    return { result: 'UNKNOWN', reason: `Not entered: ${missing.join(', ')}.` };
  }
  if (param.unit.trim() !== m.unit.trim()) {
    return { result: 'UNKNOWN', reason: 'The units are written differently, so the numbers are not compared.' };
  }
  if (!D.isDecimalText(param.limit.trim()) || !D.isDecimalText(m.value.trim())) {
    return { result: 'UNKNOWN', reason: 'The limit or the value is not a plain number.' };
  }
  const lim = D.parseDecimal(param.limit.trim());
  const val = D.parseDecimal(m.value.trim());
  const c = D.compare(val, lim);
  const over = param.limit_type === 'maximum' ? c > 0 : c < 0;
  return over
    ? { result: 'EXCEEDS', reason: `Value is ${param.limit_type === 'maximum' ? 'above' : 'below'} the ${param.limit_type} you entered.` }
    : { result: 'NOT_EXCEEDED', reason: c === 0 ? 'Value equals the limit you entered.' : `Value is on the allowed side of the ${param.limit_type} you entered.` };
};

export type MonitoringState = 'UNKNOWN' | 'NO_MEASUREMENT' | 'ON_TIME' | 'OVERDUE';

export interface MonitoringView {
  state: MonitoringState;
  last_date: string | null;
  next_due: string | null;
  reason: string;
}

/** Monitoring against the interval you entered. Only measurements dated on or before today count. */
export const monitoringState = (param: Pick<ParameterRow, 'id' | 'monitoring_days'>, measurements: readonly Pick<MeasurementRow, 'parameter_id' | 'date'>[], today: string): MonitoringView => {
  const t = parseIsoDate(today);
  if (!/^\d+$/.test(param.monitoring_days) || t === null) {
    return { state: 'UNKNOWN', last_date: null, next_due: null, reason: 'Monitoring interval is not entered.' };
  }
  const days = measurements
    .filter((m) => m.parameter_id === param.id)
    .map((m) => parseIsoDate(m.date))
    .filter((n): n is number => n !== null && n <= t);
  if (days.length === 0) {
    return { state: 'NO_MEASUREMENT', last_date: null, next_due: null, reason: 'No measurement dated on or before today is entered.' };
  }
  const last = Math.max(...days);
  const due = last + Number(param.monitoring_days);
  return {
    state: t > due ? 'OVERDUE' : 'ON_TIME',
    last_date: formatDayNumber(last),
    next_due: formatDayNumber(due),
    reason: t > due ? 'The next measurement date you set has passed.' : 'The next measurement date you set has not passed.',
  };
};

// ---------------------------------------------------------------- normalise and validate

export interface PermitError {
  field: string;
  message: string;
}

const MAX_DIGITS = 15;
const trim = (s: string): string => s.trim();
const oneOf = (value: string, options: readonly { value: string }[]): boolean => options.some((o) => o.value === value);

const decimalText = (raw: string): { text: string } | { error: string } => {
  const t = trim(raw);
  if (t === '') {
    return { text: '' };
  }
  if (!D.isDecimalText(t)) {
    return { error: 'must be plain digits with an optional minus sign and decimal point, for example 12.5' };
  }
  const whole = /^-?(\d+)/.exec(t);
  if (whole !== null && whole[1].replace(/^0+(?=\d)/, '').length > MAX_DIGITS) {
    return { error: `must have at most ${MAX_DIGITS} digits before the decimal point` };
  }
  return { text: D.toString(D.parseDecimal(t)) };
};

const daysText = (raw: string): { text: string } | { error: string } => {
  const t = trim(raw);
  if (t === '') {
    return { text: '' };
  }
  if (!/^\d{1,4}$/.test(t)) {
    return { error: 'must be a whole number of days from 0 to 9999' };
  }
  return { text: String(Number(t)) };
};

export interface NormalisedForm {
  inputs: PermitForm;
  errors: PermitError[];
}

/** Trim text, make numbers canonical and check every entry. Entries that cannot be read are errors, never guessed. */
export const normalisePermitForm = (form: PermitForm): NormalisedForm => {
  const errors: PermitError[] = [];
  const err = (field: string, message: string): void => {
    errors.push({ field, message });
  };

  const dateOf = (key: string, name: string, raw: string): string => {
    const t = trim(raw);
    if (t !== '' && parseIsoDate(t) === null) {
      err(key, `${name} must be a real date written YYYY-MM-DD.`);
    }
    return t;
  };
  const daysOf = (key: string, name: string, raw: string): string => {
    const r = daysText(raw);
    if ('error' in r) {
      err(key, `${name} ${r.error}.`);
      return trim(raw);
    }
    return r.text;
  };
  const decOf = (key: string, name: string, raw: string): string => {
    const r = decimalText(raw);
    if ('error' in r) {
      err(key, `${name} ${r.error}.`);
      return trim(raw);
    }
    return r.text;
  };
  const choiceOf = (key: string, name: string, raw: string, options: readonly { value: string }[]): string => {
    if (!oneOf(raw, options)) {
      err(key, `${name} is not one of the choices.`);
    }
    return raw;
  };
  const textOf = (key: string, name: string, raw: string, max: number): string => {
    const t = trim(raw);
    if (t.length > max) {
      err(key, `${name} is longer than ${max} characters.`);
    }
    return t;
  };
  const uniqueIds = (table: TableName, rows: readonly { id: string }[]): void => {
    if (rows.length > MAX_ROWS[table]) {
      err(table, `There are more than ${MAX_ROWS[table]} rows in ${table}.`);
    }
    const seen = new Set<string>();
    for (const r of rows) {
      if (!/^[A-Za-z0-9_-]{1,20}$/.test(r.id) || seen.has(r.id)) {
        err(`${table}.${r.id}.id`, 'Row ids must be unique and may hold letters, digits, - and _.');
      }
      seen.add(r.id);
    }
  };

  const permits: PermitRow[] = form.permits.map((p) => {
    const k = (f: string): string => `permits.${p.id}.${f}`;
    const row: PermitRow = {
      id: p.id,
      authority: textOf(k('authority'), 'Issuing authority', p.authority, MAX_NAME_LENGTH),
      authority_type: textOf(k('authority_type'), 'Type of authority', p.authority_type, MAX_NAME_LENGTH),
      facility: textOf(k('facility'), 'Facility or site', p.facility, MAX_NAME_LENGTH),
      permit_type: textOf(k('permit_type'), 'Permit or consent type', p.permit_type, MAX_NAME_LENGTH),
      reference: textOf(k('reference'), 'Permit reference number', p.reference, MAX_NAME_LENGTH),
      issue_date: dateOf(k('issue_date'), 'Issue date', p.issue_date),
      valid_from: dateOf(k('valid_from'), 'Valid from', p.valid_from),
      valid_to: dateOf(k('valid_to'), 'Valid to', p.valid_to),
      renewal_lead_days: daysOf(k('renewal_lead_days'), 'Renewal lead time', p.renewal_lead_days),
      renewal_target_date: dateOf(k('renewal_target_date'), 'Date you plan to submit the renewal', p.renewal_target_date),
      evidence_status: choiceOf(k('evidence_status'), 'Permit document', p.evidence_status, EVIDENCE_OPTIONS),
      notes: textOf(k('notes'), 'Notes', p.notes, MAX_NOTE_LENGTH),
    };
    const from = parseIsoDate(row.valid_from);
    const to = parseIsoDate(row.valid_to);
    if (from !== null && to !== null && from > to) {
      err(k('valid_to'), 'Valid to must not be before Valid from.');
    }
    return row;
  });
  const permitIds = new Set(permits.map((p) => p.id));

  const conditions: ConditionRow[] = form.conditions.map((c) => {
    const k = (f: string): string => `conditions.${c.id}.${f}`;
    if (!permitIds.has(c.permit_id)) err(k('permit_id'), 'Condition: choose the permit it belongs to.');
    return {
      id: c.id,
      permit_id: c.permit_id,
      text: textOf(k('text'), 'Condition text', c.text, MAX_NOTE_LENGTH),
      evidence_status: choiceOf(k('evidence_status'), 'Record for this condition', c.evidence_status, EVIDENCE_OPTIONS),
    };
  });

  const parameters: ParameterRow[] = form.parameters.map((p) => {
    const k = (f: string): string => `parameters.${p.id}.${f}`;
    if (!permitIds.has(p.permit_id)) err(k('permit_id'), 'Parameter: choose the permit that sets the limit.');
    return {
      id: p.id,
      permit_id: p.permit_id,
      name: textOf(k('name'), 'Parameter name', p.name, MAX_NAME_LENGTH),
      unit: textOf(k('unit'), 'Unit of the limit', p.unit, 20),
      limit_type: choiceOf(k('limit_type'), 'Kind of limit', p.limit_type, LIMIT_TYPE_OPTIONS),
      limit: decOf(k('limit'), 'Limit', p.limit),
      limit_basis: textOf(k('limit_basis'), 'Limit basis', p.limit_basis, MAX_NOTE_LENGTH),
      monitoring_days: daysOf(k('monitoring_days'), 'Monitoring interval', p.monitoring_days),
    };
  });
  const parameterIds = new Set(parameters.map((p) => p.id));

  const measurements: MeasurementRow[] = form.measurements.map((m) => {
    const k = (f: string): string => `measurements.${m.id}.${f}`;
    if (!parameterIds.has(m.parameter_id)) err(k('parameter_id'), 'Measurement: choose the parameter it is for.');
    return {
      id: m.id,
      parameter_id: m.parameter_id,
      date: dateOf(k('date'), 'Measurement date', m.date),
      value: decOf(k('value'), 'Measured value', m.value),
      unit: textOf(k('unit'), 'Unit of the measured value', m.unit, 20),
      lab_ref: textOf(k('lab_ref'), 'Lab or evidence reference', m.lab_ref, MAX_NAME_LENGTH),
      evidence_status: choiceOf(k('evidence_status'), 'Record for this measurement', m.evidence_status, EVIDENCE_OPTIONS),
    };
  });
  const measurementIds = new Set(measurements.map((m) => m.id));

  const actions: ActionRow[] = form.actions.map((a) => {
    const k = (f: string): string => `actions.${a.id}.${f}`;
    if (!measurementIds.has(a.measurement_id)) err(k('measurement_id'), 'Action: choose the measurement it responds to.');
    return {
      id: a.id,
      measurement_id: a.measurement_id,
      description: textOf(k('description'), 'Action', a.description, MAX_NOTE_LENGTH),
      owner: textOf(k('owner'), 'Owner', a.owner, MAX_NAME_LENGTH),
      due_date: dateOf(k('due_date'), 'Due date', a.due_date),
      status: choiceOf(k('status'), 'Action status', a.status, ACTION_STATUS_OPTIONS),
    };
  });

  const checklist: ChecklistRow[] = form.checklist.map((c) => {
    const k = (f: string): string => `checklist.${c.id}.${f}`;
    if (!permitIds.has(c.permit_id)) err(k('permit_id'), 'Renewal step: choose the permit it is for.');
    return { id: c.id, permit_id: c.permit_id, text: textOf(k('text'), 'Renewal step', c.text, MAX_NOTE_LENGTH), done: c.done === true };
  });

  uniqueIds('permits', permits);
  uniqueIds('conditions', conditions);
  uniqueIds('parameters', parameters);
  uniqueIds('measurements', measurements);
  uniqueIds('actions', actions);
  uniqueIds('checklist', checklist);

  return { inputs: { permits, conditions, parameters, measurements, actions, checklist }, errors };
};

// ---------------------------------------------------------------- register

export interface PermitView {
  row: PermitRow;
  renewal: RenewalView;
}

export interface ParameterView {
  row: ParameterRow;
  monitoring: MonitoringView;
}

export interface MeasurementView {
  row: MeasurementRow;
  parameter_name: string;
  limit: LimitView;
  action_ids: string[];
}

export interface ActionView {
  row: ActionRow;
  /** Open, closed, or UNKNOWN when the status is not entered. */
  status_text: string;
  overdue: boolean | null;
}

export type ReminderKind = 'RENEWAL_START' | 'RENEWAL_TARGET' | 'EXPIRY' | 'ACTION_DUE' | 'MONITORING_DUE';

export interface Reminder {
  date: string;
  kind: ReminderKind;
  ref_id: string;
  title: string;
}

export interface PermitSummary {
  permits: number;
  expired: number;
  due: number;
  overdue: number;
  not_open: number;
  unknown_renewal: number;
  exceedances: number;
  unknown_comparisons: number;
  monitoring_overdue: number;
  open_actions: number;
  actions_overdue: number;
  exceedances_without_action: number;
  evidence_missing: number;
}

export interface PermitRegister {
  errors: PermitError[];
  inputs: PermitForm;
  inputsHash: string;
  registerId: string;
  generatedAt: string;
  today: string;
  permits: PermitView[];
  parameters: ParameterView[];
  measurements: MeasurementView[];
  actions: ActionView[];
  reminders: Reminder[];
  summary: PermitSummary;
  statusText: string;
}

export const permitLabel = (p: PermitRow): string => {
  const name = p.reference || p.permit_type || p.authority;
  return name === '' ? `Permit ${p.id} (no details yet)` : `Permit ${p.id}: ${name}`;
};

const REMINDER_TITLES: Record<ReminderKind, string> = {
  RENEWAL_START: 'Renewal window starts',
  RENEWAL_TARGET: 'Planned renewal submission date',
  EXPIRY: 'End date of permit',
  ACTION_DUE: 'Action due',
  MONITORING_DUE: 'Next measurement due',
};

const hashInputs = (inputs: PermitForm): string => hashCanonical(inputs);

/** Build the register. The caller passes today (YYYY-MM-DD) and generatedAt (ISO time). Nothing reads a clock. */
export const buildPermitRegister = (form: PermitForm, today: string, generatedAt: string): PermitRegister => {
  const { inputs, errors } = normalisePermitForm(form);
  if (parseIsoDate(today) === null) {
    errors.push({ field: 'today', message: 'Today is not a valid date.' });
  }
  const inputsHash = hashInputs(inputs);

  const permits: PermitView[] = inputs.permits.map((row) => ({ row, renewal: renewalState(row, today) }));
  const parameters: ParameterView[] = inputs.parameters.map((row) => ({ row, monitoring: monitoringState(row, inputs.measurements, today) }));
  const measurements: MeasurementView[] = inputs.measurements.map((row) => {
    const p = inputs.parameters.find((x) => x.id === row.parameter_id);
    return {
      row,
      parameter_name: p ? p.name || `Parameter ${p.id}` : '',
      limit: compareToLimit(p, row),
      action_ids: inputs.actions.filter((a) => a.measurement_id === row.id).map((a) => a.id),
    };
  });
  const actions: ActionView[] = inputs.actions.map((row) => {
    const due = parseIsoDate(row.due_date);
    const t = parseIsoDate(today);
    return {
      row,
      status_text: row.status === 'open' ? 'Open' : row.status === 'closed' ? 'Closed' : 'UNKNOWN',
      overdue: row.status === 'open' && due !== null && t !== null ? t > due : null,
    };
  });

  const reminders: Reminder[] = [];
  const t = parseIsoDate(today);
  const push = (date: string | null, kind: ReminderKind, ref_id: string, subject: string): void => {
    if (date !== null && t !== null && (parseIsoDate(date) ?? -1) >= t) {
      reminders.push({ date, kind, ref_id, title: `${REMINDER_TITLES[kind]}: ${subject}` });
    }
  };
  for (const p of permits) {
    const subject = permitLabel(p.row);
    push(p.renewal.renewal_start, 'RENEWAL_START', p.row.id, subject);
    push(p.row.renewal_target_date || null, 'RENEWAL_TARGET', p.row.id, subject);
    push(p.row.valid_to || null, 'EXPIRY', p.row.id, subject);
  }
  for (const a of actions) {
    if (a.row.status === 'open') push(a.row.due_date || null, 'ACTION_DUE', a.row.id, a.row.description || `Action ${a.row.id}`);
  }
  for (const pv of parameters) {
    if (pv.monitoring.state === 'ON_TIME') push(pv.monitoring.next_due, 'MONITORING_DUE', pv.row.id, pv.row.name || `Parameter ${pv.row.id}`);
  }
  reminders.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.kind !== b.kind ? (a.kind < b.kind ? -1 : 1) : a.ref_id < b.ref_id ? -1 : a.ref_id > b.ref_id ? 1 : 0));

  const count = (state: RenewalState): number => permits.filter((p) => p.renewal.state === state).length;
  const exceed = measurements.filter((m) => m.limit.result === 'EXCEEDS');
  const summary: PermitSummary = {
    permits: permits.length,
    expired: count('EXPIRED'),
    due: count('DUE'),
    overdue: count('OVERDUE'),
    not_open: count('NOT_OPEN'),
    unknown_renewal: count('UNKNOWN'),
    exceedances: exceed.length,
    unknown_comparisons: measurements.filter((m) => m.limit.result === 'UNKNOWN').length,
    monitoring_overdue: parameters.filter((p) => p.monitoring.state === 'OVERDUE').length,
    open_actions: actions.filter((a) => a.row.status === 'open').length,
    actions_overdue: actions.filter((a) => a.overdue === true).length,
    exceedances_without_action: exceed.filter((m) => m.action_ids.length === 0).length,
    evidence_missing:
      inputs.permits.filter((x) => x.evidence_status === 'missing').length +
      inputs.conditions.filter((x) => x.evidence_status === 'missing').length +
      inputs.measurements.filter((x) => x.evidence_status === 'missing').length,
  };
  const statusText =
    permits.length === 0
      ? `No permits entered. Figures are from your own entries, as of ${today}.`
      : `${summary.permits} permit${summary.permits === 1 ? '' : 's'} entered: ${summary.expired} past the end date, ${summary.overdue} overdue against your target, ${summary.due} in the renewal window, ${summary.not_open} not yet open, ${summary.unknown_renewal} UNKNOWN. ${summary.exceedances} measurement${summary.exceedances === 1 ? '' : 's'} over a limit you entered, ${summary.unknown_comparisons} UNKNOWN. From your own entries, as of ${today}.`;

  return {
    errors,
    inputs,
    inputsHash,
    registerId: `GLP-${inputsHash.slice(0, 10).toUpperCase()}`,
    generatedAt,
    today,
    permits,
    parameters,
    measurements,
    actions,
    reminders,
    summary,
    statusText,
  };
};

// ---------------------------------------------------------------- wording check

export const findPermitBannedWords = (text: string): string[] =>
  [...BANNED_WORD_PATTERNS, ...CBAM_EXTRA_BANNED].flatMap((re) => {
    const m = re.exec(text);
    return m === null ? [] : [m[0]];
  });

// ---------------------------------------------------------------- calendar file (.ics)

const icsEscape = (text: string): string =>
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n|\r|\n/g, '\\n');

/** Fold a content line at 75 octets, continuing with CRLF and a space. Never splits a character. */
const ENCODER = new TextEncoder();
const icsFold = (line: string): string => {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const w = ENCODER.encode(ch).length;
    if (bytes + w > (out.length === 0 ? 75 : 74)) {
      out.push(cur);
      cur = '';
      bytes = 0;
    }
    cur += ch;
    bytes += w;
  }
  out.push(cur);
  return out.join('\r\n ');
};

const compactDate = (iso: string): string => iso.replace(/-/g, '');

const icsStamp = (generatedAt: string): string =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(generatedAt) ? `${generatedAt.slice(0, 19).replace(/[-:]/g, '')}Z` : '19700101T000000Z';

/** A calendar file with one all-day event per upcoming reminder. Plain text, no links, no alarms, no network. */
export const exportPermitIcs = (reg: PermitRegister): string => {
  const lines: string[] = ['BEGIN:VCALENDAR', 'VERSION:2.0', `PRODID:-//WECARE.DIGITAL//${PRODUCT_NAME} permit tracker//EN`, 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  reg.reminders.forEach((r) => {
    const end = addDays(r.date, 1) ?? r.date;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${reg.registerId.toLowerCase()}-${r.kind.toLowerCase()}-${r.ref_id.toLowerCase()}@green-ledger.invalid`,
      `DTSTAMP:${icsStamp(reg.generatedAt)}`,
      `DTSTART;VALUE=DATE:${compactDate(r.date)}`,
      `DTEND;VALUE=DATE:${compactDate(end)}`,
      `SUMMARY:${icsEscape(r.title)}`,
      `DESCRIPTION:${icsEscape('From your own entries in the permit tracker. Dates are as you typed them. Not legal advice.')}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return `${lines.map(icsFold).join('\r\n')}\r\n`;
};

// ---------------------------------------------------------------- JSON and CSV

export interface PermitExportRecord {
  schemaVersion: string;
  productName: string;
  trackerVersion: string;
  registerId: string;
  generatedAt: string;
  asOf: string;
  limits: readonly string[];
  inputs: PermitForm;
  inputsHash: string;
  summary: PermitSummary;
}

export const buildPermitExportRecord = (reg: PermitRegister): PermitExportRecord => ({
  schemaVersion: PERMIT_SCHEMA_VERSION,
  productName: PRODUCT_NAME,
  trackerVersion: PERMIT_TRACKER_VERSION,
  registerId: reg.registerId,
  generatedAt: reg.generatedAt,
  asOf: reg.today,
  limits: PERMIT_LIMITS_TEXT,
  inputs: reg.inputs,
  inputsHash: reg.inputsHash,
  summary: reg.summary,
});

export const exportPermitJson = (reg: PermitRegister): string => `${JSON.stringify(buildPermitExportRecord(reg), null, 2)}\n`;

export const CSV_TABLES = ['permits', 'conditions', 'parameters', 'measurements', 'actions', 'checklist', 'reminders'] as const;
export type CsvTable = (typeof CSV_TABLES)[number];

const U = (s: string): string => (s === '' ? 'UNKNOWN' : s);

export const PERMIT_CSV_HEADERS: Record<CsvTable, readonly string[]> = {
  permits: ['id', 'authority', 'authority_type', 'facility', 'permit_type', 'reference', 'issue_date', 'valid_from', 'valid_to', 'renewal_lead_days', 'renewal_target_date', 'permit_document', 'notes', 'days_to_expiry', 'renewal_start', 'renewal_state'],
  conditions: ['id', 'permit_id', 'condition_text', 'record_status'],
  parameters: ['id', 'permit_id', 'parameter', 'unit', 'limit_type', 'limit', 'limit_basis', 'monitoring_days', 'last_measurement', 'next_due', 'monitoring_state'],
  measurements: ['id', 'parameter_id', 'parameter', 'date', 'value', 'unit', 'lab_ref', 'record_status', 'limit_result', 'limit_reason', 'action_ids'],
  actions: ['id', 'measurement_id', 'action', 'owner', 'due_date', 'status', 'overdue'],
  checklist: ['id', 'permit_id', 'step', 'done'],
  reminders: ['date', 'kind', 'ref_id', 'title'],
};

const EVIDENCE_TEXT = (v: string): string => (v === '' ? 'UNKNOWN' : v);

/** One CSV per table. UNKNOWN is written as text, never blank or 0. Typed text is guarded against spreadsheet formulas. */
export const exportPermitCsv = (reg: PermitRegister, table: CsvTable): string => {
  const t = (s: string): string => csvCell(U(s), true);
  const n = (s: string): string => csvCell(U(s), false);
  const plain = (s: string): string => csvCell(s, false);
  const rows: string[][] = [];
  if (table === 'permits') {
    reg.permits.forEach(({ row: p, renewal: r }) =>
      rows.push([t(p.id), t(p.authority), t(p.authority_type), t(p.facility), t(p.permit_type), t(p.reference), n(p.issue_date), n(p.valid_from), n(p.valid_to), n(p.renewal_lead_days), n(p.renewal_target_date), plain(EVIDENCE_TEXT(p.evidence_status)), t(p.notes), r.days_to_expiry === null ? 'UNKNOWN' : String(r.days_to_expiry), r.renewal_start ?? 'UNKNOWN', r.state]),
    );
  } else if (table === 'conditions') {
    reg.inputs.conditions.forEach((c) => rows.push([t(c.id), t(c.permit_id), t(c.text), plain(EVIDENCE_TEXT(c.evidence_status))]));
  } else if (table === 'parameters') {
    reg.parameters.forEach(({ row: p, monitoring: m }) =>
      rows.push([t(p.id), t(p.permit_id), t(p.name), t(p.unit), plain(U(p.limit_type)), n(p.limit), t(p.limit_basis), n(p.monitoring_days), m.last_date ?? 'UNKNOWN', m.next_due ?? 'UNKNOWN', m.state]),
    );
  } else if (table === 'measurements') {
    reg.measurements.forEach(({ row: m, parameter_name, limit, action_ids }) =>
      rows.push([t(m.id), t(m.parameter_id), t(parameter_name), n(m.date), n(m.value), t(m.unit), t(m.lab_ref), plain(EVIDENCE_TEXT(m.evidence_status)), limit.result, plain(limit.reason), plain(action_ids.join(' '))]),
    );
  } else if (table === 'actions') {
    reg.actions.forEach(({ row: a, status_text, overdue }) =>
      rows.push([t(a.id), t(a.measurement_id), t(a.description), t(a.owner), n(a.due_date), plain(status_text), overdue === null ? 'UNKNOWN' : overdue ? 'yes' : 'no']),
    );
  } else if (table === 'checklist') {
    reg.inputs.checklist.forEach((c) => rows.push([t(c.id), t(c.permit_id), t(c.text), c.done ? 'yes' : 'no']));
  } else {
    reg.reminders.forEach((r) => rows.push([plain(r.date), plain(r.kind), t(r.ref_id), t(r.title)]));
  }
  return `${[PERMIT_CSV_HEADERS[table].join(','), ...rows.map((r) => r.join(','))].join('\r\n')}\r\n`;
};

export const permitFileName = (reg: PermitRegister, extension: 'json' | 'ics' | CsvTable): string =>
  extension === 'json' ? `${reg.registerId.toLowerCase()}-permit-register.json` : extension === 'ics' ? `${reg.registerId.toLowerCase()}-permit-reminders.ics` : `${reg.registerId.toLowerCase()}-permit-${extension}.csv`;

// ---------------------------------------------------------------- import

export type PermitImportOutcome = { ok: true; form: PermitForm } | { ok: false; message: string };

const strictKeys = (rec: Record<string, unknown>, allowed: readonly string[], path: string): void => {
  for (const key of Object.keys(rec)) {
    if (!allowed.includes(key)) {
      throw bad(`${path}.${key}`, 'is not a field this tracker uses, so the file was not loaded');
    }
  }
};

const str = (rec: Record<string, unknown>, key: string, path: string, max: number): string => textField(rec, key, path, max) ?? '';
const num = (rec: Record<string, unknown>, key: string, path: string): string => numberField(rec, key, path) ?? '';
const pick = (rec: Record<string, unknown>, key: string, path: string, allowed: readonly { value: string }[]): string =>
  choiceField(rec, key, path, allowed.map((o) => o.value)) ?? '';

const rowList = <T>(raw: unknown, table: TableName, read: (r: Record<string, unknown>, p: string) => T): T[] => {
  const path = `inputs.${table}`;
  if (!Array.isArray(raw) || raw.length > MAX_ROWS[table]) {
    throw bad(path, `must be a list of at most ${MAX_ROWS[table]} rows`);
  }
  return raw.map((r, i) => {
    if (!isRecord(r)) {
      throw bad(`${path}[${i}]`, 'must be an object');
    }
    return read(r, `${path}[${i}]`);
  });
};

const rowId = (r: Record<string, unknown>, p: string): string => {
  const id = textField(r, 'id', p, 20);
  if (id === null || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw bad(`${p}.id`, 'is required and may hold letters, digits, - and _');
  }
  return id;
};

const PERMIT_KEYS = ['id', 'authority', 'authority_type', 'facility', 'permit_type', 'reference', 'issue_date', 'valid_from', 'valid_to', 'renewal_lead_days', 'renewal_target_date', 'evidence_status', 'notes'];
const CONDITION_KEYS = ['id', 'permit_id', 'text', 'evidence_status'];
const PARAMETER_KEYS = ['id', 'permit_id', 'name', 'unit', 'limit_type', 'limit', 'limit_basis', 'monitoring_days'];
const MEASUREMENT_KEYS = ['id', 'parameter_id', 'date', 'value', 'unit', 'lab_ref', 'evidence_status'];
const ACTION_KEYS = ['id', 'measurement_id', 'description', 'owner', 'due_date', 'status'];
const CHECKLIST_KEYS = ['id', 'permit_id', 'text', 'done'];
const TOP_KEYS = ['schemaVersion', 'productName', 'trackerVersion', 'registerId', 'generatedAt', 'asOf', 'limits', 'inputs', 'inputsHash', 'summary'];

const readInputs = (raw: unknown): PermitForm => {
  if (!isRecord(raw)) {
    throw bad('inputs', 'must be an object');
  }
  strictKeys(raw, ['permits', 'conditions', 'parameters', 'measurements', 'actions', 'checklist'], 'inputs');
  return {
    permits: rowList(raw.permits, 'permits', (r, p) => {
      strictKeys(r, PERMIT_KEYS, p);
      return {
        id: rowId(r, p),
        authority: str(r, 'authority', p, MAX_NAME_LENGTH),
        authority_type: str(r, 'authority_type', p, MAX_NAME_LENGTH),
        facility: str(r, 'facility', p, MAX_NAME_LENGTH),
        permit_type: str(r, 'permit_type', p, MAX_NAME_LENGTH),
        reference: str(r, 'reference', p, MAX_NAME_LENGTH),
        issue_date: str(r, 'issue_date', p, 10),
        valid_from: str(r, 'valid_from', p, 10),
        valid_to: str(r, 'valid_to', p, 10),
        renewal_lead_days: str(r, 'renewal_lead_days', p, 4),
        renewal_target_date: str(r, 'renewal_target_date', p, 10),
        evidence_status: pick(r, 'evidence_status', p, EVIDENCE_OPTIONS),
        notes: str(r, 'notes', p, MAX_NOTE_LENGTH),
      };
    }),
    conditions: rowList(raw.conditions, 'conditions', (r, p) => {
      strictKeys(r, CONDITION_KEYS, p);
      return { id: rowId(r, p), permit_id: str(r, 'permit_id', p, 20), text: str(r, 'text', p, MAX_NOTE_LENGTH), evidence_status: pick(r, 'evidence_status', p, EVIDENCE_OPTIONS) };
    }),
    parameters: rowList(raw.parameters, 'parameters', (r, p) => {
      strictKeys(r, PARAMETER_KEYS, p);
      return {
        id: rowId(r, p),
        permit_id: str(r, 'permit_id', p, 20),
        name: str(r, 'name', p, MAX_NAME_LENGTH),
        unit: str(r, 'unit', p, 20),
        limit_type: pick(r, 'limit_type', p, LIMIT_TYPE_OPTIONS),
        limit: num(r, 'limit', p),
        limit_basis: str(r, 'limit_basis', p, MAX_NOTE_LENGTH),
        monitoring_days: str(r, 'monitoring_days', p, 4),
      };
    }),
    measurements: rowList(raw.measurements, 'measurements', (r, p) => {
      strictKeys(r, MEASUREMENT_KEYS, p);
      return {
        id: rowId(r, p),
        parameter_id: str(r, 'parameter_id', p, 20),
        date: str(r, 'date', p, 10),
        value: num(r, 'value', p),
        unit: str(r, 'unit', p, 20),
        lab_ref: str(r, 'lab_ref', p, MAX_NAME_LENGTH),
        evidence_status: pick(r, 'evidence_status', p, EVIDENCE_OPTIONS),
      };
    }),
    actions: rowList(raw.actions, 'actions', (r, p) => {
      strictKeys(r, ACTION_KEYS, p);
      return {
        id: rowId(r, p),
        measurement_id: str(r, 'measurement_id', p, 20),
        description: str(r, 'description', p, MAX_NOTE_LENGTH),
        owner: str(r, 'owner', p, MAX_NAME_LENGTH),
        due_date: str(r, 'due_date', p, 10),
        status: pick(r, 'status', p, ACTION_STATUS_OPTIONS),
      };
    }),
    checklist: rowList(raw.checklist, 'checklist', (r, p) => {
      strictKeys(r, CHECKLIST_KEYS, p);
      if (r.done !== undefined && typeof r.done !== 'boolean') {
        throw bad(`${p}.done`, 'must be true or false');
      }
      return { id: rowId(r, p), permit_id: str(r, 'permit_id', p, 20), text: str(r, 'text', p, MAX_NOTE_LENGTH), done: r.done === true };
    }),
  };
};

/**
 * Read a saved register. Unknown fields are refused. The summary stored in the file is ignored and rebuilt.
 * The hash is unkeyed, so it catches accidental damage, not deliberate editing.
 */
export const parsePermitImport = (text: string): PermitImportOutcome => {
  try {
    if (text.length > MAX_IMPORT_CHARS) {
      throw new ImportError('IMPORT_TOO_LARGE', `The file is larger than ${MAX_IMPORT_CHARS} characters.`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ImportError('IMPORT_NOT_JSON', 'The file is not valid JSON.');
    }
    if (!isRecord(parsed) || parsed.schemaVersion !== PERMIT_SCHEMA_VERSION) {
      throw new ImportError('IMPORT_SCHEMA_UNSUPPORTED', `The file is not a ${PERMIT_SCHEMA_VERSION} record.`);
    }
    strictKeys(parsed, TOP_KEYS, 'file');
    const form = readInputs(parsed.inputs);
    const norm = normalisePermitForm(form);
    if (norm.errors.length > 0) {
      throw new ImportError('IMPORT_INVALID_FIELD', `The entries in the file are not readable: ${norm.errors[0].message}`);
    }
    if (parsed.inputsHash !== hashInputs(norm.inputs)) {
      throw new ImportError('IMPORT_HASH_MISMATCH', 'The inputs hash in the file does not match its inputs, so the file was not loaded. The file may be damaged or edited. The hash is a consistency check only. It does not prove who made the file or that nobody changed it.');
    }
    return { ok: true, form: norm.inputs };
  } catch (e) {
    if (e instanceof ImportError) {
      return { ok: false, message: e.message };
    }
    throw e;
  }
};
