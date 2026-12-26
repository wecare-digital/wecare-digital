/* Home: full mockup (final), prs/home-full.html. Static mockup: nothing is stored and nothing is sent.
 * Parts: device frame and Today/Changed switch, rotating pill, header menu, terminal loop,
 * neutral service cards from one array, first-line style choice, cookie banner. */
( function () {
  'use strict';

  var frame = document.getElementById( 'hf-frame' );
  var root = document.getElementById( 'hf-root' );
  if ( !frame || !root ) return;
  var stage = document.getElementById( 'hf-stage' );
  var scaleNote = document.getElementById( 'hf-scale-note' );
  var reduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
  var view = innerWidth < 768 ? 'mobile' : 'desktop';

  /* ---------- device frame ---------- */
  function layout() {
    var avail = stage.clientWidth, fw = view === 'mobile' ? 390 : 1280, zoom = 1;
    if ( fw > avail ) { if ( view === 'mobile' ) fw = avail; else zoom = avail / fw; }
    frame.style.setProperty( '--fw', fw + 'px' );
    frame.style.setProperty( '--hf-zoom', zoom < 1 ? String( zoom ) : '1' );
    frame.dataset.view = view;
    frame.dataset.zoom = String( zoom );
    if ( scaleNote ) {
      scaleNote.hidden = zoom >= 1;
      scaleNote.textContent = 'This frame is scaled to ' + Math.round( zoom * 100 ) + '% to fit your window, so text looks smaller than it is. Judge sizes at true size: open this page in a window 1300px wide or more, or pick the Phone view.';
    }
    positionNav();
  }
  var viewButtons = document.querySelectorAll( '[data-view-btn]' );
  function setView( next ) {
    view = next;
    viewButtons.forEach( function ( b ) { b.setAttribute( 'aria-pressed', String( b.dataset.viewBtn === view ) ); } );
    layout();
  }
  viewButtons.forEach( function ( b ) { b.addEventListener( 'click', function () { setView( b.dataset.viewBtn ); } ); } );
  if ( window.ResizeObserver ) new ResizeObserver( layout ).observe( stage );
  else window.addEventListener( 'resize', layout );

  /* ---------- Today / Changed ---------- */
  var WORDS = {
    today: [ 'consumers', 'enterprises', 'climate tech', 'frontier tech' ],
    changed: [ 'consumers', 'enterprises', 'governments', 'nonprofits' ]
  };
  var stateButtons = document.querySelectorAll( '[data-state-btn]' );
  var everything = document.getElementById( 'hf-everything' );
  function setState( next ) {
    root.dataset.state = next;
    stateButtons.forEach( function ( b ) { b.setAttribute( 'aria-pressed', String( b.dataset.stateBtn === next ) ); } );
    everything.setAttribute( 'aria-labelledby', next === 'today' ? 'home-everything-title-t' : 'hfs-title' );
    var flow = document.querySelector( '.home-flow' );
    flow.setAttribute( 'aria-labelledby', next === 'today' ? 'home-flow-intro-title-t' : 'home-flow-intro-title' );
    paintWords();
    document.querySelectorAll( '.line-only' ).forEach( function ( e ) { e.hidden = next !== 'changed'; } );
    layout();
  }
  stateButtons.forEach( function ( b ) { b.addEventListener( 'click', function () { setState( b.dataset.stateBtn ); } ); } );

  /* ---------- first-line style (a, b, c) ---------- */
  document.querySelectorAll( 'input[name="hf-line"]' ).forEach( function ( r ) {
    r.addEventListener( 'change', function () {
      root.dataset.line = r.value;
      document.querySelectorAll( 'input[name="hf-line"][value="' + r.value + '"]' ).forEach( function ( o ) { o.checked = true; } );
    } );
  } );

  /* ---------- rotating pill (same palette order as HOME_HERO_PALETTE) ---------- */
  var PALETTE = [ [ '#fef3c7', '#f0a818' ], [ '#ede9fe', '#9849e8' ], [ '#e0f7c8', '#3da35a' ], [ '#dbeafe', '#2563eb' ] ];
  var mark = root.querySelector( '.rp-mark' );
  var dot = root.querySelector( '.rp-mark-dot' );
  var toggle = root.querySelector( '.rp-toggle' );
  var wordEls = root.querySelectorAll( '.rp-cyc-word' );
  var sr = root.querySelector( '.rp-sr-only' );
  var idx = 0, paused = false, timer = null;
  function paintWords() {
    var list = WORDS[ root.dataset.state ];
    wordEls.forEach( function ( el, i ) { el.textContent = list[ i ]; } );
    sr.textContent = list.join( ', ' );
  }
  function paint() {
    wordEls.forEach( function ( el, i ) { el.classList.toggle( 'on', i === idx ); } );
    mark.style.background = PALETTE[ idx ][ 0 ];
    dot.style.background = PALETTE[ idx ][ 1 ];
  }
  function sync() {
    if ( paused || reduce.matches || document.visibilityState === 'hidden' ) { clearInterval( timer ); timer = null; return; }
    if ( !timer ) timer = setInterval( function () { idx = ( idx + 1 ) % wordEls.length; paint(); }, 2400 );
  }
  if ( toggle ) toggle.addEventListener( 'click', function () {
    paused = !paused;
    toggle.setAttribute( 'aria-pressed', String( paused ) );
    toggle.title = paused ? 'Resume animation' : 'Pause animation';
    sync();
  } );
  document.addEventListener( 'visibilitychange', sync );
  reduce.addEventListener( 'change', sync );
  /* Test hook: show word n and stop (used by the Playwright checks). */
  window.hfShowWord = function ( n ) { paused = true; sync(); idx = n; paint(); };

  /* ---------- header menu ---------- */
  var trigger = root.querySelector( '.nav-trigger' );
  var menu = root.querySelector( '#public-navigation-menu' );
  var dd = document.getElementById( 'hf-navdd' );
  var hdr = root.querySelector( '.hdr' );
  function positionNav() {
    if ( !dd || !trigger ) return;
    var mobile = view === 'mobile' || frame.clientWidth < 768;
    var rootRect = root.getBoundingClientRect();
    var z = parseFloat( frame.dataset.zoom ) || 1;
    var tr = trigger.getBoundingClientRect();
    var left = mobile ? 16 : Math.max( 16, Math.round( ( tr.left - rootRect.left ) / z ) );
    var width = mobile ? frame.clientWidth - 32 : 760;
    dd.style.setProperty( '--nav-panel-left', left + 'px' );
    dd.style.setProperty( '--nav-panel-top', mobile ? '100px' : '85px' );
    dd.style.setProperty( '--nav-panel-width', width + 'px' );
    dd.style.setProperty( '--nav-columns', mobile ? '1' : '3' );
    dd.dataset.navColumns = mobile ? '1' : '3';
  }
  function setMenu( open ) {
    positionNav();
    menu.classList.toggle( 'open', open );
    hdr.classList.toggle( 'is-nav-open', open );
    trigger.setAttribute( 'aria-expanded', String( open ) );
    trigger.setAttribute( 'aria-label', open ? 'Close navigation' : 'Open navigation' );
    if ( open ) menu.removeAttribute( 'inert' ); else menu.setAttribute( 'inert', '' );
  }
  if ( trigger && menu ) {
    trigger.addEventListener( 'click', function () { setMenu( !menu.classList.contains( 'open' ) ); } );
    document.addEventListener( 'keydown', function ( e ) { if ( e.key === 'Escape' && menu.classList.contains( 'open' ) ) { setMenu( false ); trigger.focus(); } } );
    document.addEventListener( 'click', function ( e ) { if ( menu.classList.contains( 'open' ) && !e.target.closest( '.hdr' ) ) setMenu( false ); } );
  }

  /* ---------- terminal loop (a simple stand-in for the live stream) ---------- */
  var steps = root.querySelectorAll( '.wt-step' );
  var space = root.querySelector( '.wt-space' );
  var fill = root.querySelector( '.wt-foot-fill' );
  var count = root.querySelector( '.wt-foot-right' );
  var leftLabel = root.querySelector( '.wt-foot-left' );
  var cur = 0;
  function showStep( n ) {
    steps.forEach( function ( s, i ) {
      s.classList.toggle( 'is-done', i < n );
      s.classList.toggle( 'is-running', i === n );
      s.classList.toggle( 'is-pending', i > n );
    } );
    if ( count ) count.textContent = Math.min( n, steps.length ) + ' / ' + steps.length;
    if ( fill ) fill.style.width = ( Math.min( n, steps.length ) / steps.length * 100 ) + '%';
    if ( space && steps[ Math.min( n, steps.length - 1 ) ] ) {
      var t = steps[ Math.min( n, steps.length - 1 ) ].offsetTop - space.clientHeight * 0.35;
      space.scrollTop = Math.max( 0, t );
    }
  }
  if ( steps.length ) {
    if ( reduce.matches ) { showStep( steps.length ); if ( leftLabel ) leftLabel.lastChild.textContent = 'snapshot'; }
    else {
      showStep( 0 );
      setInterval( function () { cur = cur >= steps.length + 2 ? 0 : cur + 1; showStep( cur ); }, 900 );
    }
  }

  /* ---------- cookie banner ---------- */
  var banner = document.getElementById( 'hf-consent' );
  if ( banner ) banner.querySelectorAll( 'button' ).forEach( function ( b ) { b.addEventListener( 'click', function () { banner.hidden = true; } ); } );
  var again = document.getElementById( 'hf-show-banner' );
  if ( again ) again.addEventListener( 'click', function () { if ( banner ) banner.hidden = false; } );

  /* ---------- neutral service cards ----------
   * The card has no hand-picked look. Shape and colour come from the position (index % 6), so a new
   * entry in the list gets a card with no other change. In the app this list is config/public-pages.json. */
  var SHAPES = [
    '<path fill-rule="evenodd" d="M70 6a64 64 0 1 0 0 128A64 64 0 0 0 70 6Zm0 36a28 28 0 1 1 0 56 28 28 0 0 1 0-56Z"/>',
    '<rect x="22" y="22" width="96" height="96" rx="28" transform="rotate(14 70 70)"/>',
    '<path d="M70 4C74 48 92 66 136 70C92 74 74 92 70 136C66 92 48 74 4 70C48 66 66 48 70 4Z"/>',
    '<circle cx="37" cy="37" r="31"/><circle cx="103" cy="37" r="31"/><circle cx="37" cy="103" r="31"/><circle cx="103" cy="103" r="31"/>',
    '<path d="M70 8 124 39V101L70 132 16 101V39Z" stroke="currentColor" stroke-width="12" stroke-linejoin="round"/>',
    '<path fill-rule="evenodd" d="M58 8a50 50 0 1 0 0 100A50 50 0 0 0 58 8Zm0 24a26 26 0 1 1 0 52 26 26 0 0 1 0-52Z"/><path d="M96 96 126 126" stroke="currentColor" stroke-width="22" stroke-linecap="round" fill="none"/>'
  ];
  /* Shop order: amber, purple, green, royal blue, lime, then amber again. fill and edge match the shop cards. */
  var COLOURS = [
    { fill: '#fef3c7', edge: '#f8d477', shape: '#f6c453' },
    { fill: '#ede9fe', edge: '#d8b8f7', shape: '#c9a0f4' },
    { fill: '#e0f7c8', edge: '#acdf9e', shape: '#8fd28b' },
    { fill: '#dbeafe', edge: '#93c5fd', shape: '#7fb0f5' },
    { fill: '#f4fbdf', edge: '#d1f470', shape: '#cdee5c' },
    { fill: '#fef3c7', edge: '#f8d477', shape: '#f6c453' }
  ];
  var SERVICES = [
    { name: 'Elsewhere', path: '/elsewhere/trip/', desc: 'Travel planning and coordination around the people taking the trip.' },
    { name: 'Dastavez', path: '/dastavez/registration/', desc: 'Registration paperwork and filing steps organised end to end.' },
    { name: 'Aastha', path: '/aastha/vidhi/', desc: 'Step-by-step practical guidance for a puja you are performing yourself.' },
    { name: 'Hunar', path: '/hunar/kaushal/', desc: 'A focused skills and learning path built around what you want to do next.' },
    { name: 'Niji Setu', path: '/niji-setu/parichay/', desc: 'A digital profile service for your digital bio, identity and links.' },
    { name: 'Bharat Search', path: '/bharat-search/jan-suvidha/', desc: 'Discover public services, government departments and official information portals across Bharat.' }
  ];
  var DEMO = { name: 'New service', path: '/new-service/start/', desc: 'A seventh service added to the list. It gets shape 1 and colour 1 with no other change.' };
  var list = document.getElementById( 'hfs-cards' );
  var mapBody = document.getElementById( 'hf-map' );
  var NAMES = [ 'ring', 'rounded square', 'four-point star', 'four circles', 'hexagon', 'magnifier' ];
  var COLNAMES = [ 'amber', 'purple', 'green', 'royal blue', 'lime', 'amber' ];
  function esc( s ) { return String( s ).replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( /"/g, '&quot;' ); }
  function renderCards( withDemo ) {
    var items = withDemo ? SERVICES.concat( [ DEMO ] ) : SERVICES;
    list.innerHTML = items.map( function ( s, i ) {
      var c = COLOURS[ i % COLOURS.length ];
      return '<li class="hfs-li"><a class="hfc" href="https://wecare.digital' + esc( s.path ) + '" style="--fill:' + c.fill + ';--edge:' + c.edge + ';--shape:' + c.shape + '" title="' + esc( s.desc ) + '" aria-label="' + esc( s.name + '. ' + s.desc ) + '">' +
        '<svg class="hfc-shape" viewBox="0 0 140 140" aria-hidden="true" focusable="false">' + SHAPES[ i % SHAPES.length ] + '</svg><span class="hfc-name">' + esc( s.name ) + '</span></a></li>';
    } ).join( '' );
    if ( mapBody ) mapBody.innerHTML = items.map( function ( s, i ) {
      return '<tr><td>' + ( i + 1 ) + '</td><td>' + esc( s.name ) + '</td><td><code>' + esc( s.path ) + '</code></td><td>' + ( ( i % 6 ) + 1 ) + ' ' + NAMES[ i % 6 ] + '</td><td>' + ( ( i % 6 ) + 1 ) + ' ' + COLNAMES[ i % 6 ] + '</td></tr>';
    } ).join( '' );
  }
  renderCards( false );
  var demo = document.getElementById( 'hf-demo' );
  if ( demo ) demo.addEventListener( 'click', function () {
    var on = demo.getAttribute( 'aria-pressed' ) !== 'true';
    demo.setAttribute( 'aria-pressed', String( on ) );
    renderCards( on );
  } );

  setView( view );
  setState( 'changed' );
  paint();
  sync();
}() );
