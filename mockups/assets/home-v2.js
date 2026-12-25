/* Behaviour for home-v2.html only. Plain JS. Nothing is stored or sent.
 * Without this script every section is still fully visible. */
( function () {
  'use strict';

  document.documentElement.classList.add( 'js' );
  var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
  var PALETTE = [
    [ '#fef3c7', '#f0a818' ],
    [ '#ede9fe', '#9849e8' ],
    [ '#e0f7c8', '#3da35a' ],
    [ '#dbeafe', '#2563eb' ],
  ];
  var BENEFITS = [ 'context', 'updates', 'followup' ];
  var timers = [];

  // R7: rotating pill. The pill is as wide as the longest word (all words share one grid cell),
  // so rotation only swaps opacity and colour. Width is never set or animated.
  var marks = document.querySelectorAll( '.rp-mark' );
  var rotators = [];
  Array.prototype.forEach.call( marks, function ( mark ) {
    var words = mark.querySelectorAll( '.rp-cyc-word' );
    if ( words.length < 2 ) return;
    var dot = mark.querySelector( '.rp-mark-dot' );
    var index = 0;
    rotators.push( function () {
      index = ( index + 1 ) % words.length;
      for ( var i = 0; i < words.length; i += 1 ) words[ i ].classList.toggle( 'on', i === index );
      mark.style.background = PALETTE[ index ][ 0 ];
      dot.style.background = PALETTE[ index ][ 1 ];
    } );
  } );

  // R1: the highlight moves across the flow items, like the terminal benefit does on the live page.
  var lists = document.querySelectorAll( '[data-cycle]' );
  var label = document.getElementById( 'sync-label' );
  var syncBox = document.querySelector( '.v2-sync' );
  var steppers = [];
  Array.prototype.forEach.call( lists, function ( list ) {
    var items = list.querySelectorAll( 'li' );
    var active = 1;
    steppers.push( function () {
      active = ( active + 1 ) % items.length;
      for ( var i = 0; i < items.length; i += 1 ) items[ i ].setAttribute( 'data-active', String( i === active ) );
      if ( label ) label.textContent = 'terminal step: ' + BENEFITS[ active ].replace( 'followup', 'follow-up' );
      if ( syncBox ) syncBox.setAttribute( 'data-benefit', BENEFITS[ active ] );
    } );
  } );

  var run = function ( fns ) { return function () { fns.forEach( function ( f ) { f(); } ); }; };
  var sync = function () {
    timers.forEach( function ( t ) { window.clearInterval( t ); } );
    timers = [];
    if ( reduce.matches || document.visibilityState === 'hidden' ) return;
    timers.push( window.setInterval( run( rotators ), 2400 ) );
    timers.push( window.setInterval( run( steppers ), 3000 ) );
  };
  document.addEventListener( 'visibilitychange', sync );
  reduce.addEventListener( 'change', sync );
  sync();

  // R7: section reveal, once per element, and closing icons pop (also R3 panel).
  var reveals = document.querySelectorAll( '.proposed [data-reveal]' );
  var show = function ( el ) { el.classList.add( 'is-in' ); };
  if ( reduce.matches || !( 'IntersectionObserver' in window ) ) {
    Array.prototype.forEach.call( reveals, show );
  } else {
    var io = new IntersectionObserver( function ( entries ) {
      entries.forEach( function ( e ) {
        if ( !e.isIntersecting ) return;
        show( e.target );
        io.unobserve( e.target );
      } );
    }, { threshold: 0.15 } );
    Array.prototype.forEach.call( reveals, function ( el ) { io.observe( el ); } );
  }

  var pop = document.getElementById( 'pop' );
  var playPop = function () {
    if ( !pop || reduce.matches ) return;
    pop.classList.add( 'pre' );
    void pop.offsetWidth;
    window.requestAnimationFrame( function () { pop.classList.remove( 'pre' ); } );
  };
  var replayPop = document.getElementById( 'replay-pop' );
  if ( replayPop ) replayPop.addEventListener( 'click', playPop );
  var replayReveal = document.getElementById( 'replay-reveal' );
  var demo = document.getElementById( 'reveal-demo' );
  if ( replayReveal && demo ) {
    replayReveal.addEventListener( 'click', function () {
      if ( reduce.matches ) return;
      var items = demo.querySelectorAll( '[data-reveal]' );
      Array.prototype.forEach.call( items, function ( el ) { el.classList.remove( 'is-in' ); } );
      void demo.offsetWidth;
      Array.prototype.forEach.call( items, function ( el, i ) { window.setTimeout( function () { el.classList.add( 'is-in' ); }, 120 * ( i + 1 ) ); } );
    } );
  }

  // S3: Previous and Next scroll the catalogue by one card.
  var track = document.getElementById( 'cat-track' );
  var step = function ( dir ) {
    var card = track.querySelector( '.v2-card' );
    var by = card ? card.getBoundingClientRect().width + 16 : 280;
    track.scrollBy( { left: dir * by, behavior: reduce.matches ? 'auto' : 'smooth' } );
  };
  if ( track ) {
    document.getElementById( 'cat-prev' ).addEventListener( 'click', function () { step( -1 ); } );
    document.getElementById( 'cat-next' ).addEventListener( 'click', function () { step( 1 ); } );
  }
}() );
