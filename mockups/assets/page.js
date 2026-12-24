/* Behaviour shared by every mockup page: headline pill rotation and the
 * consent banner. Static mockup only: nothing is stored and nothing is sent. */
( function () {
  'use strict';

  var INTERVAL_MS = 2400;
  var PALETTE = [
    [ '#fef3c7', '#f0a818' ],
    [ '#ede9fe', '#9849e8' ],
    [ '#e0f7c8', '#3da35a' ],
    [ '#dbeafe', '#2563eb' ],
  ];

  var mark = document.getElementById( 'rp-mark' );
  var dot = document.getElementById( 'rp-dot' );
  var toggle = document.getElementById( 'rp-toggle' );
  if ( mark && dot && toggle ) {
    var words = mark.querySelectorAll( '.rp-cyc-word' );
    var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
    var index = 0;
    var paused = false;
    var timer = null;

    var paint = function () {
      for ( var i = 0; i < words.length; i += 1 ) words[ i ].classList.toggle( 'on', i === index );
      var colors = PALETTE[ index % PALETTE.length ];
      mark.style.background = colors[ 0 ];
      dot.style.background = colors[ 1 ];
    };
    var stop = function () {
      if ( timer !== null ) window.clearInterval( timer );
      timer = null;
    };
    var sync = function () {
      if ( paused || reduce.matches || document.visibilityState === 'hidden' ) { stop(); return; }
      if ( timer === null ) {
        timer = window.setInterval( function () {
          index = ( index + 1 ) % words.length;
          paint();
        }, INTERVAL_MS );
      }
    };

    toggle.addEventListener( 'click', function () {
      paused = !paused;
      toggle.setAttribute( 'aria-pressed', String( paused ) );
      toggle.title = paused ? 'Resume animation' : 'Pause animation';
      sync();
    } );
    document.addEventListener( 'visibilitychange', sync );
    reduce.addEventListener( 'change', sync );
    paint();
    sync();
  }

  var banner = document.getElementById( 'consent' );
  if ( banner ) {
    var buttons = banner.querySelectorAll( '[data-consent]' );
    for ( var b = 0; b < buttons.length; b += 1 ) {
      buttons[ b ].addEventListener( 'click', function () { banner.hidden = true; } );
    }
    // The viewer (index.html) can show the banner again after it was dismissed.
    window.addEventListener( 'message', function ( event ) {
      if ( event.origin !== window.location.origin && window.location.protocol !== 'file:' ) return;
      if ( !event.data || event.data.type !== 'wc-mockup-show-consent' ) return;
      banner.hidden = true;
      void banner.offsetWidth;
      banner.hidden = false;
    } );
  }
}() );
