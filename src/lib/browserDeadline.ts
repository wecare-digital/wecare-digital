/** Bound read-only requests even in older WebViews without AbortSignal.timeout. */
export async function withBrowserDeadline<T> (
  read: ( signal?: AbortSignal ) => Promise<T>, milliseconds: number,
): Promise<T> {
  const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>( ( _, reject ) => {
      timer = setTimeout( () => {
        controller?.abort();
        reject( new Error( 'Request timed out' ) );
      }, milliseconds );
    } );
    return await Promise.race( [ read( controller?.signal ), deadline ] );
  } finally {
    if ( timer !== undefined ) clearTimeout( timer );
  }
}
