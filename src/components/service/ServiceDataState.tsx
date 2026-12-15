import DataCoverageNotice from '../ui/DataCoverageNotice';
import { resolveDataState, dataStateCopy, isRestrictedFailure } from '../../lib/dataState';
/**
 * Distinguish LOADING / ERROR / EMPTY for a Service Operations data surface.
 *
 * WHY THIS EXISTS. The Phase 1 audit found the empty-on-API-error anti-pattern across the
 * workspace: a 500/timeout `catch`es to `[]` and renders "No results", so an outage looks
 * identical to "nothing matches". secure-files.tsx already does it right by reading an
 * ApiResult; this component makes that correct behaviour a one-liner for every other page.
 *
 * Pair it with `collectApiFailures`/`apiCallResult` from src/api/client.ts:
 *
 *     const { data, failures } = await collectApiFailures( () => api.listReviews(filters) );
 *     setRows( data ); setFailure( data.length ? null : failures[0] ?? null );
 *     ...
 *     <ServiceDataState loading={loading} failure={failure} empty={!rows.length}
 *                       emptyLabel="No reviews yet" onRetry={load}>
 *       <Table ... />
 *     </ServiceDataState>
 */
import React from 'react';
import type { ApiFailure } from '../../api/client';
import ErrorState from '../ErrorState';
import { EmptyState, Spinner } from '../ui';

interface ServiceDataStateProps {
  loading: boolean;
  /** The failure that caused an empty result, or null when the data is genuinely empty. */
  failure?: ApiFailure | null;
  /** True when the load succeeded but returned no rows. */
  empty: boolean;
  emptyLabel?: string;
  emptyIcon?: string;
  /** Shown as a non-blocking banner above children when results are known to be partial. */
  partial?: boolean;
  partialLabel?: string;
  /** The rows shown are from an earlier read and the refresh failed. */
  stale?: boolean;
  /** The caller is known not to be permitted to read this data. */
  restricted?: boolean;
  onRetry?: () => void;
  children: React.ReactNode;
}

/** Map an ApiFailure kind to staff-facing copy that says WHAT went wrong, not "0 results". */
const failureCopy = ( f: ApiFailure ): { message: string; detail: string } => {
  switch ( f.kind ) {
    case 'unauthenticated':
      return { message: 'Session expired', detail: 'Sign in again to continue.' };
    case 'forbidden':
      return { message: 'Not permitted', detail: 'Your role cannot view this data.' };
    case 'not-found':
      return { message: 'Not available', detail: 'This service route is not deployed.' };
    case 'timeout':
      return { message: 'Timed out', detail: 'The service took too long. Try again.' };
    case 'rate-limited':
      return { message: 'Too many requests', detail: 'Throttled — wait a moment and retry.' };
    case 'unavailable':
      return { message: 'Service unavailable', detail: 'The backend could not be reached.' };
    case 'network':
      return { message: 'No connection', detail: 'Check your network and retry.' };
    default:
      return { message: 'Could not load', detail: f.message || 'An error occurred.' };
  }
};

const ServiceDataContent: React.FC<ServiceDataStateProps> = ( {
  loading, failure, empty, emptyLabel = 'No results', emptyIcon = 'search',
  partial, partialLabel = 'Showing a partial result — more rows exist than are loaded.',
  stale, restricted, onRetry, children,
} ) => {
  const state = resolveDataState( {
    loading, failure, rowCount: loading || empty ? 0 : 1, coverage: partial ? 'partial' : 'complete', stale, restricted,
  } );
  if ( state === 'loading' ) {
    return (
      <div role="status" aria-live="polite" data-data-state="loading" style={{ display: 'flex', justifyContent: 'center', padding: '48px 24px' }}>
        <Spinner label="Loading records" />
      </div>
    );
  }
  // A refused or failed read must NEVER read as "0 results".
  if ( state === 'access-restricted' ) {
    const copy = failure && isRestrictedFailure( failure ) ? failureCopy( failure ) : { message: dataStateCopy( state ).title, detail: dataStateCopy( state ).description };
    return <div role="alert" data-data-state={state}><ErrorState state="access-restricted" message={copy.message} detail={copy.detail} /></div>;
  }
  if ( state === 'unavailable' && failure ) {
    const { message, detail } = failureCopy( failure );
    return (
      <div role="alert" data-data-state={state}>
        <ErrorState message={message} detail={detail} onRetry={failure.retryable ? onRetry : undefined} />
      </div>
    );
  }
  if ( state === 'unavailable' ) {
    // Zero rows from a partial or stale read are not a confirmed empty collection.
    return <div data-data-state={state}><EmptyState icon={emptyIcon as any} title={stale ? 'Last results unavailable' : 'Incomplete results'} description={partialLabel}
      action={onRetry ? {label:'Try again',onClick:onRetry} : undefined}/></div>;
  }
  if ( state === 'empty' ) {
    return <div data-data-state={state}><EmptyState icon={emptyIcon as any} title={emptyLabel} /></div>;
  }
  return (
    <>
      {state === 'partial' && ( failure
        ? <DataCoverageNotice label="Partial results" message={`${failureCopy( failure ).message}. ${partialLabel}`}/>
        : <DataCoverageNotice message={partialLabel}/> )}
      {state === 'stale' && <DataCoverageNotice label="Earlier results" message={dataStateCopy( 'stale' ).description}/>}
      {children}
    </>
  );
};

const ServiceDataState: React.FC<ServiceDataStateProps> = ServiceDataContent;
export default ServiceDataState;
