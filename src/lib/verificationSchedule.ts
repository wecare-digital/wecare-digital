/**
 * Pure scheduling core of `usePaymentVerification`: bounded, single-flight, exponential backoff.
 * No React, no DOM; time, timers and visibility are injected so the behaviour can be executed
 * under a fake clock (scripts/check_verification_schedule.cjs).
 *
 * - `activeMs`: after the first completed read past this point `onWindowEnd` fires once (never
 *   before a read has completed, so a tab that was hidden cannot flash "pending" over a payment
 *   that is already confirmed) and the cadence slows down.
 * - `totalMs`: scheduled polling stops. A wake-up (focus, visibility, reconnect, refresh) still
 *   performs exactly one read after this point.
 */
export const FIRST_DELAY_MS = 1500;
export const MAX_DELAY_MS = 10000;
export const SLOW_DELAY_MS = 30000;
export const ACTIVE_MS = 90000;
export const TOTAL_MS = 10 * 60 * 1000;

export interface ScheduleDeps {
  read: ( signal: AbortSignal ) => Promise<boolean>;
  onWindowEnd: () => void;
  now: () => number;
  setTimer: ( fn: () => void, ms: number ) => unknown;
  clearTimer: ( handle: unknown ) => void;
  isHidden: () => boolean;
  activeMs?: number;
  totalMs?: number;
}

export interface VerificationLoop {
  start: () => void;
  /** One immediate read, even after `totalMs`. Ignored while a read is in flight. */
  wake: () => void;
  stop: () => void;
}

export function nextDelay ( delay: number, windowEnded: boolean ): number {
  return windowEnded ? SLOW_DELAY_MS : Math.min( MAX_DELAY_MS, Math.round( delay * 1.6 ) );
}

export function createVerificationLoop ( deps: ScheduleDeps ): VerificationLoop {
  const activeMs = deps.activeMs ?? ACTIVE_MS;
  const totalMs = deps.totalMs ?? TOTAL_MS;
  let live = true;
  let inFlight = false;
  let delay = FIRST_DELAY_MS;
  let windowEnded = false;
  let completedReads = 0;
  let timer: unknown;
  let controller: AbortController | null = null;
  const startedAt = deps.now();
  const clear = () => { if ( timer !== undefined ) { deps.clearTimer( timer ); timer = undefined; } };
  const schedule = ( ms: number ) => { clear(); timer = deps.setTimer( () => { timer = undefined; void run( false ); }, ms ); };
  const run = async ( force: boolean ): Promise<void> => {
    if ( !live || inFlight ) return;
    const before = deps.now() - startedAt;
    if ( !force && before >= totalMs ) return;
    if ( deps.isHidden() ) { if ( before < totalMs ) schedule( delay ); return; }
    inFlight = true;
    controller = new AbortController();
    let done = false;
    try { done = await deps.read( controller.signal ); completedReads += 1; }
    catch { /* A transient read failure is not a payment outcome. */ }
    finally { inFlight = false; }
    if ( !live || done ) return;
    const elapsed = deps.now() - startedAt;
    if ( !windowEnded && completedReads > 0 && elapsed >= activeMs ) { windowEnded = true; delay = SLOW_DELAY_MS; deps.onWindowEnd(); }
    if ( elapsed >= totalMs ) return;
    schedule( delay );
    delay = nextDelay( delay, windowEnded );
  };
  return {
    start: () => { void run( false ); },
    wake: () => { if ( live && !inFlight ) { clear(); void run( true ); } },
    stop: () => { live = false; clear(); controller?.abort(); },
  };
}
