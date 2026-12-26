/* Home: Who we are options (prs/home-who.html), option W5.
 * One large card that moves through the six services every 3 seconds. It stops on hover and focus,
 * never moves on its own when the visitor prefers reduced motion, and waits while the tab is hidden.
 * Static mockup: nothing is stored and nothing is sent. */
( function () {
  'use strict';
  var root = document.querySelector( '[data-who-car]' );
  if ( !root ) return;
  var slides = Array.prototype.slice.call( root.querySelectorAll( '[data-who-slide]' ) );
  var dots = Array.prototype.slice.call( root.querySelectorAll( '[data-who-dot]' ) );
  var state = root.querySelector( '[data-who-state]' );
  var interval = parseInt( root.getAttribute( 'data-interval' ), 10 ) || 3000;
  var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
  var index = 0;
  var timer = null;
  var hovered = false;
  var focused = false;

  function show( next ) {
    index = ( next + slides.length ) % slides.length;
    slides.forEach( function ( slide, i ) { slide.hidden = i !== index; } );
    dots.forEach( function ( dot, i ) {
      if ( i === index ) dot.setAttribute( 'aria-current', 'true' ); else dot.removeAttribute( 'aria-current' );
    } );
    root.setAttribute( 'data-who-index', String( index ) );
  }
  function stop() {
    if ( timer !== null ) window.clearInterval( timer );
    timer = null;
  }
  function sync() {
    var paused = reduce.matches || hovered || focused || document.visibilityState === 'hidden';
    if ( paused ) stop();
    else if ( timer === null ) timer = window.setInterval( function () { show( index + 1 ); }, interval );
    root.setAttribute( 'data-who-running', timer === null ? 'false' : 'true' );
    if ( state ) {
      state.textContent = reduce.matches ? 'Reduced motion is on, so the card moves only when you use Prev, Next or the dots.'
        : ( hovered || focused ) ? 'Paused. It moves on again when you move away.'
        : 'Moves on every ' + ( interval / 1000 ) + ' seconds. Stops on hover, focus and with reduced motion.';
    }
  }
  function restart() { stop(); sync(); }

  root.querySelector( '[data-who-prev]' ).addEventListener( 'click', function () { show( index - 1 ); restart(); } );
  root.querySelector( '[data-who-next]' ).addEventListener( 'click', function () { show( index + 1 ); restart(); } );
  dots.forEach( function ( dot, i ) { dot.addEventListener( 'click', function () { show( i ); restart(); } ); } );
  root.addEventListener( 'mouseenter', function () { hovered = true; sync(); } );
  root.addEventListener( 'mouseleave', function () { hovered = false; sync(); } );
  root.addEventListener( 'focusin', function () { focused = true; sync(); } );
  root.addEventListener( 'focusout', function ( event ) {
    if ( !root.contains( event.relatedTarget ) ) { focused = false; sync(); }
  } );
  document.addEventListener( 'visibilitychange', sync );
  reduce.addEventListener( 'change', sync );
  show( 0 );
  sync();
}() );
