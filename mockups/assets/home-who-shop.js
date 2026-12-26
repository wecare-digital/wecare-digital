/* Home: Who we are, auto-swipe shop card (prs/home-who-shop.html), WS3.
 * One catalogue card at a time, about 3 seconds each, horizontal slide. Touch swipe, Prev and Next, dots.
 * Pauses on mouse hover and keyboard focus, and while the tab is hidden. Never moves on its own with
 * prefers-reduced-motion. Static mockup: nothing is stored and nothing is sent. */
( function () {
  'use strict';
  var root = document.querySelector( '[data-hw-car]' );
  if ( !root ) return;
  var track = root.querySelector( '[data-hw-track]' );
  var view = root.querySelector( '[data-hw-view]' );
  var slides = Array.prototype.slice.call( root.querySelectorAll( '[data-hw-slide]' ) );
  var dots = Array.prototype.slice.call( root.querySelectorAll( '[data-hw-dot]' ) );
  var state = root.querySelector( '[data-hw-state]' );
  var interval = parseInt( root.getAttribute( 'data-interval' ), 10 ) || 3000;
  var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
  var index = 0, timer = null, hovered = false, focused = false, dragX = null, dragY = 0, dragging = false;

  function show( next ) {
    index = ( next + slides.length ) % slides.length;
    track.style.transform = 'translateX(' + ( -100 * index ) + '%)';
    slides.forEach( function ( slide, i ) {
      if ( i === index ) { slide.removeAttribute( 'inert' ); slide.removeAttribute( 'aria-hidden' ); }
      else { slide.setAttribute( 'inert', '' ); slide.setAttribute( 'aria-hidden', 'true' ); }
    } );
    dots.forEach( function ( dot, i ) {
      if ( i === index ) dot.setAttribute( 'aria-current', 'true' ); else dot.removeAttribute( 'aria-current' );
    } );
    root.setAttribute( 'data-hw-index', String( index ) );
  }
  function stop() { if ( timer !== null ) window.clearInterval( timer ); timer = null; }
  function sync() {
    var paused = reduce.matches || hovered || focused || dragging || document.hidden;
    if ( paused ) { stop(); } else if ( timer === null ) { timer = window.setInterval( function () { show( index + 1 ); }, interval ); }
    root.setAttribute( 'data-hw-paused', paused ? 'true' : 'false' );
    if ( state ) state.textContent = reduce.matches
      ? 'Reduced motion is on, so the card does not move by itself. Use Prev, Next or the dots.'
      : ( paused ? 'Paused.' : 'Moves on every 3 seconds. Stops on hover, focus and with reduced motion.' );
  }
  function go( next ) { show( next ); stop(); sync(); }

  root.querySelector( '[data-hw-prev]' ).addEventListener( 'click', function () { go( index - 1 ); } );
  root.querySelector( '[data-hw-next]' ).addEventListener( 'click', function () { go( index + 1 ); } );
  dots.forEach( function ( dot ) {
    dot.addEventListener( 'click', function () { go( parseInt( dot.getAttribute( 'data-hw-dot' ), 10 ) ); } );
  } );

  // Mouse hover only: a touch tap must not leave the card paused for good.
  root.addEventListener( 'pointerenter', function ( e ) { if ( e.pointerType === 'mouse' ) { hovered = true; sync(); } } );
  root.addEventListener( 'pointerleave', function ( e ) { if ( e.pointerType === 'mouse' ) { hovered = false; sync(); } } );
  root.addEventListener( 'focusin', function ( e ) { if ( e.target.matches && e.target.matches( ':focus-visible' ) ) { focused = true; sync(); } } );
  root.addEventListener( 'focusout', function () { focused = false; sync(); } );
  document.addEventListener( 'visibilitychange', sync );
  if ( reduce.addEventListener ) reduce.addEventListener( 'change', sync );

  // Touch swipe: the track follows the finger, then snaps to the next or previous card.
  view.addEventListener( 'touchstart', function ( e ) {
    if ( e.touches.length !== 1 ) return;
    dragX = e.touches[0].clientX; dragY = e.touches[0].clientY; dragging = true; sync();
  }, { passive: true } );
  view.addEventListener( 'touchmove', function ( e ) {
    if ( dragX === null ) return;
    var dx = e.touches[0].clientX - dragX, dy = e.touches[0].clientY - dragY;
    if ( Math.abs( dx ) < Math.abs( dy ) ) return;
    track.classList.add( 'is-dragging' );
    track.style.transform = 'translateX(calc(' + ( -100 * index ) + '% + ' + dx + 'px))';
  }, { passive: true } );
  function endDrag( e ) {
    if ( dragX === null ) return;
    var t = e.changedTouches && e.changedTouches[0];
    var dx = t ? t.clientX - dragX : 0;
    var limit = Math.min( 60, view.clientWidth * 0.15 );
    dragX = null; dragging = false;
    track.classList.remove( 'is-dragging' );
    if ( dx <= -limit ) go( index + 1 ); else if ( dx >= limit ) go( index - 1 ); else { show( index ); sync(); }
  }
  view.addEventListener( 'touchend', endDrag );
  view.addEventListener( 'touchcancel', endDrag );

  show( 0 );
  sync();
} )();
