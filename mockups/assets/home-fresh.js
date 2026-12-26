/* Home: fresh design mockup (prs/home-fresh.html). Rotates both hero pills like the live RotatingPill:
 * one word every 2400ms, the same four colour pairs, still when the visitor prefers reduced motion.
 * Static mockup: nothing is stored and nothing is sent. */
( function () {
  'use strict';
  var INTERVAL_MS = 2400;
  var PALETTE = [ [ '#fef3c7', '#f0a818' ], [ '#ede9fe', '#9849e8' ], [ '#e0f7c8', '#3da35a' ], [ '#dbeafe', '#2563eb' ] ];
  var pills = document.querySelectorAll( '[data-hfr-pill]' );
  var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
  var index = 0;
  var timer = null;

  function paint() {
    pills.forEach( function ( mark ) {
      var words = mark.querySelectorAll( '.rp-cyc-word' );
      words.forEach( function ( w, i ) { w.classList.toggle( 'on', i === index % words.length ); } );
      var colors = PALETTE[ index % PALETTE.length ];
      mark.style.background = colors[ 0 ];
      mark.querySelector( '.rp-mark-dot' ).style.background = colors[ 1 ];
    } );
  }
  function sync() {
    if ( reduce.matches || document.visibilityState === 'hidden' ) {
      if ( timer !== null ) window.clearInterval( timer );
      timer = null;
      return;
    }
    if ( timer === null ) timer = window.setInterval( function () { index += 1; paint(); }, INTERVAL_MS );
  }
  paint();
  sync();
  document.addEventListener( 'visibilitychange', sync );
  reduce.addEventListener( 'change', sync );

  /* Width of each word at this window width, shown in the row note. */
  var out = document.querySelector( '[data-hfr-widths]' );
  function measure() {
    if ( !out ) return;
    var mark = document.querySelector( '.is-new [data-hfr-pill]' );
    var parts = [];
    mark.querySelectorAll( '.rp-cyc-word' ).forEach( function ( w ) {
      var r = document.createRange();
      r.selectNodeContents( w );
      parts.push( w.textContent + ' ' + Math.round( r.getBoundingClientRect().width ) );
    } );
    out.textContent = 'word widths at this window width (px): ' + parts.join( ', ' ) + '. The code comment in src/pages/index.tsx asks for a small spread.';
  }
  measure();
  window.addEventListener( 'resize', measure );
  if ( document.fonts && document.fonts.ready ) document.fonts.ready.then( measure );
}() );
