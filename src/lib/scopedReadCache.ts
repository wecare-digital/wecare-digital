/**
 * Read caches kept apart by audience. Public, customer and staff data never share a store, so a
 * value read under one session cannot be served under another. Customer and staff stores are
 * emptied when their session ends or expires (see invalidateScope callers); the public store
 * survives a sign-out because it holds nothing session-specific.
 *
 * Entries are short-lived and bounded. Only safe reads belong here: never cache a write result.
 */
export type CacheScope = 'public' | 'customer' | 'staff';
interface Entry { value: unknown; expiresAt: number }
const MAX_ENTRIES = 100;
export const DEFAULT_TTL_MS = 30_000;
const stores: Record<CacheScope, Map<string, Entry>> = {
  public: new Map(), customer: new Map(), staff: new Map(),
};
const generation: Record<CacheScope, number> = { public: 0, customer: 0, staff: 0 };
export function readCache<T> ( scope: CacheScope, key: string, now = Date.now() ): T | undefined {
  const store = stores[ scope ];
  const entry = store.get( key );
  if ( !entry ) return undefined;
  if ( entry.expiresAt <= now ) { store.delete( key ); return undefined; }
  return entry.value as T;
}
export function writeCache ( scope: CacheScope, key: string, value: unknown, ttlMs = DEFAULT_TTL_MS, now = Date.now() ): void {
  const store = stores[ scope ];
  store.delete( key );
  store.set( key, { value, expiresAt: now + ttlMs } );
  while ( store.size > MAX_ENTRIES )
  {
    const oldest = store.keys().next().value;
    if ( oldest === undefined ) break;
    store.delete( oldest );
  }
}
/** Drop one audience's entries (session expired or ended). Loads still in flight are discarded. */
export function invalidateScope ( scope: CacheScope ): void {
  stores[ scope ].clear();
  generation[ scope ] += 1;
}
/**
 * Return the cached value, or run `load`. A result is stored only when `shouldStore` accepts it
 * and the scope was not invalidated while the load ran, so a slow read cannot repopulate a
 * cache after sign-out.
 */
export async function cachedRead<T> (
  scope: CacheScope, key: string, load: () => Promise<T>,
  { ttlMs = DEFAULT_TTL_MS, shouldStore = () => true }: { ttlMs?: number; shouldStore?: ( value: T ) => boolean } = {},
): Promise<T> {
  const hit = readCache<T>( scope, key );
  if ( hit !== undefined ) return hit;
  const started = generation[ scope ];
  const value = await load();
  if ( generation[ scope ] === started && shouldStore( value ) ) writeCache( scope, key, value, ttlMs );
  return value;
}
