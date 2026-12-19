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
// Admin fields left after #3707: each keeps the integrated-field frame and data-public-ui.
const links = read( 'src/components/workspace/messaging/Links.tsx' );
assert.ok( /<label data-public-integrated-field="" style=\{ \{ flex: 1 \} \}><span>\{ editingCode \? 'Short Code' : 'Custom Code \(optional\)' \}<\/span><input className="link-input" data-public-ui=""/.test( links ), 'Links short code field uses the integrated-field frame' );
assert.ok( !/<label className="link-label">\s*\{ editingCode/.test( links ), 'Links short code label must not wrap the Random button' );
const payFlow = read( 'src/components/workspace/pay/PayFlow.tsx' );
assert.ok( /<div className="form-group" key=\{ spec\.key \} data-public-integrated-field=\{ spec\.key === 'country' \? undefined : '' \}>/.test( payFlow ), 'PayFlow address fields use the integrated-field frame' );
assert.ok( /onChange=\{ e => onChange\( \{ \.\.\.value, \[ spec\.key \]: e\.target\.value \} \) \}\s*data-public-ui=""/.test( payFlow ), 'PayFlow address inputs carry data-public-ui' );
const timing = read( 'src/components/workspace/pay/VaultDeliveryTiming.tsx' );
assert.ok( /<div className="vdt-field" data-public-integrated-field="">\s*<label htmlFor="vdt-access-seconds">/.test( timing ) && /onChange=\{ event => update\( event\.target\.value \) \}\s*data-public-ui="" \/>/.test( timing ), 'Vault delivery delay uses the integrated-field frame' );
assert.ok( !/\.vdt-input-row input\b/.test( timing ), 'Vault delivery delay input has no bespoke field style' );
assert.ok( /id="cors-origin"(?:(?!\/>)[\s\S])*?data-public-ui=""\s*\/>/.test( read( 'src/components/workspace/platform/CorsSettings.tsx' ) ), 'CORS origin input carries data-public-ui' );
const design = read( 'src/components/workspace/platform/DesignReference.tsx' );
for ( const id of [ 'staff-ref-phone', 'staff-ref-check', 'staff-ref-unavailable' ] )
  assert.ok( new RegExp( `<input id="${ id }"[^>]*data-public-ui="" />` ).test( design ), `Design reference ${ id } carries data-public-ui` );
assert.ok( /<label data-public-integrated-field="" style=\{ \{ marginBottom: 10 \} \}><span>Flow JSON<\/span>\s*<textarea data-public-ui=""/.test( read( 'src/components/workspace/whatsapp/send-test.tsx' ) ), 'Flow JSON textarea uses the integrated-field frame' );
console.log( 'form consolidation ok' );
