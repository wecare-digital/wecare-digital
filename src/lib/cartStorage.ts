/** Shared storage identity; keep the header independent of catalogue reconciliation. */
export const CART_KEY = 'wecare.cart.v1';
export const CART_CHANGED_EVENT = 'wecare:cart-changed';

/** Read only a proven empty basket cheaply. Nonempty, legacy and malformed values
 * still use the canonical cart reader (including its catalogue reconciliation). */
export function createCartBadgeSync (
  readStoredCart: () => string | null,
  readCount: () => Promise<number>,
  publish: ( count: number | null ) => void,
) {
  let generation = 0;
  let disposed = false;
  const sync = (): void => {
    if ( disposed ) return;
    const request = ++generation;
    const finish = ( count: number | null ) => {
      if ( !disposed && request === generation ) publish( count );
    };
    try {
      const stored = readStoredCart();
      if ( stored === null || stored === '' || stored === '[]' ) {
        finish( 0 );
        return;
      }
      void readCount().then( finish, () => finish( null ) );
    } catch {
      // Blocked storage or an unavailable reader is unknown, not an empty bag.
      finish( null );
    }
  };
  const dispose = (): void => { disposed = true; generation++; };
  return { sync, dispose };
}
