/* WECARE-Home-Shop-Unified behaviour (prs/home-who-shop.html). Mockup only, no external requests.
 *
 * 1. Home card slot: no autoplay and no timer. Previous and Next buttons, swipe, and the Left and Right
 *    arrow keys. Reason: moving content that starts by itself and lasts over 5 seconds needs a way to
 *    pause, stop or hide it (WCAG 2.2.2). With no autoplay the rule does not apply.
 * 2. Shop rail: the search filter.
 * 3. One-time reveals on scroll (Who we are cards, card art) and the footer reveal (which replays, as in Footer.tsx). The hidden start
 *    state is added here, and only when motion is allowed, so without this script or with reduced
 *    motion every element shows its final state.
 * 4. Measurement readouts (computed font sizes, footer heights) so the page reports what it renders. */
( function () {
  'use strict';

  var reduceMotion = window.matchMedia( '(prefers-reduced-motion: reduce)' );
  var canObserve = 'IntersectionObserver' in window;

  function one( selector, root ) { return ( root || document ).querySelector( selector ); }
  function all( selector, root ) { return Array.prototype.slice.call( ( root || document ).querySelectorAll( selector ) ); }

  /* ---------- 1. Home card slot ---------- */
  function initSlot() {
    var view = one( '[data-hw-view]' );
    if ( ! view ) return;
    var slides = all( '[data-hw-slide]', view );
    var previous = one( '[data-hw-prev]' );
    var next = one( '[data-hw-next]' );
    var count = one( '[data-hw-count]' );
    var index = 0;
    var busy = false;
    var queued = [];
    var startX = 0;
    var startY = 0;

    function setActive( slide, active ) {
      slide.hidden = ! active;
      slide.inert = ! active;
      slide.setAttribute( 'aria-hidden', String( ! active ) );
    }

    function writeCount() {
      count.textContent = ( index + 1 ) + ' of ' + slides.length;
    }

    function move( step ) {
      if ( slides.length < 2 ) return;
      if ( busy ) {
        /* Keep rapid clicks and key repeats: replay them in order once the slide settles. */
        if ( queued.length < 8 ) queued.push( step );
        return;
      }
      var from = slides[ index ];
      /* Focus inside the outgoing slide would fall to the body once it is inert, so park it on the view. */
      if ( from.contains( document.activeElement ) ) view.focus( { preventScroll: true } );
      index = ( index + step + slides.length ) % slides.length;
      var to = slides[ index ];
      setActive( to, true );
      from.inert = true;
      from.setAttribute( 'aria-hidden', 'true' );
      writeCount();
      if ( reduceMotion.matches || ! from.animate || ! to.animate ) {
        setActive( from, false );
        return;
      }
      busy = true;
      from.classList.add( 'is-leaving' );
      to.classList.add( 'is-entering' );
      var timing = { duration: 420, easing: 'cubic-bezier(.16, 1, .3, 1)' };
      from.animate( [ { transform: 'translateX(0)' }, { transform: 'translateX(' + ( -step * 100 ) + '%)' } ], timing );
      to.animate( [ { transform: 'translateX(' + ( step * 100 ) + '%)' }, { transform: 'translateX(0)' } ], timing ).finished
        .catch( function () {} )
        .then( function () {
          setActive( from, false );
          from.classList.remove( 'is-leaving' );
          to.classList.remove( 'is-entering' );
          busy = false;
          if ( queued.length ) move( queued.shift() );
        } );
    }

    slides.forEach( function ( slide, i ) {
      slide.setAttribute( 'role', 'group' );
      slide.setAttribute( 'aria-roledescription', 'slide' );
      slide.setAttribute( 'aria-label', ( i + 1 ) + ' of ' + slides.length );
      setActive( slide, i === 0 );
    } );
    writeCount();
    previous.addEventListener( 'click', function () { move( -1 ); } );
    next.addEventListener( 'click', function () { move( 1 ); } );
    view.addEventListener( 'keydown', function ( event ) {
      if ( event.key === 'ArrowLeft' ) { event.preventDefault(); move( -1 ); }
      if ( event.key === 'ArrowRight' ) { event.preventDefault(); move( 1 ); }
    } );
    view.addEventListener( 'touchstart', function ( event ) {
      startX = event.touches[ 0 ].clientX;
      startY = event.touches[ 0 ].clientY;
    }, { passive: true } );
    view.addEventListener( 'touchend', function ( event ) {
      var dx = startX - event.changedTouches[ 0 ].clientX;
      var dy = startY - event.changedTouches[ 0 ].clientY;
      if ( Math.abs( dx ) > 45 && Math.abs( dx ) > Math.abs( dy ) ) move( dx > 0 ? 1 : -1 );
    }, { passive: true } );
  }

  /* ---------- 2. Shop rail filter ---------- */
  function initRailFilter() {
    var rail = one( '[data-shop-rail]' );
    var search = one( '#hw-filter' );
    var empty = one( '#hw-empty' );
    var result = one( '#hw-result' );
    if ( ! rail || ! search ) return;
    search.addEventListener( 'input', function () {
      var query = search.value.toLowerCase().trim();
      var shown = 0;
      all( '.shop-card', rail ).forEach( function ( card ) {
        card.hidden = ! card.textContent.toLowerCase().includes( query );
        if ( ! card.hidden ) shown += 1;
      } );
      empty.hidden = shown !== 0;
      /* Live region: the count, or the empty state, is read out after each change. */
      result.textContent = shown === 0 ? 'No matching listings.' : shown + ' of ' + all( '.shop-card', rail ).length + ' listings shown.';
      rail.scrollLeft = 0;
    } );
  }

  /* ---------- 3a. One-time reveals on scroll ---------- */
  function insideView( el ) {
    var rect = el.getBoundingClientRect();
    var box = { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
    var scroller = el.closest( '[data-shop-rail]' );
    if ( scroller ) {
      var s = scroller.getBoundingClientRect();
      box.left = Math.max( box.left, s.left );
      box.right = Math.min( box.right, s.right );
    }
    return rect.width > 0 && rect.bottom > box.top && rect.top < box.bottom && rect.right > box.left + 8 && rect.left < box.right - 8;
  }

  function initReveals() {
    if ( reduceMotion.matches || ! canObserve ) return;
    var targets = all( '.is-new .who-card' ).concat( all( '.is-new .shop-card-art' ) );
    all( '.is-new .who-card' ).forEach( function ( card, i ) { card.style.setProperty( '--i', String( i ) ); } );
    var observer = new IntersectionObserver( function ( entries ) {
      entries.forEach( function ( entry ) {
        if ( ! entry.isIntersecting ) return;
        entry.target.classList.add( 'is-in' );
        observer.unobserve( entry.target );
      } );
    }, { threshold: 0.35 } );
    targets.forEach( function ( el ) {
      if ( insideView( el ) ) return;
      el.classList.add( 'is-armed' );
      observer.observe( el );
    } );
    reduceMotion.addEventListener( 'change', function () {
      if ( ! reduceMotion.matches ) return;
      targets.forEach( function ( el ) { el.classList.remove( 'is-armed', 'is-in' ); } );
      observer.disconnect();
    } );
  }

  /* ---------- 3b. Footer reveal: the behaviour already in src/components/Footer.tsx ----------
   * Arm the tagline and dash, add is-in when the whole tagline is on screen, remove it again once the
   * tagline is fully out of view, so scrolling away and back plays it again. It is shown on both the
   * Current and the Proposed footer, because only the padding differs. */
  function initFooterReveal() {
    if ( reduceMotion.matches || ! canObserve ) return;
    all( '.ft-footer' ).forEach( function ( footer ) {
      var tagline = one( '.ft-tagline', footer );
      var dash = one( '.ft-dash', footer );
      var nodes = [ tagline, dash ];
      nodes.forEach( function ( node ) { node.classList.add( 'is-armed' ); } );
      var observer = new IntersectionObserver( function ( entries ) {
        entries.forEach( function ( entry ) {
          if ( entry.isIntersecting && entry.intersectionRatio >= 1 ) {
            nodes.forEach( function ( node ) { node.classList.add( 'is-in' ); } );
          } else if ( ! entry.isIntersecting ) {
            nodes.forEach( function ( node ) { node.classList.remove( 'is-in' ); } );
          }
        } );
      }, { threshold: [ 0, 1 ] } );
      observer.observe( tagline );
      reduceMotion.addEventListener( 'change', function () {
        if ( ! reduceMotion.matches ) return;
        observer.disconnect();
        nodes.forEach( function ( node ) { node.classList.remove( 'is-armed', 'is-in' ); } );
      } );
    } );
  }

  /* ---------- 4. Measurement readouts ---------- */
  function px( el, prop ) {
    return el ? parseFloat( getComputedStyle( el )[ prop ] ).toFixed( 1 ).replace( /\.0$/, '' ) + 'px' : 'n/a';
  }

  function fillTable() {
    all( '[data-m]' ).forEach( function ( cell ) {
      cell.textContent = px( one( cell.getAttribute( 'data-m' ) ), cell.getAttribute( 'data-p' ) || 'fontSize' );
    } );
    all( '[data-ft-height]' ).forEach( function ( out ) {
      var footer = one( '.ft-footer', out.parentElement );
      out.textContent = 'Footer height here: ' + Math.round( footer.getBoundingClientRect().height ) + 'px at ' + window.innerWidth + 'px wide.';
    } );
  }

  function init() {
    initSlot();
    initRailFilter();
    initReveals();
    initFooterReveal();
    fillTable();
    window.addEventListener( 'resize', fillTable );
  }

  if ( document.readyState === 'loading' ) document.addEventListener( 'DOMContentLoaded', init );
  else init();
}() );
