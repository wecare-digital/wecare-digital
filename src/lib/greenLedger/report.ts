// Report model for the energy assessment. Pure function of the input, the engine result and the
// registry, so screen, print, CSV and JSON all read the same text. Layout follows
// docs/green-ledger/stage-a/20-first-feature-decision.md section 5.4.
// Wording rules: no compliance, certification or savings guarantee words; no em dashes;
// emissions are UNKNOWN unless the registry resolves a reviewed factor.
import * as D from './decimal.ts';
import { calculate, ENGINE_VERSION, INPUT_SCHEMA_VERSION } from './engine.ts';
import type { AssessmentInput, AssessmentResult, LineInput, LineResult } from './engine.ts';
import { calculateEmissions, NO_FACTOR_MESSAGE } from './emissions.ts';
import type { EmissionsContext, EmissionsResult } from './emissions.ts';
import { findField, LINE_FIELDS, PROJECT_FIELDS, splitFieldId } from './fields.ts';
import { PRODUCT_NAME } from './productName.ts';
import { PRODUCTION_BUNDLE } from './registry/productionBundle.ts';
import type { ResolveOptions } from './registry/loader.ts';
import type { RegistryBundle } from './registry/types.ts';
import { ROUNDING_POLICY } from './rounding.ts';
import { sensitivityGrid } from './sensitivity.ts';
import { isKnown } from './value.ts';
import type { PaybackValue, Value } from './value.ts';

export const REPORT_SCHEMA_VERSION = 'gl-energy-report/1';

export const STATUS_SENTENCE = 'Estimate from the figures you entered. Not a guarantee.';
export const LIMITS_TEXT: readonly string[] = [
  'This is a calculation from the numbers you entered. It was not checked by any person or authority.',
  'It does not state savings will be achieved, and is not an energy audit, equipment sizing, a subsidy or loan assessment, or a statement about any law.',
];

/** Words the generated report must never contain (doc 20 section 5.4, risk R-13). */
export const BANNED_WORD_PATTERNS: readonly RegExp[] = [
  /\bcompliant\b/i,
  /\bcompliance\b/i,
  /\bcertified\b/i,
  /\bverified\b/i,
  /\baudit-grade\b/i,
  /\bguaranteed\b/i,
  /\bapproved\b/i,
  /\beligible\b/i,
  /\bmeets\b/i,
];

export const findBannedWords = (text: string): string[] =>
  BANNED_WORD_PATTERNS.flatMap((re) => {
    const m = re.exec(text);
    return m === null ? [] : [m[0]];
  });

export type CellKind = 'KNOWN' | 'UNKNOWN' | 'NOT_ACHIEVED';

export interface Cell {
  kind: CellKind;
  /** Text shown to the reader. UNKNOWN cells carry the word UNKNOWN, never a blank or 0. */
  text: string;
  /** Full precision decimal text for CSV and JSON. Null unless KNOWN. */
  exact: string | null;
  unit: string;
}

export interface Row {
  label: string;
  cell: Cell;
}

export interface TextRow {
  label: string;
  value: string;
}

export interface LineDetail {
  title: string;
  rows: Row[];
  warnings: string[];
}

export interface MissingRow {
  field: string;
  label: string;
  blocks: string[];
  collect: string;
}

export interface EmissionsSection {
  status: 'UNKNOWN' | 'KNOWN';
  code: string | null;
  heading: string;
  lines: string[];
}

export interface SensitivityRow {
  tariff_pct: string;
  hours_pct: string;
  net: Cell;
  payback: Cell;
  npv: Cell;
}

export interface SensitivitySection {
  tariffSteps: string[];
  hoursSteps: string[];
  rows: SensitivityRow[];
  notes: string[];
  errors: string[];
}

export interface ReportModel {
  schemaVersion: string;
  header: {
    productName: string;
    title: string;
    projectName: string;
    siteLabel: string;
    generatedAt: string;
    reportId: string;
    engineVersion: string;
    registryText: string;
    inputsHash: string;
    synthetic: boolean;
  };
  status: { state: 'COMPLETE' | 'INCOMPLETE'; label: 'ESTIMATED'; text: string; sentence: string };
  headline: string;
  summary: Row[];
  inputs: { project: TextRow[]; lines: { title: string; rows: TextRow[] }[] };
  lineDetail: LineDetail[];
  trace: { title: string; steps: string[] }[];
  emissions: EmissionsSection;
  sensitivity: SensitivitySection | null;
  assumptions: string[];
  inputProblems: string[];
  missing: MissingRow[];
  nextActions: string[];
  optionalHelp: { text: string; href: string };
  limits: string[];
  reproduction: string[];
  raw: { input: AssessmentInput; result: AssessmentResult; emissions: EmissionsResult };
}

export interface ReportOptions {
  /** ISO timestamp supplied by the caller. The report never reads the clock. */
  generatedAt: string;
  tariffSteps?: readonly string[];
  hoursSteps?: readonly string[];
  registry?: RegistryBundle;
  emissionsContext?: EmissionsContext | null;
  /** Test hook. The page never sets it, so synthetic registry entries are always refused. */
  emissionsOptions?: ResolveOptions;
}

const inr = (d: D.Decimal): string => D.formatFixed(d, ROUNDING_POLICY.inrPlaces, true);
const qty = (d: D.Decimal): string => D.formatFixed(d, ROUNDING_POLICY.quantityPlaces, true);
const years = (d: D.Decimal): string => D.formatFixed(d, ROUNDING_POLICY.yearsPlaces, true);

const lineName = (input: AssessmentInput, id: string): string => {
  const i = input.lines.findIndex((l) => l.id === id);
  return i >= 0 ? `Line ${i + 1}` : id;
};

/** "line-2.tariff_inr_per_unit" -> "Line 2 Price paid per unit". */
export const labelForFieldId = (input: AssessmentInput, fullId: string): string => {
  if (fullId === 'lines') {
    return 'Energy lines';
  }
  const { line, field } = splitFieldId(fullId);
  const spec = findField(field);
  const text = spec !== undefined ? spec.label : field;
  return line === null ? text : `${lineName(input, line)} ${text}`;
};

const replaceLineIds = (input: AssessmentInput, text: string): string =>
  input.lines.reduce((acc, l, i) => acc.split(l.id).join(`Line ${i + 1}`), text);

const needs = (input: AssessmentInput, v: { kind: string; missing?: readonly string[]; reason?: string }): string => {
  const ids = v.missing ?? [];
  if (ids.length > 0) {
    return ids.map((id) => labelForFieldId(input, id)).join('; ');
  }
  return v.reason ?? 'an input';
};

const cellOf = (input: AssessmentInput, v: Value | PaybackValue, fmt: (d: D.Decimal) => string, unit: string): Cell => {
  if (v.kind === 'KNOWN') {
    return { kind: 'KNOWN', text: unit === '' ? fmt(v.value) : `${fmt(v.value)} ${unit}`, exact: D.toString(v.value), unit };
  }
  if (v.kind === 'NOT_ACHIEVED') {
    return { kind: 'NOT_ACHIEVED', text: `NOT ACHIEVED: ${v.reason}`, exact: null, unit };
  }
  return { kind: 'UNKNOWN', text: `UNKNOWN: needs ${needs(input, v)}`, exact: null, unit };
};

const shortCell = (v: Value | PaybackValue, fmt: (d: D.Decimal) => string, unit: string): Cell => {
  if (v.kind === 'KNOWN') {
    return { kind: 'KNOWN', text: `${fmt(v.value)} ${unit}`, exact: D.toString(v.value), unit };
  }
  if (v.kind === 'NOT_ACHIEVED') {
    return { kind: 'NOT_ACHIEVED', text: 'NOT ACHIEVED', exact: null, unit };
  }
  return { kind: 'UNKNOWN', text: 'UNKNOWN', exact: null, unit };
};

const ex = (v: Value | PaybackValue): string => {
  if (v.kind === 'KNOWN') {
    return D.toString(v.value);
  }
  return v.kind === 'NOT_ACHIEVED' ? 'NOT ACHIEVED' : 'UNKNOWN';
};

const par = (text: string): string => (text.startsWith('-') ? `(${text})` : text);

const typed = (raw: string | null | undefined): string => (raw === null || raw === undefined || raw.trim() === '' ? 'UNKNOWN' : raw.trim());

const carrierName = (l: LineInput): string => {
  const label = typeof l.carrier_label === 'string' ? l.carrier_label.trim() : '';
  return l.carrier === 'other' && label !== '' ? label : l.carrier;
};

const basisText = (l: LineInput, r: LineResult): string => {
  const basis = l.baseline_basis ?? null;
  if (r.mode === 'B') {
    return basis === null ? 'ESTIMATED (equipment estimate, mode B)' : `${basis}; ESTIMATED (equipment estimate, mode B)`;
  }
  return basis === null ? 'Not entered' : basis;
};

const entered = (raw: string | null | undefined, unit?: string): string => {
  const t = raw === null || raw === undefined ? '' : raw.trim();
  if (t === '') {
    return 'Not entered (UNKNOWN)';
  }
  return unit === undefined || unit === '' ? t : `${t} ${unit}`;
};

const projectInputRows = (input: AssessmentInput): TextRow[] => {
  const p = input.project;
  const values: Record<string, string> = {
    project_name: entered(p.project_name),
    site_label: entered(p.site_label),
    sector_profile: entered(p.sector_profile),
    capex_inr: entered(p.capex_inr, 'INR'),
    other_annual_cost_change_inr: entered(p.other_annual_cost_change_inr, 'INR per year'),
    no_other_cost_change: p.no_other_cost_change === true ? 'Yes, stated as no change' : 'No',
    discount_rate_pct: entered(p.discount_rate_pct, 'percent per year'),
    horizon_years: entered(p.horizon_years, 'years'),
    periods_per_year: entered(p.periods_per_year, 'periods'),
  };
  return PROJECT_FIELDS.map((f) => ({ label: f.label, value: values[f.id] ?? '' }));
};

const lineInputRows = (l: LineInput): TextRow[] => {
  const modeB = l.mode === 'B';
  const modeA = l.mode === 'A';
  const raw: Record<string, string> = {
    carrier: carrierName(l),
    carrier_label: entered(l.carrier_label),
    unit: l.unit,
    mode: modeB ? 'B: equipment estimate' : 'A: metered or billed quantity',
    baseline_qty: entered(l.baseline_qty, l.baseline_unit ?? l.unit),
    baseline_unit: entered(l.baseline_unit ?? l.unit),
    post_qty: entered(l.post_qty, l.post_unit ?? l.unit),
    post_unit: entered(l.post_unit ?? l.unit),
    power_kw_before: entered(l.power_kw_before, 'kW'),
    power_kw_after: entered(l.power_kw_after, 'kW'),
    hours_per_period: entered(l.hours_per_period, 'hours'),
    load_fraction: entered(l.load_fraction),
    tariff_inr_per_unit: entered(l.tariff_inr_per_unit, `INR per ${l.unit}`),
    tariff_source_note: entered(l.tariff_source_note),
    baseline_basis: l.baseline_basis ?? 'Not entered',
  };
  const modeAOnly = new Set(['baseline_qty', 'baseline_unit', 'post_qty', 'post_unit']);
  const modeBOnly = new Set(['power_kw_before', 'power_kw_after', 'hours_per_period', 'load_fraction']);
  return LINE_FIELDS.filter((f) => {
    if (f.id === 'carrier_label') {
      return l.carrier === 'other';
    }
    if (modeAOnly.has(f.id)) {
      return modeA && f.id.endsWith('qty');
    }
    if (modeBOnly.has(f.id)) {
      return modeB;
    }
    return true;
  }).map((f) => ({ label: f.label, value: raw[f.id] ?? '' }));
};

const traceForLine = (l: LineInput, r: LineResult, periods: string): { title: string; steps: string[] } => {
  const u = r.unit;
  const steps: string[] = [];
  if (l.mode === 'B') {
    const h = typed(l.hours_per_period);
    const lf = typed(l.load_fraction);
    steps.push(`Energy before = power before x hours x load fraction = ${typed(l.power_kw_before)} kW x ${h} x ${lf} = ${ex(r.energy_before)} ${u}`);
    steps.push(`Energy after = power after x hours x load fraction = ${typed(l.power_kw_after)} kW x ${h} x ${lf} = ${ex(r.energy_after)} ${u}`);
  } else {
    steps.push(`Energy before = baseline quantity = ${ex(r.energy_before)} ${u}`);
    steps.push(`Energy after = quantity after the measure = ${ex(r.energy_after)} ${u}`);
  }
  steps.push(`Saving per period = before - after = ${par(ex(r.energy_before))} - ${par(ex(r.energy_after))} = ${ex(r.period_saving)} ${u}`);
  steps.push(`Annual saving = saving per period x periods per year = ${par(ex(r.period_saving))} x ${periods} = ${ex(r.annual_saving)} ${u}`);
  steps.push(`Annual cost saving = annual saving x price per unit = ${par(ex(r.annual_saving))} x ${typed(l.tariff_inr_per_unit)} = ${ex(r.annual_cost_saving_inr)} INR`);
  return { title: '', steps };
};

const emissionsSection = (e: EmissionsResult): EmissionsSection => {
  if (e.status === 'UNKNOWN') {
    return {
      status: 'UNKNOWN',
      code: e.code,
      heading: `Emissions: UNKNOWN (${e.code})`,
      lines: [
        e.code === 'NO_AUTHORISED_FACTOR' ? `${NO_FACTOR_MESSAGE}.` : e.message,
        'No emission figure is shown and none has been estimated or assumed. The energy and cost figures above are still shown.',
      ],
    };
  }
  const lines: string[] = [];
  for (const l of e.lines) {
    lines.push(
      `${l.line_id}: annual change ${l.annual_change} ${l.unit_out} (a reduction is negative). Factor ${l.factor.factor_id} version ${l.factor.factor_version}, method ${l.factor.method_id} version ${l.factor.method_version}, GWP basis ${l.factor.gwp_basis}, registry bundle ${l.factor.bundle_version}.`,
    );
  }
  if (e.total_annual_change !== null) {
    lines.push(`Total annual change: ${e.total_annual_change.value} ${e.total_annual_change.unit_out}.`);
  } else {
    lines.push('No total is shown because the lines use different output units.');
  }
  return { status: 'KNOWN', code: null, heading: 'Emissions: calculated from a registered factor', lines };
};

const assumptionsFor = (input: AssessmentInput): string[] => {
  const list = [
    'The yearly saving is constant across the horizon, with end-of-year timing and no price escalation, as used in payback and NPV.',
    'Each energy carrier has one flat price per unit. Demand charges, kVA charges and time of day tariffs are not modelled.',
    'Operating hours and load fraction are used as you entered them.',
    'Measures do not interact. Lines are calculated one by one and added in INR only.',
    'No conversion is made between different carriers or between physical units and energy. Only kWh and MWh convert, by the prefix relation 1 MWh = 1000 kWh.',
    'A blank field means not entered and is shown as UNKNOWN. It is never treated as 0. A typed 0 is a stated zero.',
    ROUNDING_POLICY.statement,
    'Emissions are not calculated unless a registered, reviewed factor applies. See the emissions section.',
  ];
  if (input.lines.some((l) => l.mode === 'B')) {
    list.splice(3, 0, 'Mode B results are estimates. Nameplate or rated values may differ from actual load.');
  }
  return list;
};

const registryText = (registry: RegistryBundle): string =>
  `No external factors or rules are used for the energy figures. Registry bundle ${registry.bundleVersion} (hash ${registry.bundleHash}) holds ${registry.entries.length} emission factors.`;

export const buildReport = (input: AssessmentInput, options: ReportOptions): ReportModel => {
  const registry = options.registry ?? PRODUCTION_BUNDLE;
  const result = calculate(input);
  const emissions = calculateEmissions(input, result, registry, options.emissionsContext ?? null, options.emissionsOptions);
  const periods = typed(input.project.periods_per_year);

  // Summary rows.
  const summary: Row[] = [];
  result.lines.forEach((r, i) => {
    const name = `Line ${i + 1} (${carrierName(input.lines[i])})`;
    summary.push({ label: `${name} annual saving`, cell: cellOf(input, r.annual_saving, qty, r.unit) });
    summary.push({ label: `${name} annual cost saving`, cell: cellOf(input, r.annual_cost_saving_inr, inr, 'INR') });
  });
  summary.push({ label: 'Annual cost saving, all lines', cell: cellOf(input, result.total_line_cost_saving_inr, inr, 'INR') });
  if (result.partial_cost_saving_inr !== null) {
    const p = result.partial_cost_saving_inr;
    summary.push({
      label: `Partial sum (${p.label})`,
      cell: { kind: 'KNOWN', text: `${inr(p.value)} INR`, exact: D.toString(p.value), unit: 'INR' },
    });
  }
  summary.push({ label: 'Change in other yearly costs', cell: cellOf(input, result.other_annual_cost_change_inr, inr, 'INR') });
  summary.push({ label: 'Net annual saving', cell: cellOf(input, result.net_annual_saving_inr, inr, 'INR') });
  summary.push({ label: 'Simple payback', cell: cellOf(input, result.simple_payback_years, years, 'years') });
  summary.push({ label: 'NPV', cell: cellOf(input, result.npv_inr, inr, 'INR') });

  const net = result.net_annual_saving_inr;
  const headline = isKnown(net)
    ? `Estimated net annual saving: ${inr(net.value)} INR${D.isNegative(net.value) ? ' (negative means the measure costs more than it saves)' : ''}`
    : `Net annual saving cannot be calculated yet. It needs ${needs(input, net)}.`;

  // Line detail.
  const lineDetail: LineDetail[] = result.lines.map((r, i) => {
    const l = input.lines[i];
    return {
      title: `Line ${i + 1}: ${carrierName(l)} in ${r.unit}`,
      rows: [
        { label: 'Energy before, per period', cell: cellOf(input, r.energy_before, qty, r.unit) },
        { label: 'Energy after, per period', cell: cellOf(input, r.energy_after, qty, r.unit) },
        { label: 'Saving per period', cell: cellOf(input, r.period_saving, qty, r.unit) },
        {
          label: 'Periods per year',
          cell: { kind: periods === 'UNKNOWN' ? 'UNKNOWN' : 'KNOWN', text: periods === 'UNKNOWN' ? 'UNKNOWN: needs Number of such periods in a year' : periods, exact: periods === 'UNKNOWN' ? null : periods, unit: '' },
        },
        { label: 'Annual saving', cell: cellOf(input, r.annual_saving, qty, r.unit) },
        {
          label: `Price paid per ${r.unit}`,
          cell: typed(l.tariff_inr_per_unit) === 'UNKNOWN'
            ? { kind: 'UNKNOWN', text: `UNKNOWN: needs ${lineName(input, l.id)} Price paid per unit`, exact: null, unit: 'INR' }
            : { kind: 'KNOWN', text: `${typed(l.tariff_inr_per_unit)} INR`, exact: typed(l.tariff_inr_per_unit), unit: 'INR' },
        },
        { label: 'Annual cost saving', cell: cellOf(input, r.annual_cost_saving_inr, inr, 'INR') },
        { label: 'Basis of baseline', cell: { kind: 'KNOWN', text: basisText(l, r), exact: null, unit: '' } },
        { label: 'Where the price comes from', cell: { kind: 'KNOWN', text: entered(l.tariff_source_note), exact: null, unit: '' } },
      ],
      warnings: r.warnings,
    };
  });

  // Trace.
  const trace = result.lines.map((r, i) => {
    const t = traceForLine(input.lines[i], r, periods);
    return { ...t, title: `Line ${i + 1}: ${carrierName(input.lines[i])}` };
  });
  const projectSteps: string[] = [
    `Total line cost saving = sum of the annual cost savings = ${ex(result.total_line_cost_saving_inr)} INR`,
    `Net annual saving = total line cost saving - change in other yearly costs = ${par(ex(result.total_line_cost_saving_inr))} - ${par(ex(result.other_annual_cost_change_inr))} = ${ex(net)} INR`,
    `Simple payback = project cost / net annual saving = ${typed(input.project.capex_inr)} / ${par(ex(net))} = ${ex(result.simple_payback_years)} years`,
    `NPV = -project cost + sum over t = 1 to H of net annual saving / (1 + r)^t, with r = discount rate / 100 and H = horizon years. Project cost ${typed(input.project.capex_inr)} INR, discount rate ${typed(input.project.discount_rate_pct)} percent, H = ${typed(input.project.horizon_years)}. NPV = ${ex(result.npv_inr)} INR`,
  ];
  trace.push({ title: 'Project', steps: projectSteps });

  // Missing data.
  const missing: MissingRow[] = result.missing.map((m) => {
    const { field } = splitFieldId(m.field);
    return {
      field: m.field,
      label: labelForFieldId(input, m.field),
      blocks: m.blocks.map((b) => replaceLineIds(input, b)),
      collect: m.field === 'lines' ? 'Add at least one energy line.' : (findField(field)?.collect ?? 'The missing figure.'),
    };
  });

  // Sensitivity (optional).
  let sensitivity: SensitivitySection | null = null;
  const tariffSteps = [...(options.tariffSteps ?? [])];
  const hoursSteps = [...(options.hoursSteps ?? [])];
  if (tariffSteps.length > 0 && hoursSteps.length > 0) {
    const grid = sensitivityGrid(input, tariffSteps, hoursSteps);
    const notes = [
      'What-if table. Each row repeats the same calculation with the price and operating hours changed by the percent shown. It is not a forecast.',
      'UNKNOWN cells need the same inputs as the main results.',
    ];
    if (!grid.hours_axis_applies) {
      notes.push('No line uses operating hours (mode B), so the hours steps change nothing.');
    }
    sensitivity = {
      tariffSteps: grid.tariff_steps_pct,
      hoursSteps: grid.hours_steps_pct,
      rows: grid.cells.map((c) => ({
        tariff_pct: c.tariff_pct,
        hours_pct: c.hours_pct,
        net: shortCell(c.net_annual_saving_inr, inr, 'INR'),
        payback: shortCell(c.simple_payback_years, years, 'years'),
        npv: shortCell(c.npv_inr, inr, 'INR'),
      })),
      notes,
      errors: grid.errors.map((e) => `Step "${e.step}": ${e.message}`),
    };
  }

  const reportId = `GL-${result.inputs_hash.slice(0, 12)}`;
  const state = result.status.state;
  const statusText = state === 'COMPLETE' ? 'COMPLETE (all required inputs present)' : `INCOMPLETE (${result.status.missing_count} inputs missing)`;

  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    header: {
      productName: PRODUCT_NAME,
      title: 'Energy saving estimate',
      projectName: entered(input.project.project_name),
      siteLabel: entered(input.project.site_label),
      generatedAt: options.generatedAt,
      reportId,
      engineVersion: ENGINE_VERSION,
      registryText: registryText(registry),
      inputsHash: result.inputs_hash,
      synthetic: result.synthetic,
    },
    status: { state, label: 'ESTIMATED', text: statusText, sentence: STATUS_SENTENCE },
    headline,
    summary,
    inputs: {
      project: projectInputRows(input),
      lines: input.lines.map((l, i) => ({ title: `Line ${i + 1}`, rows: lineInputRows(l) })),
    },
    lineDetail,
    trace,
    emissions: emissionsSection(emissions),
    sensitivity,
    assumptions: assumptionsFor(input),
    inputProblems: result.errors.map((e) => `${labelForFieldId(input, e.field)}: ${e.message}`),
    missing,
    nextActions: [
      'Get a metered baseline for a representative period, or a recent bill.',
      'Get written vendor quotes for the measure, with the price and the expected power or use.',
      'Consider asking an energy auditor or engineer to review the figures. This tool has not established whether any formal qualification is needed for your purpose.',
      missing.length > 0 ? 'Fill in the fields listed under missing data, then run the estimate again.' : 'Change any figure and run the estimate again to compare cases.',
    ],
    optionalHelp: { text: 'If you want help with the next step, you can contact WECARE.DIGITAL. This is optional and the estimate does not depend on it.', href: '/contact/' },
    limits: [...LIMITS_TEXT],
    reproduction: [
      `Report ID: ${reportId}`,
      `Report schema: ${REPORT_SCHEMA_VERSION}`,
      `Input schema: ${input.schema_version ?? INPUT_SCHEMA_VERSION}`,
      `Engine version: ${ENGINE_VERSION}`,
      `Inputs hash (SHA-256): ${result.inputs_hash}`,
      `Registry bundle: ${registry.bundleVersion}, hash ${registry.bundleHash}, ${registry.entries.length} factors`,
      `Rounding: ${ROUNDING_POLICY.mode}; INR ${ROUNDING_POLICY.inrPlaces} places, quantities ${ROUNDING_POLICY.quantityPlaces}, years ${ROUNDING_POLICY.yearsPlaces}; internal division scale ${ROUNDING_POLICY.internalDivisionScale}`,
      'To reproduce: save the JSON export, open it with Import on the calculator page, and compare the inputs hash and the results. The page recomputes every figure from the inputs and ignores any figures stored in the file.',
    ],
    raw: { input, result, emissions },
  };
};

/** Every generated string in the model, for wording checks. Skips the raw engine data. */
export const reportStrings = (model: ReportModel): string[] => {
  const out: string[] = [];
  const walk = (v: unknown, key: string): void => {
    if (key === 'raw') {
      return;
    }
    if (typeof v === 'string') {
      out.push(v);
    } else if (Array.isArray(v)) {
      v.forEach((x) => walk(x, ''));
    } else if (v !== null && typeof v === 'object') {
      Object.entries(v as Record<string, unknown>).forEach(([k, x]) => walk(x, k));
    }
  };
  walk(model, '');
  return out;
};
