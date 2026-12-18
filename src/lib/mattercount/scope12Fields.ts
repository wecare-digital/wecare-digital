// Field definitions for the Scope 1 and 2 inventory (GL-S06, Scope 1 and 2 part). Pure data, no React.
// Every quantity, period, evidence note and instrument detail is typed by the user. No default value is defined here.
// A blank field is UNKNOWN. The tool ships no emission factor and no GWP table. The GWP basis is a text the user
// chooses and it is matched by exact text against a registered factor, never converted.
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH } from './fields.ts';
import type { FieldOption, FieldSpec } from './fields.ts';
import { UNIT_IDS } from './units.ts';

export const CATEGORY_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Not stated' },
  { value: 'stationary_combustion', label: 'Scope 1: stationary combustion (boilers, furnaces, generators)' },
  { value: 'mobile_combustion', label: 'Scope 1: mobile combustion (company vehicles, forklifts)' },
  { value: 'process', label: 'Scope 1: process emissions' },
  { value: 'fugitive', label: 'Scope 1: fugitive emissions and refrigerants' },
  { value: 'purchased_electricity', label: 'Scope 2: purchased electricity' },
  { value: 'purchased_steam', label: 'Scope 2: purchased steam' },
  { value: 'purchased_heat', label: 'Scope 2: purchased heat' },
  { value: 'purchased_cooling', label: 'Scope 2: purchased cooling' },
];

export const SCOPE1_CATEGORIES: readonly string[] = ['stationary_combustion', 'mobile_combustion', 'process', 'fugitive'];
export const SCOPE2_CATEGORIES: readonly string[] = ['purchased_electricity', 'purchased_steam', 'purchased_heat', 'purchased_cooling'];

export const scopeOf = (category: string): '1' | '2' | null => (SCOPE1_CATEGORIES.includes(category) ? '1' : SCOPE2_CATEGORIES.includes(category) ? '2' : null);

export const UNIT_CHOICES: readonly FieldOption[] = [{ value: '', label: 'Choose a unit' }, ...UNIT_IDS.map((u) => ({ value: u, label: u }))];

export const EVIDENCE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Not stated' },
  { value: 'held', label: 'Held (I have the bill, meter reading or record)' },
  { value: 'missing', label: 'Missing (I need to get it)' },
  { value: 'estimated', label: 'Estimated (no record, my own estimate)' },
];

export const INSTRUMENT_TYPE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'None / not stated' },
  { value: 'rec', label: 'Renewable energy certificate' },
  { value: 'ppa', label: 'Power purchase agreement' },
  { value: 'supplier_specific', label: 'Supplier-specific contract or statement' },
  { value: 'other', label: 'Other (describe in the ownership text)' },
];

const DATE_HELP = 'Write the date as YYYY-MM-DD, for example 2026-03-31.';

export const CONTEXT_FIELDS: readonly FieldSpec[] = [
  {
    id: 'organisation',
    label: 'Organisation',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The name of the organisation the inventory is for. It is printed on the report and is not checked against any list.',
    collect: 'The organisation name.',
  },
  {
    id: 'period_start',
    label: 'Reporting period start',
    kind: 'text',
    maxLength: 10,
    help: `The first day of the period your inventory covers. It is used to list days that none of your activity lines cover. ${ DATE_HELP }`,
    collect: 'The first day of the reporting period.',
  },
  {
    id: 'period_end',
    label: 'Reporting period end',
    kind: 'text',
    maxLength: 10,
    help: `The last day of the period your inventory covers. ${ DATE_HELP }`,
    collect: 'The last day of the reporting period.',
  },
  {
    id: 'geography',
    label: 'Site geography',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The geography code a registered emission factor must name, for example IN. It is matched by exact text. The tool registers no factor today, so it has nothing to match yet.',
    collect: 'The geography code of your sites.',
  },
  {
    id: 'method_id',
    label: 'Calculation method id',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The method id a registered factor must name. It is matched by exact text. No method is chosen for you.',
    collect: 'The calculation method id.',
  },
  {
    id: 'method_version',
    label: 'Calculation method version',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The version of that method. It is matched by exact text against the registered factor.',
    collect: 'The calculation method version.',
  },
  {
    id: 'gwp_basis',
    label: 'GWP basis (global warming potential source)',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'Name the GWP source your report uses. Leave it blank for UNSPECIFIED. The tool ships no GWP table, so it never converts a gas to CO2e by itself. A line gets a number only when a registered factor states the same GWP basis.',
    collect: 'The GWP basis, or UNSPECIFIED.',
  },
];

export const ACTIVITY_FIELDS: readonly FieldSpec[] = [
  {
    id: 'facility',
    label: 'Facility or site',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The plant or site the activity happened at, so lines for different sites stay apart and their dates are checked separately.',
    collect: 'The site of the activity.',
  },
  {
    id: 'category',
    label: 'Activity category',
    kind: 'select',
    options: CATEGORY_OPTIONS,
    help: 'Which kind of activity this line records. Categories 1 to 4 are Scope 1 and the purchased energy categories are Scope 2. The category decides which kind of factor could apply later.',
    collect: 'The activity category.',
  },
  {
    id: 'energy_type',
    label: 'Fuel, gas or energy type',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The name of the fuel, refrigerant gas or energy, for example diesel or grid electricity. A registered factor must use the same name for the line to get a number.',
    collect: 'The fuel, gas or energy type.',
  },
  {
    id: 'period_start',
    label: 'Activity period start',
    kind: 'text',
    maxLength: 10,
    help: `The first day this quantity covers, for example the first day of the bill. ${ DATE_HELP }`,
    collect: 'The first day the quantity covers.',
  },
  {
    id: 'period_end',
    label: 'Activity period end',
    kind: 'text',
    maxLength: 10,
    help: `The last day this quantity covers. ${ DATE_HELP }`,
    collect: 'The last day the quantity covers.',
  },
  {
    id: 'quantity',
    label: 'Quantity',
    kind: 'decimal',
    maxLength: 40,
    help: 'The amount used in the period, copied from a bill or meter. Type 0 only when the amount really was zero. Blank is UNKNOWN and is never counted as zero.',
    collect: 'The quantity used in the period.',
  },
  {
    id: 'unit',
    label: 'Unit',
    kind: 'select',
    options: UNIT_CHOICES,
    help: 'The unit of the quantity. Only kWh and MWh convert to each other. Other units never convert, and the tool does not turn litres or kilograms into energy.',
    collect: 'The unit of the quantity.',
  },
  {
    id: 'data_source',
    label: 'Data source',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Where the quantity came from, for example an electricity bill number or a fuel register page. It is a note for you and your reader.',
    collect: 'Where the quantity came from.',
  },
  {
    id: 'evidence_status',
    label: 'Supporting record',
    kind: 'select',
    options: EVIDENCE_OPTIONS,
    help: 'Whether you hold a record for this quantity. It is a note for you. Nothing is uploaded.',
    collect: 'Whether you hold a record for the quantity.',
  },
  {
    id: 'instrument_type',
    label: 'Market-based instrument type (Scope 2 only)',
    kind: 'select',
    options: INSTRUMENT_TYPE_OPTIONS,
    help: 'Fill the instrument fields only if you hold a contract or certificate for this electricity or energy. Without one, the market-based result is UNKNOWN. Location-based needs no instrument.',
    collect: 'The instrument type, if any.',
  },
  {
    id: 'instrument_id',
    label: 'Instrument identifier',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The certificate or contract number, copied from the document.',
    collect: 'The instrument identifier.',
  },
  {
    id: 'instrument_volume',
    label: 'Instrument volume (same unit as the quantity)',
    kind: 'decimal',
    maxLength: 40,
    help: 'The volume the instrument covers, in the same unit as the quantity above. If it is smaller than the quantity, the market-based result is UNKNOWN, because the tool has no rule for the uncovered part.',
    collect: 'The volume the instrument covers.',
  },
  {
    id: 'instrument_vintage',
    label: 'Instrument vintage (year)',
    kind: 'text',
    maxLength: 4,
    help: 'The year the instrument was generated or issued for, as four digits, for example 2025.',
    collect: 'The instrument vintage year.',
  },
  {
    id: 'instrument_period_start',
    label: 'Instrument period start',
    kind: 'text',
    maxLength: 10,
    help: `The first day the instrument covers. ${ DATE_HELP }`,
    collect: 'The first day the instrument covers.',
  },
  {
    id: 'instrument_period_end',
    label: 'Instrument period end',
    kind: 'text',
    maxLength: 10,
    help: `The last day the instrument covers. It must cover the activity period, or the market-based result is UNKNOWN. ${ DATE_HELP }`,
    collect: 'The last day the instrument covers.',
  },
  {
    id: 'instrument_ownership',
    label: 'Instrument ownership and retirement note',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Say in your own words who holds the instrument and whether it is retired for your use, so the same instrument is not claimed twice. The tool cannot check this.',
    collect: 'Who holds the instrument and whether it is retired for your use.',
  },
];
