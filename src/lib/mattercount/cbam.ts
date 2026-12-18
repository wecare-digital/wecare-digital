// CBAM supplier pack (GL-S02): a collect-only data list for an exporter to give to an EU buyer.
// It does no emissions arithmetic, holds no default value and no emission factor, and says nothing
// about acceptance by anyone. A blank entry is UNKNOWN and is listed in the completeness checklist.
// Pure functions of the form text. No network, no storage, no clock (the caller supplies generatedAt).
import * as D from './decimal.ts';
import {
  bad,
  csvCell,
  ImportError,
  isRecord,
  MAX_IMPORT_CHARS,
  numberField,
  parseImport,
  textField,
  choiceField,
} from './exports.ts';
import type { AssessmentInput } from './engine.ts';
import { CARRIER_OPTIONS, MAX_NAME_LENGTH, MAX_NOTE_LENGTH, UNIT_OPTIONS } from './fields.ts';
import {
  HEAT_UNIT_OPTIONS,
  INSTALLATION_FIELDS,
  OTHER_FIELDS,
  PRODUCT_UNIT_OPTIONS,
  VERIFIER_OPTIONS,
  ENERGY_FIELDS,
  HEAT_FIELDS,
  PRECURSOR_FIELDS,
  PRODUCT_FIELDS,
} from './cbamFields.ts';
import type { FieldSpec } from './fields.ts';
import { PRODUCT_NAME } from './productName.ts';
import { BANNED_WORD_PATTERNS } from './report.ts';
import { hashCanonical } from './sha256.ts';

export const CBAM_SCHEMA_VERSION = 'gl-cbam-pack/1';
export const CBAM_PACK_VERSION = '1.0.0';
export const MAX_CBAM_ROWS = 20;

/**
 * Regulatory statements below (template date, 1 January 2026 start, O3CI and EU Login steps) are unsourced in this
 * build: the Commission page could not be read by the build tooling. Docs: docs/green-ledger/stage-b/07-cbam-statements.md.
 * Where the structure comes from. The template may have a newer version. */
export const TEMPLATE_REFERENCE =
  'Structure follows the European Commission CBAM communication template for installations, version of 18 December 2024. A newer version may exist. This reference was not re-checked against the Commission page when this page was built. Check that page for the current template.';

export const O3CI_PAGE_URL = 'https://taxation-customs.ec.europa.eu/carbon-border-adjustment-mechanism/cbam-registry-and-reporting_en';

/** Fixed wording shown with every pack, in the report, the CSV and the JSON. */
export const CBAM_LIMITS_TEXT: readonly string[] = [
  'This is a draft data list for your buyer or your verifier. It is preparation support for you, the exporter.',
  'It is not checked, accepted or endorsed by the European Commission, a customs authority, your buyer or anyone else.',
  'It holds no emission figures. No default values or emission factors are included, and nothing is calculated from your quantities.',
  'The EU definitive CBAM regime is understood to apply from 1 January 2026. Confirm this and the data you need with your buyer or your adviser.',
  'Every figure in the list is exactly as you typed it. A blank entry is UNKNOWN, never zero.',
];

export const O3CI_GUIDE: readonly string[] = [
  'The European Commission describes a CBAM Registry module for operators outside the EU (called O3CI). Check the Commission page for its current terms and cost. An operator can upload installation and emissions data once and share it with EU buyers.',
  `Registration is understood to need an EU Login account with two-factor authentication. Each user registers individually, then submits an access request. ${PRODUCT_NAME} cannot remove these steps and does not log in for you.`,
  'Documents for the access request can include proof of representation and the identity of an authorised representative. Read the current registration guide on the Commission page before you start.',
  'EU buyers share their EORI number with the supplier outside the registry.',
];

// ---------------------------------------------------------------- form state

export interface InstallationForm {
  operator_name: string;
  installation_name: string;
  country: string;
  address: string;
  reporting_start: string;
  reporting_end: string;
}

export interface ProductRow {
  id: string;
  name: string;
  cn_code: string;
  production_route: string;
  quantity_produced: string;
  quantity_unit: string;
  quantity_to_eu: string;
}

export interface EnergyRow {
  id: string;
  carrier: string;
  carrier_label: string;
  quantity: string;
  unit: string;
  source_note: string;
}

export interface PrecursorRow {
  id: string;
  name: string;
  cn_code: string;
  quantity: string;
  unit: string;
  origin_note: string;
}

export interface CbamForm {
  installation: InstallationForm;
  products: ProductRow[];
  energy: EnergyRow[];
  heat_imported: string;
  heat_exported: string;
  heat_unit: string;
  no_heat_exchange: boolean;
  precursors: PrecursorRow[];
  no_precursors: boolean;
  verifier_status: string;
  verifier_name: string;
  verifier_accreditation: string;
}

export const emptyProduct = (id: string): ProductRow => ({ id, name: '', cn_code: '', production_route: '', quantity_produced: '', quantity_unit: 'tonne', quantity_to_eu: '' });
export const emptyEnergyRow = (id: string): EnergyRow => ({ id, carrier: 'electricity', carrier_label: '', quantity: '', unit: 'kWh', source_note: '' });
export const emptyPrecursor = (id: string): PrecursorRow => ({ id, name: '', cn_code: '', quantity: '', unit: 'tonne', origin_note: '' });

export const emptyCbamForm = (): CbamForm => ({
  installation: { operator_name: '', installation_name: '', country: '', address: '', reporting_start: '', reporting_end: '' },
  products: [emptyProduct('P1')],
  energy: [emptyEnergyRow('E1')],
  heat_imported: '',
  heat_exported: '',
  heat_unit: 'MWh',
  no_heat_exchange: false,
  precursors: [],
  no_precursors: false,
  verifier_status: '',
  verifier_name: '',
  verifier_accreditation: '',
});

export const nextRowId = (prefix: string, rows: readonly { id: string }[]): string => {
  const used = new Set(rows.map((r) => r.id));
  for (let n = 1; n <= MAX_CBAM_ROWS + 1; n += 1) {
    if (!used.has(`${prefix}${n}`)) {
      return `${prefix}${n}`;
    }
  }
  return `${prefix}${rows.length + 1}`;
};

// ---------------------------------------------------------------- validation and checklist

export interface CbamError {
  field: string;
  message: string;
}

export type ItemStatus = 'ENTERED' | 'UNKNOWN';

export interface ChecklistItem {
  id: string;
  group: string;
  label: string;
  status: ItemStatus;
  /** The entry as typed (numbers in canonical decimal text). The word UNKNOWN when nothing was entered. */
  value: string;
  /** What to collect when UNKNOWN. */
  collect: string;
}

export interface CbamPack {
  errors: CbamError[];
  inputs: CbamInputs;
  inputsHash: string;
  reportId: string;
  generatedAt: string;
  items: ChecklistItem[];
  entered: number;
  total: number;
  statusText: string;
}

/** Normalised entries. Same shape as the form, with trimmed text and canonical decimal text. */
export type CbamInputs = Omit<CbamForm, never>;

const MAX_DIGITS = 15;
const CN_PATTERN = /^\d{4}(\d{2}(\d{2})?)?$/;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const validDate = (text: string): boolean => {
  const m = DATE_PATTERN.exec(text);
  if (m === null) {
    return false;
  }
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
};

const trim = (s: string): string => s.trim();

/** Canonical decimal text for a non-negative quantity, or an error message. Blank returns ''. */
const quantityText = (raw: string): { text: string } | { error: string } => {
  const t = trim(raw);
  if (t === '') {
    return { text: '' };
  }
  if (!D.isDecimalText(t)) {
    return { error: 'must be plain digits with an optional decimal point, for example 1250 or 0.5' };
  }
  const d = D.parseDecimal(t);
  if (D.isNegative(d)) {
    return { error: 'must not be negative' };
  }
  const whole = /^(\d+)/.exec(t);
  if (whole !== null && whole[1].replace(/^0+(?=\d)/, '').length > MAX_DIGITS) {
    return { error: `must have at most ${MAX_DIGITS} digits before the decimal point` };
  }
  return { text: D.toString(d) };
};

const oneOf = (value: string, options: readonly { value: string }[]): boolean => options.some((o) => o.value === value);

const label = (specs: readonly FieldSpec[], id: string): string => specs.find((f) => f.id === id)?.label ?? id;
const collect = (specs: readonly FieldSpec[], id: string): string => specs.find((f) => f.id === id)?.collect ?? id;

/** Build the data list from the form. Entries that cannot be read are returned as errors, never guessed. */
export const buildCbamPack = (form: CbamForm, generatedAt: string): CbamPack => {
  const errors: CbamError[] = [];
  const items: ChecklistItem[] = [];
  const err = (field: string, message: string): void => {
    errors.push({ field, message });
  };

  const textItem = (id: string, group: string, specs: readonly FieldSpec[], key: string, prefix: string, raw: string, max: number): string => {
    const v = trim(raw);
    if (v.length > max) {
      err(id, `${prefix}${label(specs, key)} is longer than ${max} characters.`);
    }
    items.push({ id, group, label: `${prefix}${label(specs, key)}`, status: v === '' ? 'UNKNOWN' : 'ENTERED', value: v === '' ? 'UNKNOWN' : v, collect: collect(specs, key) });
    return v;
  };

  const qtyItem = (id: string, group: string, specs: readonly FieldSpec[], key: string, prefix: string, raw: string, unit: string): string => {
    const q = quantityText(raw);
    if ('error' in q) {
      err(id, `${prefix}${label(specs, key)} ${q.error}.`);
      items.push({ id, group, label: `${prefix}${label(specs, key)}`, status: 'UNKNOWN', value: 'UNKNOWN', collect: collect(specs, key) });
      return trim(raw);
    }
    items.push({
      id,
      group,
      label: `${prefix}${label(specs, key)}`,
      status: q.text === '' ? 'UNKNOWN' : 'ENTERED',
      value: q.text === '' ? 'UNKNOWN' : `${q.text} ${unit}`,
      collect: collect(specs, key),
    });
    return q.text;
  };

  const cnItem = (id: string, group: string, specs: readonly FieldSpec[], key: string, prefix: string, raw: string): string => {
    const v = trim(raw);
    if (v !== '' && !CN_PATTERN.test(v)) {
      err(id, `${prefix}${label(specs, key)} must be 4, 6 or 8 digits.`);
    }
    items.push({ id, group, label: `${prefix}${label(specs, key)}`, status: v === '' ? 'UNKNOWN' : 'ENTERED', value: v === '' ? 'UNKNOWN' : v, collect: collect(specs, key) });
    return v;
  };

  // Installation
  const f = form.installation;
  const inst: InstallationForm = {
    operator_name: textItem('installation.operator_name', 'Installation', INSTALLATION_FIELDS, 'operator_name', '', f.operator_name, MAX_NAME_LENGTH),
    installation_name: textItem('installation.installation_name', 'Installation', INSTALLATION_FIELDS, 'installation_name', '', f.installation_name, MAX_NAME_LENGTH),
    country: textItem('installation.country', 'Installation', INSTALLATION_FIELDS, 'country', '', f.country, MAX_NAME_LENGTH),
    address: textItem('installation.address', 'Installation', INSTALLATION_FIELDS, 'address', '', f.address, MAX_NOTE_LENGTH),
    reporting_start: trim(f.reporting_start),
    reporting_end: trim(f.reporting_end),
  };
  for (const key of ['reporting_start', 'reporting_end'] as const) {
    const v = inst[key];
    if (v !== '' && !validDate(v)) {
      err(`installation.${key}`, `${label(INSTALLATION_FIELDS, key)} must be a real date written YYYY-MM-DD.`);
    }
    items.push({
      id: `installation.${key}`,
      group: 'Installation',
      label: label(INSTALLATION_FIELDS, key),
      status: v === '' || !validDate(v) ? 'UNKNOWN' : 'ENTERED',
      value: v === '' || !validDate(v) ? 'UNKNOWN' : v,
      collect: collect(INSTALLATION_FIELDS, key),
    });
  }
  if (validDate(inst.reporting_start) && validDate(inst.reporting_end) && inst.reporting_end < inst.reporting_start) {
    err('installation.reporting_end', 'Reporting period end must not be before the start.');
  }

  // Products
  if (form.products.length > MAX_CBAM_ROWS) {
    err('products', `At most ${MAX_CBAM_ROWS} products can be listed.`);
  }
  const products: ProductRow[] = form.products.slice(0, MAX_CBAM_ROWS).map((p, i) => {
    const g = 'Products';
    const pre = `Product ${i + 1}: `;
    const k = (s: string): string => `products.${p.id}.${s}`;
    if (!oneOf(p.quantity_unit, PRODUCT_UNIT_OPTIONS)) {
      err(k('quantity_unit'), `${pre}Quantity unit is not a supported choice.`);
    }
    return {
      id: p.id,
      name: textItem(k('name'), g, PRODUCT_FIELDS, 'name', pre, p.name, MAX_NAME_LENGTH),
      cn_code: cnItem(k('cn_code'), g, PRODUCT_FIELDS, 'cn_code', pre, p.cn_code),
      production_route: textItem(k('production_route'), g, PRODUCT_FIELDS, 'production_route', pre, p.production_route, MAX_NAME_LENGTH),
      quantity_produced: qtyItem(k('quantity_produced'), g, PRODUCT_FIELDS, 'quantity_produced', pre, p.quantity_produced, p.quantity_unit),
      quantity_unit: p.quantity_unit,
      quantity_to_eu: qtyItem(k('quantity_to_eu'), g, PRODUCT_FIELDS, 'quantity_to_eu', pre, p.quantity_to_eu, p.quantity_unit),
    };
  });
  if (products.length === 0) {
    items.push({ id: 'products', group: 'Products', label: 'At least one product', status: 'UNKNOWN', value: 'UNKNOWN', collect: 'Add the product you sell to the EU buyer.' });
  }

  // Energy
  if (form.energy.length > MAX_CBAM_ROWS) {
    err('energy', `At most ${MAX_CBAM_ROWS} energy rows can be listed.`);
  }
  const energy: EnergyRow[] = form.energy.slice(0, MAX_CBAM_ROWS).map((r, i) => {
    const g = 'Energy';
    const pre = `Energy row ${i + 1}: `;
    const k = (s: string): string => `energy.${r.id}.${s}`;
    if (!oneOf(r.carrier, CARRIER_OPTIONS)) {
      err(k('carrier'), `${pre}Energy source is not a supported choice.`);
    }
    if (!oneOf(r.unit, UNIT_OPTIONS)) {
      err(k('unit'), `${pre}Energy unit is not a supported choice.`);
    }
    const carrierLabel = r.carrier === 'other' ? trim(r.carrier_label) : '';
    if (carrierLabel.length > MAX_NAME_LENGTH) {
      err(k('carrier_label'), `${pre}Energy source label is longer than ${MAX_NAME_LENGTH} characters.`);
    }
    const name = r.carrier === 'other' ? (carrierLabel === '' ? 'other' : carrierLabel) : r.carrier;
    const note = trim(r.source_note);
    if (note.length > MAX_NOTE_LENGTH) {
      err(k('source_note'), `${pre}Where the figure comes from is longer than ${MAX_NOTE_LENGTH} characters.`);
    }
    return {
      id: r.id,
      carrier: r.carrier,
      carrier_label: carrierLabel,
      quantity: qtyItem(k('quantity'), g, ENERGY_FIELDS, 'quantity', `${pre}${name}, `, r.quantity, r.unit),
      unit: r.unit,
      source_note: note,
    };
  });
  if (energy.length === 0) {
    items.push({ id: 'energy', group: 'Energy', label: 'At least one energy source', status: 'UNKNOWN', value: 'UNKNOWN', collect: 'Add the electricity and fuels used in the reporting period.' });
  }

  // Heat
  if (!oneOf(form.heat_unit, HEAT_UNIT_OPTIONS)) {
    err('heat_unit', 'Heat unit is not a supported choice.');
  }
  const heatIn = quantityText(form.heat_imported);
  const heatOut = quantityText(form.heat_exported);
  if ('error' in heatIn) {
    err('heat_imported', `${label(HEAT_FIELDS, 'heat_imported')} ${heatIn.error}.`);
  }
  if ('error' in heatOut) {
    err('heat_exported', `${label(HEAT_FIELDS, 'heat_exported')} ${heatOut.error}.`);
  }
  const heatInText = 'text' in heatIn ? heatIn.text : '';
  const heatOutText = 'text' in heatOut ? heatOut.text : '';
  if (form.no_heat_exchange && (heatInText !== '' || heatOutText !== '')) {
    err('no_heat_exchange', 'You ticked that there is no heat imported or exported and also entered heat figures. Clear the tick or the figures.');
  }
  const heatDone = form.no_heat_exchange || (heatInText !== '' && heatOutText !== '');
  items.push({
    id: 'heat',
    group: 'Energy',
    label: 'Import and export of measurable heat',
    status: heatDone ? 'ENTERED' : 'UNKNOWN',
    value: form.no_heat_exchange
      ? 'None imported or exported (stated by you)'
      : heatDone
        ? `Imported ${heatInText} ${form.heat_unit}; exported ${heatOutText} ${form.heat_unit}`
        : 'UNKNOWN',
    collect: 'Heat meter readings for imports and exports, or tick that there is none.',
  });

  // Precursors
  if (form.precursors.length > MAX_CBAM_ROWS) {
    err('precursors', `At most ${MAX_CBAM_ROWS} precursors can be listed.`);
  }
  const precursors: PrecursorRow[] = form.precursors.slice(0, MAX_CBAM_ROWS).map((p, i) => {
    const g = 'Purchased precursors';
    const pre = `Precursor ${i + 1}: `;
    const k = (s: string): string => `precursors.${p.id}.${s}`;
    if (!oneOf(p.unit, PRODUCT_UNIT_OPTIONS)) {
      err(k('unit'), `${pre}Precursor unit is not a supported choice.`);
    }
    const origin = trim(p.origin_note);
    if (origin.length > MAX_NOTE_LENGTH) {
      err(k('origin_note'), `${pre}Supplier and origin note is longer than ${MAX_NOTE_LENGTH} characters.`);
    }
    return {
      id: p.id,
      name: textItem(k('name'), g, PRECURSOR_FIELDS, 'name', pre, p.name, MAX_NAME_LENGTH),
      cn_code: cnItem(k('cn_code'), g, PRECURSOR_FIELDS, 'cn_code', pre, p.cn_code),
      quantity: qtyItem(k('quantity'), g, PRECURSOR_FIELDS, 'quantity', pre, p.quantity, p.unit),
      unit: p.unit,
      origin_note: origin,
    };
  });
  if (form.no_precursors && precursors.length > 0) {
    err('no_precursors', 'You ticked that there are no purchased precursors and also listed precursors. Clear the tick or remove the rows.');
  }
  if (precursors.length === 0) {
    items.push({
      id: 'precursors',
      group: 'Purchased precursors',
      label: 'Purchased precursors',
      status: form.no_precursors ? 'ENTERED' : 'UNKNOWN',
      value: form.no_precursors ? 'None bought from outside the installation (stated by you)' : 'UNKNOWN',
      collect: collect(OTHER_FIELDS, 'no_precursors'),
    });
  }

  // Verifier
  if (!oneOf(form.verifier_status, VERIFIER_OPTIONS)) {
    err('verifier_status', 'Verifier information is not a supported choice.');
  }
  const vStatus = oneOf(form.verifier_status, VERIFIER_OPTIONS) ? form.verifier_status : '';
  items.push({
    id: 'verifier_status',
    group: 'Verifier',
    label: label(OTHER_FIELDS, 'verifier_status'),
    status: vStatus === '' ? 'UNKNOWN' : 'ENTERED',
    value: vStatus === '' ? 'UNKNOWN' : (VERIFIER_OPTIONS.find((o) => o.value === vStatus)?.label ?? vStatus),
    collect: collect(OTHER_FIELDS, 'verifier_status'),
  });
  // Verifier text is kept only while a verifier is appointed, so it never travels hidden in the file.
  let vName = '';
  let vAcc = '';
  if (vStatus === 'appointed') {
    vName = textItem('verifier_name', 'Verifier', OTHER_FIELDS, 'verifier_name', '', form.verifier_name, MAX_NAME_LENGTH);
    vAcc = textItem('verifier_accreditation', 'Verifier', OTHER_FIELDS, 'verifier_accreditation', '', form.verifier_accreditation, MAX_NOTE_LENGTH);
  }

  const inputs: CbamInputs = {
    installation: inst,
    products,
    energy,
    heat_imported: heatInText,
    heat_exported: heatOutText,
    heat_unit: form.heat_unit,
    no_heat_exchange: form.no_heat_exchange,
    precursors,
    no_precursors: form.no_precursors,
    verifier_status: vStatus,
    verifier_name: vName,
    verifier_accreditation: vAcc,
  };
  const inputsHash = hashCanonical({ schema: CBAM_SCHEMA_VERSION, inputs });
  const entered = items.filter((i) => i.status === 'ENTERED').length;
  const total = items.length;
  const statusText =
    entered === total
      ? `Every item in the list has an entry (${entered} of ${total}). This is a draft list. Nobody has checked it.`
      : `${entered} of ${total} items have an entry. ${total - entered} are UNKNOWN. This is a draft list. Nobody has checked it.`;
  return {
    errors,
    inputs,
    inputsHash,
    reportId: `GL-CBAM-${inputsHash.slice(0, 8).toUpperCase()}`,
    generatedAt,
    items,
    entered,
    total,
    statusText,
  };
};

// ---------------------------------------------------------------- wording check

/** Words the pack must never use as claims, in addition to the energy report list. */
export const CBAM_EXTRA_BANNED: readonly RegExp[] = [/\bnet[ -]zero\b/i, /\baudit\b/i, /\bcomply\b/i, /\bcomplies\b/i, /\baccepted by the eu\b/i];

export const findCbamBannedWords = (text: string): string[] =>
  [...BANNED_WORD_PATTERNS, ...CBAM_EXTRA_BANNED].flatMap((re) => {
    const m = re.exec(text);
    return m === null ? [] : [m[0]];
  });

// ---------------------------------------------------------------- exports

export interface CbamExportRecord {
  schemaVersion: string;
  productName: string;
  packVersion: string;
  reportId: string;
  generatedAt: string;
  templateReference: string;
  limits: readonly string[];
  inputs: CbamInputs;
  inputsHash: string;
  checklist: { id: string; label: string; status: ItemStatus; value: string }[];
}

export const buildCbamExportRecord = (pack: CbamPack): CbamExportRecord => ({
  schemaVersion: CBAM_SCHEMA_VERSION,
  productName: PRODUCT_NAME,
  packVersion: CBAM_PACK_VERSION,
  reportId: pack.reportId,
  generatedAt: pack.generatedAt,
  templateReference: TEMPLATE_REFERENCE,
  limits: CBAM_LIMITS_TEXT,
  inputs: pack.inputs,
  inputsHash: pack.inputsHash,
  checklist: pack.items.map((i) => ({ id: i.id, label: i.label, status: i.status, value: i.value })),
});

export const exportCbamJson = (pack: CbamPack): string => `${JSON.stringify(buildCbamExportRecord(pack), null, 2)}\n`;

export const CBAM_CSV_HEADER = ['section', 'item_id', 'item', 'value', 'status', 'note'] as const;

/** CSV of header rows, every checklist item, and the limits. UNKNOWN is written as UNKNOWN, never blank or 0. */
export const exportCbamCsv = (pack: CbamPack): string => {
  const lines: string[] = [CBAM_CSV_HEADER.join(',')];
  const row = (section: string, id: string, item: string, value: string, status: string, note: string, user: boolean): void => {
    lines.push([csvCell(section), csvCell(id), csvCell(item), csvCell(value, user), csvCell(status), csvCell(note)].join(','));
  };
  row('header', '', 'report_id', pack.reportId, 'INFO', '', false);
  row('header', '', 'generated_at', pack.generatedAt, 'INFO', '', false);
  row('header', '', 'schema_version', CBAM_SCHEMA_VERSION, 'INFO', '', false);
  row('header', '', 'inputs_hash', pack.inputsHash, 'INFO', '', false);
  row('header', '', 'status', pack.statusText, 'INFO', '', false);
  pack.items.forEach((i) =>
    row(i.group.toLowerCase().replace(/[^a-z]+/g, '_'), i.id, i.label, i.value, i.status, i.status === 'UNKNOWN' ? `Collect: ${i.collect}` : '', i.status === 'ENTERED'),
  );
  row('template', '', 'template_reference', TEMPLATE_REFERENCE, 'INFO', '', false);
  CBAM_LIMITS_TEXT.forEach((t) => row('limits', '', 'limit', t, 'INFO', '', false));
  return `${lines.join('\r\n')}\r\n`;
};

export const cbamFileName = (pack: CbamPack, extension: 'json' | 'csv'): string => `${pack.reportId.toLowerCase()}-cbam-data-list.${extension}`;

// ---------------------------------------------------------------- import

export type CbamImportOutcome =
  | { ok: true; form: CbamForm; warnings: string[] }
  | { ok: false; message: string };

const rows = <T>(raw: unknown, path: string, read: (r: Record<string, unknown>, p: string) => T): T[] => {
  if (raw === undefined || raw === null) {
    return [];
  }
  if (!Array.isArray(raw) || raw.length > MAX_CBAM_ROWS) {
    throw bad(path, `must be a list of at most ${MAX_CBAM_ROWS} rows`);
  }
  return raw.map((r, i) => {
    if (!isRecord(r)) {
      throw bad(`${path}[${i}]`, 'must be an object');
    }
    return read(r, `${path}[${i}]`);
  });
};

const str = (rec: Record<string, unknown>, key: string, path: string, max: number): string => textField(rec, key, path, max) ?? '';
const num = (rec: Record<string, unknown>, key: string, path: string): string => numberField(rec, key, path) ?? '';
const pick = (rec: Record<string, unknown>, key: string, path: string, allowed: readonly { value: string }[], fallback: string): string =>
  choiceField(rec, key, path, allowed.map((o) => o.value)) ?? fallback;
const bool = (rec: Record<string, unknown>, key: string, path: string): boolean => {
  const v = rec[key];
  if (v === undefined) {
    return false;
  }
  if (typeof v !== 'boolean') {
    throw bad(`${path}.${key}`, 'must be true or false');
  }
  return v;
};

const readIdUnique = (list: { id: string }[], path: string): void => {
  if (new Set(list.map((r) => r.id)).size !== list.length) {
    throw bad(path, 'has repeated row ids');
  }
};

const rowId = (r: Record<string, unknown>, p: string): string => {
  const id = textField(r, 'id', p, 20);
  if (id === null || !/^[A-Za-z0-9_-]+$/.test(id)) {
    throw bad(`${p}.id`, 'is required and may hold letters, digits, - and _');
  }
  return id;
};

const readCbamInputs = (raw: unknown): CbamForm => {
  if (!isRecord(raw)) {
    throw bad('inputs', 'must be an object');
  }
  const ins = raw.installation;
  if (!isRecord(ins)) {
    throw bad('inputs.installation', 'must be an object');
  }
  const ip = 'inputs.installation';
  const form: CbamForm = {
    installation: {
      operator_name: str(ins, 'operator_name', ip, MAX_NAME_LENGTH),
      installation_name: str(ins, 'installation_name', ip, MAX_NAME_LENGTH),
      country: str(ins, 'country', ip, MAX_NAME_LENGTH),
      address: str(ins, 'address', ip, MAX_NOTE_LENGTH),
      reporting_start: str(ins, 'reporting_start', ip, 10),
      reporting_end: str(ins, 'reporting_end', ip, 10),
    },
    products: rows(raw.products, 'inputs.products', (r, p) => ({
      id: rowId(r, p),
      name: str(r, 'name', p, MAX_NAME_LENGTH),
      cn_code: str(r, 'cn_code', p, 8),
      production_route: str(r, 'production_route', p, MAX_NAME_LENGTH),
      quantity_produced: num(r, 'quantity_produced', p),
      quantity_unit: pick(r, 'quantity_unit', p, PRODUCT_UNIT_OPTIONS, 'tonne'),
      quantity_to_eu: num(r, 'quantity_to_eu', p),
    })),
    energy: rows(raw.energy, 'inputs.energy', (r, p) => ({
      id: rowId(r, p),
      carrier: pick(r, 'carrier', p, CARRIER_OPTIONS, 'electricity'),
      carrier_label: str(r, 'carrier_label', p, MAX_NAME_LENGTH),
      quantity: num(r, 'quantity', p),
      unit: pick(r, 'unit', p, UNIT_OPTIONS, 'kWh'),
      source_note: str(r, 'source_note', p, MAX_NOTE_LENGTH),
    })),
    heat_imported: num(raw, 'heat_imported', 'inputs'),
    heat_exported: num(raw, 'heat_exported', 'inputs'),
    heat_unit: pick(raw, 'heat_unit', 'inputs', HEAT_UNIT_OPTIONS, 'MWh'),
    no_heat_exchange: bool(raw, 'no_heat_exchange', 'inputs'),
    precursors: rows(raw.precursors, 'inputs.precursors', (r, p) => ({
      id: rowId(r, p),
      name: str(r, 'name', p, MAX_NAME_LENGTH),
      cn_code: str(r, 'cn_code', p, 8),
      quantity: num(r, 'quantity', p),
      unit: pick(r, 'unit', p, PRODUCT_UNIT_OPTIONS, 'tonne'),
      origin_note: str(r, 'origin_note', p, MAX_NOTE_LENGTH),
    })),
    no_precursors: bool(raw, 'no_precursors', 'inputs'),
    verifier_status: pick(raw, 'verifier_status', 'inputs', VERIFIER_OPTIONS, ''),
    verifier_name: str(raw, 'verifier_name', 'inputs', MAX_NAME_LENGTH),
    verifier_accreditation: str(raw, 'verifier_accreditation', 'inputs', MAX_NOTE_LENGTH),
  };
  readIdUnique(form.products, 'inputs.products');
  readIdUnique(form.energy, 'inputs.energy');
  readIdUnique(form.precursors, 'inputs.precursors');
  return form;
};

/**
 * Read a saved pack. The checklist stored in the file is ignored and rebuilt from the inputs. A file whose
 * inputs hash does not match its inputs is rejected. The hash is unkeyed, so anyone can recompute it: it catches accidental damage, not deliberate editing.
 */
export const parseCbamImport = (text: string): CbamImportOutcome => {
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
    if (!isRecord(parsed) || parsed.schemaVersion !== CBAM_SCHEMA_VERSION) {
      throw new ImportError('IMPORT_SCHEMA_UNSUPPORTED', `The file is not a ${CBAM_SCHEMA_VERSION} record.`);
    }
    const form = readCbamInputs(parsed.inputs);
    const fresh = buildCbamPack(form, '').inputsHash;
    if (parsed.inputsHash !== fresh) {
      throw new ImportError('IMPORT_HASH_MISMATCH', 'The inputs hash in the file does not match its inputs, so the file was not loaded. The file may be damaged or edited. The hash is a consistency check only. It does not prove who made the file or that nobody changed it.');
    }
    return { ok: true, form, warnings: [] };
  } catch (e) {
    if (e instanceof ImportError) {
      return { ok: false, message: e.message };
    }
    throw e;
  }
};

const trimmedQty = (v: string | null | undefined): string => (v ?? '').trim();

/** Energy rows taken from a calculator assessment. Carrier and unit are copied. Quantities are not, because the calculator baseline may not cover the reporting period. */
export const energyRowsFromAssessment = (input: AssessmentInput): EnergyRow[] =>
  input.lines.slice(0, MAX_CBAM_ROWS).map((l, i) => {
    const unit = l.mode === 'A' ? (l.baseline_unit ?? l.unit) : l.unit;
    return {
      id: `E${i + 1}`,
      carrier: l.carrier,
      carrier_label: l.carrier_label ?? '',
      // The calculator quantity is a baseline for any period, so it is not copied as an entry. The quantity stays blank (UNKNOWN) until the user types the reporting period figure.
      quantity: '',
      unit,
      source_note: l.mode === 'A' && trimmedQty(l.baseline_qty) !== '' ? `From the energy calculator. Its baseline quantity before the measure was ${trimmedQty(l.baseline_qty)} ${unit}. Enter the quantity for your reporting period.` : 'From the energy calculator. Enter the quantity for your reporting period.',
    };
  });

/** Read an energy calculator export and return its energy lines and activity period. */
export const parseCalculatorFile = (text: string): { ok: true; energy: EnergyRow[]; start: string; end: string } | { ok: false; message: string } => {
  const out = parseImport(text);
  if (!out.ok) {
    return { ok: false, message: out.message };
  }
  const period = out.input.project.activity_period;
  return { ok: true, energy: energyRowsFromAssessment(out.input), start: period?.start ?? '', end: period?.end ?? '' };
};
