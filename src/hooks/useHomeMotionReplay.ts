import { useEffect, type RefObject } from 'react';
import { observePublicMotionReveal } from './usePublicMotionReveal';
import { observeClosingBandMotion } from '../lib/closingBandMotion';

/** Home only: each downward pass plays once. A substantial descent followed
 * by a return to the actual top rearms the original entrance observers.
 * No content is hidden while waiting, and no rotation/playback state is reset. */
export function useHomeMotionReplay ( ref: RefObject<HTMLElement | null> ): void {
  useEffect( () => {
    const root = ref.current;
    if ( !root ) return;
    const media = typeof window.matchMedia === 'function' ? window.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
    const copy = root.querySelector<HTMLElement>( '.home-flow-copy' );
    const list = root.querySelector<HTMLElement>( '.home-flow-list' );
    const closing = root.querySelector<HTMLElement>( '.home-close' );
    if ( !copy || !list || !closing ) return;

    let cleanups: (() => void)[] = [];
    let alternate = false;
    let depth = 0;
    let descended = false;
    let suspended = Boolean( media?.matches );
    const settle = () => {
      cleanups.forEach( cleanup => cleanup() );
      cleanups = [];
    };
    const arm = ( freshPass: boolean ) => {
      if ( suspended || media?.matches || typeof IntersectionObserver === 'undefined' ) return;
      for ( const target of [ copy, list ] ) {
        if ( target.contains( document.activeElement ) ) continue;
        const cleanup = observePublicMotionReveal( target, true, freshPass );
        if ( cleanup ) cleanups.push( cleanup );
      }
      if ( !closing.contains( document.activeElement ) ) cleanups.push( observeClosingBandMotion( closing, window, true ) );
    };
    const measureDepth = () => {
      // Cache the threshold on mount/resize, not on every scroll event.
      // Short pages still have a reachable threshold; tiny scrolls do not rearm.
      const available = Math.max( 0, document.documentElement.scrollHeight - window.innerHeight );
      depth = Math.min( window.innerHeight * .75, Math.max( 160, available * .5 ) );
    };
    const onScroll = () => {
      if ( suspended || media?.matches ) return;
      const y = Math.max( 0, window.scrollY );
      if ( y >= depth && y > 8 ) descended = true;
      if ( !descended || y > 4 ) return;
      descended = false;
      settle();
      // Alternate identical keyframes to restart the text entrance without a
      // forced layout or remount. The pill and terminal clocks are not touched.
      alternate = !alternate;
      if ( alternate ) root.setAttribute( 'data-home-motion-replay', 'alternate' );
      else root.removeAttribute( 'data-home-motion-replay' );
      arm( true );
    };
    const motionChanged = () => {
      if ( !media?.matches ) return;
      // Respect a preference change during playback; do not unexpectedly restart
      // this page if the user turns reduced motion off again.
      suspended = true;
      settle();
      root.setAttribute( 'data-home-motion-static', '' );
    };
    if ( suspended ) root.setAttribute( 'data-home-motion-static', '' );
    measureDepth();
    descended = window.scrollY >= depth && window.scrollY > 8;
    arm( false );
    window.addEventListener( 'scroll', onScroll, { passive: true } );
    window.addEventListener( 'resize', measureDepth, { passive: true } );
    if ( media?.addEventListener ) media.addEventListener( 'change', motionChanged );
    else media?.addListener?.( motionChanged );
    return () => {
      settle();
      window.removeEventListener( 'scroll', onScroll );
      window.removeEventListener( 'resize', measureDepth );
      if ( media?.removeEventListener ) media.removeEventListener( 'change', motionChanged );
      else media?.removeListener?.( motionChanged );
      root.removeAttribute( 'data-home-motion-replay' );
      root.removeAttribute( 'data-home-motion-static' );
    };
  }, [ ref ] );
}
