// Deterministic energy saving engine (GL-S01 v1). Pure functions, decimal arithmetic only.
// Formulas follow docs/green-ledger/stage-a/20-first-feature-decision.md section 5.3.
// Rules: blank is UNKNOWN and never 0; a typed 0 is a stated zero; negative savings are kept;
// a line with an unsupported unit is UNKNOWN while other lines still compute.
import * as D from './decimal.ts';
import type { Decimal } from './decimal.ts';
import { hashCanonical } from './sha256.ts';
import { convert, isRegisteredUnit } from './units.ts';
import { dependsOn, isKnown, isUnknown, known, notAchieved, unknown } from './value.ts';
import type { PaybackValue, Unknown, Value } from './value.ts';

export const ENGINE_VERSION = 'gl-energy-engine/1.0.0';
export const INPUT_SCHEMA_VERSION = 'gl-energy-input/1';
// Resource guard on the NPV loop, not a plausibility rule.
export const MAX_HORIZON_YEARS = 1000;
const NPV_FACTOR_SCALE = 40;
export const MAX_LINES = 200;

export type RawNumber = string | null | undefined;
export type Mode = 'A' | 'B';
export type BaselineBasis = 'METERED' | 'BILLED' | 'ESTIMATED';

export interface LineInput {
  id: string;
  carrier: string;
  carrier_label?: RawNumber;
  unit: string;
  mode: Mode;
  baseline_unit?: RawNumber;
  post_unit?: RawNumber;
  baseline_qty?: RawNumber;
  post_qty?: RawNumber;
  power_kw_before?: RawNumber;
  power_kw_after?: RawNumber;
  hours_per_period?: RawNumber;
  load_fraction?: RawNumber;
  tariff_inr_per_unit?: RawNumber;
  tariff_source_note?: RawNumber;
  baseline_basis?: BaselineBasis | null;
}

export interface ProjectInput {
  project_name?: RawNumber;
  site_label?: RawNumber;
  sector_profile?: RawNumber;
  capex_inr?: RawNumber;
  other_annual_cost_change_inr?: RawNumber;
  no_other_cost_change?: boolean;
  discount_rate_pct?: RawNumber;
  horizon_years?: RawNumber;
  periods_per_year?: RawNumber;
  activity_period?: { start: string; end: string } | null;
  synthetic?: boolean;
}

export interface AssessmentInput {
  schema_version?: string;
  project: ProjectInput;
  lines: LineInput[];
}

export interface ValidationError {
  code: string;
  field: string;
  message: string;
}

export interface LineResult {
  id: string;
  carrier: string;
  unit: string;
  mode: Mode;
  estimated: boolean;
  baseline_basis: BaselineBasis | null;
  energy_before: Value;
  energy_after: Value;
  period_saving: Value;
  annual_saving: Value;
  annual_cost_saving_inr: Value;
  warnings: string[];
}

export interface PartialSum {
  label: 'known lines only, incomplete';
  value: Decimal;
  included_line_ids: string[];
  excluded_line_ids: string[];
}

export interface MissingItem {
  field: string;
  blocks: string[];
}

export interface AssessmentResult {
  engine_version: string;
  inputs_hash: string;
  synthetic: boolean;
  lines: LineResult[];
  errors: ValidationError[];
  total_line_cost_saving_inr: Value;
  partial_cost_saving_inr: PartialSum | null;
  other_annual_cost_change_inr: Value;
  other_cost_change_flag_used: boolean;
  net_annual_saving_inr: Value;
  simple_payback_years: PaybackValue;
  npv_inr: Value;
  missing: MissingItem[];
  status: { state: 'COMPLETE' | 'INCOMPLETE'; missing_count: number; label: 'ESTIMATED' };
}

type Parsed =
  | { state: 'blank' }
  | { state: 'invalid' }
  | { state: 'ok'; value: Decimal };

const isBlank = (raw: RawNumber): boolean => raw === null || raw === undefined || raw.trim() === '';

export const normaliseText = (raw: RawNumber): string | null => (isBlank(raw) ? null : (raw as string).trim());

interface Ctx {
  errors: ValidationError[];
}

type Constraint = 'none' | 'nonNegative' | 'positive' | 'fraction' | 'integerAtLeastOne';

const CONSTRAINT_CODE: Record<Exclude<Constraint, 'none'>, [string, string]> = {
  nonNegative: ['NEGATIVE_NOT_ALLOWED', 'must be 0 or more'],
  positive: ['NOT_POSITIVE', 'must be greater than 0'],
  fraction: ['LOAD_FRACTION_OUT_OF_RANGE', 'must be between 0 and 1 inclusive'],
  integerAtLeastOne: ['HORIZON_INVALID', 'must be a whole number of years, 1 or more'],
};

const readNumber = (ctx: Ctx, raw: RawNumber, field: string, constraint: Constraint): Parsed => {
  if (isBlank(raw)) {
    return { state: 'blank' };
  }
  const text = (raw as string).trim();
  if (!D.isDecimalText(text)) {
    ctx.errors.push({ code: 'INVALID_NUMBER', field, message: `${field} is not a plain decimal number.` });
    return { state: 'invalid' };
  }
  const value = D.parseDecimal(text);
  let ok = true;
  if (constraint === 'nonNegative') {
    ok = !D.isNegative(value);
  } else if (constraint === 'positive') {
    ok = D.isPositive(value);
  } else if (constraint === 'fraction') {
    ok = !D.isNegative(value) && D.compare(value, D.ONE) <= 0;
  } else if (constraint === 'integerAtLeastOne') {
    ok = D.isInteger(value) && D.compare(value, D.ONE) >= 0;
    if (ok && D.compare(value, D.fromInteger(MAX_HORIZON_YEARS)) > 0) {
      ctx.errors.push({
        code: 'INPUT_TOO_LARGE',
        field,
        message: `${field} is above the resource limit of ${MAX_HORIZON_YEARS}.`,
      });
      return { state: 'invalid' };
    }
  }
  if (!ok && constraint !== 'none') {
    const [code, message] = CONSTRAINT_CODE[constraint];
    ctx.errors.push({ code, field, message: `${field} ${message}.` });
    return { state: 'invalid' };
  }
  return { state: 'ok', value };
};

const toValue = (p: Parsed, field: string): Value => {
  if (p.state === 'ok') {
    return known(p.value);
  }
  if (p.state === 'blank') {
    return unknown('BLANK_INPUT', `${field} is blank`, [field]);
  }
  return unknown('INVALID_INPUT', `${field} is invalid`, [field]);
};

const combine = (reason: string, a: Value, b: Value, f: (x: Decimal, y: Decimal) => Decimal): Value =>
  isKnown(a) && isKnown(b) ? known(f(a.value, b.value)) : dependsOn(reason, [a, b]);

const lineField = (lineId: string, field: string): string => `${lineId}.${field}`;

const computeLine = (ctx: Ctx, line: LineInput, periodsPerYear: Value): LineResult => {
  const f = (name: string): string => lineField(line.id, name);
  const warnings: string[] = [];
  const basis = line.baseline_basis ?? null;
  const base: Omit<LineResult, 'energy_before' | 'energy_after' | 'period_saving' | 'annual_saving' | 'annual_cost_saving_inr'> = {
    id: line.id,
    carrier: line.carrier,
    unit: line.unit,
    mode: line.mode,
    estimated: line.mode === 'B' || basis === 'ESTIMATED',
    baseline_basis: basis,
    warnings,
  };
  const failAll = (code: 'UNSUPPORTED_UNIT' | 'INVALID_INPUT', reason: string, field: string): LineResult => {
    const u = unknown(code, reason, [field]);
    return {
      ...base,
      energy_before: u,
      energy_after: u,
      period_saving: u,
      annual_saving: u,
      annual_cost_saving_inr: u,
    };
  };

  if (line.mode !== 'A' && line.mode !== 'B') {
    ctx.errors.push({ code: 'INVALID_MODE', field: f('mode'), message: 'Mode must be A or B.' });
    return failAll('INVALID_INPUT', 'mode is invalid', f('mode'));
  }
  if (!isRegisteredUnit(line.unit)) {
    ctx.errors.push({ code: 'UNSUPPORTED_UNIT', field: f('unit'), message: `Unit "${line.unit}" is not in the unit registry.` });
    return failAll('UNSUPPORTED_UNIT', `unit ${line.unit} is not supported`, f('unit'));
  }

  let before: Value;
  let after: Value;

  if (line.mode === 'A') {
    const side = (qtyRaw: RawNumber, unitRaw: RawNumber, name: string): Value => {
      const parsed = readNumber(ctx, qtyRaw, f(name), 'nonNegative');
      const v = toValue(parsed, f(name));
      if (!isKnown(v)) {
        return v;
      }
      const unitText = normaliseText(unitRaw) ?? line.unit;
      const converted = convert(v.value, unitText, line.unit);
      if (!converted.ok) {
        ctx.errors.push({ code: converted.code, field: f(name), message: converted.message });
        return unknown('UNSUPPORTED_UNIT', converted.message, [f(name)]);
      }
      return known(converted.value);
    };
    before = side(line.baseline_qty, line.baseline_unit, 'baseline_qty');
    after = side(line.post_qty, line.post_unit, 'post_qty');
  } else {
    if (line.carrier !== 'electricity') {
      ctx.errors.push({ code: 'B_REQUIRES_ELECTRICITY', field: f('carrier'), message: 'Mode B (power, hours, load) applies to electricity only.' });
      return failAll('INVALID_INPUT', 'mode B needs electricity', f('carrier'));
    }
    if (line.unit !== 'kWh' && line.unit !== 'MWh') {
      ctx.errors.push({ code: 'UNSUPPORTED_UNIT', field: f('unit'), message: 'Mode B results are in kWh or MWh.' });
      return failAll('UNSUPPORTED_UNIT', 'mode B needs kWh or MWh', f('unit'));
    }
    const hours = toValue(readNumber(ctx, line.hours_per_period, f('hours_per_period'), 'nonNegative'), f('hours_per_period'));
    const load = toValue(readNumber(ctx, line.load_fraction, f('load_fraction'), 'fraction'), f('load_fraction'));
    const power = (raw: RawNumber, name: string): Value => {
      const p = toValue(readNumber(ctx, raw, f(name), 'nonNegative'), f(name));
      const hl = combine('hours and load', hours, load, D.mul);
      const kwh = combine('kWh from power, hours and load', p, hl, D.mul);
      if (!isKnown(kwh)) {
        return kwh;
      }
      const converted = convert(kwh.value, 'kWh', line.unit);
      return converted.ok ? known(converted.value) : unknown('UNSUPPORTED_UNIT', converted.message, [f('unit')]);
    };
    before = power(line.power_kw_before, 'power_kw_before');
    after = power(line.power_kw_after, 'power_kw_after');
  }

  const period = combine('period saving needs baseline and post-measure energy', before, after, D.sub);
  if (isKnown(period) && D.isNegative(period.value)) {
    warnings.push('INCREASE_IN_USE: the measure increases use. The saving is shown as a negative number.');
  }
  const annual = combine('annual saving needs period saving and periods_per_year', period, periodsPerYear, D.mul);
  const tariff = toValue(readNumber(ctx, line.tariff_inr_per_unit, f('tariff_inr_per_unit'), 'nonNegative'), f('tariff_inr_per_unit'));
  const cost = combine('annual cost saving needs annual saving and tariff', annual, tariff, D.mul);
  return { ...base, energy_before: before, energy_after: after, period_saving: period, annual_saving: annual, annual_cost_saving_inr: cost };
};

const sumKnown = (values: readonly Value[]): Decimal => values.reduce<Decimal>((acc, v) => (isKnown(v) ? D.add(acc, v.value) : acc), D.ZERO);

export const canonicalInput = (input: AssessmentInput): unknown => {
  const t = (raw: RawNumber): string | null => normaliseText(raw);
  const p = input.project;
  return {
    schema_version: input.schema_version ?? INPUT_SCHEMA_VERSION,
    project: {
      project_name: t(p.project_name),
      site_label: t(p.site_label),
      sector_profile: t(p.sector_profile),
      capex_inr: t(p.capex_inr),
      other_annual_cost_change_inr: t(p.other_annual_cost_change_inr),
      no_other_cost_change: p.no_other_cost_change === true,
      discount_rate_pct: t(p.discount_rate_pct),
      horizon_years: t(p.horizon_years),
      periods_per_year: t(p.periods_per_year),
      activity_period: p.activity_period ?? null,
      synthetic: p.synthetic === true,
    },
    lines: input.lines.map((l) => ({
      id: l.id,
      carrier: l.carrier,
      carrier_label: t(l.carrier_label),
      unit: l.unit,
      mode: l.mode,
      baseline_unit: t(l.baseline_unit),
      post_unit: t(l.post_unit),
      baseline_qty: t(l.baseline_qty),
      post_qty: t(l.post_qty),
      power_kw_before: t(l.power_kw_before),
      power_kw_after: t(l.power_kw_after),
      hours_per_period: t(l.hours_per_period),
      load_fraction: t(l.load_fraction),
      tariff_inr_per_unit: t(l.tariff_inr_per_unit),
      tariff_source_note: t(l.tariff_source_note),
      baseline_basis: l.baseline_basis ?? null,
    })),
  };
};

/** SHA-256 over canonical JSON of the normalised input. Blank spellings hash the same. */
export const inputsHash = (input: AssessmentInput): string => hashCanonical(canonicalInput(input));

export const calculate = (input: AssessmentInput): AssessmentResult => {
  const ctx: Ctx = { errors: [] };
  const p = input.project;

  if (input.lines.length > MAX_LINES) {
    ctx.errors.push({ code: 'INPUT_TOO_LARGE', field: 'lines', message: `At most ${MAX_LINES} lines are supported.` });
  }
  const lines = input.lines.slice(0, MAX_LINES);
  const seen = new Set<string>();
  for (const l of lines) {
    if (seen.has(l.id)) {
      ctx.errors.push({ code: 'DUPLICATE_LINE_ID', field: l.id, message: `Line id "${l.id}" is used twice.` });
    }
    seen.add(l.id);
  }

  const periodsPerYear = toValue(readNumber(ctx, p.periods_per_year, 'project.periods_per_year', 'positive'), 'project.periods_per_year');
  const lineResults = lines.map((l) => computeLine(ctx, l, periodsPerYear));
  for (const l of lines) {
    const basis = l.baseline_basis;
    if (basis !== undefined && basis !== null && basis !== 'METERED' && basis !== 'BILLED' && basis !== 'ESTIMATED') {
      ctx.errors.push({ code: 'INVALID_BASIS', field: lineField(l.id, 'baseline_basis'), message: 'Basis must be METERED, BILLED or ESTIMATED.' });
    }
  }

  const costs = lineResults.map((l) => l.annual_cost_saving_inr);
  let totalLines: Value;
  let partial: PartialSum | null = null;
  if (costs.length === 0) {
    totalLines = unknown('NO_LINES', 'no energy lines entered', ['lines']);
  } else if (costs.every(isKnown)) {
    totalLines = known(sumKnown(costs));
  } else {
    totalLines = dependsOn('a line cost saving is UNKNOWN', costs);
    if (costs.some(isKnown)) {
      partial = {
        label: 'known lines only, incomplete',
        value: sumKnown(costs),
        included_line_ids: lineResults.filter((l) => isKnown(l.annual_cost_saving_inr)).map((l) => l.id),
        excluded_line_ids: lineResults.filter((l) => !isKnown(l.annual_cost_saving_inr)).map((l) => l.id),
      };
    }
  }

  const otherParsed = readNumber(ctx, p.other_annual_cost_change_inr, 'project.other_annual_cost_change_inr', 'none');
  let other: Value;
  let flagUsed = false;
  if (otherParsed.state === 'ok') {
    other = known(otherParsed.value);
  } else if (otherParsed.state === 'blank' && p.no_other_cost_change === true) {
    other = known(D.ZERO);
    flagUsed = true;
  } else {
    other = toValue(otherParsed, 'project.other_annual_cost_change_inr');
  }

  const net = combine('net annual saving needs all line cost savings and the other cost change', totalLines, other, D.sub);

  const capex = toValue(readNumber(ctx, p.capex_inr, 'project.capex_inr', 'nonNegative'), 'project.capex_inr');
  let payback: PaybackValue;
  if (!isKnown(net) || !isKnown(capex)) {
    payback = dependsOn('payback needs capex and net annual saving', [capex, net]);
  } else if (D.isPositive(net.value)) {
    payback = known(D.div(capex.value, net.value));
  } else {
    payback = notAchieved('Net annual saving is 0 or negative, so the project cost is not recovered.');
  }

  const rate = toValue(readNumber(ctx, p.discount_rate_pct, 'project.discount_rate_pct', 'nonNegative'), 'project.discount_rate_pct');
  const horizonParsed = readNumber(ctx, p.horizon_years, 'project.horizon_years', 'integerAtLeastOne');
  const horizon = toValue(horizonParsed, 'project.horizon_years');
  let npv: Value;
  if (isKnown(net) && isKnown(capex) && isKnown(rate) && isKnown(horizon)) {
    const r = D.div(rate.value, D.fromInteger(100));
    const onePlusR = D.add(D.ONE, r);
    const years = Number(horizon.value.units);
    // Running discount factor: one rounded division per year. The exact power (1 + r)^t grows
    // to thousands of digits over a long horizon and froze the browser tab. The factor is kept at
    // NPV_FACTOR_SCALE places, finer than the 28 places used elsewhere, so rounding stays far
    // below any displayed figure.
    let annuity = D.ZERO;
    let factor = D.ONE;
    for (let t = 1; t <= years; t += 1) {
      factor = D.div(factor, onePlusR, NPV_FACTOR_SCALE);
      annuity = D.add(annuity, factor);
    }
    npv = known(D.sub(D.mul(annuity, net.value), capex.value));
  } else {
    npv = dependsOn('NPV needs capex, net annual saving, discount rate and horizon', [capex, net, rate, horizon]);
  }

  const missingMap = new Map<string, Set<string>>();
  const addMissing = (v: { kind: string }, blocks: string): void => {
    if (isUnknown(v)) {
      for (const field of (v as Unknown).missing) {
        if (!missingMap.has(field)) {
          missingMap.set(field, new Set());
        }
        (missingMap.get(field) as Set<string>).add(blocks);
      }
    }
  };
  for (const l of lineResults) {
    addMissing(l.period_saving, `${l.id} period saving`);
    addMissing(l.annual_saving, `${l.id} annual saving`);
    addMissing(l.annual_cost_saving_inr, `${l.id} annual cost saving`);
  }
  addMissing(net, 'net annual saving');
  addMissing(payback, 'simple payback');
  addMissing(npv, 'NPV');
  for (const l of lineResults) {
    if (l.baseline_basis === null) {
      const field = lineField(l.id, 'baseline_basis');
      missingMap.set(field, (missingMap.get(field) ?? new Set()).add('basis label in the report'));
    }
  }
  const missing: MissingItem[] = [...missingMap.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([field, blocks]) => ({ field, blocks: [...blocks].sort() }));

  return {
    engine_version: ENGINE_VERSION,
    inputs_hash: inputsHash(input),
    synthetic: p.synthetic === true,
    lines: lineResults,
    errors: ctx.errors,
    total_line_cost_saving_inr: totalLines,
    partial_cost_saving_inr: partial,
    other_annual_cost_change_inr: other,
    other_cost_change_flag_used: flagUsed,
    net_annual_saving_inr: net,
    simple_payback_years: payback,
    npv_inr: npv,
    missing,
    status: {
      state: missing.length === 0 && ctx.errors.length === 0 ? 'COMPLETE' : 'INCOMPLETE',
      missing_count: missing.length,
      label: 'ESTIMATED',
    },
  };
};
