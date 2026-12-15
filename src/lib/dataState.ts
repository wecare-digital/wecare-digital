/**
 * One vocabulary for how a data surface looks, shared by ServiceDataState, PublicDataResults,
 * ErrorState, Skeleton, DataLoading and the search surfaces.
 *
 * The rule that matters: a request that failed, was refused, or covered only part of the data
 * must never present as "empty". `empty` is reachable only from a complete, successful read.
 */
export type DataState = 'loading' | 'ready' | 'empty' | 'partial' | 'stale' | 'unavailable' | 'access-restricted';
export type DataCoverage = 'complete' | 'partial' | 'unknown';
/** Structural subset of ApiFailure so this module has no dependency on the API client. */
export interface DataFailure { kind: string; retryable?: boolean; message?: string }
export interface DataStateInput {
  loading?: boolean;
  failure?: DataFailure | null;
  /** Rows available to show right now, regardless of coverage. */
  rowCount: number;
  coverage?: DataCoverage;
  /** The rows come from an earlier successful read and the refresh did not complete. */
  stale?: boolean;
  /** The caller's role or session is not allowed to read this data. */
  restricted?: boolean;
}
const RESTRICTED_KINDS = new Set(['forbidden', 'unauthenticated']);
export const isRestrictedFailure = (failure?: DataFailure | null): boolean => !!failure && RESTRICTED_KINDS.has(failure.kind);
export function resolveDataState(input: DataStateInput): DataState {
  const { loading, failure, rowCount, coverage = 'complete', stale, restricted } = input;
  const rows = Number.isFinite(rowCount) && rowCount > 0;
  if (loading && !rows) return 'loading';
  if (restricted || isRestrictedFailure(failure)) return 'access-restricted';
  if (failure) return rows ? 'partial' : 'unavailable';
  if (stale) return rows ? 'stale' : 'unavailable';
  if (coverage !== 'complete') return rows ? 'partial' : 'unavailable';
  return rows ? 'ready' : 'empty';
}
export interface DataStateCopy { title: string; description: string; role: 'status' | 'alert'; retryable: boolean }
export function dataStateCopy(state: DataState, subject = 'results'): DataStateCopy {
  switch (state) {
    case 'loading': return { title: `Loading ${subject}`, description: '', role: 'status', retryable: false };
    case 'ready': return { title: '', description: '', role: 'status', retryable: false };
    case 'empty': return { title: `No ${subject} found`, description: 'Nothing matched in the records that were searched.', role: 'status', retryable: false };
    case 'partial': return { title: `Partial ${subject}`, description: 'Some data could not be read, so more matching records may exist.', role: 'status', retryable: true };
    case 'stale': return { title: `Earlier ${subject}`, description: 'These were read earlier and could not be refreshed.', role: 'status', retryable: true };
    case 'unavailable': return { title: `${subject.charAt(0).toUpperCase()}${subject.slice(1)} unavailable`, description: 'The data could not be read. This is not the same as no matches.', role: 'alert', retryable: true };
    case 'access-restricted': return { title: 'Access restricted', description: 'Your account or role cannot view this data.', role: 'alert', retryable: false };
  }
}
/** States that must show an explanation instead of, or alongside, rows. */
export const dataStateIsDegraded = (state: DataState): boolean =>
  state === 'partial' || state === 'stale' || state === 'unavailable' || state === 'access-restricted';
