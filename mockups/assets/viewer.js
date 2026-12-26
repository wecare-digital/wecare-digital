/* Page picker and width switcher for mockups/index.html.
 * To add a page, add one entry to PAGES (see mockups/README.md). */
( function () {
  'use strict';

  var PAGES = [
    { file: 'prs/index.html', label: 'Home: PR board' },
    { file: 'prs/nc2.html', label: 'NC2: Nano Climate text, focus, language' },
    { file: 'prs/nc1.html', label: 'NC1: Nano Climate overlay polish' },
    { file: 'prs/bharat-studio.html', label: 'BS1: Bharat Studio page and inquiry' },
    { file: 'prs/home-who-shop.html', label: 'Home: Who we are, art and auto-swipe shop card (proposed)' },
    { file: 'prs/home-who.html', label: 'Home: Who we are options (proposed)' },
    { file: 'prs/home-fresh.html', label: 'Home: fresh design mockup (proposed)' },
    { file: 'prs/home-full.html', label: 'Home: full mockup (final)' },
    { file: 'prs/home-final-2.html', label: 'Home: final changes (superseded by the full mockup)' },
    { file: 'prs/home-s6.html', label: 'Home: who we are and our services (decided)' },
    { file: 'prs/home-s5.html', label: 'Home: empty space, share icon, spacing (decided)' },
    { file: 'prs/home-next.html', label: 'Home: next changes' },
    { file: 'prs/home-final.html', label: 'Home: final mockup (partly approved)' },
    { file: 'home-v3.html', label: 'Home v3: footer + code panel' },
    { file: 'home-v2.html', label: 'Home v2: changes' },
    { file: 'home-changes.html', label: 'Home: changes only' },
    { file: 'home.html', label: 'Home' },
    { file: 'home-proposal.html', label: 'Home: proposal', base: 'home.html' },
    { file: 'home-refine.html', label: 'Home: refined', base: 'home.html' },
  ];
  // Standard device views (CSS px). Keep in step with the table in mockups/README.md.
  // Listed by width. A frame is width only; h is shown in the button title as a reference for the visible height.
  var WIDTHS = [
    { px: 320, h: 568, label: 'Small phone 320', title: 'Small phone 320x568 (iPhone SE 1st gen, small Android)' },
    { px: 344, h: 882, label: 'Fold, folded 344', title: 'Foldable, folded 344x882' },
    { px: 360, h: 800, label: 'Android 360', title: 'Android phone 360x800' },
    { px: 390, h: 844, label: 'Phone 390', title: 'iPhone 390x844' },
    { px: 430, h: 932, label: 'Large phone 430', title: 'Large phone 430x932' },
    { px: 673, h: 841, label: 'Fold, open 673', title: 'Foldable, unfolded 673x841 (Galaxy Z Fold inner)' },
    { px: 768, h: 1024, label: 'Tablet 768', title: 'Tablet portrait 768x1024' },
    { px: 1024, h: 768, label: 'Laptop 1024', title: 'Tablet landscape / small laptop 1024x768' },
    { px: 1280, h: 800, label: 'Desktop 1280', title: 'Desktop 1280x800' },
    { px: 1440, h: 900, label: 'Large desktop 1440', title: 'Large desktop 1440x900' },
  ];

  // Deploy version from this script's own ?v= query, so frame pages are not served stale.
  var scriptSrc = document.currentScript && document.currentScript.src;
  var rawVersion = scriptSrc ? new URL( scriptSrc ).searchParams.get( 'v' ) : null;
  var version = rawVersion && /^[A-Za-z0-9._-]{1,64}$/.test( rawVersion ) ? rawVersion : null;
  var findEntry = function ( file ) {
    for ( var k = 0; k < PAGES.length; k += 1 ) {
      if ( PAGES[ k ].file === file ) return PAGES[ k ];
    }
    return null;
  };
  var versioned = function ( file ) {
    var safe = file;
    return version ? safe + '?v=' + encodeURIComponent( version ) : safe;
  };

  var select = document.getElementById( 'page-picker' );
  var widthsBox = document.getElementById( 'width-switcher' );
  var frame = document.getElementById( 'preview' );
  var params = new URLSearchParams( window.location.search );

  var compareBtn = document.getElementById( 'compare-toggle' );
  var consentBtn = document.getElementById( 'consent-reopen' );
  var paneBase = document.getElementById( 'pane-base' );
  var paneLabel = document.getElementById( 'pane-label' );
  var frameBase = document.getElementById( 'preview-base' );
  var stage = document.querySelector( '.viewer-stage' );
  var compare = params.get( 'compare' ) === '1';
  var currentFile = PAGES[ 0 ].file;
  var currentWidth = 390;
  var i;
  for ( i = 0; i < PAGES.length; i += 1 ) {
    if ( PAGES[ i ].file === params.get( 'page' ) ) currentFile = PAGES[ i ].file;
  }
  for ( i = 0; i < WIDTHS.length; i += 1 ) {
    if ( String( WIDTHS[ i ].px ) === params.get( 'w' ) ) currentWidth = WIDTHS[ i ].px;
  }

  // Shared Button markup (src/components/ui/Button.tsx): secondary, small, no trailing glyph.
  var makeShared = function ( el ) {
    el.setAttribute( 'data-wc-action', 'secondary' );
    el.setAttribute( 'data-public-ui', '' );
    el.setAttribute( 'data-wc-action-size', 'sm' );
    el.setAttribute( 'data-wc-action-glyph-less', '' );
  };
  makeShared( compareBtn );
  makeShared( consentBtn );
  var showConsent = function () {
    [ frame, frameBase ].forEach( function ( f ) {
      if ( f.contentWindow ) f.contentWindow.postMessage( { type: 'wc-mockup-show-consent' }, '*' );
    } );
  };
  consentBtn.addEventListener( 'click', showConsent );

  var buttons = [];
  var render = function () {
    frame.style.width = currentWidth + 'px';
    var entry = findEntry( currentFile ) || PAGES[ 0 ];
    var targetSrc = versioned( entry.file );
    if ( frame.getAttribute( 'src' ) !== targetSrc ) frame.setAttribute( 'src', targetSrc );
    select.value = entry.file;
    var canCompare = !!entry.base;
    var on = canCompare && compare;
    compareBtn.hidden = !canCompare;
    compareBtn.setAttribute( 'aria-pressed', String( on ) );
    paneBase.hidden = !on;
    paneLabel.hidden = !on;
    stage.classList.toggle( 'is-compare', on );
    if ( on ) {
      var baseSrc = versioned( entry.base );
      frameBase.style.width = currentWidth + 'px';
      if ( frameBase.getAttribute( 'src' ) !== baseSrc ) frameBase.setAttribute( 'src', baseSrc );
    }
    for ( var n = 0; n < buttons.length; n += 1 ) {
      buttons[ n ].button.setAttribute( 'aria-pressed', String( buttons[ n ].px === currentWidth ) );
    }
    var next = new URLSearchParams( { page: currentFile, w: String( currentWidth ) } );
    if ( on ) next.set( 'compare', '1' );
    window.history.replaceState( null, '', '?' + next.toString() );
  };

  PAGES.forEach( function ( page ) {
    var option = document.createElement( 'option' );
    option.value = page.file;
    option.textContent = page.label;
    select.appendChild( option );
  } );
  WIDTHS.forEach( function ( width ) {
    var button = document.createElement( 'button' );
    button.type = 'button';
    button.className = 'btn btn-secondary btn-sm';
    makeShared( button );
    button.textContent = width.label;
    button.title = width.title;
    button.addEventListener( 'click', function () { currentWidth = width.px; render(); } );
    widthsBox.appendChild( button );
    buttons.push( { px: width.px, button: button } );
  } );
  compareBtn.addEventListener( 'click', function () { compare = !compare; render(); } );
  select.addEventListener( 'change', function () { currentFile = select.value; render(); } );
  render();
}() );
