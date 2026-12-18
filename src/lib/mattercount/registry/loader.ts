// Registry loader, bundle checks and use-time checks 1 to 7 from doc 08.
// There is no fallback to a nearest factor. A failed check returns a named error.
import { isDecimalText } from '../decimal.ts';
import { hashCanonical } from '../sha256.ts';
import { canConvert } from '../units.ts';
import type { RegistryBundle, RegistryEntry, RegistryErrorCode, Rejection, ResolveResult, Tri, UseRequest } from './types.ts';

export const SYNTHETIC_ID_PREFIX = 'SYN-';

const STATUSES = ['ACTIVE', 'DEPRECATED', 'SUPERSEDED', 'RESTRICTED', 'UNVERIFIED', 'BLOCKED_LICENSE'];
const TRI = ['yes', 'no', 'unknown'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const REQUIRED_STRINGS: (keyof RegistryEntry)[] = [
  'id', 'version', 'name', 'publisher', 'jurisdiction', 'sector', 'activity_type', 'gas', 'unit_in', 'unit_out',
  'factor_value', 'factor_unit', 'gwp_basis', 'calculation_method', 'calculation_method_version', 'boundary',
  'geography', 'valid_from', 'publication_date', 'source_url', 'source_document', 'source_locator', 'licence',
  'retrieval_date', 'last_reviewed_at', 'review_owner', 'data_quality', 'status',
];

export const bundleHashOf = (bundle: Pick<RegistryBundle, 'bundleVersion' | 'entries'>): string =>
  hashCanonical({ bundleVersion: bundle.bundleVersion, entries: bundle.entries });

export const isIsoDate = (text: string): boolean => {
  if (!DATE.test(text)) {
    return false;
  }
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
};

export const isSyntheticEntry = (e: RegistryEntry): boolean => e.synthetic === true || e.id.startsWith(SYNTHETIC_ID_PREFIX);

export interface BundleProblem {
  code: 'BUNDLE_HASH_MISMATCH' | 'SYNTHETIC_IN_PRODUCTION' | 'ENTRY_INVALID' | 'DUPLICATE_ENTRY' | 'BUNDLE_SHAPE_INVALID';
  entry?: string;
  message: string;
}

export const validateEntry = (e: RegistryEntry): string[] => {
  const problems: string[] = [];
  for (const key of REQUIRED_STRINGS) {
    const v = e[key];
    if (typeof v !== 'string' || v.trim() === '') {
      problems.push(`${String(key)} is missing`);
    }
  }
  if (typeof e.factor_value === 'string' && !isDecimalText(e.factor_value)) {
    problems.push('factor_value must be a decimal string');
  }
  if (!STATUSES.includes(e.status)) {
    problems.push('status is not a registry status');
  }
  for (const key of ['redistribution_allowed', 'commercial_use_allowed', 'derivative_use_allowed'] as const) {
    if (!TRI.includes(e[key])) {
      problems.push(`${key} must be yes, no or unknown`);
    }
  }
  for (const key of ['valid_from', 'publication_date', 'retrieval_date', 'last_reviewed_at'] as const) {
    if (typeof e[key] === 'string' && !isIsoDate(e[key])) {
      problems.push(`${key} must be YYYY-MM-DD`);
    }
  }
  if (e.valid_to !== null && (typeof e.valid_to !== 'string' || !isIsoDate(e.valid_to))) {
    problems.push('valid_to must be YYYY-MM-DD or null');
  }
  if (typeof e.valid_to === 'string' && typeof e.valid_from === 'string' && e.valid_to < e.valid_from) {
    problems.push('valid_to is before valid_from');
  }
  return problems;
};

/**
 * Bundle integrity check. In production mode any SYN- or synthetic entry is a failure, so a
 * synthetic factor can never ship (doc 13, SYN-E14).
 */
export const checkBundle = (bundle: RegistryBundle, mode: 'production' | 'test'): BundleProblem[] => {
  const problems: BundleProblem[] = [];
  if (bundle.schema !== 'green-ledger-registry-bundle/1' || !Array.isArray(bundle.entries) || typeof bundle.bundleVersion !== 'string') {
    return [{ code: 'BUNDLE_SHAPE_INVALID', message: 'Bundle shape is not green-ledger-registry-bundle/1.' }];
  }
  if (bundle.bundleHash !== bundleHashOf(bundle)) {
    problems.push({ code: 'BUNDLE_HASH_MISMATCH', message: 'bundleHash does not match the bundle content.' });
  }
  const seen = new Set<string>();
  for (const e of bundle.entries) {
    const key = `${e.id}@${e.version}`;
    if (seen.has(key)) {
      problems.push({ code: 'DUPLICATE_ENTRY', entry: key, message: `${key} appears twice.` });
    }
    seen.add(key);
    for (const message of validateEntry(e)) {
      problems.push({ code: 'ENTRY_INVALID', entry: key, message });
    }
    if (mode === 'production' && isSyntheticEntry(e)) {
      problems.push({ code: 'SYNTHETIC_IN_PRODUCTION', entry: key, message: 'A synthetic entry is not allowed in a production bundle.' });
    }
  }
  return problems;
};

const reject = (e: RegistryEntry, code: RegistryErrorCode, message: string): Rejection => ({
  entry_id: e.id,
  version: e.version,
  code,
  message,
});

const licenceFlag = (flag: Tri, needed: boolean): 'ok' | 'no' | 'unknown' => (!needed ? 'ok' : flag === 'yes' ? 'ok' : flag === 'no' ? 'no' : 'unknown');

export interface ResolveOptions {
  // Tests only. Production callers never set this, so SYN- entries are always refused.
  allowSynthetic?: boolean;
}

/** Use-time checks 1 to 7 for one entry. Returns null when the entry may be used. */
export const checkEntry = (e: RegistryEntry, req: UseRequest, options: ResolveOptions = {}): { rejection: Rejection | null; warnings: string[] } => {
  const warnings: string[] = [];
  const fail = (code: RegistryErrorCode, message: string) => ({ rejection: reject(e, code, message), warnings });

  if (isSyntheticEntry(e) && options.allowSynthetic !== true) {
    return fail('SYNTHETIC_NOT_ALLOWED', 'Synthetic entries cannot be used outside tests.');
  }
  if (!isIsoDate(req.period_start) || !isIsoDate(req.period_end) || req.period_end < req.period_start) {
    return fail('INVALID_PERIOD', 'The activity period needs valid start and end dates (YYYY-MM-DD), end not before start.');
  }

  // Check 1: status.
  const pinned = req.pinned !== undefined && req.pinned.id === e.id && req.pinned.version === e.version;
  const use = { commercial: true, derivative: true, redistribution: true, ...(req.use ?? {}) };
  const licenceAllowsUse =
    licenceFlag(e.commercial_use_allowed, use.commercial) === 'ok' &&
    licenceFlag(e.derivative_use_allowed, use.derivative) === 'ok' &&
    licenceFlag(e.redistribution_allowed, use.redistribution) === 'ok';
  if (e.status === 'DEPRECATED') {
    warnings.push(`${e.id} is DEPRECATED. A replacement exists. It is used only for the period it covers.`);
  } else if (e.status === 'SUPERSEDED') {
    if (!pinned) {
      return fail('NOT_ACTIVE', 'Entry is SUPERSEDED and is usable only to re-run a report pinned to it.');
    }
  } else if (e.status === 'RESTRICTED') {
    if (!licenceAllowsUse) {
      return fail('NOT_ACTIVE', 'Entry is RESTRICTED and the licence flags do not allow this use.');
    }
  } else if (e.status !== 'ACTIVE') {
    return fail('NOT_ACTIVE', `Entry status is ${e.status}, which is not usable in a calculation.`);
  }

  // Check 2: the activity period lies inside the entry's own validity window. Today's date is not used.
  if (req.period_start < e.valid_from || (e.valid_to !== null && req.period_end > e.valid_to)) {
    return fail('FACTOR_EXPIRED', `The activity period is outside the entry validity window ${e.valid_from} to ${e.valid_to ?? 'open-ended'}.`);
  }

  // Check 3: licence flags.
  const flags: [Tri, boolean][] = [
    [e.commercial_use_allowed, use.commercial],
    [e.derivative_use_allowed, use.derivative],
    [e.redistribution_allowed, use.redistribution],
  ];
  if (flags.some(([f, n]) => licenceFlag(f, n) === 'no')) {
    return fail('FACTOR_LICENCE_RESTRICTED', 'The licence does not allow this use.');
  }
  if (flags.some(([f, n]) => licenceFlag(f, n) === 'unknown')) {
    return fail('FACTOR_LICENCE_UNKNOWN', 'The licence flags for this use are unknown.');
  }

  // Check 4: unit, only through a registered conversion.
  if (req.activity_unit !== e.unit_in && !canConvert(req.activity_unit, e.unit_in)) {
    return fail('UNIT_INCOMPATIBLE', `Activity unit ${req.activity_unit} cannot be converted to the entry input unit ${e.unit_in}.`);
  }

  // Check 5: geography.
  if (e.geography !== req.geography && !(e.geography_contains ?? []).includes(req.geography)) {
    return fail('GEOGRAPHY_MISMATCH', `Entry geography ${e.geography} does not match site geography ${req.geography}.`);
  }

  // Check 6: method id and version.
  if (e.calculation_method !== req.method_id || e.calculation_method_version !== req.method_version) {
    return fail('METHOD_MISMATCH', 'The entry method id or version differs from the requested method.');
  }

  // Check 7: GWP basis.
  if (e.gwp_basis !== req.gwp_basis) {
    return fail('GWP_MISMATCH', 'The entry GWP basis differs from the report GWP basis.');
  }
  return { rejection: null, warnings };
};

/**
 * Resolve exactly one entry for an activity. Candidates are entries with the same activity_type.
 * Zero candidates gives NO_AUTHORISED_FACTOR. When no candidate passes, a single candidate's own
 * named error is returned. More than one passing candidate is FACTOR_AMBIGUOUS: no silent choice.
 */
export const resolveFactor = (bundle: RegistryBundle, req: UseRequest, options: ResolveOptions = {}): ResolveResult => {
  const candidates = bundle.entries.filter((e) => e.activity_type === req.activity_type);
  if (candidates.length === 0) {
    return {
      ok: false,
      code: 'NO_AUTHORISED_FACTOR',
      message: 'No registered, reviewed emission factor is available in this version',
      rejections: [],
    };
  }
  const passed: { entry: RegistryEntry; warnings: string[] }[] = [];
  const rejections: Rejection[] = [];
  for (const c of candidates) {
    const r = checkEntry(c, req, options);
    if (r.rejection === null) {
      passed.push({ entry: c, warnings: r.warnings });
    } else {
      rejections.push(r.rejection);
    }
  }
  if (passed.length === 1) {
    return { ok: true, entry: passed[0].entry, warnings: passed[0].warnings };
  }
  if (passed.length > 1) {
    return { ok: false, code: 'FACTOR_AMBIGUOUS', message: 'More than one entry passes every check. Pin one entry.', rejections };
  }
  if (rejections.length === 1) {
    return { ok: false, code: rejections[0].code, message: rejections[0].message, rejections };
  }
  return { ok: false, code: 'NO_AUTHORISED_FACTOR', message: 'No registered, reviewed emission factor is available in this version', rejections };
};
