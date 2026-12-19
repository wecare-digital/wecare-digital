import { useCallback, useEffect, useRef } from 'react';
import { ACTIVE_MS, TOTAL_MS, createVerificationLoop } from '../lib/verificationSchedule';

export interface VerificationOptions {
  /** Reads authoritative state. Resolves true when no further reads are needed. Must be read-only. */
  read: ( signal: AbortSignal ) => Promise<boolean>;
  enabled: boolean;
  /** Re-run when the attempt changes. */
  context: string;
  /** Called once when the active window ends without certainty. */
  onWindowEnd: () => void;
  activeMs?: number;
  totalMs?: number;
}

/**
 * Bounded, single-flight, cancellable verification reads with exponential backoff.
 * Never prepares, resumes or opens a payment. A read failure is not a failed payment.
 * After `activeMs` the hook calls `onWindowEnd` (the truthful PENDING state) and slows down;
 * after `totalMs` scheduled reads stop and the backend sweep continues alone. Returning to the tab
 * (focus, visibility, reconnect) always triggers one immediate read, even after `totalMs`.
 * `refresh()` requests an immediate read without starting a second concurrent one.
 */
export function usePaymentVerification ( options: VerificationOptions ): { refresh: () => void } {
  const { enabled, context, activeMs = ACTIVE_MS, totalMs = TOTAL_MS } = options;
  const readRef = useRef( options.read );
  const endRef = useRef( options.onWindowEnd );
  const kick = useRef<( () => void ) | null>( null );
  useEffect( () => { readRef.current = options.read; endRef.current = options.onWindowEnd; } );

  useEffect( () => {
    if ( !enabled ) return undefined;
    const loop = createVerificationLoop( {
      read: signal => readRef.current( signal ),
      onWindowEnd: () => endRef.current(),
      now: () => ( typeof performance !== 'undefined' ? performance.now() : Date.now() ),
      setTimer: ( fn, ms ) => setTimeout( fn, ms ),
      clearTimer: handle => clearTimeout( handle as ReturnType<typeof setTimeout> ),
      isHidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
      activeMs, totalMs,
    } );
    const wake = () => loop.wake();
    kick.current = wake;
    loop.start();
    window.addEventListener( 'focus', wake );
    window.addEventListener( 'online', wake );
    document.addEventListener( 'visibilitychange', wake );
    return () => {
      kick.current = null;
      loop.stop();
      window.removeEventListener( 'focus', wake );
      window.removeEventListener( 'online', wake );
      document.removeEventListener( 'visibilitychange', wake );
    };
  }, [ enabled, context, activeMs, totalMs ] );
  const refresh = useCallback( () => { kick.current?.(); }, [] );
  return { refresh };
}
