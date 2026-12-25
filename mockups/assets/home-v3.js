/* Renders the code panel samples for home-v3.html from the same markup the site uses
 * (src/components/WorkflowTerminal.tsx): step 13 done, step 14 running, step 15 pending. */
( function () {
  'use strict';

  var STEPS = [
    { state: 'is-done', dot: '#d1f470', ink: '#d1f470', time: '828ms', lines: [
      [ '$', 'links.shorten(order_url)' ],
      [ '->', 'wec.ar/o/4821  tracked' ],
      [ '#', 'one short link · click-trackable' ],
    ] },
    { state: 'is-running', dot: '#2563eb', ink: '#3d74ed', time: '857ms', lines: [
      [ '$', 'messaging.dispatch(draft, channels=5)' ],
      [ 'ai', 'selected the channels this customer actually uses' ],
      [ 'lanes', [
        [ 'chat', 'delivered · pay-link', true, true ],
        [ 'rcs', 'available · not selected', true ],
        [ 'sms', 'sent', true ],
        [ 'email', 'sent', true ],
        [ 'voice', 'skipped · not eligible', false ],
      ] ],
      [ '->', '3 sent · 1 delivered · parallel · each tracked' ],
      [ '#', 'one draft · five channels · one delivered' ],
    ] },
    { state: 'is-pending', dot: '#2563eb', ink: '#3d74ed', time: '868ms', lines: [
      [ '$', 'rules.eval(order=#WD-4821)' ],
      [ '->', '1 matched: "post-purchase follow-up"' ],
    ] },
  ];

  function esc( s ) {
    return String( s ).replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' );
  }

  function line( step, l, opt ) {
    var t = l[ 0 ], v = l[ 1 ];
    if ( t === '$' ) {
      return '<div class="wt-line wt-call"><span class="wt-call-main"><span class="wt-prompt">$</span><span class="wt-call-text">' + esc( v ) + '</span></span><span class="wt-time">' + step.time + '</span></div>';
    }
    if ( t === '->' ) return '<div class="wt-line wt-return"><span class="wt-glyph">-&gt;</span><span class="wt-line-text">' + esc( v ) + '</span></div>';
    if ( t === '#' ) return '<div class="wt-line wt-note"><span class="wt-glyph"># </span><span class="wt-line-text">' + esc( v ) + '</span></div>';
    if ( t === 'ai' ) return '<div class="wt-line wt-ai"><span class="wt-ai-tag">ai ▸</span><span class="wt-ai-text">' + esc( v ) + '</span></div>';
    return '<div class="wt-lanes">' + v.map( function ( n, idx ) {
      return '<div class="wt-lane' + ( opt === 'c' ? ' t' + ( idx + 1 ) : '' ) + ( n[ 3 ] ? ' is-active' : '' ) + '"><span class="wt-lane-head"><span class="wt-lane-dot ' + ( n[ 2 ] ? 'is-on' : 'is-off' ) + '"></span><span class="wt-lane-name">' + esc( n[ 0 ] ) + '</span></span><span class="wt-lane-detail">' + esc( n[ 1 ] ) + '</span></div>';
    } ).join( '' ) + '</div>';
  }

  document.querySelectorAll( '[data-pn]' ).forEach( function ( host ) {
    var opt = host.getAttribute( 'data-pn' );
    var steps = STEPS.map( function ( s, i ) {
      return '<div class="wt-step ' + ( opt === 'c' ? 'pc' + ( ( 2 + i ) % 5 + 1 ) + ' ' : '' ) + s.state + ( i === STEPS.length - 1 ? ' is-last' : '' ) + '" style="--dot:' + s.dot + ';--ink:' + s.ink + '"><span class="wt-dot"></span><div class="wt-code">' + s.lines.map( function ( l ) { return line( s, l, opt ); } ).join( '' ) + '</div></div>';
    } ).join( '' );
    host.className = 'wt-window pn pn-' + opt;
    host.setAttribute( 'role', 'img' );
    host.setAttribute( 'aria-label', 'Code panel sample, option ' + opt.toUpperCase() );
    host.innerHTML = '<div class="wt-bar"><span class="wt-light wt-light-1"></span><span class="wt-light wt-light-2"></span><span class="wt-light wt-light-3"></span><span class="wt-bar-title">platform</span><span class="wt-bar-state"><i class="wt-state-dot"></i></span></div>' +
      '<div class="wt-space">' + steps + '</div>' +
      '<div class="wt-foot"><span class="wt-foot-left"><i class="wt-foot-dot"></i>running</span><span class="wt-foot-progress"><span class="wt-foot-fill" style="width:66%"></span></span><span class="wt-foot-right">14 / 21</span></div>';
    if ( opt === 'c' && !window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
      var k = 0;
      setInterval( function () {
        k = ( k + 1 ) % 5;
        host.querySelectorAll( '.wt-step' ).forEach( function ( el, i ) {
          el.className = el.className.replace( /\bpc\d\b/, 'pc' + ( ( 2 + i + k ) % 5 + 1 ) );
        } );
      }, 1600 );
    }
  } );
}() );
