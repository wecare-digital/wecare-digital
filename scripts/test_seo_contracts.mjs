#!/usr/bin/env node
/**
 * Offline tests for the SEO and tracking contracts. No network, no build.
 *   node scripts/test_seo_contracts.mjs
 * Covers: scripts/check_jsonld.mjs, scripts/check_event_registry.mjs, config/event-registry.json,
 * and the visa guide JSON-LD builder in src/lib/schema.ts (bundled with esbuild, run in a vm).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { analyseHtml } from './check_jsonld.mjs';
import { validateRegistry } from './check_event_registry.mjs';

const require = createRequire( import.meta.url );
const ROOT = path.join( path.dirname( fileURLToPath( import.meta.url ) ), '..' );
let n = 0;
const test = ( name, fn ) => { fn(); n += 1; console.log( `ok - ${ name }` ); };
const page = ( blocks, canonical = 'https://wecare.digital/x/' ) =>
  `<link rel="canonical" href="${ canonical }"/>` +
  blocks.map( ( b ) => `<script type="application/ld+json">${ typeof b === 'string' ? b : JSON.stringify( b ) }</script>` ).join( '' );
const ORG = { '@context': 'https://schema.org', '@type': 'Organization', '@id': 'https://wecare.digital/#organization', name: 'W', url: 'https://wecare.digital/', logo: 'https://wecare.digital/l.png' };

// ---- JSON-LD checker -------------------------------------------------------------------------
test( 'jsonld: clean page passes', () => {
  const r = analyseHtml( page( [ ORG, { '@context': 'https://schema.org', '@type': 'WebPage', '@id': 'https://wecare.digital/x/#webpage', name: 'X', url: 'https://wecare.digital/x/', publisher: { '@id': ORG[ '@id' ] } } ] ) );
  assert.deepEqual( r.errors, [] );
} );
test( 'jsonld: unparseable and empty blocks fail', () => {
  assert.ok( analyseHtml( page( [ ORG, '{oops' ] ) ).errors.some( ( e ) => /unparseable/.test( e ) ) );
  assert.ok( analyseHtml( page( [ ORG, '' ] ) ).errors.some( ( e ) => /empty/.test( e ) ) );
} );
test( 'jsonld: dangling @id reference fails', () => {
  const r = analyseHtml( page( [ ORG, { '@context': 'https://schema.org', '@type': 'Service', name: 'S', provider: { '@id': 'https://wecare.digital/#nope' } } ] ) );
  assert.ok( r.errors.some( ( e ) => /does not resolve/.test( e ) ) );
} );
test( 'jsonld: duplicate @id and duplicate block fail', () => {
  assert.ok( analyseHtml( page( [ ORG, ORG ] ) ).errors.some( ( e ) => /defined twice|duplicate/.test( e ) ) );
} );
test( 'jsonld: missing required property fails', () => {
  const bad = { ...ORG }; delete bad.logo;
  assert.ok( analyseHtml( page( [ bad ] ) ).errors.some( ( e ) => /Organization missing logo/.test( e ) ) );
} );
test( 'jsonld: refused self-serving properties fail', () => {
  const r = analyseHtml( page( [ { ...ORG, aggregateRating: { '@type': 'AggregateRating', ratingValue: 5, reviewCount: 1 } } ] ) );
  assert.ok( r.errors.some( ( e ) => /refused property aggregateRating/.test( e ) ) );
} );
test( 'jsonld: page url must equal canonical', () => {
  const r = analyseHtml( page( [ ORG, { '@context': 'https://schema.org', '@type': 'WebPage', '@id': 'https://wecare.digital/x/#webpage', name: 'X', url: 'https://wecare.digital/y/' } ] ) );
  assert.ok( r.errors.some( ( e ) => /differs from canonical/.test( e ) ) );
} );
test( 'jsonld: a page with JSON-LD but no Organization fails', () => {
  const r = analyseHtml( page( [ { '@context': 'https://schema.org', '@type': 'Service', name: 'S' } ] ) );
  assert.ok( r.errors.some( ( e ) => /no Organization/.test( e ) ) );
} );
test( 'jsonld: eligibility is reported apart from validity', () => {
  const r = analyseHtml( page( [ ORG, { '@context': 'https://schema.org', '@type': 'BreadcrumbList', '@id': 'https://wecare.digital/x/#b', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://wecare.digital/' }, { '@type': 'ListItem', position: 2, name: 'X' } ] } ] ) );
  assert.deepEqual( r.errors, [] );
  assert.equal( Object.keys( r.eligibility.BreadcrumbList )[ 0 ], 'eligible' );
  assert.match( Object.keys( r.eligibility.Organization )[ 0 ], /logo/ );
} );

// ---- Visa guide graph (real source) ------------------------------------------------------------
test( 'visaGuideSchema: entity graph resolves and passes the checker', () => {
  const { buildSync } = require( 'esbuild' );
  const out = buildSync( {
    entryPoints: [ path.join( ROOT, 'src/lib/schema.ts' ) ], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent',
  } ).outputFiles[ 0 ].text;
  const sandbox = { module: { exports: {} }, exports: {}, require, process: { env: {} } };
  vm.runInNewContext( out, sandbox );
  const { visaGuideSchema, ORG_ID, WEBSITE_ID } = sandbox.module.exports;
  const nodes = visaGuideSchema( { path: '/elsewhere/visa/andorra/', name: 'Andorra DIY Visa Guide', description: 'd', sku: 'EV05E16F', country: 'Andorra' } );
  const types = nodes.map( ( x ) => x[ '@type' ] );
  assert.equal( types.join( ',' ), 'Organization,WebSite,Service,BreadcrumbList' );
  const service = nodes[ 2 ];
  assert.equal( service[ '@id' ], 'https://wecare.digital/elsewhere/visa/andorra/#service' );
  assert.equal( service.provider[ '@id' ], ORG_ID );
  assert.equal( nodes[ 1 ][ '@id' ], WEBSITE_ID );
  for ( const bad of [ 'aggregateRating', 'review', 'offers', 'foundingDate' ] ) assert.ok( !( bad in service ), `Service must not carry ${ bad }` );
  const html = page( JSON.parse( JSON.stringify( nodes ) ), 'https://wecare.digital/elsewhere/visa/andorra/' );
  assert.deepEqual( analyseHtml( html, 'visa' ).errors, [] );
} );

test( 'organization: sameAs lists only the profile the site already links', () => {
  const { buildSync } = require( 'esbuild' );
  const out = buildSync( { entryPoints: [ path.join( ROOT, 'src/lib/schema.ts' ) ], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' } ).outputFiles[ 0 ].text;
  const sandbox = { module: { exports: {} }, exports: {}, require, process: { env: {} } };
  vm.runInNewContext( out, sandbox );
  assert.deepEqual( [ ...sandbox.module.exports.ORGANIZATION.sameAs ], [ 'https://play.google.com/store/apps/dev?id=5505420420345648842' ] );
} );
test( 'buildPageTitle: suffix dropped only when it would exceed 60 characters', () => {
  const { buildSync } = require( 'esbuild' );
  const out = buildSync( { entryPoints: [ path.join( ROOT, 'src/lib/page-title.ts' ) ], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' } ).outputFiles[ 0 ].text;
  const sandbox = { module: { exports: {} }, exports: {} };
  vm.runInNewContext( out, sandbox );
  const t = sandbox.module.exports.buildPageTitle;
  assert.equal( t( 'Argentina Visa Guide from India' ), 'Argentina Visa Guide from India | WECARE.DIGITAL' );
  assert.equal( t( 'Clear Closure Guided Resolution: price and inclusions' ), 'Clear Closure Guided Resolution: price and inclusions' );
  assert.ok( t( 'x'.repeat( 70 ) ).endsWith( '| WECARE.DIGITAL' ) );
} );
// ---- Event registry ----------------------------------------------------------------------------
const registry = () => JSON.parse( fs.readFileSync( path.join( ROOT, 'config/event-registry.json' ), 'utf8' ) );
test( 'registry: committed file is valid', () => assert.deepEqual( validateRegistry( registry() ), [] ) );
test( 'registry: purchase requires a captured payment id', () => {
  const r = registry(); r.events.purchase.required = r.events.purchase.required.filter( ( k ) => k !== 'paymentId' );
  assert.ok( validateRegistry( r ).some( ( e ) => /purchase must require/.test( e ) ) );
} );
test( 'registry: a cart event may not map to a purchase event', () => {
  const r = registry(); r.events.add_to_cart.providers.openai_ads = { event: 'order_created', data: { type: 'contents' }, implemented: false };
  assert.ok( validateRegistry( r ).some( ( e ) => /must not map to a purchase/.test( e ) ) );
} );
test( 'registry: undocumented provider events are rejected', () => {
  const r = registry(); r.events.refund.providers.meta_capi = { event: 'Refund', implemented: false };
  assert.ok( validateRegistry( r ).length > 0 );
  const r2 = registry(); r2.events.search.providers.openai_ads = { event: 'searched', data: { type: 'contents' }, implemented: false };
  assert.ok( validateRegistry( r2 ).some( ( e ) => /no documented event/.test( e ) ) );
} );
test( 'registry: every event has a unique dedup key and all five providers', () => {
  const r = registry(); const keys = new Set();
  for ( const [ name, ev ] of Object.entries( r.events ) ) {
    assert.ok( !keys.has( ev.dedupKey ), `${ name } dedupKey duplicated` ); keys.add( ev.dedupKey );
    assert.equal( Object.keys( ev.providers ).length, 5, `${ name } providers` );
  }
} );
test( 'registry: internal-only events map to no provider; PII fields are rejected', () => {
  const r = registry(); r.events.service_completed.providers.ga4 = { event: 'purchase', implemented: false };
  assert.ok( validateRegistry( r ).some( ( e ) => /internalOnly/.test( e ) ) );
  const r2 = registry(); r2.events.generate_lead.optional.push( 'email' );
  assert.ok( validateRegistry( r2 ).some( ( e ) => /PII/.test( e ) ) );
} );

console.log( `\n${ n } tests passed` );
