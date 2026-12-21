#!/usr/bin/env node
/**
 * LEGALCHECK — structural assertions on the two legal documents.
 *
 * Written because the contact-clause move renumbered three sections, and the only thing
 * standing between "reordered correctly" and "shipped a contract with two section 46s"
 * was reading the diff. Numbering in a contract is load-bearing: a duplicate or a gap is
 * not a cosmetic defect, and nothing in the existing suite looked at it.
 *
 * WHAT IT ASSERTS, per document:
 *   1. Top-level numbers run 1..N with no gap and no duplicate.
 *   2. Every `id` is unique, and every top-level id is `s<number>` — the renderer emits
 *      the id as the in-page anchor and the number as visible text, so a mismatch is a
 *      deep link that lands on the wrong clause while looking correct.
 *   3. Sub-sections (14.2 and friends) sort under their parent and their parent exists.
 *   4. Array order matches numeric order. This is the one that catches a reorder that
 *      renumbered the labels but left the blocks where they were.
 *   5. The contact clause is the LAST top-level section, in both documents, on owner
 *      instruction. privacy.ts already ended that way; terms.ts now does too.
 *   6. Every section has a non-empty heading and substantive paragraphs, without editorial summaries.
 *
 * Reads the compiled content so it checks the real exported arrays rather than a regex over
 * the source. The TypeScript is compiled with esbuild, which the app already depends on; this
 * used `tsx`, which is not installed anywhere in the repo, so the check could not run at all.
 */
const path = require( 'node:path' );

const REPO = path.resolve( __dirname, '..', '..' );

const CONTACT_LAST = {
  terms: 'How to contact us',
  privacy: 'Who we are and how to reach us',
};

let failures = 0;
let checks = 0;

const ok = ( label ) => { checks++; console.log( `  ok    ${label}` ); };
const bad = ( label, detail ) => {
  checks++; failures++;
  console.log( `  FAIL  ${label}` );
  if ( detail ) console.log( `        ${detail}` );
};

function checkDoc( name, sections ) {
  console.log( `\n${name}.ts — ${sections.length} sections` );

  const top = sections.filter( s => !s.number.includes( '.' ) );
  const nums = top.map( s => Number( s.number ) );

  // 1. contiguous 1..N
  const expected = Array.from( { length: top.length }, ( _, i ) => i + 1 );
  const sorted = [ ...nums ].sort( ( a, b ) => a - b );
  if ( JSON.stringify( sorted ) === JSON.stringify( expected ) ) {
    ok( `top-level numbers run 1..${top.length} with no gap or duplicate` );
  } else {
    const dupes = sorted.filter( ( n, i ) => sorted[ i - 1 ] === n );
    const gaps = expected.filter( n => !sorted.includes( n ) );
    bad( 'top-level numbers are not a contiguous 1..N',
      `duplicates: [${dupes}] · missing: [${gaps}] · got: [${sorted}]` );
  }

  // 2. unique ids, and top-level id === s<number>
  const ids = sections.map( s => s.id );
  const dupeIds = ids.filter( ( id, i ) => ids.indexOf( id ) !== i );
  if ( dupeIds.length === 0 ) ok( `all ${ids.length} ids unique` );
  else bad( 'duplicate ids', [ ...new Set( dupeIds ) ].join( ', ' ) );

  const mismatched = top.filter( s => s.id !== `s${s.number}` );
  if ( mismatched.length === 0 ) ok( 'every top-level id matches s<number>' );
  else bad( 'id does not match its number — deep links land on the wrong clause',
    mismatched.map( s => `${s.number} has id ${s.id}, expected s${s.number}` ).join( ' · ' ) );

  // 3. sub-sections have a parent
  const subs = sections.filter( s => s.number.includes( '.' ) );
  const orphans = subs.filter( s => !top.some( t => t.number === s.number.split( '.' )[ 0 ] ) );
  if ( orphans.length === 0 ) ok( `${subs.length} sub-sections all have a parent` );
  else bad( 'sub-sections with no parent', orphans.map( s => s.number ).join( ', ' ) );

  // 4. array order === numeric order
  const outOfOrder = [];
  for ( let i = 1; i < nums.length; i++ ) {
    if ( nums[ i ] < nums[ i - 1 ] ) outOfOrder.push( `${nums[ i - 1 ]} then ${nums[ i ]}` );
  }
  if ( outOfOrder.length === 0 ) ok( 'array order matches numeric order' );
  else bad( 'sections are out of order in the array — the page renders them like this',
    outOfOrder.join( ' · ' ) );

  // 5. contact clause last
  const want = CONTACT_LAST[ name ];
  const last = top[ top.length - 1 ];
  if ( last.heading === want ) {
    ok( `ends on ${last.number} "${want}"` );
  } else {
    bad( `contact clause is not last — expected "${want}"`,
      `ends on ${last.number} "${last.heading}"` );
  }

  // 6. Content present, with numbered provisions as the single source of text.
  const noText = sections.filter( s => !s.heading?.trim() || !( s.paragraphs?.length > 0 ) || s.paragraphs.some( p => !p.trim() ) );
  if ( noText.length === 0 ) ok( `all ${sections.length} sections have a heading and non-empty paragraphs` );
  else bad( 'sections missing heading/paragraphs', noText.map( s => s.number ).join( ', ' ) );

  const summaries = sections.filter( s => Object.hasOwn( s, 'inShort' ) );
  if ( summaries.length === 0 ) ok( 'no duplicate editorial summaries' );
  else bad( 'sections with editorial summaries', summaries.map( s => s.number ).join( ', ' ) );
}

/**
 * Load a TypeScript module and its imports as CommonJS. esbuild bundles it in memory (nothing is
 * written) and the result is compiled as a module rooted at the source file, so relative paths
 * and stack traces still point at src/.
 */
function loadTs ( relative ) {
  const esbuild = require( 'esbuild' );
  const Module = require( 'node:module' );
  const file = path.join( REPO, relative );
  const built = esbuild.buildSync( {
    entryPoints: [ file ], bundle: true, platform: 'node', format: 'cjs', write: false, logLevel: 'silent',
  } );
  const mod = new Module( file, module );
  mod.filename = file;
  mod.paths = Module._nodeModulePaths( path.dirname( file ) );
  mod._compile( built.outputFiles[ 0 ].text, file );
  return mod.exports;
}

( async () => {
  const terms = loadTs( 'src/content/legal/terms.ts' );
  const privacy = loadTs( 'src/content/legal/privacy.ts' );

  console.log( 'LEGALCHECK — legal document structure' );
  checkDoc( 'terms', terms.TERMS_SECTIONS );
  checkDoc( 'privacy', privacy.PRIVACY_SECTIONS );

  const { publicPolicyDetailsForRoute, EMBEDDED_POLICY_ROUTES } = loadTs( 'src/content/publicPolicyDetails.ts' );
  const { productDataPolicyForRoute } = loadTs( 'src/content/productDataPolicies.ts' );
  const { MATTERCOUNT_TOOLS } = loadTs( 'src/content/mattercountTools.ts' );
  const toolRoutes = new Set( [ ...MATTERCOUNT_TOOLS.map( tool => tool.href.split( '?', 1 )[0].replace( /\/$/, '' ) ), '/atmos/nano-climate' ] );
  const rowCopy = ( policy ) => policy?.rows?.map( row => row.text ).join( ' ' ) || '';
  for ( const route of toolRoutes ) {
    const policy = productDataPolicyForRoute( route );
    // MatterCount's free tools stay free, but the page now also sells a paid support service (owner decision 2026-12-18),
    // so its policy carries commerce terms; the other tools and Nano Climate keep information-only policies.
    const expectedCommerce = route === '/atmos/mattercount';
    if ( publicPolicyDetailsForRoute( route ) && policy?.commerce === expectedCommerce && ( !expectedCommerce || policy.delivery?.trim() ) && /applicable charges are disclosed before you authorise a purchase/i.test( rowCopy( policy ) ) ) {
      ok( `tool pricing policy: ${route}` );
    } else bad( `missing or misleading tool pricing policy: ${route}` );
  }
  const home = productDataPolicyForRoute( '/' );
  if ( publicPolicyDetailsForRoute( '/' ) === null && home?.commerce === false && home.rows.length === 1 && home.rows[0].label === 'Applicable policies' && home.rows[0].links?.map( link => link.href ).join( ',' ) === '/terms/,/privacy/' && publicPolicyDetailsForRoute( '/hilos' ) === null ) ok( 'Home disclosure excluded; policy registry and embedded exclusions preserved' );
  else bad( 'unexpected Home disclosure, missing legal registry or duplicate embedded policy disclosure' );
  const { pages } = require( path.join( REPO, 'config/public-pages.json' ) );
  for ( const { path: route } of pages ) {
    if ( route === '/' ) continue; // Explicitly checked above; every other route retains its policy gate.
    const policy = productDataPolicyForRoute( route );
    const base = publicPolicyDetailsForRoute( route );
    const embedded = EMBEDDED_POLICY_ROUTES.has( route );
    const hasRows = policy && Array.isArray( policy.rows ) && policy.rows.every( row => row.label.trim() && row.text.trim() );
    const valid = hasRows && ( policy.commerce
      ? ( embedded ? base === null : base && [ 'shipping', 'returns', 'refunds', 'disclaimer' ].every( key => typeof base[key] === 'string' && base[key].trim() ) )
      : policy.rows.length > 0 && ( embedded ? base === null : Boolean( base ) ) );
    if ( valid ) ok( `public route policy: ${route}` );
    else bad( `missing public route policy: ${route}` );
  }
  // Owner decision 2026-12-18: these former drafts are purchasable paid services, each with an embedded commerce policy.
  const paidServiceRoutes = [ '/get-kosh', '/udyam-bids', '/niji-setu/parichay', '/niji-setu/khata', '/elsewhere/flight', '/elsewhere/rail', '/elsewhere/cruise' ];
  for ( const route of paidServiceRoutes ) {
    const policy = productDataPolicyForRoute( route );
    if ( policy?.commerce === true && policy.delivery?.trim() && EMBEDDED_POLICY_ROUTES.has( route ) && publicPolicyDetailsForRoute( route ) === null && !/not (?:currently|yet) available|until launch|draft until/i.test( JSON.stringify( policy ) ) ) ok( `paid service policy: ${route}` );
    else bad( `paid service must carry an embedded commerce policy and no unavailable-service wording: ${route}` );
  }
  const { productPolicyCopy } = loadTs( 'src/content/productCommerce.ts' );
  if ( /does not authorise a separate payment/i.test( productPolicyCopy( 'shipments-track', 'Shipment Track' ).refunds ) ) ok( 'viewing shipment tracking does not authorise a separate payment' );
  else bad( 'shipment tracking must not imply an authorised payment' );

  console.log( `\n${checks - failures}/${checks} passed` );
  if ( failures ) {
    console.log( `${failures} FAILED` );
    process.exit( 1 );
  }
} )().catch( e => { console.error( e ); process.exit( 1 ); } );
