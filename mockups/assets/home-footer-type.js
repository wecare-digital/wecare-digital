/* Replays the Suggested footer and dash animations (prs/home-footer-type-unify.html). */
( function () {
  'use strict';
  var reduce = window.matchMedia && window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
  function playFooter() {
    var t = document.querySelector( '.fx-new [data-fx-tag]' ), d = document.querySelector( '.fx-new [data-fx-dash]' );
    if ( !t || !d || reduce ) return;
    [ t, d ].forEach( function ( n ) { n.classList.remove( 'is-run' ); void n.offsetWidth; n.classList.add( 'is-run' ); } );
  }
  function playDash() {
    var s = document.querySelector( '.ds-new[data-fx-ds]' );
    if ( !s || reduce ) return;
    s.classList.remove( 'is-run' ); void s.offsetWidth; s.classList.add( 'is-run' );
  }
  var f = document.querySelector( '[data-fx-replay]' ), d = document.querySelector( '[data-fx-replay-ds]' );
  if ( f ) f.addEventListener( 'click', playFooter );
  if ( d ) d.addEventListener( 'click', playDash );
  if ( 'IntersectionObserver' in window ) {
    var io = new IntersectionObserver( function ( es ) {
      es.forEach( function ( e ) {
        if ( !e.isIntersecting ) return;
        if ( e.target.matches( '.fx-new' ) ) playFooter(); else playDash();
        io.unobserve( e.target );
      } );
    }, { threshold: .6 } );
    var a = document.querySelector( '.fx-new' ), b = document.querySelector( '.ds-new[data-fx-ds]' );
    if ( a ) io.observe( a ); if ( b ) io.observe( b );
  }
} )();
