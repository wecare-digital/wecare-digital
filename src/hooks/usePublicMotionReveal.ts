import { useEffect, type RefObject } from 'react';

/** A finite progressive enhancement: content ships visible. Already-visible
 * or restored scroll positions never rearm. Focus/reduced motion settle it. */
export function usePublicMotionReveal ( ref: RefObject<HTMLElement | null> ): void {
  useEffect( () => {
    const el = ref.current;
    if ( !el || typeof IntersectionObserver === 'undefined' ) return;
    const motion = typeof window.matchMedia === 'function' ? window.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
    if ( motion?.matches ) return;
    const rect = el.getBoundingClientRect();
    if ( rect.top < window.innerHeight && rect.bottom > 0 ) return;
    let finished = false;
    const observer = new IntersectionObserver( entries => {
      if ( finished || !entries.some( entry => entry.isIntersecting ) ) return;
      finished = true;
      observer.disconnect();
      el.setAttribute( 'data-public-motion-in', '' );
    }, { threshold: Math.min( .12, window.innerHeight / Math.max( 1, rect.height ) / 2 ) } );
    const settle = () => {
      finished = true;
      observer.disconnect();
      el.removeAttribute( 'data-public-motion-in' );
    };
    const motionChanged = () => { if ( motion?.matches ) settle(); };
    el.addEventListener( 'focusin', settle );
    motion?.addEventListener?.( 'change', motionChanged );
    observer.observe( el );
    return () => {
      settle();
      el.removeEventListener( 'focusin', settle );
      motion?.removeEventListener?.( 'change', motionChanged );
    };
  }, [ ref ] );
}
