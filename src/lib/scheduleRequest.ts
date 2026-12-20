/**
 * Start a read only after the current effect setup/cleanup cycle completes.
 * A superseding render or Strict Mode cleanup can cancel before any read starts.
 * Once started, the caller's existing abort and stale-response guards still apply.
 */
export function scheduleRequest( start: () => void | ( () => void ) ): () => void {
  let cancelled = false;
  let dispose: void | ( () => void );
  queueMicrotask( () => {
    if ( cancelled ) return;
    dispose = start();
    if ( cancelled ) dispose?.();
  } );
  return () => {
    if ( cancelled ) return;
    cancelled = true;
    dispose?.();
  };
}
