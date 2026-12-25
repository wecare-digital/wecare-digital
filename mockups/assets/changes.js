/* Behaviour for home-changes.html only. Plain JS. Nothing is stored or sent.
 * Without this script every section is still fully visible. */
( function () {
  'use strict';

  var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
  var PALETTE = [
    [ '#fef3c7', '#f0a818' ],
    [ '#ede9fe', '#9849e8' ],
    [ '#e0f7c8', '#3da35a' ],
    [ '#dbeafe', '#2563eb' ],
  ];
  var timers = [];

  // R7: rotating headline. The proposed side also glides the pill width to each word.
  var rotate = function ( mark ) {
    var words = mark.querySelectorAll( '.rp-cyc-word' );
    var dot = mark.querySelector( '.rp-mark-dot' );
    var cycle = mark.querySelector( '.rp-cycle' );
    var glide = !!mark.closest( '.proposed' );
    var index = 0;
    var fit = function () {
      if ( !glide ) return;
      var range = document.createRange();
      range.selectNodeContents( words[ index ] );
      var w = Math.ceil( range.getBoundingClientRect().width );
      if ( w > 0 ) cycle.style.width = w + 'px';
    };
    var paint = function () {
      for ( var i = 0; i < words.length; i += 1 ) words[ i ].classList.toggle( 'on', i === index );
      mark.style.background = PALETTE[ index ][ 0 ];
      dot.style.background = PALETTE[ index ][ 1 ];
      fit();
    };
    paint();
    if ( document.fonts && document.fonts.ready ) document.fonts.ready.then( function () { cycle.style.width = ''; fit(); } );
    window.addEventListener( 'resize', function () { cycle.style.width = ''; fit(); } );
    return function () { index = ( index + 1 ) % words.length; paint(); };
  };
  var marks = document.querySelectorAll( '.rp-mark' );
  var steps = [];
  for ( var m = 0; m < marks.length; m += 1 ) steps.push( rotate( marks[ m ] ) );

  // R1/R7: move the highlight across the proposed flow items.
  var lists = document.querySelectorAll( '[data-cycle]' );
  var advance = [];
  Array.prototype.forEach.call( lists, function ( list ) {
    var items = list.querySelectorAll( 'li' );
    var active = 1;
    advance.push( function () {
      active = ( active + 1 ) % items.length;
      for ( var i = 0; i < items.length; i += 1 ) items[ i ].setAttribute( 'data-active', String( i === active ) );
    } );
  } );

  var tickWords = function () { steps.forEach( function ( s ) { s(); } ); };
  var tickList = function () { advance.forEach( function ( a ) { a(); } ); };
  var sync = function () {
    timers.forEach( function ( t ) { window.clearInterval( t ); } );
    timers = [];
    if ( reduce.matches || document.visibilityState === 'hidden' ) return;
    timers.push( window.setInterval( tickWords, 2400 ) );
    timers.push( window.setInterval( tickList, 3000 ) );
  };
  document.addEventListener( 'visibilitychange', sync );
  reduce.addEventListener( 'change', sync );
  sync();

  // R7: closing card icons pop in once when scrolled into view, and on Replay.
  var pop = document.getElementById( 'pop' );
  var play = function () {
    if ( !pop || reduce.matches ) return;
    pop.classList.add( 'pre' );
    void pop.offsetWidth;
    window.requestAnimationFrame( function () { pop.classList.remove( 'pre' ); } );
  };
  if ( pop ) {
    if ( !reduce.matches && 'IntersectionObserver' in window ) {
      pop.classList.add( 'pre' );
      var io = new IntersectionObserver( function ( entries ) {
        entries.forEach( function ( e ) {
          if ( !e.isIntersecting ) return;
          play();
          io.disconnect();
        } );
      }, { threshold: 0.4 } );
      io.observe( pop );
    }
    var replay = document.getElementById( 'replay' );
    if ( replay ) replay.addEventListener( 'click', play );
  }
}() );
