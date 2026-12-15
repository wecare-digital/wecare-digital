/**
 * React binding for src/lib/overlayStack.ts.
 *
 * Options live in a ref so a changing callback identity never re-registers the overlay (that
 * would re-capture focus and re-order the stack). Registration follows `open` and `mounted`.
 */
import { useEffect, useRef } from 'react';
import Router from 'next/router';
import { dismissOverlaysForRoute, registerOverlay, type OverlayOptions } from '../lib/overlayStack';

let routeListening = false;

/** One router subscription for the whole app, added on first use. The singleton is used so unit
 *  suites that mount overlays without a RouterContext keep working. */
function ensureRouteListener() {
  if (routeListening || typeof window === 'undefined') return;
  const events = Router.events;
  if (!events) return;
  events.on('routeChangeStart', (url: string) => dismissOverlaysForRoute(url, Router.asPath));
  routeListening = true;
}

export function useOverlay(open: boolean, options: OverlayOptions): void {
  const ref = useRef(options);
  useEffect(() => { ref.current = options; });
  const { kind } = options;
  useEffect(() => {
    if (!open) return undefined;
    ensureRouteListener();
    return registerOverlay({
      kind,
      element: () => ref.current.element(),
      onDismiss: reason => ref.current.onDismiss(reason),
      restoreFocusTo: () => ref.current.restoreFocusTo?.() ?? null,
      restoreFocus: ref.current.restoreFocus,
      lockScroll: ref.current.lockScroll,
      trapFocus: ref.current.trapFocus,
      closeOnEscape: () => ref.current.closeOnEscape?.() ?? true,
      onTab: event => ref.current.onTab?.(event),
      routeScope: ref.current.routeScope,
    });
  }, [open, kind]);
}

export default useOverlay;
