// Field definitions for the permit and renewal tracker (GL-S03, GL-S04). Pure data, no React.
// Every limit, date and condition is typed by the user from their own permit. No default value is defined here.
// A blank field is UNKNOWN. Link fields (permit, parameter, measurement) get their options from the rows the
// user has entered, so their option lists are built by the page.
import { MAX_NAME_LENGTH, MAX_NOTE_LENGTH } from './fields.ts';
import type { FieldOption, FieldSpec } from './fields.ts';

export const EVIDENCE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Not stated' },
  { value: 'held', label: 'Held (I have the document or record)' },
  { value: 'missing', label: 'Missing (I need to get it)' },
  { value: 'none', label: 'None exists' },
];

export const LIMIT_TYPE_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Not stated' },
  { value: 'maximum', label: 'Maximum (value must not go above it)' },
  { value: 'minimum', label: 'Minimum (value must not go below it)' },
];

export const ACTION_STATUS_OPTIONS: readonly FieldOption[] = [
  { value: '', label: 'Not stated' },
  { value: 'open', label: 'Open' },
  { value: 'closed', label: 'Closed' },
];

const DATE_HELP = 'Write the date as YYYY-MM-DD, for example 2026-03-31.';

export const PERMIT_FIELDS: readonly FieldSpec[] = [
  {
    id: 'authority',
    label: 'Issuing authority',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The body named on the permit. It is shown as you type it and is not checked against any list.',
    collect: 'The name of the authority on the permit.',
  },
  {
    id: 'authority_type',
    label: 'Type of authority',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'Free text, for example a state board, a municipal body or a central body. The tool does not use it to decide anything.',
    collect: 'What kind of body issued the permit.',
  },
  {
    id: 'facility',
    label: 'Facility or site',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The plant or site the permit covers, so records for different sites stay apart.',
    collect: 'The site the permit covers.',
  },
  {
    id: 'permit_type',
    label: 'Permit or consent type',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'Copy the wording from the permit. The tool does not know which permits your site needs.',
    collect: 'The permit type as written on the document.',
  },
  {
    id: 'reference',
    label: 'Permit reference number',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The number printed on the permit. It helps you match this record to the paper or scanned document.',
    collect: 'The reference number on the permit.',
  },
  {
    id: 'issue_date',
    label: 'Issue date',
    kind: 'text',
    maxLength: 10,
    help: `The date the permit was issued, copied from the document. ${ DATE_HELP }`,
    collect: 'The issue date on the permit.',
  },
  {
    id: 'valid_from',
    label: 'Valid from',
    kind: 'text',
    maxLength: 10,
    help: `The first day the permit applies, copied from the document. ${ DATE_HELP }`,
    collect: 'The start of the validity period on the permit.',
  },
  {
    id: 'valid_to',
    label: 'Valid to',
    kind: 'text',
    maxLength: 10,
    help: `The last day the permit applies, copied from the document. Days to expiry and renewal dates are counted from this date. The tool never works out a validity period itself. ${ DATE_HELP }`,
    collect: 'The end of the validity period on the permit.',
  },
  {
    id: 'renewal_lead_days',
    label: 'Renewal lead time',
    unit: 'days',
    kind: 'integer',
    maxLength: 4,
    help: 'How many days before the end date you want to start renewing. You choose this, for example from the authority\'s instructions or your own plan. The tool supplies no value.',
    collect: 'How many days before expiry you plan to start renewal.',
  },
  {
    id: 'renewal_target_date',
    label: 'Date you plan to submit the renewal',
    kind: 'text',
    maxLength: 10,
    help: `Optional. If today is after this date, the permit shows as overdue for renewal. ${ DATE_HELP }`,
    collect: 'The date you plan to submit the renewal.',
  },
  {
    id: 'evidence_status',
    label: 'Permit document',
    kind: 'select',
    options: EVIDENCE_OPTIONS,
    help: 'Whether you hold a copy of the permit. It is a note for you. Nothing is uploaded.',
    collect: 'Whether you hold a copy of the permit.',
  },
  {
    id: 'notes',
    label: 'Notes',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Anything you want to remember about this permit. It is saved only in the file you download.',
    collect: 'Any notes.',
  },
];

export const CONDITION_FIELDS: readonly FieldSpec[] = [
  {
    id: 'permit_id',
    label: 'Permit',
    kind: 'select',
    help: 'The permit this condition is written on.',
    collect: 'Which permit the condition belongs to.',
  },
  {
    id: 'text',
    label: 'Condition text',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Type or paste the condition from the permit. The tool keeps your words and does not interpret them.',
    collect: 'The condition as written on the permit.',
  },
  {
    id: 'evidence_status',
    label: 'Record for this condition',
    kind: 'select',
    options: EVIDENCE_OPTIONS,
    help: 'Whether you hold a record that shows what you did for this condition. It is a note for you.',
    collect: 'Whether you hold a record for this condition.',
  },
];

export const PARAMETER_FIELDS: readonly FieldSpec[] = [
  {
    id: 'permit_id',
    label: 'Permit',
    kind: 'select',
    help: 'The permit that sets this limit.',
    collect: 'Which permit sets the limit.',
  },
  {
    id: 'name',
    label: 'Parameter name',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'What is measured, for example a pollutant or a flow. Copy the wording from the permit.',
    collect: 'The parameter name on the permit.',
  },
  {
    id: 'unit',
    label: 'Unit of the limit',
    kind: 'text',
    maxLength: 20,
    help: 'The unit written next to the limit on the permit. Measurements are compared only when their unit is written exactly the same way.',
    collect: 'The unit next to the limit on the permit.',
  },
  {
    id: 'limit_type',
    label: 'Kind of limit',
    kind: 'select',
    options: LIMIT_TYPE_OPTIONS,
    help: 'Whether the number is a ceiling or a floor. If this is blank the comparison is UNKNOWN.',
    collect: 'Whether the limit is a maximum or a minimum.',
  },
  {
    id: 'limit',
    label: 'Limit',
    kind: 'decimal',
    maxLength: 40,
    help: 'Type the number exactly as written on the permit. The tool never supplies a limit. A blank limit makes every comparison UNKNOWN.',
    collect: 'The limit value on the permit.',
  },
  {
    id: 'limit_basis',
    label: 'Limit basis',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'How the permit states the limit, for example an average over a period or a single sample. It is printed as you type it.',
    collect: 'The basis of the limit as written on the permit.',
  },
  {
    id: 'monitoring_days',
    label: 'Monitoring interval',
    unit: 'days',
    kind: 'integer',
    maxLength: 4,
    help: 'How many days may pass between measurements. Enter it from your permit or your own plan. The tool supplies no value. Blank means overdue monitoring is UNKNOWN.',
    collect: 'The number of days between measurements.',
  },
];

export const MEASUREMENT_FIELDS: readonly FieldSpec[] = [
  {
    id: 'parameter_id',
    label: 'Parameter',
    kind: 'select',
    help: 'The parameter this measurement is for.',
    collect: 'Which parameter was measured.',
  },
  {
    id: 'date',
    label: 'Measurement date',
    kind: 'text',
    maxLength: 10,
    help: `The date the sample was taken or the reading made. ${ DATE_HELP }`,
    collect: 'The date of the measurement.',
  },
  {
    id: 'value',
    label: 'Measured value',
    kind: 'decimal',
    maxLength: 40,
    help: 'Type the number from your lab report or meter. A blank value is UNKNOWN, never 0. Type 0 only if the result really is zero.',
    collect: 'The measured value.',
  },
  {
    id: 'unit',
    label: 'Unit of the measured value',
    kind: 'text',
    maxLength: 20,
    help: 'The unit on your lab report or meter. The comparison is UNKNOWN unless it is written exactly like the unit of the limit.',
    collect: 'The unit of the measured value.',
  },
  {
    id: 'lab_ref',
    label: 'Lab or evidence reference',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'A report number or file name so you can find the source later. Nothing is uploaded.',
    collect: 'The report number or file name.',
  },
  {
    id: 'evidence_status',
    label: 'Record for this measurement',
    kind: 'select',
    options: EVIDENCE_OPTIONS,
    help: 'Whether you hold the lab report or meter record. It is a note for you.',
    collect: 'Whether you hold the record.',
  },
];

export const ACTION_FIELDS: readonly FieldSpec[] = [
  {
    id: 'measurement_id',
    label: 'Measurement it responds to',
    kind: 'select',
    help: 'Link the action to the measurement that went past your entered limit.',
    collect: 'Which measurement the action responds to.',
  },
  {
    id: 'description',
    label: 'Action',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'What will be done. It is printed as you type it.',
    collect: 'What will be done.',
  },
  {
    id: 'owner',
    label: 'Owner',
    kind: 'text',
    maxLength: MAX_NAME_LENGTH,
    help: 'The person responsible, so the action does not sit with nobody.',
    collect: 'Who is responsible.',
  },
  {
    id: 'due_date',
    label: 'Due date',
    kind: 'text',
    maxLength: 10,
    help: `When the action should be finished. ${ DATE_HELP }`,
    collect: 'The due date.',
  },
  {
    id: 'status',
    label: 'Action status',
    kind: 'select',
    options: ACTION_STATUS_OPTIONS,
    help: 'Open actions are listed until you set them to closed.',
    collect: 'Whether the action is open or closed.',
  },
];

export const CHECKLIST_FIELDS: readonly FieldSpec[] = [
  {
    id: 'permit_id',
    label: 'Permit',
    kind: 'select',
    help: 'The permit this renewal step is for.',
    collect: 'Which permit the step is for.',
  },
  {
    id: 'text',
    label: 'Renewal step',
    kind: 'text',
    maxLength: MAX_NOTE_LENGTH,
    help: 'Your own step. You can add the starter steps with the button above and edit or remove them.',
    collect: 'The step.',
  },
  {
    id: 'done',
    label: 'Done',
    kind: 'checkbox',
    help: 'Tick when you have finished the step. It is a note for you.',
    collect: 'Whether the step is done.',
  },
];

/** Neutral starter steps. They state no legal requirement and no timing. The user may edit or remove them. */
export const STARTER_CHECKLIST: readonly string[] = [
  'Read the renewal instructions on the permit or from the issuing authority.',
  'Write down the date you plan to submit the renewal.',
  'Gather the documents the authority asks for.',
  'Check that the contact details the authority holds for you are current.',
  'Submit the renewal and note the date and any reference you are given.',
  'Keep a copy of what you submitted.',
];
