/**
 * Form consolidation guard. Select, choice and date controls come from src/components/ui
 * (Select, Radio, Checkbox, DateField, TimeField, DateTimeField, ColorField). A raw <select>
 * or <input type=date|time|datetime-local|color|radio|checkbox> outside src/components/ui
 * fails here, unless the file is listed below with the reason it is exempt.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL( '..', import.meta.url ).pathname;
const EXEMPT = new Map( [
  // Checkout payment forms are owned by the checkout workstream.
  [ 'src/lib/razorpayCustomCheckout.tsx', 'checkout payment form' ],
  [ 'src/components/workspace/pay/UnifiedPaymentWorkspace.tsx', 'payment form' ],
  [ 'src/components/workspace/pay/ItemPaymentProcess.tsx', 'payment form' ],
  // Unconditionally disabled display-only list with no value contract (see the comment at the site).
  [ 'src/components/workspace/whatsapp/ctwa-ads.tsx', 'disabled display-only select' ],
] );
const TYPES = 'date|time|datetime-local|month|week|color|radio|checkbox';
const RAW = new RegExp( `<select[\\s>]|<input\\b[^>]*?\\btype=\\{?["'](?:${ TYPES })["']`, 'g' );

function walk ( dir ) {
  return readdirSync( dir, { withFileTypes: true } ).flatMap( e => {
    const p = join( dir, e.name );
    if ( e.isDirectory() ) return p.endsWith( join( 'src', 'components', 'ui' ) ) ? [] : walk( p );
    return /\.tsx$/.test( e.name ) ? [ p ] : [];
  } );
}
// Drop comments so documentation about raw controls does not trip the guard.
const strip = s => s.replace( /\/\*[\s\S]*?\*\//g, m => m.replace( /[^\n]/g, ' ' ) ).replace( /(^|[^:])\/\/.*$/gm, '$1' );

const offenders = [];
for ( const file of walk( join( root, 'src' ) ) ) {
  const rel = relative( root, file );
  if ( EXEMPT.has( rel ) ) continue;
  const hits = strip( readFileSync( file, 'utf8' ) ).match( RAW );
  if ( hits ) offenders.push( `${ rel }: ${ hits.length } raw control(s)` );
}
assert.deepEqual( offenders, [], `Use the shared controls in src/components/ui:\n${ offenders.join( '\n' ) }` );
for ( const rel of EXEMPT.keys() ) assert.ok( readFileSync( join( root, rel ), 'utf8' ).length, `${ rel } exempt entry is stale` );
// Customer-facing text fields and actions keep the canonical frame and shared components.
const read = rel => strip( readFileSync( join( root, rel ), 'utf8' ) );
const request = read( 'src/components/orders/RequestApplication.tsx' );
assert.ok( /data-public-integrated-field/.test( request ) && /<label htmlFor=/.test( request ), 'RequestApplication text fields need the integrated-field frame and a <label htmlFor>' );
assert.ok( /aria-describedby/.test( request ) && /aria-invalid/.test( request ), 'RequestApplication fields must link the status message (aria-describedby, aria-invalid)' );
assert.ok( !/<select[\s>]/.test( request ), 'RequestApplication must use ui/Select' );
const checkout = read( 'src/lib/razorpayCustomCheckout.tsx' );
for ( const m of checkout.match( /<Select\b[^>]*>/g ) || [] ) assert.ok( /\blabel=/.test( m ), 'Checkout Select needs a visible label: ' + m.slice( 0, 60 ) );
assert.ok( !/<textarea[^>]*\bstyle=/.test( read( 'src/contexts/ConfirmContext.tsx' ) ), 'ConfirmContext textarea must not carry inline style' );
assert.ok( !/<button\b/.test( read( 'src/components/ErrorBoundary.tsx' ) ), 'ErrorBoundary actions must use ui/Button' );
console.log( 'form consolidation ok' );
