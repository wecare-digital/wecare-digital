import { useEffect, useRef, useState } from 'react';

/**
 * Bounded status-only reads. Never call prepare, resume, capture or a provider
 * payment SDK here. A browser timeout is NOT proof that a payment expired.
 * The independent backend sweep still owns closed-tab reconciliation.
 */
export function useAutomaticPaymentRead ( active: boolean, context: string, read: () => void | Promise<void> ): boolean {
  const current = useRef( read );
  const [ exhausted, setExhausted ] = useState( false );
  useEffect( () => { current.current = read; }, [ read ] );
  useEffect( () => {
    if ( !active ) return;
    let live = true;
    let reading = false;
    const deadline = Date.now() + 5 * 60 * 1000;
    const tick = async () => {
      if ( !live || reading || Date.now() >= deadline || document.visibilityState !== 'visible' ) return;
      reading = true;
      try { await current.current(); } catch { /* A transient status failure is not a failed payment. */ }
      finally { reading = false; }
    };
    const interval = window.setInterval( () => { void tick(); }, 4000 );
    const limit = window.setTimeout( () => {
      window.clearInterval( interval );
      if ( live ) setExhausted( true );
    }, 5 * 60 * 1000 );
    window.addEventListener( 'focus', tick );
    document.addEventListener( 'visibilitychange', tick );
    return () => {
      live = false;
      window.clearInterval( interval );
      window.clearTimeout( limit );
      window.removeEventListener( 'focus', tick );
      document.removeEventListener( 'visibilitychange', tick );
      setExhausted( false );
    };
  }, [ active, context ] );
  return exhausted;
}
