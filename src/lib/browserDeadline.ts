/** Bound requests even in older WebViews without AbortSignal.timeout. */
export async function withBrowserDeadline<T> (
  read: ( signal?: AbortSignal ) => Promise<T>, milliseconds: number, parentSignal?: AbortSignal,
): Promise<T> {
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel: (() => void) | undefined;
  try {
    if ( parentSignal?.aborted ) throw new Error( 'Request cancelled' );
    const deadline = new Promise<never>( ( _, reject ) => {
      cancel = () => { controller?.abort(); reject( new Error( 'Request cancelled' ) ); };
      parentSignal?.addEventListener( 'abort', cancel, { once: true } );
      timer = setTimeout( () => {
        controller?.abort();
        reject( new Error( 'Request timed out' ) );
      }, milliseconds );
    } );
    return await Promise.race( [ read( controller?.signal ?? parentSignal ), deadline ] );
  } finally {
    if ( cancel ) parentSignal?.removeEventListener( 'abort', cancel );
    if ( timer !== undefined ) clearTimeout( timer );
  }
}
