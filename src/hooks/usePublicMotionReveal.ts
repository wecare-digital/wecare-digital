import { useEffect, type RefObject } from 'react';

/** A finite progressive enhancement: content ships visible. Already-visible
 * on a restored scroll position never rearm. Opt-in top-of-page sections can
 * animate when first visible. Focus/reduced motion settle it. */
export function observePublicMotionReveal ( el: HTMLElement, animateInitiallyVisible = false, freshHomePass = false ): (() => void) | undefined {
    if ( typeof IntersectionObserver === 'undefined' ) return;
    const motion = typeof window.matchMedia === 'function' ? window.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
    if ( motion?.matches ) return;
    const rect = el.getBoundingClientRect();
    if ( !freshHomePass && rect.top < window.innerHeight && rect.bottom > 0 && ( !animateInitiallyVisible || window.scrollY > 0 || rect.top < 0 ) ) return;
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
}

export function usePublicMotionReveal ( ref: RefObject<HTMLElement | null>, animateInitiallyVisible = false, enabled = true ): void {
  useEffect( () => {
    const el = ref.current;
    if ( el && enabled ) return observePublicMotionReveal( el, animateInitiallyVisible );
  }, [ ref, animateInitiallyVisible, enabled ] );
}
