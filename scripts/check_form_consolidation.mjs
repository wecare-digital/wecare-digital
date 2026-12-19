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
  // Payment and legal-consent paths: left on native controls until the owner approves a migration.
  [ 'src/components/orders/RequestApplication.tsx', 'paid request application (payment verification)' ],
  [ 'src/components/orders/SubmitRequestForm.tsx', 'paid order request form with checkout legal line' ],
  [ 'src/components/workspace/customers/ConsentPanel.tsx', 'consent evidence recording' ],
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
console.log( 'form consolidation ok' );
