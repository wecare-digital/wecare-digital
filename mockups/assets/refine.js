/* Behaviour for home-refine.html only. Plain JS. Nothing is stored or sent.
 * Without this script the page is fully visible (the hidden reveal state needs html.js). */
( function () {
  'use strict';

  var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );

  // R1: cycle the active highlight across the flow items (item 2 is static for reduced motion).
  var items = document.querySelectorAll( '#rf-list li' );
  if ( items.length ) {
    var active = 1;
    var timer = null;
    var setActive = function ( n ) {
      active = n;
      for ( var i = 0; i < items.length; i += 1 ) items[ i ].setAttribute( 'data-active', String( i === n ) );
    };
    var syncCycle = function () {
      if ( timer !== null ) window.clearInterval( timer );
      timer = null;
      if ( reduce.matches ) { setActive( 1 ); return; }
      if ( document.visibilityState === 'hidden' ) return;
      timer = window.setInterval( function () { setActive( ( active + 1 ) % items.length ); }, 3000 );
    };
    document.addEventListener( 'visibilitychange', syncCycle );
    reduce.addEventListener( 'change', syncCycle );
    setActive( 1 );
    syncCycle();
  }

  // R7a/d: reveal sections once on scroll.
  var targets = document.querySelectorAll( '[data-reveal]' );
  if ( targets.length && 'IntersectionObserver' in window && !reduce.matches ) {
    document.documentElement.classList.add( 'js' );
    var io = new IntersectionObserver( function ( entries ) {
      entries.forEach( function ( e ) {
        if ( !e.isIntersecting ) return;
        e.target.classList.add( 'is-in' );
        io.unobserve( e.target );
      } );
    }, { threshold: 0.12 } );
    for ( var t = 0; t < targets.length; t += 1 ) io.observe( targets[ t ] );
  }

  // R7b: glide the headline pill width to the active word. page.js still toggles .on.
  var cycle = document.querySelector( '.rp-cycle' );
  if ( cycle && 'MutationObserver' in window ) {
    var words = cycle.querySelectorAll( '.rp-cyc-word' );
    var fit = function () {
      var word = cycle.querySelector( '.rp-cyc-word.on' );
      if ( !word ) return;
      var range = document.createRange();
      range.selectNodeContents( word );
      var w = Math.ceil( range.getBoundingClientRect().width );
      if ( w > 0 ) cycle.style.width = w + 'px';
    };
    var mo = new MutationObserver( fit );
    for ( var k = 0; k < words.length; k += 1 ) mo.observe( words[ k ], { attributes: true, attributeFilter: [ 'class' ] } );
    window.addEventListener( 'resize', function () { cycle.style.width = ''; fit(); } );
    fit();
  }
}() );
