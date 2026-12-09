/**
 * Per-control feedback state machine. The result of an action is shown on the
 * control that triggered it (label swap) instead of a floating toast.
 *
 * - success reverts to idle after a short delay (role=status, polite)
 * - error and pending persist until the next attempt or reset (role=alert),
 *   unless `errorResetMs` is set, which reverts an error to idle after that delay
 * - a result that arrives after a newer run, reset or unmount is ignored
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export type ContextualStatus = 'idle' | 'processing' | 'success' | 'error' | 'pending';
export type ContextualControl = 'save' | 'copy' | 'send' | 'profile' | 'payment';

const LABELS: Record<ContextualControl, Partial<Record<ContextualStatus, string>>> = {
  save: { processing: 'Saving', success: 'Saved', error: 'Retry request' },
  copy: { success: 'Copied', error: 'Copy failed' },
  send: { processing: 'Processing', success: 'Request sent', error: 'Retry request' },
  profile: { processing: 'Updating', success: 'Updated', error: 'Correction required' },
  payment: { processing: 'Checking payment', success: 'Payment received', error: 'Retry request', pending: 'Verification pending' },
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

  const clearTimer = () => { if ( timer.current ) { clearTimeout( timer.current ); timer.current = null; } };

  useEffect( () => {
    mounted.current = true;
    return () => { mounted.current = false; runId.current += 1; clearTimer(); };
  }, [] );

  const apply = useCallback( ( next: ContextualStatus ) => {
    if ( !mounted.current ) return;
    clearTimer();
    setStatusState( next );
    const delay = next === 'success' ? resetMs : next === 'error' ? errorResetMs : undefined;
    if ( delay !== undefined ) {
      const id = runId.current;
      timer.current = setTimeout( () => {
        if ( mounted.current && runId.current === id ) setStatusState( 'idle' );
      }, delay );
    }
  }, [ resetMs, errorResetMs ] );

  const reset = useCallback( () => { runId.current += 1; apply( 'idle' ); }, [ apply ] );
  const setStatus = useCallback( ( next: ContextualStatus ) => { runId.current += 1; apply( next ); }, [ apply ] );

  /** Resolves true on success. `false` or a thrown error becomes the error state. */
  const run = useCallback( async ( action: () => Promise<boolean | void> | boolean | void ): Promise<boolean> => {
    const id = ++runId.current;
    apply( 'processing' );
    try {
      const ok = ( await action() ) !== false;
      if ( runId.current === id ) apply( ok ? 'success' : 'error' );
      return ok;
    } catch {
      if ( runId.current === id ) apply( 'error' );
      return false;
    }
  }, [ apply ] );

  return { status, run, reset, setStatus };
}
