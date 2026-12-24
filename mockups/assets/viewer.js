/* Page picker and width switcher for mockups/index.html.
 * To add a page, add one entry to PAGES (see mockups/README.md). */
( function () {
  'use strict';

  var PAGES = [
    { file: 'home.html', label: 'Home' },
  ];
  var WIDTHS = [
    { px: 390, label: 'Phone 390' },
    { px: 768, label: 'Tablet 768' },
    { px: 1280, label: 'Desktop 1280' },
  ];

  var select = document.getElementById( 'page-picker' );
  var widthsBox = document.getElementById( 'width-switcher' );
  var frame = document.getElementById( 'preview' );
  var params = new URLSearchParams( window.location.search );

  var currentFile = PAGES[ 0 ].file;
  var currentWidth = WIDTHS[ 0 ].px;
  var i;
  for ( i = 0; i < PAGES.length; i += 1 ) {
    if ( PAGES[ i ].file === params.get( 'page' ) ) currentFile = PAGES[ i ].file;
  }
  for ( i = 0; i < WIDTHS.length; i += 1 ) {
    if ( String( WIDTHS[ i ].px ) === params.get( 'w' ) ) currentWidth = WIDTHS[ i ].px;
  }

  var buttons = [];
  var render = function () {
    frame.style.width = currentWidth + 'px';
    if ( frame.getAttribute( 'src' ) !== currentFile ) frame.setAttribute( 'src', currentFile );
    select.value = currentFile;
    for ( var n = 0; n < buttons.length; n += 1 ) {
      buttons[ n ].button.setAttribute( 'aria-pressed', String( buttons[ n ].px === currentWidth ) );
    }
    var next = new URLSearchParams( { page: currentFile, w: String( currentWidth ) } );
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
    button.textContent = width.label;
    button.addEventListener( 'click', function () { currentWidth = width.px; render(); } );
    widthsBox.appendChild( button );
    buttons.push( { px: width.px, button: button } );
  } );
  select.addEventListener( 'change', function () { currentFile = select.value; render(); } );
  render();
}() );
