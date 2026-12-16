import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { SearchCoordinator, type SearchSource } from '../lib/searchCoordinator';
/**
 * React binding for the shared search lifecycle. `sources` must be module-level (stable);
 * the coordinator is created once and cancelled on unmount.
 */
export function useSearchCoordinator<T, C = unknown>(sources: SearchSource<T, C>[], keyOf: (row: T) => string) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const coordinator = useMemo(() => new SearchCoordinator<T, C>(sources, keyOf), []);
  const version = useSyncExternalStore(coordinator.subscribe.bind(coordinator), () => coordinator.version(), () => 0);
  // `version` is the cache key: the snapshot is re-derived only when the coordinator changed.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const snapshot = useMemo(() => coordinator.snapshot(), [coordinator, version]);
  useEffect(() => () => coordinator.cancel(false), [coordinator]);
  return { coordinator, snapshot };
}
