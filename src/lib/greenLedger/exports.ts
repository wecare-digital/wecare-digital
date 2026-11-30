// Local exports and import for the energy assessment: JSON record, CSV, and a validating import.
// Everything is a pure function of the report model or the file text. No network, no storage.
// Import never trusts stored results: it recomputes from the inputs and checks the inputs hash.
import * as D from './decimal.ts';
import { calculate, canonicalInput, ENGINE_VERSION, INPUT_SCHEMA_VERSION, inputsHash, MAX_LINES } from './engine.ts';
import type { AssessmentInput, BaselineBasis, LineInput, Mode } from './engine.ts';
import { BASIS_OPTIONS, CARRIER_OPTIONS, MAX_NAME_LENGTH, MAX_NOTE_LENGTH, MAX_NUMBER_LENGTH, SECTOR_OPTIONS, UNIT_OPTIONS } from './fields.ts';
import { MAX_STEPS } from './form.ts';
import { PRODUCT_NAME } from './productName.ts';
import { PRODUCTION_BUNDLE } from './registry/productionBundle.ts';
import type { RegistryBundle } from './registry/types.ts';
import { ROUNDING_POLICY } from './rounding.ts';
import { canonicalJson } from './sha256.ts';
import { REPORT_SCHEMA_VERSION } from './report.ts';
import type { Cell, ReportModel } from './report.ts';

export const EXPORT_SCHEMA_VERSION = 'gl-energy-assessment/1';
/** Largest import accepted, in characters. A real assessment is a few kilobytes. */
export const MAX_IMPORT_CHARS = 262144;

/** Turn engine data into plain JSON data: Decimal objects become canonical decimal text. */
export const toPlain = (value: unknown): unknown => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'bigint') {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(toPlain);
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    if (typeof rec.units === 'bigint' && typeof rec.scale === 'number' && Object.keys(rec).length === 2) {
      return D.toString(value as D.Decimal);
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rec)) {
      out[k] = toPlain(v);
    }
    return out;
  }
  return value;
};

export interface ExportRecord {
  schemaVersion: string;
  productName: string;
  reportId: string;
  generatedAt: string;
  synthetic: boolean;
  versions: {
    engine: string;
    inputSchema: string;
    report: string;
    registryBundleVersion: string;
    registryBundleHash: string;
    factorVersions: string[];
    methodVersions: string[];
  };
  roundingPolicy: string;
  inputs: unknown;
  sensitivitySteps: { tariffPct: string[]; hoursPct: string[] };
  inputsHash: string;
  results: unknown;
  emissions: unknown;
}

export const buildExportRecord = (model: ReportModel, registry: RegistryBundle = PRODUCTION_BUNDLE): ExportRecord => {
  const e = model.raw.emissions;
  const factorVersions = e.status === 'KNOWN' ? [...new Set(e.lines.map((l) => `${l.factor.factor_id}@${l.factor.factor_version}`))].sort() : [];
  const methodVersions = e.status === 'KNOWN' ? [...new Set(e.lines.map((l) => `${l.factor.method_id}@${l.factor.method_version}`))].sort() : [];
  return {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    productName: PRODUCT_NAME,
    reportId: model.header.reportId,
    generatedAt: model.header.generatedAt,
    synthetic: model.header.synthetic,
    versions: {
      engine: ENGINE_VERSION,
      inputSchema: model.raw.input.schema_version ?? INPUT_SCHEMA_VERSION,
      report: REPORT_SCHEMA_VERSION,
      registryBundleVersion: registry.bundleVersion,
      registryBundleHash: registry.bundleHash,
      factorVersions,
      methodVersions,
    },
    roundingPolicy: ROUNDING_POLICY.statement,
    inputs: canonicalInput(model.raw.input),
    sensitivitySteps: {
      tariffPct: model.sensitivity?.tariffSteps ?? [],
      hoursPct: model.sensitivity?.hoursSteps ?? [],
    },
    inputsHash: model.raw.result.inputs_hash,
    results: toPlain(model.raw.result),
    emissions: toPlain(e),
  };
};

export const exportJson = (model: ReportModel, registry: RegistryBundle = PRODUCTION_BUNDLE): string =>
  `${JSON.stringify(buildExportRecord(model, registry), null, 2)}\n`;

// ---------------------------------------------------------------- CSV

const FORMULA_START = /^[=+\-@\t\r]/;

/** RFC 4180 quoting. Text typed by a user is prefixed so a spreadsheet will not run it as a formula. */
export const csvCell = (text: string, userText: boolean = false): string => {
  const safe = userText && FORMULA_START.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const CSV_HEADER = ['section', 'line_id', 'item', 'value', 'display', 'unit', 'status', 'note'] as const;

interface CsvRow {
  section: string;
  line_id: string;
  item: string;
  value: string;
  display: string;
  unit: string;
  status: string;
  note: string;
  userText?: boolean;
}

const cellRow = (section: string, lineId: string, item: string, c: Cell, note: string = ''): CsvRow => ({
  section,
  line_id: lineId,
  item,
  value: c.kind === 'KNOWN' ? (c.exact ?? c.text) : c.kind === 'UNKNOWN' ? 'UNKNOWN' : 'NOT_ACHIEVED',
  display: c.kind === 'KNOWN' ? c.text : c.kind === 'UNKNOWN' ? 'UNKNOWN' : 'NOT_ACHIEVED',
  unit: c.unit,
  status: c.kind,
  note: c.kind === 'UNKNOWN' ? c.text : note,
});

const textRow = (section: string, lineId: string, item: string, value: string, userText: boolean): CsvRow => ({
  section,
  line_id: lineId,
  item,
  value: value.startsWith('Not entered') ? 'UNKNOWN' : value,
  display: value,
  unit: '',
  status: value.startsWith('Not entered') ? 'UNKNOWN' : 'ENTERED',
  note: '',
  userText,
});

/** CSV of header, inputs, line detail, results, emissions, missing data and what-if rows. UNKNOWN is written as UNKNOWN. */
export const exportCsv = (model: ReportModel): string => {
  const rows: CsvRow[] = [];
  const h = model.header;
  rows.push(textRow('header', '', 'report_id', h.reportId, false));
  rows.push(textRow('header', '', 'generated_at', h.generatedAt, false));
  rows.push(textRow('header', '', 'engine_version', h.engineVersion, false));
  rows.push(textRow('header', '', 'inputs_hash', h.inputsHash, false));
  rows.push(textRow('header', '', 'synthetic', h.synthetic ? 'true' : 'false', false));
  rows.push(textRow('header', '', 'status', `${model.status.text}; ${model.status.label}`, false));
  model.inputs.project.forEach((r) => rows.push(textRow('project_input', '', r.label, r.value, true)));
  model.raw.input.lines.forEach((l, i) => {
    model.inputs.lines[i].rows.forEach((r) => rows.push(textRow('line_input', l.id, r.label, r.value, true)));
  });
  model.raw.input.lines.forEach((l, i) => {
    model.lineDetail[i].rows.forEach((r) => rows.push(cellRow('line_result', l.id, r.label, r.cell)));
  });
  model.summary.forEach((r) => rows.push(cellRow('project_result', '', r.label, r.cell)));
  rows.push({
    section: 'emissions',
    line_id: '',
    item: 'emissions',
    value: model.emissions.status === 'UNKNOWN' ? 'UNKNOWN' : 'KNOWN',
    display: model.emissions.heading,
    unit: '',
    status: model.emissions.status,
    note: model.emissions.lines.join(' '),
  });
  model.missing.forEach((m) =>
    rows.push({ section: 'missing', line_id: '', item: m.label, value: 'UNKNOWN', display: 'UNKNOWN', unit: '', status: 'UNKNOWN', note: `Blocks: ${m.blocks.join('; ')}. Collect: ${m.collect}` }),
  );
  model.sensitivity?.rows.forEach((r) => {
    const item = `tariff ${r.tariff_pct} percent, hours ${r.hours_pct} percent`;
    rows.push(cellRow('what_if', '', `${item}: net annual saving`, r.net));
    rows.push(cellRow('what_if', '', `${item}: simple payback`, r.payback));
    rows.push(cellRow('what_if', '', `${item}: NPV`, r.npv));
  });
  model.limits.forEach((t) => rows.push({ section: 'limits', line_id: '', item: 'limit', value: '', display: t, unit: '', status: 'INFO', note: '' }));

  const lines = [CSV_HEADER.join(',')];
  for (const r of rows) {
    const user = r.userText === true;
    lines.push(
      [
        csvCell(r.section),
        csvCell(r.line_id),
        csvCell(r.item),
        csvCell(r.value, user),
        csvCell(r.display, user),
        csvCell(r.unit),
        csvCell(r.status),
        csvCell(r.note),
      ].join(','),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
};

export const exportFileName = (model: ReportModel, extension: 'json' | 'csv'): string =>
  `${model.header.reportId.toLowerCase()}-energy-estimate.${extension}`;

// ---------------------------------------------------------------- Import

export type ImportCode =
  | 'IMPORT_TOO_LARGE'
  | 'IMPORT_NOT_JSON'
  | 'IMPORT_SCHEMA_UNSUPPORTED'
  | 'IMPORT_INVALID_FIELD'
  | 'IMPORT_HASH_MISMATCH';

export interface ImportWarning {
  code: 'VERSION_MISMATCH' | 'RESULTS_EDITED' | 'HASH_CHANGED';
  message: string;
}

export type ImportOutcome =
  | { ok: true; input: AssessmentInput; tariffSteps: string[]; hoursSteps: string[]; warnings: ImportWarning[] }
  | { ok: false; code: ImportCode; message: string };

export class ImportError extends Error {
  code: ImportCode;
  constructor(code: ImportCode, message: string) {
    super(message);
    this.code = code;
  }
}

export const bad = (path: string, why: string): ImportError => new ImportError('IMPORT_INVALID_FIELD', `${path} ${why}.`);

export const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

export const textField = (rec: Record<string, unknown>, key: string, path: string, max: number): string | null => {
  const v = rec[key];
  if (v === undefined || v === null) {
    return null;
  }
  if (typeof v !== 'string') {
    throw bad(`${path}.${key}`, 'must be text or null');
  }
  if (v.length > max) {
    throw bad(`${path}.${key}`, `is longer than ${max} characters`);
  }
  return v;
};

// Largest whole-number part accepted from an imported file. Larger values are rejected, not clamped.
export const MAX_IMPORT_INTEGER_DIGITS = 15;

export const numberField = (rec: Record<string, unknown>, key: string, path: string): string | null => {
  const v = textField(rec, key, path, MAX_NUMBER_LENGTH);
  if (v !== null) {
    const whole = /^\s*-?(\d+)/.exec(v);
    if (whole !== null && whole[1].replace(/^0+(?=\d)/, '').length > MAX_IMPORT_INTEGER_DIGITS) {
      throw bad(`${path}.${key}`, `has more than ${MAX_IMPORT_INTEGER_DIGITS} digits before the decimal point, which this import does not accept. Shorten the number and export again`);
    }
  }
  return v;
};

export const choiceField = (rec: Record<string, unknown>, key: string, path: string, allowed: readonly string[]): string | null => {
  const v = textField(rec, key, path, MAX_NAME_LENGTH);
  if (v !== null && v !== '' && !allowed.includes(v)) {
    throw bad(`${path}.${key}`, 'is not one of the supported choices');
  }
  return v === '' ? null : v;
};

const flag = (rec: Record<string, unknown>, key: string, path: string): boolean => {
  const v = rec[key];
  if (v === undefined) {
    return false;
  }
  if (typeof v !== 'boolean') {
    throw bad(`${path}.${key}`, 'must be true or false');
  }
  return v;
};

const readLine = (raw: unknown, index: number): LineInput => {
  const path = `inputs.lines[${index}]`;
  if (!isRecord(raw)) {
    throw bad(path, 'must be an object');
  }
  const id = textField(raw, 'id', path, 40);
  if (id === null || id === '') {
    throw bad(`${path}.id`, 'is required');
  }
  const carrier = choiceField(raw, 'carrier', path, CARRIER_OPTIONS.map((o) => o.value));
  const unit = choiceField(raw, 'unit', path, UNIT_OPTIONS.map((o) => o.value));
  if (carrier === null || unit === null) {
    throw bad(path, 'needs a carrier and a unit');
  }
  const mode = raw.mode;
  if (mode !== 'A' && mode !== 'B') {
    throw bad(`${path}.mode`, 'must be A or B');
  }
  const basis = choiceField(raw, 'baseline_basis', path, BASIS_OPTIONS.map((o) => o.value).filter((v) => v !== ''));
  return {
    id,
    carrier,
    carrier_label: textField(raw, 'carrier_label', path, MAX_NAME_LENGTH),
    unit,
    mode: mode as Mode,
    baseline_unit: choiceField(raw, 'baseline_unit', path, UNIT_OPTIONS.map((o) => o.value)),
    post_unit: choiceField(raw, 'post_unit', path, UNIT_OPTIONS.map((o) => o.value)),
    baseline_qty: numberField(raw, 'baseline_qty', path),
    post_qty: numberField(raw, 'post_qty', path),
    power_kw_before: numberField(raw, 'power_kw_before', path),
    power_kw_after: numberField(raw, 'power_kw_after', path),
    hours_per_period: numberField(raw, 'hours_per_period', path),
    load_fraction: numberField(raw, 'load_fraction', path),
    tariff_inr_per_unit: numberField(raw, 'tariff_inr_per_unit', path),
    tariff_source_note: textField(raw, 'tariff_source_note', path, MAX_NOTE_LENGTH),
    baseline_basis: basis as BaselineBasis | null,
  };
};

const readSteps = (raw: unknown, path: string): string[] => {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw) || raw.length > MAX_STEPS || raw.some((s) => typeof s !== 'string' || s.length > 12)) {
    throw bad(path, `must be a list of at most ${MAX_STEPS} short text values`);
  }
  return raw as string[];
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const readPeriod = (raw: unknown): { start: string; end: string } | null => {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (!isRecord(raw) || typeof raw.start !== 'string' || typeof raw.end !== 'string' || !ISO_DATE.test(raw.start) || !ISO_DATE.test(raw.end)) {
    throw bad('inputs.project.activity_period', 'must hold start and end dates as YYYY-MM-DD');
  }
  return { start: raw.start, end: raw.end };
};

const readInput = (raw: unknown): AssessmentInput => {
  if (!isRecord(raw)) {
    throw bad('inputs', 'must be an object');
  }
  const p = raw.project;
  if (!isRecord(p)) {
    throw bad('inputs.project', 'must be an object');
  }
  if (!Array.isArray(raw.lines) || raw.lines.length < 1 || raw.lines.length > MAX_LINES) {
    throw bad('inputs.lines', `must hold between 1 and ${MAX_LINES} lines`);
  }
  const path = 'inputs.project';
  return {
    schema_version: INPUT_SCHEMA_VERSION,
    project: {
      project_name: textField(p, 'project_name', path, MAX_NAME_LENGTH),
      site_label: textField(p, 'site_label', path, MAX_NAME_LENGTH),
      sector_profile: choiceField(p, 'sector_profile', path, SECTOR_OPTIONS.map((o) => o.value).filter((v) => v !== '')),
      capex_inr: numberField(p, 'capex_inr', path),
      other_annual_cost_change_inr: numberField(p, 'other_annual_cost_change_inr', path),
      no_other_cost_change: flag(p, 'no_other_cost_change', path),
      discount_rate_pct: numberField(p, 'discount_rate_pct', path),
      horizon_years: numberField(p, 'horizon_years', path),
      periods_per_year: numberField(p, 'periods_per_year', path),
      activity_period: readPeriod(p.activity_period),
      synthetic: flag(p, 'synthetic', path),
    },
    lines: raw.lines.map(readLine),
  };
};

/**
 * Validate an exported JSON file and rebuild the assessment from its inputs.
 * Stored results are never used. They are compared with a fresh calculation, and a difference
 * is reported as a warning. An inputs hash that does not match the inputs is rejected.
 */
export const parseImport = (text: string, registry: RegistryBundle = PRODUCTION_BUNDLE): ImportOutcome => {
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
    if (!isRecord(parsed) || parsed.schemaVersion !== EXPORT_SCHEMA_VERSION) {
      throw new ImportError('IMPORT_SCHEMA_UNSUPPORTED', `The file is not a ${EXPORT_SCHEMA_VERSION} record.`);
    }
    const input = readInput(parsed.inputs);
    const sens = isRecord(parsed.sensitivitySteps) ? parsed.sensitivitySteps : {};
    const tariffSteps = readSteps(sens.tariffPct, 'sensitivitySteps.tariffPct');
    const hoursSteps = readSteps(sens.hoursPct, 'sensitivitySteps.hoursPct');

    const versions = isRecord(parsed.versions) ? parsed.versions : {};
    const sameVersions = versions.engine === ENGINE_VERSION && versions.registryBundleHash === registry.bundleHash;
    const warnings: ImportWarning[] = [];
    if (!sameVersions) {
      warnings.push({
        code: 'VERSION_MISMATCH',
        message: `The file was made with engine ${String(versions.engine)} and registry bundle ${String(versions.registryBundleHash)}. Results below are recomputed with engine ${ENGINE_VERSION} and registry bundle ${registry.bundleHash}, so they may differ from the file.`,
      });
    }

    const freshHash = inputsHash(input);
    if (parsed.inputsHash !== freshHash) {
      if (sameVersions) {
        throw new ImportError('IMPORT_HASH_MISMATCH', 'The inputs hash in the file does not match its inputs, so the file was not loaded. The file may be damaged or edited. The hash is a consistency check only. It does not prove who made the file or that nobody changed it.');
      }
      warnings.push({ code: 'HASH_CHANGED', message: 'The inputs hash in the file differs from a fresh hash of its inputs. This can happen when the engine version changed.' });
    }

    if (sameVersions) {
      const fresh = canonicalJson(toPlain(calculate(input)));
      if (canonicalJson(parsed.results ?? null) !== fresh) {
        warnings.push({ code: 'RESULTS_EDITED', message: 'The results stored in the file do not match a fresh calculation from its inputs. The stored results were ignored and the figures were recomputed.' });
      }
    }
    return { ok: true, input, tariffSteps, hoursSteps, warnings };
  } catch (e) {
    if (e instanceof ImportError) {
      return { ok: false, code: e.code, message: e.message };
    }
    throw e;
  }
};
