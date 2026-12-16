/**
 * Per-control feedback state machine. The result of an action is shown on the
 * control that triggered it (label swap) instead of a floating toast.
 *
 * - success reverts to idle after a short delay (role=status, polite)
 * - error and pending persist until the next attempt or reset (role=alert),
 *   unless `errorResetMs` is set, which reverts an error to idle after that delay
 * - 'unknown' (an uncertain write) persists and blocks run() until reconcile() or reset();
 *   it shares its outcome model with useActionStatus (lib/actionOutcome)
 * - a result that arrives after a newer run, reset or unmount is ignored
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { publicActionText } from '../lib/publicActionNotices';
import { classifyActionResult, classifyActionError } from '../lib/actionOutcome';

export type ContextualStatus = 'idle' | 'processing' | 'success' | 'error' | 'pending' | 'unknown';
export type ContextualControl = 'save' | 'copy' | 'send' | 'profile' | 'payment';

/** Status labels are the pre-V6 approved action texts for every control; no added wording. */
const COMMON: Partial<Record<ContextualStatus, string>> = {
  processing: publicActionText( 'processing' ), success: publicActionText( 'success' ), error: publicActionText( 'failure' ),
  unknown: 'Result unconfirmed',
};
const LABELS: Record<ContextualControl, Partial<Record<ContextualStatus, string>>> = {
  save: COMMON,
  copy: COMMON,
  send: COMMON,
  profile: COMMON,
  payment: { ...COMMON, pending: publicActionText( 'processing' ) },
};

/** Label for a trigger: the mapped feedback label, or the base label while idle. */
export function contextualLabel( control: ContextualControl, status: ContextualStatus, base: string ): string {
  return ( status !== 'idle' && LABELS[ control ][ status ] ) || base;
}

export const CONTEXTUAL_SUCCESS_MS = 4000;

export function useContextualFeedback( { resetMs = CONTEXTUAL_SUCCESS_MS, errorResetMs }: { resetMs?: number; errorResetMs?: number } = {} ) {
  const [ status, setStatusState ] = useState<ContextualStatus>( 'idle' );
  const runId = useRef( 0 );
  const timer = useRef<ReturnType<typeof setTimeout> | null>( null );
  const mounted = useRef( true );
  const statusRef = useRef<ContextualStatus>( 'idle' );

  const clearTimer = () => { if ( timer.current ) { clearTimeout( timer.current ); timer.current = null; } };

  useEffect( () => {
    mounted.current = true;
    return () => { mounted.current = false; runId.current += 1; clearTimer(); };
  }, [] );

  const apply = useCallback( ( next: ContextualStatus ) => {
    if ( !mounted.current ) return;
    clearTimer();
    statusRef.current = next;
    setStatusState( next );
    const delay = next === 'success' ? resetMs : next === 'error' ? errorResetMs : undefined;
    if ( delay !== undefined ) {
      const id = runId.current;
      timer.current = setTimeout( () => {
        if ( mounted.current && runId.current === id ) setStatusState( 'idle' );
      }, delay );
    }
  }, [ resetMs, errorResetMs ] );

  // An unconfirmed outcome is not dismissed by reset(): reconcile() it first.
  const reset = useCallback( () => { if ( statusRef.current === 'unknown' ) return; runId.current += 1; apply( 'idle' ); }, [ apply ] );
  const setStatus = useCallback( ( next: ContextualStatus ) => { runId.current += 1; apply( next ); }, [ apply ] );

  const inFlight = useRef( false );
  /**
   * Resolves true on success. `false`, an explicit failure result or a thrown error becomes the
   * error state; an uncertain write outcome becomes 'unknown', which blocks further runs
   * (resolving false without calling `action`) until reconcile().
   */
  const run = useCallback( async ( action: () => Promise<boolean | void> | boolean | void ): Promise<boolean> => {
    if ( statusRef.current === 'unknown' ) return false;
    const id = ++runId.current;
    apply( 'processing' );
    try {
      const outcome = classifyActionResult( await action() );
      if ( runId.current === id ) apply( outcome === 'done' ? 'success' : outcome === 'unknown' ? 'unknown' : 'error' );
      return outcome === 'done';
    } catch ( error ) {
      const outcome = classifyActionError( error );
      if ( runId.current === id ) apply( outcome === 'unknown' ? 'unknown' : 'error' );
      return false;
    }
  }, [ apply ] );
  /** Clear 'unknown' only after an authoritative read says the action was or was not applied. */
  const reconcile = useCallback( async ( verify: () => Promise<'applied' | 'not-applied' | 'unknown'> ): Promise<boolean> => {
    if ( statusRef.current !== 'unknown' || inFlight.current ) return false;
    inFlight.current = true;
    try {
      const result = await verify();
      if ( result !== 'applied' && result !== 'not-applied' ) return false;
      statusRef.current = 'idle';
      runId.current += 1;
      apply( 'idle' );
      return true;
    } catch { return false; }
    finally { inFlight.current = false; }
  }, [ apply ] );
  return { status, run, reset, setStatus, reconcile, reconciliationRequired: status === 'unknown' };
}
