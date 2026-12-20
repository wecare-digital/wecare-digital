/** Re-arm the heading only on a full return to the top. No rotation reset. */
export function observeHeroReturn (
  root: HTMLElement,
  options: {
    direction?: ( up: boolean ) => void;
    replay?: () => void;
    resize?: () => void;
    settle?: () => void;
  } = {},
): () => void {
  const media = window.matchMedia?.( '(prefers-reduced-motion: reduce)' );
  let suspended = Boolean( media?.matches );
  let lastY = Math.max( 0, window.scrollY );
  let alternate = false;
  const measure = () => {
    const available = Math.max( 0, document.documentElement.scrollHeight - window.innerHeight );
    return Math.min( window.innerHeight * .75, Math.max( 160, available * .5 ) );
  };
  let depth = measure();
  let descended = lastY >= depth && lastY > 8;
  const onScroll = () => {
    if ( suspended || media?.matches ) return;
    const y = Math.max( 0, window.scrollY );
    if ( y !== lastY ) options.direction?.( y < lastY );
    lastY = y;
    if ( y >= depth && y > 8 ) descended = true;
    if ( !descended || y > 4 ) return;
    descended = false;
    options.direction?.( false );
    alternate = !alternate;
    if ( alternate ) root.setAttribute( 'data-home-motion-replay', 'alternate' );
    else root.removeAttribute( 'data-home-motion-replay' );
    options.replay?.();
  };
  const onResize = () => { depth = measure(); options.resize?.(); };
  const motionChanged = () => {
    if ( !media?.matches ) return;
    suspended = true;
    root.setAttribute( 'data-home-motion-static', '' );
    options.settle?.();
  };
  if ( suspended ) root.setAttribute( 'data-home-motion-static', '' );
  window.addEventListener( 'scroll', onScroll, { passive: true } );
  window.addEventListener( 'resize', onResize, { passive: true } );
  if ( media?.addEventListener ) media.addEventListener( 'change', motionChanged );
  else media?.addListener?.( motionChanged );
  return () => {
    window.removeEventListener( 'scroll', onScroll );
    window.removeEventListener( 'resize', onResize );
    if ( media?.removeEventListener ) media.removeEventListener( 'change', motionChanged );
    else media?.removeListener?.( motionChanged );
    root.removeAttribute( 'data-home-motion-replay' );
    root.removeAttribute( 'data-home-motion-static' );
  };
}
