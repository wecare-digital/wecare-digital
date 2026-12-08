/** Progressive closing-panel motion. Observe each visible item, not the tall
 * parent: otherwise the entire sequence can finish before a phone reaches it.
 * No hidden initial state, timers, scrolling listener or persistent loop. */
type MotionWindow = Pick<Window, 'innerHeight' | 'matchMedia'> & {
  IntersectionObserver?: typeof IntersectionObserver;
};
export function observeClosingBandMotion ( root: HTMLElement, env: MotionWindow, includeHeading: boolean ): () => void {
  const media = typeof env.matchMedia === 'function' ? env.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
  const Observer = env.IntersectionObserver;
  if ( !Observer || media?.matches ) return () => {};
  const targets = Array.from( root.querySelectorAll<HTMLElement>(
    ( includeHeading ? '.cb-eyebrow,.cb-title,.cb-lead,' : '' ) + '.cb-rule,.cb-points > li,.cb-cta'
  ) );
  const observers: IntersectionObserver[] = [];
  let finished = false;
  const finish = () => {
    finished = true;
    for ( const observer of observers ) observer.disconnect();
    for ( const target of targets ) target.removeAttribute( 'data-closing-motion' );
  };
  const motionChanged = () => { if ( media?.matches ) finish(); };
  root.addEventListener( 'focusin', finish );
  media?.addEventListener?.( 'change', motionChanged );
  for ( const target of targets ) {
    const height = Math.max( 1, target.getBoundingClientRect().height );
    const threshold = Math.min( .35, env.innerHeight / height / 3 );
    const inset = Math.min( 48, Math.max( 0, Math.round( env.innerHeight * .08 ) ) );
    let played = false;
    const observer = new Observer( entries => {
      if ( finished || played || !entries.some( entry => entry.target === target && entry.isIntersecting && entry.intersectionRatio >= threshold ) ) return;
      played = true;
      target.setAttribute( 'data-closing-motion', '' );
      observer.disconnect();
    }, { threshold, rootMargin: `0px 0px -${inset}px 0px` } );
    observers.push( observer );
    observer.observe( target );
  }
  return () => {
    finish();
    root.removeEventListener( 'focusin', finish );
    media?.removeEventListener?.( 'change', motionChanged );
  };
}
