// Form state for the energy assessment and its conversion to and from engine input.
// Every value is a string. A blank string means "not entered" and stays UNKNOWN in the engine.
// There is no default for any numeric field.
import type { AssessmentInput, BaselineBasis, LineInput, Mode } from './engine.ts';

export interface ProjectForm {
  project_name: string;
  site_label: string;
  sector_profile: string;
  capex_inr: string;
  other_annual_cost_change_inr: string;
  no_other_cost_change: boolean;
  discount_rate_pct: string;
  horizon_years: string;
  periods_per_year: string;
  /** Set only by importing a file that carries the synthetic flag. Not editable. */
  synthetic: boolean;
  /** Carried through from an imported file so its hash is preserved. The form has no field for it. */
  activity_period: { start: string; end: string } | null;
}

export interface LineForm {
  id: string;
  carrier: string;
  carrier_label: string;
  unit: string;
  mode: Mode;
  baseline_unit: string;
  post_unit: string;
  baseline_qty: string;
  post_qty: string;
  power_kw_before: string;
  power_kw_after: string;
  hours_per_period: string;
  load_fraction: string;
  tariff_inr_per_unit: string;
  tariff_source_note: string;
  baseline_basis: '' | BaselineBasis;
}

export interface FormState {
  project: ProjectForm;
  lines: LineForm[];
  tariff_steps: string;
  hours_steps: string;
}

export const emptyLine = (id: string): LineForm => ({
  id,
  carrier: 'electricity',
  carrier_label: '',
  unit: 'kWh',
  mode: 'A',
  baseline_unit: '',
  post_unit: '',
  baseline_qty: '',
  post_qty: '',
  power_kw_before: '',
  power_kw_after: '',
  hours_per_period: '',
  load_fraction: '',
  tariff_inr_per_unit: '',
  tariff_source_note: '',
  baseline_basis: '',
});

export const emptyProject = (): ProjectForm => ({
  project_name: '',
  site_label: '',
  sector_profile: '',
  capex_inr: '',
  other_annual_cost_change_inr: '',
  no_other_cost_change: false,
  discount_rate_pct: '',
  horizon_years: '',
  periods_per_year: '',
  synthetic: false,
  activity_period: null,
});

export const emptyForm = (): FormState => ({
  project: emptyProject(),
  lines: [emptyLine('line-1')],
  tariff_steps: '',
  hours_steps: '',
});

/** Next unused "line-N" id. Ids are never reused after a line is removed in the same session. */
export const nextLineId = (lines: readonly LineForm[]): string => {
  let highest = 0;
  for (const l of lines) {
    const m = /^line-(\d+)$/.exec(l.id);
    if (m !== null) {
      highest = Math.max(highest, Number(m[1]));
    }
  }
  return `line-${highest + 1}`;
};

const blankToNull = (s: string): string | null => (s.trim() === '' ? null : s);

export const formToInput = (form: FormState): AssessmentInput => {
  const p = form.project;
  return {
    project: {
      project_name: blankToNull(p.project_name),
      site_label: blankToNull(p.site_label),
      sector_profile: blankToNull(p.sector_profile),
      capex_inr: blankToNull(p.capex_inr),
      other_annual_cost_change_inr: blankToNull(p.other_annual_cost_change_inr),
      no_other_cost_change: p.no_other_cost_change,
      discount_rate_pct: blankToNull(p.discount_rate_pct),
      horizon_years: blankToNull(p.horizon_years),
      periods_per_year: blankToNull(p.periods_per_year),
      activity_period: p.activity_period,
      synthetic: p.synthetic,
    },
    lines: form.lines.map(
      (l): LineInput => ({
        id: l.id,
        carrier: l.carrier,
        carrier_label: blankToNull(l.carrier_label),
        unit: l.unit,
        mode: l.mode,
        baseline_unit: blankToNull(l.baseline_unit),
        post_unit: blankToNull(l.post_unit),
        baseline_qty: blankToNull(l.baseline_qty),
        post_qty: blankToNull(l.post_qty),
        power_kw_before: blankToNull(l.power_kw_before),
        power_kw_after: blankToNull(l.power_kw_after),
        hours_per_period: blankToNull(l.hours_per_period),
        load_fraction: blankToNull(l.load_fraction),
        tariff_inr_per_unit: blankToNull(l.tariff_inr_per_unit),
        tariff_source_note: blankToNull(l.tariff_source_note),
        baseline_basis: l.baseline_basis === '' ? null : l.baseline_basis,
      }),
    ),
  };
};

const s = (v: string | null | undefined): string => (v === null || v === undefined ? '' : v);

export const inputToForm = (input: AssessmentInput, tariffSteps: string = '', hoursSteps: string = ''): FormState => {
  const p = input.project;
  return {
    project: {
      project_name: s(p.project_name),
      site_label: s(p.site_label),
      sector_profile: s(p.sector_profile),
      capex_inr: s(p.capex_inr),
      other_annual_cost_change_inr: s(p.other_annual_cost_change_inr),
      no_other_cost_change: p.no_other_cost_change === true,
      discount_rate_pct: s(p.discount_rate_pct),
      horizon_years: s(p.horizon_years),
      periods_per_year: s(p.periods_per_year),
      synthetic: p.synthetic === true,
      activity_period: p.activity_period ?? null,
    },
    lines: input.lines.map((l) => ({
      id: l.id,
      carrier: l.carrier,
      carrier_label: s(l.carrier_label),
      unit: l.unit,
      mode: l.mode,
      baseline_unit: s(l.baseline_unit),
      post_unit: s(l.post_unit),
      baseline_qty: s(l.baseline_qty),
      post_qty: s(l.post_qty),
      power_kw_before: s(l.power_kw_before),
      power_kw_after: s(l.power_kw_after),
      hours_per_period: s(l.hours_per_period),
      load_fraction: s(l.load_fraction),
      tariff_inr_per_unit: s(l.tariff_inr_per_unit),
      tariff_source_note: s(l.tariff_source_note),
      baseline_basis: l.baseline_basis ?? '',
    })),
    tariff_steps: tariffSteps,
    hours_steps: hoursSteps,
  };
};

export const MAX_STEPS = 7;

/** "-10, 0, 10" -> ["-10","0","10"]. Blank gives an empty list. More than MAX_STEPS entries are cut. */
export const parseSteps = (text: string): string[] =>
  text
    .split(',')
    .map((x) => x.trim())
    .filter((x) => x !== '')
    .slice(0, MAX_STEPS);
