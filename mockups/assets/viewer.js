/* Page picker and width switcher for mockups/index.html.
 * To add a page, add one entry to PAGES (see mockups/README.md). */
( function () {
  'use strict';

  var PAGES = [
    { file: 'prs/index.html', label: 'Home: PR board' },
    { file: 'home-v3.html', label: 'Home v3: footer + code panel' },
    { file: 'home-v2.html', label: 'Home v2: changes' },
    { file: 'home-changes.html', label: 'Home: changes only' },
    { file: 'home.html', label: 'Home' },
    { file: 'home-proposal.html', label: 'Home: proposal', base: 'home.html' },
    { file: 'home-refine.html', label: 'Home: refined', base: 'home.html' },
  ];
  var WIDTHS = [
    { px: 390, label: 'Phone 390' },
    { px: 768, label: 'Tablet 768' },
    { px: 1280, label: 'Desktop 1280' },
  ];

  // Deploy version from this script's own ?v= query, so frame pages are not served stale.
  var scriptSrc = document.currentScript && document.currentScript.src;
  var version = scriptSrc ? new URL( scriptSrc ).searchParams.get( 'v' ) : null;
  var versioned = function ( file ) {
    return version ? file + '?v=' + encodeURIComponent( version ) : file;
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
  var currentWidth = WIDTHS[ 0 ].px;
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
    if ( frame.getAttribute( 'src' ) !== versioned( currentFile ) ) frame.setAttribute( 'src', versioned( currentFile ) );
    select.value = currentFile;
    var entry = PAGES.filter( function ( p ) { return p.file === currentFile; } )[ 0 ];
    var canCompare = !!entry.base;
    var on = canCompare && compare;
    compareBtn.hidden = !canCompare;
    compareBtn.setAttribute( 'aria-pressed', String( on ) );
    paneBase.hidden = !on;
    paneLabel.hidden = !on;
    stage.classList.toggle( 'is-compare', on );
    if ( on ) {
      frameBase.style.width = currentWidth + 'px';
      if ( frameBase.getAttribute( 'src' ) !== versioned( entry.base ) ) frameBase.setAttribute( 'src', versioned( entry.base ) );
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
    button.addEventListener( 'click', function () { currentWidth = width.px; render(); } );
    widthsBox.appendChild( button );
    buttons.push( { px: width.px, button: button } );
  } );
  compareBtn.addEventListener( 'click', function () { compare = !compare; render(); } );
  select.addEventListener( 'change', function () { currentFile = select.value; render(); } );
  render();
}() );
