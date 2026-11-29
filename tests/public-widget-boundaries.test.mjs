// A crash in a floating widget must not replace the page (audit WEB-10).
//
// SupportWidget, PublicShare and PublicPolicyDetails each sit in their own ErrorBoundary with
// a null fallback, and ErrorBoundary treats `fallback={ null }` as "render nothing" rather
// than falling through to the full-page error card.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readSource } from './helpers/loadTsx.mjs';

const boundary = name => new RegExp( `<ErrorBoundary fallback=\\{ null \\}><${ name } /></ErrorBoundary>`, 'g' );

test( 'ErrorBoundary renders a null fallback instead of the error card', () => {
  const source = readSource( 'src/components/ErrorBoundary.tsx' );
  assert.match( source, /this\.props\.fallback !== undefined\) return this\.props\.fallback;/ );
} );

test( 'every widget mount has its own boundary', () => {
  const app = readSource( 'src/pages/_app.tsx' );
  assert.equal( ( app.match( boundary( 'SupportWidget' ) ) || [] ).length, 2, '_app.tsx: public and authenticated SupportWidget' );
  assert.equal( ( app.match( boundary( 'PublicShare' ) ) || [] ).length, 1, '_app.tsx: PublicShare' );
  assert.equal( ( app.match( boundary( 'PublicPolicyDetails' ) ) || [] ).length, 1, '_app.tsx: PublicPolicyDetails' );
  assert.ok( !/^\s*<(SupportWidget|PublicShare|PublicPolicyDetails) \/>/m.test( app ), '_app.tsx: no bare widget mount' );
  const authShell = readSource( 'src/components/AuthShell.tsx' );
  assert.match( authShell, boundary( 'SupportWidget' ) );
  assert.match( authShell, boundary( 'PublicShare' ) );
} );

test('language dropdown has its own restrained surfaces on every route',()=>{
  const widget=readSource('src/components/SupportWidget.tsx');
  const theme=readSource('src/styles/public-button-theme.css');
  assert.doesNotMatch(theme,/\.wc-(?:panel|row|search|chip|wa|pill)\b/);
  assert.match(widget,/\.wc-panel\{[^}]*border-radius:8px;box-shadow:0 6px 18px rgba\(16,32,24,\.10\)/);
  assert.match(widget,/\.wc-search\{[^}]*flex-wrap:wrap;[^}]*border-bottom:2px solid var\(--public-search-underline\);border-radius:6px 6px 0 0;[^}]*box-shadow:none/);
  assert.match(widget,/\.wc-search:focus-within\{border-bottom-color:var\(--public-brand-green\);box-shadow:none;outline:none\}/);
  assert.match(widget,/\.wc-rows\{[^}]*padding:4px 6px/);
  assert.match(widget,/\.wc-row\{[^}]*min-height:48px;[^}]*border-radius:6px;background:transparent/);
  assert.match(widget,/\.wc-row\.is-on\{background:var\(--public-brand-lime\)\}/);
  assert.match(widget,/\.wc-empty,\.wc-more\{[^}]*background:var\(--public-bg\)/);
  assert.match(widget,/\.wc-more\{flex-shrink:0;border-top:1px solid var\(--public-hairline\)\}/);
  assert.match(widget,/\.wc-pill\{[^}]*border-radius:9999px/);
  assert.match(widget,/\.wc-wa\{[^}]*border-radius:50%/);
  assert.match(widget,/\.wc-chip\{[^}]*border-radius:9999px;background:transparent/);
});
