// Registry types per docs/green-ledger/stage-a/08-registry-design.md. No factor value lives in code.
export type FactorStatus = 'ACTIVE' | 'DEPRECATED' | 'SUPERSEDED' | 'RESTRICTED' | 'UNVERIFIED' | 'BLOCKED_LICENSE';
export type Tri = 'yes' | 'no' | 'unknown';

export interface RegistryEntry {
  id: string;
  version: string;
  name: string;
  publisher: string;
  jurisdiction: string;
  sector: string;
  activity_type: string;
  gas: string;
  scope: '1' | '2' | '3' | 'NA';
  scope3_category: number | null;
  unit_in: string;
  unit_out: string;
  factor_value: string;
  factor_unit: string;
  gwp_basis: string;
  calculation_method: string;
  calculation_method_version: string;
  boundary: string;
  geography: string;
  // Containing geographies the entry declares it also covers (doc 08 check 5).
  geography_contains?: string[];
  valid_from: string;
  valid_to: string | null;
  publication_date: string;
  source_url: string;
  source_document: string;
  source_locator: string;
  licence: string;
  redistribution_allowed: Tri;
  commercial_use_allowed: Tri;
  derivative_use_allowed: Tri;
  retrieval_date: string;
  last_reviewed_at: string;
  review_owner: string;
  superseded_by: string | null;
  uncertainty: Record<string, string> | null;
  data_quality: string;
  notes: string;
  status: FactorStatus;
  synthetic?: boolean;
}

export interface RegistryBundle {
  schema: 'green-ledger-registry-bundle/1';
  bundleVersion: string;
  bundleHash: string;
  entries: RegistryEntry[];
}

export type RegistryErrorCode =
  | 'NOT_ACTIVE'
  | 'FACTOR_EXPIRED'
  | 'FACTOR_LICENCE_UNKNOWN'
  | 'FACTOR_LICENCE_RESTRICTED'
  | 'UNIT_INCOMPATIBLE'
  | 'GEOGRAPHY_MISMATCH'
  | 'METHOD_MISMATCH'
  | 'GWP_MISMATCH'
  | 'SYNTHETIC_NOT_ALLOWED'
  | 'INVALID_PERIOD';

export interface UseRequest {
  activity_type: string;
  activity_unit: string;
  period_start: string;
  period_end: string;
  geography: string;
  method_id: string;
  method_version: string;
  gwp_basis: string;
  // Licence uses the output needs. Default: all true (free public tool, outputs are exported).
  use?: { commercial?: boolean; derivative?: boolean; redistribution?: boolean };
  // Re-running a pinned report: allows a SUPERSEDED entry for its own validity window.
  pinned?: { id: string; version: string };
}

export interface Rejection {
  entry_id: string;
  version: string;
  code: RegistryErrorCode;
  message: string;
}

export type ResolveResult =
  | { ok: true; entry: RegistryEntry; warnings: string[] }
  | { ok: false; code: RegistryErrorCode | 'NO_AUTHORISED_FACTOR' | 'FACTOR_AMBIGUOUS'; message: string; rejections: Rejection[] };
