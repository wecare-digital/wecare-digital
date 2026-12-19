import { useCallback, useEffect, useRef } from 'react';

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

const FIRST_DELAY_MS = 1500;
const MAX_DELAY_MS = 10000;
const SLOW_DELAY_MS = 30000;

/**
 * Bounded, single-flight, cancellable verification reads with exponential backoff.
 * Never prepares, resumes or opens a payment. A read failure is not a failed payment.
 * After `activeMs` the hook calls `onWindowEnd` (the truthful PENDING state) and slows down;
 * after `totalMs` the browser stops and the backend sweep continues alone. Returning to the tab
 * (focus, visibility, reconnect) triggers one immediate read.
 * `refresh()` requests an immediate read without starting a second concurrent one.
 */
export function usePaymentVerification ( options: VerificationOptions ): { refresh: () => void } {
  const { enabled, context, activeMs = 90000, totalMs = 10 * 60 * 1000 } = options;
  const readRef = useRef( options.read );
  const endRef = useRef( options.onWindowEnd );
  const kick = useRef<( () => void ) | null>( null );
  useEffect( () => { readRef.current = options.read; endRef.current = options.onWindowEnd; } );

  useEffect( () => {
    if ( !enabled ) return undefined;
    let live = true;
    let inFlight = false;
    let delay = FIRST_DELAY_MS;
    let windowEnded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    const startedAt = Date.now();

    const schedule = ( ms: number ) => {
      if ( timer ) clearTimeout( timer );
      timer = setTimeout( () => { void run(); }, ms );
    };
    const run = async (): Promise<void> => {
      if ( !live || inFlight ) return;
      const elapsed = Date.now() - startedAt;
      if ( elapsed >= totalMs ) return;
      if ( typeof document !== 'undefined' && document.visibilityState === 'hidden' ) { schedule( delay ); return; }
      if ( !windowEnded && elapsed >= activeMs ) { windowEnded = true; endRef.current(); delay = SLOW_DELAY_MS; }
      inFlight = true;
      controller = new AbortController();
      let done = false;
      try { done = await readRef.current( controller.signal ); }
      catch { /* A transient read failure is not a payment outcome. */ }
      finally { inFlight = false; }
      if ( !live || done ) return;
      schedule( delay );
      delay = windowEnded ? SLOW_DELAY_MS : Math.min( MAX_DELAY_MS, Math.round( delay * 1.6 ) );
    };
    const wake = () => { if ( live && !inFlight ) { if ( timer ) clearTimeout( timer ); void run(); } };
    kick.current = wake;
    void run();
    window.addEventListener( 'focus', wake );
    window.addEventListener( 'online', wake );
    document.addEventListener( 'visibilitychange', wake );
    return () => {
      live = false;
      kick.current = null;
      if ( timer ) clearTimeout( timer );
      controller?.abort();
      window.removeEventListener( 'focus', wake );
      window.removeEventListener( 'online', wake );
      document.removeEventListener( 'visibilitychange', wake );
    };
  }, [ enabled, context, activeMs, totalMs ] );

  const refresh = useCallback( () => { kick.current?.(); }, [] );
  return { refresh };
}
