import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { SHARE_CRM_CONSENT_TEXT, SHARE_CRM_CONSENT_VERSION, SHARE_WA_CONSENT_TEXT, SHARE_WA_CONSENT_VERSION, buildShareBody, parseShareStatus, shareErrorText } from '../src/components/flight/share.ts';

const search = { trip: 'return', legs: [ { from: 'del+', to: 'BOM', date: '2027-01-28' } ], returnDate: '2027-02-04', adults: 2, children: 1, infants: 0, infantSeats: 0, cabin: 'ECONOMY' };
const read = file => readFileSync( new URL( '../' + file, import.meta.url ), 'utf8' );

test('only an explicit enabled true shows the feature', () => {
  assert.deepEqual( parseShareStatus( { enabled: true, crm: false } ), { enabled: true, crm: false } );
  assert.deepEqual( parseShareStatus( { enabled: true, crm: true } ), { enabled: true, crm: true } );
  assert.deepEqual( parseShareStatus( { enabled: false, crm: true } ), { enabled: false, crm: false } );
  for ( const bad of [ null, undefined, {}, [], 'true', { enabled: 'true' }, { enabled: 1 }, { crm: true } ] ) assert.deepEqual( parseShareStatus( bad ), { enabled: false, crm: false } );
});

test('request carries codes, dates, counts, cabin and the consent version only', () => {
  const body = buildShareBody( search );
  assert.deepEqual( body.legs, [ { from: 'DEL', to: 'BOM', date: '2027-01-28' } ] );
  assert.equal( body.returnDate, '2027-02-04' );
  assert.equal( body.consentVersion, SHARE_WA_CONSENT_VERSION );
  assert.equal( body.whatsappConsent, true );
  assert.equal( 'crmConsent' in body, false );
  assert.deepEqual( Object.keys( body ).sort(), [ 'adults', 'cabin', 'children', 'consentVersion', 'infantSeats', 'infants', 'legs', 'returnDate', 'trip', 'whatsappConsent' ] );
  assert.doesNotMatch( JSON.stringify( body ), /phone|price|fare|\+9|mobile|token/i );
  assert.equal( buildShareBody( search, true ).crmConsentVersion, SHARE_CRM_CONSENT_VERSION );
  assert.equal( 'returnDate' in buildShareBody( { ...search, trip: 'oneway' } ), false );
});

test('incomplete or odd searches are not sent', () => {
  for ( const patch of [ { legs: [] }, { legs: [ { from: 'Delhi', to: 'BOM', date: '2027-01-28' } ] }, { legs: [ { from: 'DEL', to: 'BOM', date: '28/01/2027' } ] }, { returnDate: '' }, { cabin: 'LUXURY' } ] )
    assert.equal( buildShareBody( { ...search, ...patch } ), null, JSON.stringify( patch ) );
});

test('error text never blames the visitor for a server fault and hides internals', () => {
  assert.match( shareErrorText( 401, 'verification_required' ), /Verify/ );
  assert.match( shareErrorText( 429, 'daily_cap_exceeded' ), /tomorrow/ );
  assert.match( shareErrorText( 400, 'consent_required' ), /Tick the box/ );
  for ( const status of [ 401, 404, 429, 500, 502, 503 ] ) assert.doesNotMatch( shareErrorText( status, 'x' ), /Lambda|DynamoDB|Cognito|template/i );
});

test('page and Lambda hold byte-identical consent copy and ids', () => {
  const handler = read( 'amplify/functions/core/travel-share/handler.py' );
  const python = name => {
    const match = handler.match( new RegExp( name + ' = \\(?((?:\\s*"[^"]*"\\s*)+)\\)?\\s*\\n' ) );
    assert.ok( match, name );
    return [ ...match[ 1 ].matchAll( /"([^"]*)"/g ) ].map( part => part[ 1 ] ).join( '' );
  };
  assert.equal( python( 'WA_CONSENT_VERSION' ), SHARE_WA_CONSENT_VERSION );
  assert.equal( python( 'WA_CONSENT_TEXT' ), SHARE_WA_CONSENT_TEXT );
  assert.equal( python( 'CRM_CONSENT_VERSION' ), SHARE_CRM_CONSENT_VERSION );
  assert.equal( python( 'CRM_CONSENT_TEXT' ), SHARE_CRM_CONSENT_TEXT );
});

test('copy never mentions fares, and the page is gated and framed', () => {
  assert.doesNotMatch( SHARE_WA_CONSENT_TEXT.replace( 'No prices are sent.', '' ), /price|fare|₹|rs\b/i );
  const component = read( 'src/components/flight/ShareToWhatsApp.tsx' );
  assert.match( component, /parseShareStatus/ );
  assert.match( component, /if \( !status\.enabled \|\| !search \) return null/ );
  assert.match( component, /data-public-task-frame=/ );
  assert.match( component, /buildShareBody\(/ );
  assert.doesNotMatch( component, /phone\s*:|mobile\s*:|JSON\.stringify\( \{/, 'the share request is built only by buildShareBody' );
  const search = read( 'src/components/FlightSearch.tsx' );
  assert.match( search, /<ShareToWhatsApp/ );
});
