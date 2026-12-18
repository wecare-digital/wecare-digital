/**
 * Map constructor success only permits progressive painting. A real tilesloaded
 * event is the sole positive readiness signal. Functional updates make the
 * watchdog/animation-frame ordering safe, including late successful tiles.
 */
export type MapLifecycle = 'loading' | 'painting' | 'ready' | 'failed';
export type MapLifecycleEvent = 'paint' | 'tiles' | 'timeout' | 'failure' | 'retry';
export type MapPhase = MapLifecycle | 'deferred' | 'unavailable';

export function transitionMapLifecycle(state: MapLifecycle, event: MapLifecycleEvent): MapLifecycle {
  switch (event) {
    case 'retry': return 'loading';
    case 'tiles': return 'ready';
    case 'paint': return state === 'loading' ? 'painting' : state;
    case 'timeout':
    case 'failure': return state === 'ready' ? state : 'failed';
  }
}

export function climateMapPhase(hasKey: boolean, requested: boolean, lifecycle: MapLifecycle): MapPhase {
  return !hasKey ? 'unavailable' : !requested ? 'deferred' : lifecycle;
}

/** Never replace an SDK that has already installed its namespace. A confirmed
 * script network failure, however, must not poison the next explicit retry. */
export function mapScriptAction(hasNamespace: boolean, hasScript: boolean, scriptFailed: boolean): 'use-sdk' | 'reuse' | 'replace' | 'insert' {
  if (hasNamespace) return 'use-sdk';
  if (!hasScript) return 'insert';
  return scriptFailed ? 'replace' : 'reuse';
}
