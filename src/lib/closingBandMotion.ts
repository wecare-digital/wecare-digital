/** Home restores its original coordinated entrance. Other closing bands keep
 * their individual arrivals. Static content is visible before observation;
 * focus and reduced motion settle the sequence without timers or scroll listeners. */
type MotionWindow = Pick<Window, 'innerHeight' | 'matchMedia'> & {
  IntersectionObserver?: typeof IntersectionObserver;
};
export function observeClosingBandMotion ( root: HTMLElement, env: MotionWindow, includeHeading: boolean ): () => void {
  const media = typeof env.matchMedia === 'function' ? env.matchMedia( '(prefers-reduced-motion: reduce)' ) : null;
  const Observer = env.IntersectionObserver;
  if ( !Observer || media?.matches ) return () => {};
  const targets = includeHeading ? [ root ] : Array.from( root.querySelectorAll<HTMLElement>( '.cb-rule,.cb-points > li,.cb-cta' ) );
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
    const threshold = includeHeading ? Math.min( .18, env.innerHeight / height / 2 ) : Math.min( .35, env.innerHeight / height / 3 );
    const inset = includeHeading ? 0 : Math.min( 48, Math.max( 0, Math.round( env.innerHeight * .08 ) ) );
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
