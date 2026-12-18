// Field definitions for the energy assessment form. Pure data, no React, so the report, the
// UI check script and the page all read the same labels and "Why do we need this?" text.
// Field ids match docs/green-ledger/stage-a/20-first-feature-decision.md section 5.2.
// No default value is defined for any numeric field: blank is UNKNOWN, a typed 0 is a stated zero.

export type FieldKind = 'text' | 'decimal' | 'integer' | 'select' | 'checkbox';

export interface FieldOption {
  value: string;
  label: string;
}

export interface FieldSpec {
  id: string;
  label: string;
  /** Unit text shown beside the label, if the field has one. */
  unit?: string;
  kind: FieldKind;
  /** Content of the "Why do we need this?" disclosure. */
  help: string;
  /** What to collect when the field is blank. Used in the missing data list. */
  collect: string;
  maxLength?: number;
  options?: readonly FieldOption[];
}

export const MAX_NAME_LENGTH = 120;
export const MAX_NOTE_LENGTH = 300;
export const MAX_NUMBER_LENGTH = 40;

export const SECTOR_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Not stated' },
  { value: 'manufacturing general', label: 'Manufacturing, general' },
  { value: 'textiles', label: 'Textiles' },
  { value: 'cold storage', label: 'Cold storage' },
  { value: 'other', label: 'Other' },
];

export const CARRIER_OPTIONS: readonly FieldOption[] = [
  { value: 'electricity', label: 'Electricity' },
  { value: 'diesel', label: 'Diesel' },
  { value: 'furnace oil', label: 'Furnace oil' },
  { value: 'LPG', label: 'LPG' },
  { value: 'natural gas', label: 'Natural gas' },
  { value: 'coal', label: 'Coal' },
  { value: 'biomass', label: 'Biomass' },
  { value: 'other', label: 'Other (give a label)' },
];

export const UNIT_OPTIONS: readonly FieldOption[] = [
  { value: 'kWh', label: 'kWh' },
  { value: 'MWh', label: 'MWh' },
  { value: 'litre', label: 'litre' },
  { value: 'kg', label: 'kg' },
  { value: 'tonne', label: 'tonne' },
  { value: 'cubic metre', label: 'cubic metre' },
  { value: 'GJ', label: 'GJ' },
];

export const ELECTRIC_UNIT_OPTIONS: readonly FieldOption[] = UNIT_OPTIONS.filter((u) => u.value === 'kWh' || u.value === 'MWh');

export const MODE_OPTIONS: readonly FieldOption[] = [
  { value: 'A', label: 'A: I have a metered or billed quantity' },
  { value: 'B', label: 'B: I am estimating from equipment power (electricity only)' },
];

export const BASIS_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Choose one' },
  { value: 'METERED', label: 'Metered' },
  { value: 'BILLED', label: 'Billed' },
  { value: 'ESTIMATED', label: 'Estimated' },
];

export const PROJECT_FIELDS: readonly FieldSpec[] = [
  {
    id: 'project_name',
    label: 'Project name',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'Printed at the top of the report so you can tell this estimate from others. It does not change any number. Leave it blank if you prefer.',
    collect: 'A short name for the project.',
  },
  {
    id: 'site_label',
    label: 'Site label',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'Printed in the report to say which site the figures are for. It does not change any number.',
    collect: 'The name of the plant or site.',
  },
  {
    id: 'sector_profile',
    label: 'Sector profile',
    kind: 'select',
    options: SECTOR_OPTIONS,
    help: 'Printed in the report as context only. It is never used in a calculation and does not add any rule or factor.',
    collect: 'The sector the site belongs to.',
  },
  {
    id: 'capex_inr',
    label: 'Project cost (capex)',
    unit: 'INR',
    kind: 'decimal',
    help: 'The one-time cost of the measure. Simple payback and NPV divide or subtract it. Without it those two results stay UNKNOWN. Enter 0 only if the cost really is zero.',
    collect: 'A vendor quote or purchase estimate for the measure.',
  },
  {
    id: 'other_annual_cost_change_inr',
    label: 'Change in other yearly costs (maintenance, labour)',
    unit: 'INR per year',
    kind: 'decimal',
    help: 'Extra yearly costs caused by the measure, such as maintenance or labour. A rise in cost is a positive number and a fall is negative. It is subtracted from the saving to give the net saving. If there is no such change, tick the box below instead of typing 0.',
    collect: 'An estimate of yearly maintenance and labour cost before and after the measure.',
  },
  {
    id: 'no_other_cost_change',
    label: 'There is no change in other yearly costs',
    kind: 'checkbox',
    help: 'Ticking this states that other yearly costs do not change, so the field above can stay blank without making the net saving UNKNOWN. If you typed a number above, that number is used instead.',
    collect: 'Confirmation that maintenance and labour costs do not change.',
  },
  {
    id: 'discount_rate_pct',
    label: 'Discount rate',
    unit: 'percent per year',
    kind: 'decimal',
    help: 'Used only for NPV, to give less weight to savings that arrive later. There is no default. Without it NPV stays UNKNOWN and the other results still show. Use the rate your finance team applies.',
    collect: 'The discount rate your finance team uses for projects of this kind.',
  },
  {
    id: 'horizon_years',
    label: 'Evaluation horizon',
    unit: 'whole years',
    kind: 'integer',
    help: 'The number of years of savings counted in NPV. Whole years, 1 or more. Without it NPV stays UNKNOWN.',
    collect: 'The number of years you want to count the saving for, for example the expected life of the equipment.',
  },
  {
    id: 'periods_per_year',
    label: 'Number of such periods in a year',
    unit: 'periods',
    kind: 'decimal',
    help: 'Your quantities are for one period, for example one month. Enter how many such periods fit in a year (12 for monthly figures) so the saving can be stated per year. It is never assumed. Without it the yearly figures stay UNKNOWN.',
    collect: 'How many periods of the length you used make up one year.',
  },
];

export const LINE_FIELDS: readonly FieldSpec[] = [
  {
    id: 'carrier',
    label: 'Energy carrier',
    kind: 'select',
    options: CARRIER_OPTIONS,
    help: 'Which energy source this line is about. It is a label only. No conversion between carriers is done and litres are never added to kWh.',
    collect: 'The energy source this line covers.',
  },
  {
    id: 'carrier_label',
    label: 'Carrier label',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'Only for the carrier "Other". Say what the energy source is so the report names it.',
    collect: 'The name of the energy source.',
  },
  {
    id: 'unit',
    label: 'Unit',
    kind: 'select',
    options: UNIT_OPTIONS,
    help: 'The unit for this line. Baseline and after-measure quantities are compared in this unit. Only kWh and MWh convert into each other, by the plain prefix relation 1 MWh = 1000 kWh. Any other mix is rejected.',
    collect: 'The unit on the meter or bill.',
  },
  {
    id: 'mode',
    label: 'How you state the energy',
    kind: 'select',
    options: MODE_OPTIONS,
    help: 'Mode A uses quantities you read from a meter or bill. Mode B works out electricity from equipment power, operating hours and load, and is labelled ESTIMATED because nameplate values can differ from real load.',
    collect: 'Whether you have metered or billed quantities, or only equipment details.',
  },
  {
    id: 'baseline_qty',
    label: 'Baseline quantity per period',
    unit: 'in the line unit',
    kind: 'decimal',
    help: 'How much energy was used in one period before the measure. The saving is this minus the after-measure quantity. Blank means UNKNOWN, and a typed 0 means none was used.',
    collect: 'A metered baseline for a representative period, or a recent bill.',
  },
  {
    id: 'baseline_unit',
    label: 'Unit of the baseline figure',
    kind: 'select',
    help: 'Leave as "Same as line unit" unless the baseline was read in a different unit that can convert (kWh and MWh only).',
    collect: 'The unit used for the baseline reading.',
  },
  {
    id: 'post_qty',
    label: 'Quantity per period after the measure',
    unit: 'in the line unit',
    kind: 'decimal',
    help: 'How much energy is used (or is expected to be used) in one period after the measure. Use a measured value if you have one, or the vendor figure and say so in the basis. Blank means UNKNOWN, not zero.',
    collect: 'A metered figure after the measure, or the vendor specification.',
  },
  {
    id: 'post_unit',
    label: 'Unit of the after-measure figure',
    kind: 'select',
    help: 'Leave as "Same as line unit" unless this figure was read in a different unit that can convert (kWh and MWh only).',
    collect: 'The unit used for the after-measure figure.',
  },
  {
    id: 'power_kw_before',
    label: 'Electrical input power before',
    unit: 'kW',
    kind: 'decimal',
    help: 'Input power of the equipment before the measure. Energy per period is power times operating hours times load fraction. Blank means UNKNOWN.',
    collect: 'The rated input power from the nameplate or data sheet.',
  },
  {
    id: 'power_kw_after',
    label: 'Electrical input power after',
    unit: 'kW',
    kind: 'decimal',
    help: 'Input power of the equipment after the measure, for example a new motor or drive. Blank means UNKNOWN.',
    collect: 'The rated input power of the new equipment from the data sheet or quote.',
  },
  {
    id: 'hours_per_period',
    label: 'Operating hours per period',
    unit: 'hours',
    kind: 'decimal',
    help: 'How many hours the equipment runs in one period. It is multiplied by power and load fraction. Blank means UNKNOWN.',
    collect: 'Run-hour records or shift logs for a representative period.',
  },
  {
    id: 'load_fraction',
    label: 'Average load as a fraction of rated input power',
    unit: '0 to 1',
    kind: 'decimal',
    help: 'How hard the equipment works on average, as a fraction of its rated input power (0.5 means half). A fraction cannot exceed 1. There is no default: a guessed value would change the result, so blank gives UNKNOWN.',
    collect: 'A load measurement or a stated load profile for the equipment.',
  },
  {
    id: 'tariff_inr_per_unit',
    label: 'Price paid per unit',
    unit: 'INR per line unit',
    kind: 'decimal',
    help: 'A flat price per unit, used to turn the energy saving into rupees. Demand charges and time of day rates are not modelled. Without it the cost saving, net saving, payback and NPV stay UNKNOWN.',
    collect: 'A recent bill or supplier quote showing the price per unit.',
  },
  {
    id: 'tariff_source_note',
    label: 'Where the price comes from',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'A note such as a bill number or quote reference. It is printed in the report so a reader can check the price. It does not change any number.',
    collect: 'A bill number or quote reference for the price.',
  },
  {
    id: 'baseline_basis',
    label: 'Basis of the baseline',
    kind: 'select',
    options: BASIS_OPTIONS,
    help: 'Says how reliable the baseline is: read from a meter, taken from a bill, or estimated. The report prints it next to the figures. Choosing none leaves it listed as missing.',
    collect: 'Whether the baseline came from a meter, a bill or an estimate.',
  },
];

export const SENSITIVITY_FIELDS: readonly FieldSpec[] = [
  {
    id: 'tariff_steps',
    label: 'Price what-if steps',
    unit: 'percent, comma separated',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Shows how the results move if the price per unit is higher or lower than entered. Each step is a percent change, for example -10, 0, 10. It is a what-if table, not a forecast. Leave blank to skip it.',
    collect: 'Percent changes in price that you want to test.',
  },
  {
    id: 'hours_steps',
    label: 'Operating hours what-if steps',
    unit: 'percent, comma separated',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Shows how the results move if operating hours are higher or lower. It changes only lines in mode B, which use hours. It is a what-if table, not a forecast. Leave blank to skip it.',
    collect: 'Percent changes in operating hours that you want to test.',
  },
];

const ALL_FIELDS: readonly FieldSpec[] = [...PROJECT_FIELDS, ...LINE_FIELDS, ...SENSITIVITY_FIELDS];

export const findField = (id: string): FieldSpec | undefined => ALL_FIELDS.find((f) => f.id === id);

/** "line-2.tariff_inr_per_unit" -> { line: "line-2", field: "tariff_inr_per_unit" }. */
export const splitFieldId = (fullId: string): { line: string | null; field: string } => {
  if (fullId.startsWith('project.')) {
    return { line: null, field: fullId.slice('project.'.length) };
  }
  const dot = fullId.indexOf('.');
  if (dot > 0) {
    return { line: fullId.slice(0, dot), field: fullId.slice(dot + 1) };
  }
  return { line: null, field: fullId };
};
