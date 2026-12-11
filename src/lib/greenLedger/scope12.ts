// Scope 1 and 2 activity inventory (GL-S06, Scope 1 and 2 part): a personal record of activity lines with
// completeness, period coverage and emission lines that exist only when a registered, reviewed factor applies.
//
// Rules held in code:
// - The tool holds no emission factor and no GWP table. Emission lines come only from registry resolveFactor().
//   The production bundle has zero factors, so every emission line and every total is UNKNOWN with a reason code.
// - UNKNOWN is never zero. A blank quantity is UNKNOWN. A total with any UNKNOWN line is UNKNOWN.
// - Scope 2 location-based and market-based are separate results and are never added together or netted.
//   Location-based uses a grid-average factor. Operating, build and combined margin factors are never selectable
//   for Scope 2 (docs/green-ledger/stage-b/06-factor-source.md). Market-based needs complete instrument evidence.
// - Scope 1 and Scope 2 are never added into one figure.
// Pure functions of the form, the registry bundle and an injected generatedAt. No network, no storage, no clock.
import * as D from './decimal.ts';
import { bad, choiceField, csvCell, ImportError, isRecord, MAX_IMPORT_CHARS, numberField, textField } from './exports.ts';
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH } from './fields.ts';
import { NO_FACTOR_MESSAGE } from './emissions.ts';
import type { FactorReference } from './emissions.ts';
import { formatDayNumber, parseIsoDate } from './permits.ts';
import { PRODUCT_NAME } from './productName.ts';
import { checkEntry, isIsoDate, isSyntheticEntry, resolveFactor, validateEntry } from './registry/loader.ts';
import type { ResolveOptions } from './registry/loader.ts';
import { PRODUCTION_BUNDLE } from './registry/productionBundle.ts';
import type { RegistryBundle, RegistryEntry } from './registry/types.ts';
import { BANNED_WORD_PATTERNS } from './report.ts';
import { CBAM_EXTRA_BANNED } from './cbam.ts';
import { CATEGORY_OPTIONS, EVIDENCE_OPTIONS, INSTRUMENT_TYPE_OPTIONS, scopeOf } from './scope12Fields.ts';
import { hashCanonical } from './sha256.ts';
import { convert, isRegisteredUnit } from './units.ts';

export const SCOPE12_SCHEMA_VERSION = 'gl-scope12-inventory/1';
export const SCOPE12_VERSION = '1.0.0';
export const MAX_LINES = 500;
export const REVIEWED_METHOD_AUTO='MC-REVIEWED-AUTO';
export const REVIEWED_METHOD_VERSION='1';
export function reviewedScope12Bases(ctx:ContextRow,registry:RegistryBundle=PRODUCTION_BUNDLE):string[]{
  if(!ctx.geography||!isIsoDate(ctx.period_start)||!isIsoDate(ctx.period_end)||ctx.period_end<ctx.period_start)return [];
  return [...new Set(registry.entries.filter(e=>!isSyntheticEntry(e)&&e.status==='ACTIVE'&&(e.scope==='1'||e.scope==='2')&&validateEntry(e).length===0&&!D.isNegative(D.parseDecimal(e.factor_value))&&!(e.scope==='2'&&isMarginEntry(e))&&checkEntry(e,{activity_type:e.activity_type,activity_unit:e.unit_in,period_start:ctx.period_start,period_end:ctx.period_end,geography:ctx.geography,method_id:e.calculation_method,method_version:e.calculation_method_version,gwp_basis:e.gwp_basis}).rejection===null).map(e=>e.gwp_basis))].sort();
}

export const SCOPE12_LIMITS_TEXT: readonly string[] = [
  'This is your own inventory of activity data. It is a working record, not a filed report, and it is not legal advice.',
  'No emission factor is registered in this version, so every emission figure and every total is UNKNOWN. The tool does not estimate one.',
  'Activity quantities, periods, evidence notes and instrument details are exactly as you typed them. The tool supplies none of them.',
  'The tool ships no GWP table. A line gets a number only when a registered factor states the same GWP basis you named.',
  'Scope 2 location-based and market-based results are kept apart and are never added or netted. Scope 1 and Scope 2 are never added into one figure.',
  'Operating, build and combined margin figures are never used for Scope 2. Market-based needs instrument details you enter, and the tool cannot check that an instrument is genuine or retired.',
  'A blank entry is UNKNOWN, never zero. Completeness and period coverage count only what you entered, and say nothing about whether the inventory is complete for any purpose.',
];

// ---------------------------------------------------------------- form state

export interface ContextRow {
  organisation: string;
  period_start: string;
  period_end: string;
  geography: string;
  method_id: string;
  method_version: string;
  gwp_basis: string;
}

export interface ActivityRow {
  id: string;
  facility: string;
  category: string;
  energy_type: string;
  period_start: string;
  period_end: string;
  quantity: string;
  unit: string;
  data_source: string;
  evidence_status: string;
  instrument_type: string;
  instrument_id: string;
  instrument_volume: string;
  instrument_vintage: string;
  instrument_period_start: string;
  instrument_period_end: string;
  instrument_ownership: string;
}

export interface Scope12Form {
  context: ContextRow;
  lines: ActivityRow[];
}

export const emptyContext = (): ContextRow => ({ organisation: '', period_start: '', period_end: '', geography: '', method_id: '', method_version: '', gwp_basis: '' });
export const emptyActivity = (id: string): ActivityRow => ({
  id, facility: '', category: '', energy_type: '', period_start: '', period_end: '', quantity: '', unit: '', data_source: '', evidence_status: '',
  instrument_type: '', instrument_id: '', instrument_volume: '', instrument_vintage: '', instrument_period_start: '', instrument_period_end: '', instrument_ownership: '',
});
export const emptyScope12Form = (): Scope12Form => ({ context: emptyContext(), lines: [] });

export const nextLineId = (rows: readonly { id: string }[]): string => {
  const used = new Set(rows.map((r) => r.id));
  for (let n = 1; n <= MAX_LINES + 1; n += 1) {
    if (!used.has(`L${n}`)) {
      return `L${n}`;
    }
  }
  return `L${rows.length + 1}`;
};

// ---------------------------------------------------------------- normalise and validate

export interface Scope12Error {
  field: string;
  message: string;
}

const MAX_DIGITS = 15;
const oneOf = (value: string, options: readonly { value: string }[]): boolean => options.some((o) => o.value === value);

const decimalText = (raw: string): { text: string } | { error: string } => {
  const t = raw.trim();
  if (t === '') {
    return { text: '' };
  }
  if (!D.isDecimalText(t)) {
    return { error: 'must be plain digits with an optional decimal point, for example 12.5' };
  }
  if (D.isNegative(D.parseDecimal(t))) {
    return { error: 'cannot be negative' };
  }
  const whole = /^-?(\d+)/.exec(t);
  if (whole !== null && whole[1].replace(/^0+(?=\d)/, '').length > MAX_DIGITS) {
    return { error: `must have at most ${MAX_DIGITS} digits before the decimal point` };
  }
  return { text: D.toString(D.parseDecimal(t)) };
};

export interface NormalisedScope12 {
  inputs: Scope12Form;
  errors: Scope12Error[];
}

export const normaliseScope12Form = (form: Scope12Form): NormalisedScope12 => {
  const errors: Scope12Error[] = [];
  const err = (field: string, message: string): void => {
    errors.push({ field, message });
  };
  const date = (value: string, field: string, label: string): string => {
    const t = value.trim();
    if (t !== '' && !isIsoDate(t)) {
      err(field, `${label} must be a real date written YYYY-MM-DD.`);
    }
    return t;
  };
  const order = (a: string, b: string, field: string, label: string): void => {
    if (isIsoDate(a) && isIsoDate(b) && b < a) {
      err(field, `${label} end is before its start.`);
    }
  };

  const c = form.context;
  const context: ContextRow = {
    organisation: c.organisation.trim(),
    period_start: date(c.period_start, 'context.period_start', 'Reporting period start'),
    period_end: date(c.period_end, 'context.period_end', 'Reporting period end'),
    geography: c.geography.trim(),
    method_id: c.method_id.trim(),
    method_version: c.method_version.trim(),
    gwp_basis: c.gwp_basis.trim(),
  };
  order(context.period_start, context.period_end, 'context.period_end', 'Reporting period');

  const ids = new Set<string>();
  const lines: ActivityRow[] = form.lines.map((r) => {
    const key = (f: string): string => `lines.${r.id}.${f}`;
    if (ids.has(r.id)) {
      err(`lines.${r.id}.id`, `Line id ${r.id} is used twice.`);
    }
    ids.add(r.id);
    const row: ActivityRow = {
      id: r.id,
      facility: r.facility.trim(),
      category: r.category,
      energy_type: r.energy_type.trim(),
      period_start: date(r.period_start, key('period_start'), 'Activity period start'),
      period_end: date(r.period_end, key('period_end'), 'Activity period end'),
      quantity: '',
      unit: r.unit,
      data_source: r.data_source.trim(),
      evidence_status: r.evidence_status,
      instrument_type: r.instrument_type,
      instrument_id: r.instrument_id.trim(),
      instrument_volume: '',
      instrument_vintage: r.instrument_vintage.trim(),
      instrument_period_start: date(r.instrument_period_start, key('instrument_period_start'), 'Instrument period start'),
      instrument_period_end: date(r.instrument_period_end, key('instrument_period_end'), 'Instrument period end'),
      instrument_ownership: r.instrument_ownership.trim(),
    };
    order(row.period_start, row.period_end, key('period_end'), 'Activity period');
    order(row.instrument_period_start, row.instrument_period_end, key('instrument_period_end'), 'Instrument period');
    for (const [field, raw] of [['quantity', r.quantity], ['instrument_volume', r.instrument_volume]] as const) {
      const out = decimalText(raw);
      if ('error' in out) {
        err(key(field), `${field === 'quantity' ? 'Quantity' : 'Instrument volume'} ${out.error}.`);
      } else {
        row[field] = out.text;
      }
    }
    if (!oneOf(row.category, CATEGORY_OPTIONS)) err(key('category'), 'Choose one of the listed categories.');
    if (!oneOf(row.evidence_status, EVIDENCE_OPTIONS)) err(key('evidence_status'), 'Choose one of the listed record states.');
    if (!oneOf(row.instrument_type, INSTRUMENT_TYPE_OPTIONS)) err(key('instrument_type'), 'Choose one of the listed instrument types.');
    if (row.unit !== '' && !isRegisteredUnit(row.unit)) err(key('unit'), 'Choose one of the listed units.');
    if (row.instrument_vintage !== '' && !/^\d{4}$/.test(row.instrument_vintage)) err(key('instrument_vintage'), 'Vintage must be a four digit year, for example 2025.');
    return row;
  });
  return { inputs: { context, lines }, errors };
};

// ---------------------------------------------------------------- emission lines

export type Basis = 'scope1' | 'scope2_location' | 'scope2_market';
export const BASIS_TEXT: Record<Basis, string> = {
  scope1: 'Scope 1',
  scope2_location: 'Scope 2 location-based',
  scope2_market: 'Scope 2 market-based',
};

export interface EmissionResult {
  basis: Basis;
  status: 'KNOWN' | 'UNKNOWN';
  code: string;
  reason: string;
  missing: string[];
  value: string | null;
  unit_out: string | null;
  factor: FactorReference | null;
}

/** Registry activity_type a factor must carry for a line. Documented so a reviewed factor can be registered to match. */
export const activityKey = (basis: Basis, row: Pick<ActivityRow, 'category' | 'energy_type'>): string =>
  basis === 'scope1'
    ? `scope1/${row.category}/${row.energy_type.trim().toLowerCase()}`
    : `${basis === 'scope2_location' ? 'scope2_location' : 'scope2_market'}/${row.category}`;

const MARGIN_WORDS = /\b(operating margin|build margin|combined margin)\b/i;
const MARGIN_ABBREVIATIONS = /\b(OM|BM|CM)\b/;
export const isMarginEntry = (e: RegistryEntry): boolean =>
  [e.id, e.name, e.activity_type, e.calculation_method, e.boundary, e.factor_unit].some((t) => MARGIN_WORDS.test(t) || MARGIN_ABBREVIATIONS.test(t));

const unknownEmission = (basis: Basis, code: string, reason: string, missing: string[] = []): EmissionResult => ({
  basis, status: 'UNKNOWN', code, reason, missing: [...new Set(missing)].sort(), value: null, unit_out: null, factor: null,
});

const INSTRUMENT_FIELDS: [keyof ActivityRow, string][] = [
  ['instrument_type', 'instrument type'],
  ['instrument_id', 'instrument identifier'],
  ['instrument_volume', 'instrument volume'],
  ['instrument_vintage', 'instrument vintage'],
  ['instrument_period_start', 'instrument period start'],
  ['instrument_period_end', 'instrument period end'],
  ['instrument_ownership', 'instrument ownership note'],
];

export const emissionFor = (basis: Basis, row: ActivityRow, ctx: ContextRow, registry: RegistryBundle, options: ResolveOptions = {}): EmissionResult => {
  const lineMissing: string[] = [];
  if (row.quantity === '') lineMissing.push(`${row.id}.quantity`);
  if (row.unit === '') lineMissing.push(`${row.id}.unit`);
  if (row.period_start === '') lineMissing.push(`${row.id}.period_start`);
  if (row.period_end === '') lineMissing.push(`${row.id}.period_end`);
  if (basis === 'scope1' && row.energy_type === '') lineMissing.push(`${row.id}.energy_type`);
  const ctxMissing = (['geography', 'method_id', 'method_version', 'gwp_basis'] as const).filter((f) => ctx[f] === '').map((f) => `context.${f}`);

  if (basis === 'scope2_market') {
    const absent = INSTRUMENT_FIELDS.filter(([f]) => row[f] === '').map(([f]) => `${row.id}.${f}`);
    if (absent.length > 0) {
      return unknownEmission(basis, 'MARKET_BASED_NO_INSTRUMENT', 'Market-based needs complete instrument details for this line. Without them the market-based result is UNKNOWN.', absent);
    }
    if (row.period_start !== '' && row.period_end !== '' && (row.instrument_period_start > row.period_start || row.instrument_period_end < row.period_end)) {
      return unknownEmission(basis, 'INSTRUMENT_PERIOD_MISMATCH', 'The instrument period does not cover the whole activity period, so the market-based result is UNKNOWN.');
    }
  }

  const key = activityKey(basis, row);
  const expectedScope = basis === 'scope1' ? '1' : '2';
  let candidates = registry.entries.filter((e) => e.activity_type === key);
  if (candidates.length === 0) {
    return unknownEmission(basis, 'NO_AUTHORISED_FACTOR', NO_FACTOR_MESSAGE, [...lineMissing, ...ctxMissing]);
  }
  if (basis !== 'scope1') {
    const withoutMargin = candidates.filter((e) => !isMarginEntry(e));
    if (withoutMargin.length === 0) {
      return unknownEmission(basis, 'MARGIN_FACTOR_NOT_ALLOWED', 'Only operating, build or combined margin figures are registered for this line. They are never used for Scope 2.');
    }
    candidates = withoutMargin;
  }
  candidates = candidates.filter((e) => e.scope === expectedScope);
  if (candidates.length === 0) {
    return unknownEmission(basis, 'SCOPE_MISMATCH', `A registered entry exists for this activity but it is not a Scope ${expectedScope} factor.`);
  }
  const missing = [...lineMissing, ...ctxMissing];
  if (missing.length > 0) {
    return unknownEmission(
      basis,
      'EMISSIONS_CONTEXT_MISSING',
      `A reviewed emission factor exists for this activity, but it cannot be applied because these are not provided: ${missing.join(', ')}. A GWP basis left as UNSPECIFIED is one of them.`,
      missing,
    );
  }

  const request = {activity_type:key,activity_unit:row.unit,period_start:row.period_start,period_end:row.period_end,geography:ctx.geography,method_id:ctx.method_id,method_version:ctx.method_version,gwp_basis:ctx.gwp_basis};
  const auto=ctx.method_id===REVIEWED_METHOD_AUTO;
  if(auto&&ctx.method_version!==REVIEWED_METHOD_VERSION)return unknownEmission(basis,'METHOD_MISMATCH','Unrecognised guided method version.');
  if(auto){
    // Do not choose among overlapping sources, even if both values happen to match.
    candidates=candidates.filter(e=>e.status==='ACTIVE'&&validateEntry(e).length===0&&!D.isNegative(D.parseDecimal(e.factor_value))&&checkEntry(e,{...request,method_id:e.calculation_method,method_version:e.calculation_method_version},options).rejection===null);
    if(candidates.length!==1)return unknownEmission(basis,candidates.length?'FACTOR_AMBIGUOUS':'NO_AUTHORISED_FACTOR',candidates.length?'Multiple reviewed factors match this line. Select an explicit method or resolve the overlap.':'No active reviewed factor matches this line and greenhouse gas basis.');
    request.method_id=candidates[0].calculation_method;request.method_version=candidates[0].calculation_method_version;
  }
  const resolved = resolveFactor({ ...registry, entries: candidates },request,options);
  if (!resolved.ok) {
    return unknownEmission(basis, resolved.code, resolved.message);
  }
  const entry = resolved.entry;
  if(!D.isDecimalText(entry.factor_value)||D.isNegative(D.parseDecimal(entry.factor_value)))return unknownEmission(basis,'INVALID_FACTOR_VALUE','A gross emission factor must have a valid non-negative decimal value.');
  const qty = convert(D.parseDecimal(row.quantity), row.unit, entry.unit_in);
  if (!qty.ok) {
    return unknownEmission(basis, 'UNIT_INCOMPATIBLE', qty.message);
  }
  if (basis === 'scope2_market' && D.compare(D.parseDecimal(row.instrument_volume), D.parseDecimal(row.quantity)) < 0) {
    return unknownEmission(basis, 'INSTRUMENT_VOLUME_SHORT', 'The instrument volume is smaller than the quantity. The tool has no rule for the uncovered part, so the market-based result is UNKNOWN.');
  }
  const value = D.mul(qty.value, D.parseDecimal(entry.factor_value));
  return {
    basis,
    status: 'KNOWN',
    code: 'KNOWN',
    reason: '',
    missing: [],
    value: D.toString(value),
    unit_out: entry.unit_out,
    factor: {
      factor_id: entry.id,
      factor_version: entry.version,
      method_id: entry.calculation_method,
      method_version: entry.calculation_method_version,
      gwp_basis: entry.gwp_basis,
      bundle_version: registry.bundleVersion,
      bundle_hash: registry.bundleHash,
      warnings: resolved.warnings,
    },
  };
};

export interface Total {
  basis: Basis;
  status: 'KNOWN' | 'UNKNOWN';
  code: string;
  reason: string;
  value: string | null;
  unit_out: string | null;
}

const totalFor = (basis: Basis, results: readonly EmissionResult[]): Total => {
  const mine = results.filter((r) => r.basis === basis);
  const unknownTotal = (code: string, reason: string): Total => ({ basis, status: 'UNKNOWN', code, reason, value: null, unit_out: null });
  if (mine.length === 0) {
    return unknownTotal('NO_LINES', 'No lines of this kind were entered.');
  }
  const unknowns = mine.filter((r) => r.status === 'UNKNOWN');
  if (unknowns.length > 0) {
    const codes = [...new Set(unknowns.map((r) => r.code))].sort().join(', ');
    return unknownTotal('DEPENDS_ON_UNKNOWN', `${unknowns.length} of ${mine.length} lines are UNKNOWN (${codes}), so the total is UNKNOWN. UNKNOWN lines are never counted as zero.`);
  }
  const units = new Set(mine.map((r) => r.unit_out));
  if (units.size !== 1) {
    return unknownTotal('UNIT_MISMATCH', 'The lines use different output units, so they are not added.');
  }
  const sum = mine.reduce((acc, r) => {
    // Engine-generated results can exceed the user-input text length. Their exact decimal representation is bounded by the factor and input limits.
    const [whole,fraction='']=(r.value??'0').split('.');
    return D.add(acc,{units:BigInt(whole+fraction),scale:fraction.length});
  }, D.ZERO);
  return { basis, status: 'KNOWN', code: 'KNOWN', reason: '', value: D.toString(sum), unit_out: mine[0].unit_out };
};

// ---------------------------------------------------------------- completeness and coverage

export interface MissingItem {
  line_id: string;
  items: string[];
}

export interface CoverageGap {
  facility: string;
  category: string;
  from: string;
  to: string;
  days: number;
}

export interface CoverageNote {
  facility: string;
  category: string;
  line_ids: string[];
  note: string;
}

export interface Completeness {
  lines: number;
  scope1_lines: number;
  scope2_lines: number;
  complete_lines: number;
  missing: MissingItem[];
  gaps: CoverageGap[];
  notes: CoverageNote[];
  reporting_period_known: boolean;
}

const missingItems = (r: ActivityRow): string[] => {
  const items: string[] = [];
  if (r.facility === '') items.push('facility');
  if (r.category === '') items.push('category');
  if (r.energy_type === '' && scopeOf(r.category) === '1') items.push('fuel, gas or energy type');
  if (r.period_start === '' || r.period_end === '') items.push('activity period');
  if (r.quantity === '') items.push('quantity');
  if (r.unit === '') items.push('unit');
  if (r.data_source === '') items.push('data source');
  if (r.evidence_status === '') items.push('supporting record state');
  else if (r.evidence_status === 'missing') items.push('supporting record (marked missing)');
  return items;
};

const buildCompleteness = (inputs: Scope12Form): Completeness => {
  const { context, lines } = inputs;
  const missing: MissingItem[] = [];
  for (const r of lines) {
    const items = missingItems(r);
    if (items.length > 0) missing.push({ line_id: r.id, items });
  }
  const gaps: CoverageGap[] = [];
  const notes: CoverageNote[] = [];
  const rs = parseIsoDate(context.period_start);
  const re = parseIsoDate(context.period_end);
  const reportingKnown = rs !== null && re !== null && re >= rs;
  const groups = new Map<string, ActivityRow[]>();
  for (const r of lines) {
    const k = JSON.stringify([r.facility, r.category]);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const [k, rows] of [...groups.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const [facility, category] = JSON.parse(k) as [string, string];
    const spans = rows
      .map((r) => ({ id: r.id, type: r.energy_type.toLowerCase(), a: parseIsoDate(r.period_start), b: parseIsoDate(r.period_end) }))
      .filter((s): s is { id: string; type: string; a: number; b: number } => s.a !== null && s.b !== null && s.b >= s.a)
      .sort((x, y) => x.a - y.a || x.b - y.b || (x.id < y.id ? -1 : 1));
    for (let i = 0; i < spans.length; i += 1) {
      for (let j = i + 1; j < spans.length; j += 1) {
        if (spans[j].a <= spans[i].b && spans[i].type === spans[j].type) {
          notes.push({ facility, category, line_ids: [spans[i].id, spans[j].id], note: `Lines ${spans[i].id} and ${spans[j].id} cover some of the same days for the same energy type. Check that nothing is counted twice.` });
        }
      }
    }
    if (reportingKnown && spans.length > 0) {
      let cursor = rs;
      for (const s of spans) {
        if (s.b < rs || s.a > re) continue;
        if (s.a > cursor) {
          gaps.push({ facility, category, from: formatDayNumber(cursor), to: formatDayNumber(s.a - 1), days: s.a - cursor });
        }
        cursor = Math.max(cursor, s.b + 1);
      }
      if (cursor <= re) {
        gaps.push({ facility, category, from: formatDayNumber(cursor), to: formatDayNumber(re), days: re - cursor + 1 });
      }
      for (const s of spans) {
        if (s.a < rs || s.b > re) {
          notes.push({ facility, category, line_ids: [s.id], note: `Line ${s.id} reaches outside the reporting period.` });
        }
      }
    }
  }
  return {
    lines: lines.length,
    scope1_lines: lines.filter((r) => scopeOf(r.category) === '1').length,
    scope2_lines: lines.filter((r) => scopeOf(r.category) === '2').length,
    complete_lines: lines.length - missing.length,
    missing,
    gaps,
    notes,
    reporting_period_known: reportingKnown,
  };
};

// ---------------------------------------------------------------- inventory

export interface LineView {
  row: ActivityRow;
  scope: '1' | '2' | null;
  results: EmissionResult[];
  missing: string[];
}

export interface Scope12Inventory {
  errors: Scope12Error[];
  inputs: Scope12Form;
  inputsHash: string;
  inventoryId: string;
  generatedAt: string;
  bundleVersion: string;
  bundleHash: string;
  lines: LineView[];
  totals: Total[];
  completeness: Completeness;
  statusText: string;
}

const hashInputs = (inputs: Scope12Form): string => hashCanonical(inputs);

export const buildScope12Inventory = (form: Scope12Form, generatedAt: string, registry: RegistryBundle = PRODUCTION_BUNDLE, options: ResolveOptions = {}): Scope12Inventory => {
  const { inputs, errors } = normaliseScope12Form(form);
  const inputsHash = hashInputs(inputs);
  const completeness = buildCompleteness(inputs);
  const instrumentCounts=new Map<string,number>();
  for(const r of inputs.lines)if(scopeOf(r.category)==='2'&&r.instrument_id){const k=r.instrument_id.toLowerCase();instrumentCounts.set(k,(instrumentCounts.get(k)??0)+1);}
  const lines: LineView[] = inputs.lines.map((row) => {
    const scope = scopeOf(row.category);
    const bases: Basis[] = scope === '1' ? ['scope1'] : scope === '2' ? ['scope2_location', 'scope2_market'] : [];
    const results = bases.map((b) => {
      const result=emissionFor(b,row,inputs.context,registry,options);
      if(b==='scope2_market'&&result.status==='KNOWN'&&(instrumentCounts.get(row.instrument_id.toLowerCase())??0)>1)return unknownEmission(b,'INSTRUMENT_REUSED','This instrument identifier is used on more than one activity line. Allocation and retirement must be reviewed before using a market-based total.');
      return result;
    });
    if (scope === null) {
      results.push(unknownEmission('scope1', 'CATEGORY_MISSING', 'Choose an activity category so the line can be placed in Scope 1 or Scope 2.', [`${row.id}.category`]));
    }
    return { row, scope, results, missing: completeness.missing.find((m) => m.line_id === row.id)?.items ?? [] };
  });
  const all = lines.flatMap((l) => l.results);
  const totals = (['scope1', 'scope2_location', 'scope2_market'] as const).map((b) => totalFor(b, all));
  const known = all.filter((r) => r.status === 'KNOWN').length;
  const statusText =
    lines.length === 0
      ? 'No activity lines entered. Emission figures are UNKNOWN. Figures are from your own entries.'
      : `${lines.length} activity line${lines.length === 1 ? '' : 's'} entered, ${completeness.complete_lines} with every detail filled. ${known === 0 ? 'Every emission figure and every total is UNKNOWN because no registered emission factor applies.' : `${known} emission line${known === 1 ? '' : 's'} computed from a registered factor, ${all.length - known} UNKNOWN.`} ${completeness.gaps.length} period gap${completeness.gaps.length === 1 ? '' : 's'} found. From your own entries.`;
  return {
    errors,
    inputs,
    inputsHash,
    inventoryId: `GLS-${inputsHash.slice(0, 10).toUpperCase()}`,
    generatedAt,
    bundleVersion: registry.bundleVersion,
    bundleHash: registry.bundleHash,
    lines,
    totals,
    completeness,
    statusText,
  };
};

export const findScope12BannedWords = (text: string): string[] =>
  [...BANNED_WORD_PATTERNS, ...CBAM_EXTRA_BANNED].flatMap((re) => {
    const m = re.exec(text);
    return m === null ? [] : [m[0]];
  });

// ---------------------------------------------------------------- JSON and CSV

export interface Scope12ExportRecord {
  schemaVersion: string;
  productName: string;
  inventoryVersion: string;
  inventoryId: string;
  generatedAt: string;
  limits: readonly string[];
  inputs: Scope12Form;
  inputsHash: string;
  registry: { bundleVersion: string; bundleHash: string };
  lines: { id: string; scope: '1' | '2' | null; missing: string[]; results: EmissionResult[] }[];
  totals: Total[];
  completeness: Completeness;
}

export const buildScope12ExportRecord = (inv: Scope12Inventory): Scope12ExportRecord => ({
  schemaVersion: SCOPE12_SCHEMA_VERSION,
  productName: PRODUCT_NAME,
  inventoryVersion: SCOPE12_VERSION,
  inventoryId: inv.inventoryId,
  generatedAt: inv.generatedAt,
  limits: SCOPE12_LIMITS_TEXT,
  inputs: inv.inputs,
  inputsHash: inv.inputsHash,
  registry: { bundleVersion: inv.bundleVersion, bundleHash: inv.bundleHash },
  lines: inv.lines.map((l) => ({ id: l.row.id, scope: l.scope, missing: l.missing, results: l.results })),
  totals: inv.totals,
  completeness: inv.completeness,
});

export const exportScope12Json = (inv: Scope12Inventory): string => `${JSON.stringify(buildScope12ExportRecord(inv), null, 2)}\n`;

export const CSV_TABLES = ['lines', 'gaps'] as const;
export type CsvTable = (typeof CSV_TABLES)[number];

export const SCOPE12_CSV_HEADERS: Record<CsvTable, readonly string[]> = {
  lines: [
    'id', 'facility', 'category', 'scope', 'energy_type', 'period_start', 'period_end', 'quantity', 'unit', 'data_source', 'supporting_record',
    'instrument_type', 'instrument_id', 'instrument_volume', 'instrument_vintage', 'instrument_period_start', 'instrument_period_end', 'instrument_ownership',
    'missing_items', 'basis', 'emission', 'emission_unit', 'code', 'reason',
  ],
  gaps: ['facility', 'category', 'from', 'to', 'days'],
};

const U = (s: string): string => (s === '' ? 'UNKNOWN' : s);

/** One CSV per table. UNKNOWN is written as text, never blank or 0. One row per emission basis. Typed text is guarded against spreadsheet formulas. */
export const exportScope12Csv = (inv: Scope12Inventory, table: CsvTable): string => {
  const t = (s: string): string => csvCell(U(s), true);
  const n = (s: string): string => csvCell(U(s), false);
  const plain = (s: string): string => csvCell(s, false);
  const rows: string[][] = [];
  if (table === 'lines') {
    for (const l of inv.lines) {
      const r = l.row;
      const head = [t(r.id), t(r.facility), plain(U(r.category)), plain(l.scope ?? 'UNKNOWN'), t(r.energy_type), n(r.period_start), n(r.period_end), n(r.quantity), plain(U(r.unit)), t(r.data_source), plain(U(r.evidence_status)),
        plain(U(r.instrument_type)), t(r.instrument_id), n(r.instrument_volume), n(r.instrument_vintage), n(r.instrument_period_start), n(r.instrument_period_end), t(r.instrument_ownership), plain(l.missing.join('; '))];
      for (const e of l.results) {
        rows.push([...head, plain(BASIS_TEXT[e.basis]), plain(e.value ?? 'UNKNOWN'), plain(e.unit_out ?? ''), plain(e.code), plain(e.reason)]);
      }
    }
  } else {
    inv.completeness.gaps.forEach((g) => rows.push([t(g.facility), plain(U(g.category)), plain(g.from), plain(g.to), String(g.days)]));
  }
  return `${[SCOPE12_CSV_HEADERS[table].join(','), ...rows.map((r) => r.join(','))].join('\r\n')}\r\n`;
};

export const scope12FileName = (inv: Scope12Inventory, extension: 'json' | CsvTable): string =>
  extension === 'json' ? `${inv.inventoryId.toLowerCase()}-scope12-inventory.json` : `${inv.inventoryId.toLowerCase()}-scope12-${extension}.csv`;

// ---------------------------------------------------------------- import

export type Scope12ImportOutcome = { ok: true; form: Scope12Form } | { ok: false; message: string };

const strictKeys = (rec: Record<string, unknown>, allowed: readonly string[], path: string): void => {
  for (const key of Object.keys(rec)) {
    if (!allowed.includes(key)) {
      throw bad(`${path}.${key}`, 'is not a field this inventory uses, so the file was not loaded');
    }
  }
};
const str = (rec: Record<string, unknown>, key: string, path: string, max: number): string => textField(rec, key, path, max) ?? '';
const num = (rec: Record<string, unknown>, key: string, path: string): string => numberField(rec, key, path) ?? '';
const pick = (rec: Record<string, unknown>, key: string, path: string, allowed: readonly { value: string }[]): string =>
  choiceField(rec, key, path, allowed.map((o) => o.value)) ?? '';

const CONTEXT_KEYS = ['organisation', 'period_start', 'period_end', 'geography', 'method_id', 'method_version', 'gwp_basis'];
const LINE_KEYS = Object.keys(emptyActivity('x'));
const TOP_KEYS = ['schemaVersion', 'productName', 'inventoryVersion', 'inventoryId', 'generatedAt', 'limits', 'inputs', 'inputsHash', 'registry', 'lines', 'totals', 'completeness'];

const readInputs = (raw: unknown): Scope12Form => {
  if (!isRecord(raw)) {
    throw bad('inputs', 'must be an object');
  }
  strictKeys(raw, ['context', 'lines'], 'inputs');
  const c = raw.context;
  if (!isRecord(c)) {
    throw bad('inputs.context', 'must be an object');
  }
  strictKeys(c, CONTEXT_KEYS, 'inputs.context');
  const context: ContextRow = {
    organisation: str(c, 'organisation', 'inputs.context', MAX_NAME_LENGTH),
    period_start: str(c, 'period_start', 'inputs.context', 10),
    period_end: str(c, 'period_end', 'inputs.context', 10),
    geography: str(c, 'geography', 'inputs.context', MAX_NAME_LENGTH),
    method_id: str(c, 'method_id', 'inputs.context', MAX_NAME_LENGTH),
    method_version: str(c, 'method_version', 'inputs.context', MAX_NAME_LENGTH),
    gwp_basis: str(c, 'gwp_basis', 'inputs.context', MAX_NAME_LENGTH),
  };
  if (!Array.isArray(raw.lines) || raw.lines.length > MAX_LINES) {
    throw bad('inputs.lines', `must be a list of at most ${MAX_LINES} lines`);
  }
  const lines = raw.lines.map((r: unknown, i: number): ActivityRow => {
    const p = `inputs.lines[${i}]`;
    if (!isRecord(r)) {
      throw bad(p, 'must be an object');
    }
    strictKeys(r, LINE_KEYS, p);
    const id = textField(r, 'id', p, 20);
    if (id === null || !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw bad(`${p}.id`, 'is required and may hold letters, digits, - and _');
    }
    return {
      id,
      facility: str(r, 'facility', p, MAX_NAME_LENGTH),
      category: pick(r, 'category', p, CATEGORY_OPTIONS),
      energy_type: str(r, 'energy_type', p, MAX_NAME_LENGTH),
      period_start: str(r, 'period_start', p, 10),
      period_end: str(r, 'period_end', p, 10),
      quantity: num(r, 'quantity', p),
      unit: str(r, 'unit', p, 20),
      data_source: str(r, 'data_source', p, MAX_NOTE_LENGTH),
      evidence_status: pick(r, 'evidence_status', p, EVIDENCE_OPTIONS),
      instrument_type: pick(r, 'instrument_type', p, INSTRUMENT_TYPE_OPTIONS),
      instrument_id: str(r, 'instrument_id', p, MAX_NAME_LENGTH),
      instrument_volume: num(r, 'instrument_volume', p),
      instrument_vintage: str(r, 'instrument_vintage', p, 4),
      instrument_period_start: str(r, 'instrument_period_start', p, 10),
      instrument_period_end: str(r, 'instrument_period_end', p, 10),
      instrument_ownership: str(r, 'instrument_ownership', p, MAX_NOTE_LENGTH),
    };
  });
  return { context, lines };
};

/**
 * Read a saved inventory. Unknown fields are refused. Results stored in the file are ignored and rebuilt.
 * The hash is unkeyed, so it catches accidental damage, not deliberate editing.
 */
export const parseScope12Import = (text: string): Scope12ImportOutcome => {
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
    if (!isRecord(parsed) || parsed.schemaVersion !== SCOPE12_SCHEMA_VERSION) {
      throw new ImportError('IMPORT_SCHEMA_UNSUPPORTED', `The file is not a ${SCOPE12_SCHEMA_VERSION} record.`);
    }
    strictKeys(parsed, TOP_KEYS, 'file');
    const form = readInputs(parsed.inputs);
    const norm = normaliseScope12Form(form);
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
