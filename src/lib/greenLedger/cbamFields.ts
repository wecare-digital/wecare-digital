// Field definitions for the CBAM supplier pack (GL-S02). Pure data, no React.
// Labels follow the structure of the European Commission CBAM communication template for installations
// (evidence E-069, 18 December 2024 version; a newer version may exist). Only labels that were read are used:
// reporting period start and end, source streams, electricity consumption, import and export of measurable heat,
// production route, purchased precursors, and the verifier's accreditation.
// No default value and no emission factor is defined here. A blank field is UNKNOWN.
import { CARRIER_OPTIONS, MAX_NAME_LENGTH, MAX_NOTE_LENGTH, UNIT_OPTIONS } from './fields.ts';
import type { FieldOption, FieldSpec } from './fields.ts';

export const PRODUCT_UNIT_OPTIONS: readonly FieldOption[] = [
  { value: 'tonne', label: 'tonne' },
  { value: 'kg', label: 'kg' },
];

export const HEAT_UNIT_OPTIONS: readonly FieldOption[] = [
  { value: 'MWh', label: 'MWh' },
  { value: 'GJ', label: 'GJ' },
  { value: 'TJ', label: 'TJ' },
];

export const VERIFIER_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Choose one' },
  { value: 'none yet', label: 'No verifier appointed yet' },
  { value: 'appointed', label: 'A verifier has been appointed' },
];

export const ENERGY_CARRIER_OPTIONS: readonly FieldOption[] = CARRIER_OPTIONS;
export const ENERGY_UNIT_OPTIONS: readonly FieldOption[] = UNIT_OPTIONS;

export const INSTALLATION_FIELDS: readonly FieldSpec[] = [
  {
    id: 'operator_name',
    label: 'Operator name',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The company that runs the installation. Your buyer needs it to match this data to the right supplier. It is copied into the data list as you type it.',
    collect: 'The registered name of the operating company.',
  },
  {
    id: 'installation_name',
    label: 'Installation name',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The plant or works where the goods are made. One data list covers one installation.',
    collect: 'The name of the plant or works.',
  },
  {
    id: 'country',
    label: 'Country',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The country where the installation is. It is printed as entered and is not checked against any list.',
    collect: 'The country of the installation.',
  },
  {
    id: 'address',
    label: 'Installation address',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'The street address of the installation, printed as entered, so your buyer can tell sites apart.',
    collect: 'The street address of the installation.',
  },
  {
    id: 'reporting_start',
    label: 'Reporting period start',
    kind: 'text',
    maxLength: 10,
    help: 'First day of the period the data covers, written YYYY-MM-DD. Every quantity below should cover this same period.',
    collect: 'The first day of the reporting period.',
  },
  {
    id: 'reporting_end',
    label: 'Reporting period end',
    kind: 'text',
    maxLength: 10,
    help: 'Last day of the period the data covers, written YYYY-MM-DD. It must not be before the start date.',
    collect: 'The last day of the reporting period.',
  },
];

export const PRODUCT_FIELDS: readonly FieldSpec[] = [
  {
    id: 'name',
    label: 'Product name',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The product you sell to the EU buyer, in your own words.',
    collect: 'The name of the product.',
  },
  {
    id: 'cn_code',
    label: 'CN code (4, 6 or 8 digits)',
    kind: 'text',
    maxLength: 8,
    help: 'The customs tariff code of the product, digits only. Your buyer or customs agent can confirm it. Only the number of digits is checked, not whether the code is in scope.',
    collect: 'The CN code from your export invoice or your buyer.',
  },
  {
    id: 'production_route',
    label: 'Production route',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'How the product is made, for example the process name. The Commission template asks for the production route. It is printed as entered.',
    collect: 'The production route or process name.',
  },
  {
    id: 'quantity_produced',
    label: 'Quantity produced in the period',
    kind: 'decimal',
    help: 'Total quantity of this product made in the reporting period. A blank stays UNKNOWN. Type 0 only if nothing was made.',
    collect: 'Production records for the reporting period.',
  },
  {
    id: 'quantity_unit',
    label: 'Quantity unit',
    kind: 'select',
    options: PRODUCT_UNIT_OPTIONS,
    help: 'The unit of the product quantities in this row. Nothing is converted between units.',
    collect: 'The unit of the product quantities.',
  },
  {
    id: 'quantity_to_eu',
    label: 'Quantity sold to the EU in the period',
    kind: 'decimal',
    help: 'The part of the production that went to EU buyers in the reporting period. A blank stays UNKNOWN. Type 0 only if none was sold.',
    collect: 'Export invoices to EU buyers for the period.',
  },
];

export const ENERGY_FIELDS: readonly FieldSpec[] = [
  {
    id: 'carrier',
    label: 'Energy source',
    kind: 'select',
    options: ENERGY_CARRIER_OPTIONS,
    help: 'The electricity or fuel used at the installation in the reporting period. Add one row per source.',
    collect: 'The list of energy sources used.',
  },
  {
    id: 'carrier_label',
    label: 'Energy source label',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'A name for the source when you chose Other.',
    collect: 'A name for the energy source.',
  },
  {
    id: 'quantity',
    label: 'Quantity used in the period',
    kind: 'decimal',
    help: 'Metered or billed quantity for the reporting period. A blank stays UNKNOWN. Type 0 only if none was used.',
    collect: 'Bills or meter readings for the period.',
  },
  {
    id: 'unit',
    label: 'Energy unit',
    kind: 'select',
    options: ENERGY_UNIT_OPTIONS,
    help: 'The unit on your bill or meter. Nothing is converted between units.',
    collect: 'The unit on the bill or meter.',
  },
  {
    id: 'source_note',
    label: 'Where the figure comes from',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'A short note such as meter number or bill period, so your buyer can ask for the record.',
    collect: 'The meter, bill or record behind the figure.',
  },
];

export const HEAT_FIELDS: readonly FieldSpec[] = [
  {
    id: 'heat_imported',
    label: 'Measurable heat imported',
    kind: 'decimal',
    help: 'Heat brought into the installation from another installation and measured, in the unit chosen next to it. A blank stays UNKNOWN.',
    collect: 'Heat meter readings, or confirm that none was imported.',
  },
  {
    id: 'heat_exported',
    label: 'Measurable heat exported',
    kind: 'decimal',
    help: 'Heat sent out of the installation and measured, in the same unit. A blank stays UNKNOWN.',
    collect: 'Heat meter readings, or confirm that none was exported.',
  },
  {
    id: 'heat_unit',
    label: 'Heat unit',
    kind: 'select',
    options: HEAT_UNIT_OPTIONS,
    help: 'The unit of the two heat quantities. Nothing is converted between units.',
    collect: 'The unit of the heat meter.',
  },
  {
    id: 'no_heat_exchange',
    label: 'No measurable heat is imported or exported',
    kind: 'checkbox',
    help: 'Tick this only if it is true. It records a stated none instead of leaving heat UNKNOWN.',
    collect: 'Confirm whether any measurable heat is imported or exported.',
  },
];

export const PRECURSOR_FIELDS: readonly FieldSpec[] = [
  {
    id: 'name',
    label: 'Precursor name',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'A material made outside the installation, bought, and used in it. The Commission template asks for these purchased precursors.',
    collect: 'The names of purchased input materials.',
  },
  {
    id: 'cn_code',
    label: 'Precursor CN code (4, 6 or 8 digits)',
    kind: 'text',
    maxLength: 8,
    help: 'The customs tariff code of the precursor, digits only. Only the number of digits is checked.',
    collect: 'The CN code from the purchase invoice.',
  },
  {
    id: 'quantity',
    label: 'Precursor quantity used in the period',
    kind: 'decimal',
    help: 'Quantity used in the reporting period. A blank stays UNKNOWN. Type 0 only if none was used.',
    collect: 'Purchase and stock records for the period.',
  },
  {
    id: 'unit',
    label: 'Precursor unit',
    kind: 'select',
    options: PRODUCT_UNIT_OPTIONS,
    help: 'The unit of the precursor quantity. Nothing is converted between units.',
    collect: 'The unit of the precursor quantity.',
  },
  {
    id: 'origin_note',
    label: 'Supplier and origin note',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Who supplied it and where it was made, if you know. Printed as entered.',
    collect: 'The supplier name and country of origin.',
  },
];

export const OTHER_FIELDS: readonly FieldSpec[] = [
  {
    id: 'no_precursors',
    label: 'No precursors are bought from outside the installation',
    kind: 'checkbox',
    help: 'Tick this only if it is true. It records a stated none instead of leaving precursors UNKNOWN.',
    collect: 'Confirm whether any precursors are bought in, or list them.',
  },
  {
    id: 'verifier_status',
    label: 'Verifier information',
    kind: 'select',
    options: VERIFIER_OPTIONS,
    help: 'The Commission template has a place for the verifier of the data. This tool does not check or contact anyone. It only records what you tell it.',
    collect: 'Whether a verifier has been appointed.',
  },
  {
    id: 'verifier_name',
    label: 'Verifier name',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The name of the verifier you appointed, printed as entered.',
    collect: 'The name of the verifier.',
  },
  {
    id: 'verifier_accreditation',
    label: 'Verifier accreditation details',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'The accreditation body and number that the verifier gave you, printed as entered. This tool does not check it.',
    collect: 'The verifier accreditation details.',
  },
];
