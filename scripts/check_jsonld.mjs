#!/usr/bin/env node
/**
 * JSON-LD syntax, graph and required-property check.
 *
 *   node scripts/check_jsonld.mjs --out out            every index.html in the static export
 *   node scripts/check_jsonld.mjs --url <url> [...]    live pages (read-only GET)
 *   node scripts/check_jsonld.mjs --sitemap 40         live sample taken from /sitemap.xml
 *
 * It reports two things separately, because they are different questions:
 *   1. SCHEMA VALIDITY: blocks parse, @context present, required properties for the type, no
 *      dangling @id reference, no @id defined twice on one page, no byte-identical duplicate
 *      block, WebPage-family `url` equals the canonical, no self-serving properties
 *      (aggregateRating, review, foundingDate) that this site removed on purpose.
 *   2. GOOGLE RICH-RESULT ELIGIBILITY: a per-type summary of whether Google documents a rich
 *      result for the type and whether the page carries the properties that result needs.
 *      Valid markup is not the same as an eligible one, and eligibility is not a promise that
 *      Google shows anything. Only Breadcrumb and Organization-logo signals apply to this site today.
 *
 * It cannot tell whether a value is true. It does not replace Google's Rich Results Test.
 * Exit code 1 when any validity error is found; eligibility gaps never fail the run.
 * tools/audit/schemacheck.js is the deeper post-build check for Article logos and cross-route @ids.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REQUIRED = {
  Organization: [ 'name', 'url', 'logo' ],
  WebSite: [ 'name', 'url' ],
  WebPage: [ 'name', 'url' ],
  ItemPage: [ 'name', 'url' ],
  ContactPage: [ 'name', 'url' ],
  CollectionPage: [ 'name', 'url' ],
  Blog: [ 'name', 'url' ],
  BlogPosting: [ 'headline', 'datePublished', 'author', 'publisher' ],
  Article: [ 'headline', 'datePublished', 'author', 'publisher' ],
  NewsArticle: [ 'headline', 'datePublished', 'author', 'publisher' ],
  BreadcrumbList: [ 'itemListElement' ],
  Service: [ 'name' ],
  SoftwareApplication: [ 'name', 'applicationCategory' ],
  WebApplication: [ 'name', 'applicationCategory' ],
  FAQPage: [ 'mainEntity' ],
  Product: [ 'name', 'image', 'offers' ],
  ItemList: [ 'itemListElement' ],
  ContactPoint: [ 'contactType' ],
};
export const REFUSED = [ 'aggregateRating', 'review', 'foundingDate' ];
const PAGE_TYPES = new Set( [ 'WebPage', 'ItemPage', 'ContactPage', 'CollectionPage', 'Blog', 'Service' ] );
const LD_RE = /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g;
const CANON_RE = /<link[^>]*rel="canonical"[^>]*href="([^"]*)"/;

const asArray = ( v ) => ( Array.isArray( v ) ? v : v == null ? [] : [ v ] );
const has = ( v ) => v !== undefined && v !== null && v !== '' && !( Array.isArray( v ) && v.length === 0 );
const typesOf = ( node ) => asArray( node[ '@type' ] ).filter( ( t ) => typeof t === 'string' );

/** Eligibility per Google Search Central structured-data docs; only types Google documents are rated. */
function eligibility( node, type ) {
  if ( type === 'BreadcrumbList' ) {
    const items = asArray( node.itemListElement );
    const ok = items.length >= 2 && items.every( ( i, k ) => has( i.name ) && ( k === items.length - 1 || has( i.item ) ) );
    return ok ? 'eligible' : 'incomplete';
  }
  if ( type === 'Organization' ) return has( node.logo ) && has( node.url ) ? 'eligible (logo signal)' : 'incomplete';
  if ( type === 'Product' ) return has( node.image ) && has( node.offers ) ? 'eligible (needs price+availability review)' : 'incomplete';
  if ( [ 'Article', 'BlogPosting', 'NewsArticle' ].includes( type ) ) {
    return has( node.author ) && has( node.datePublished ) && has( node.image ) ? 'eligible' : 'valid, no rich result (no relevant image/author/date)';
  }
  if ( type === 'FAQPage' ) return 'not shown by Google since 2026-05';
  return 'no Google rich result for this type';
}

/** Analyse one HTML document. Returns { errors, types, eligibility, blocks }. */
export function analyseHtml( html, label = 'page' ) {
  const errors = [];
  const types = {};
  const elig = {};
  const defined = new Map();
  const referenced = new Set();
  const seenBlocks = new Set();
  const canonical = ( html.match( CANON_RE ) || [] )[ 1 ];
  let blocks = 0;
  const err = ( m ) => errors.push( `${ label }: ${ m }` );

  const visit = ( value, root ) => {
    if ( Array.isArray( value ) ) return value.forEach( ( v ) => visit( v, root ) );
    if ( !value || typeof value !== 'object' ) return;
    const ts = typesOf( value );
    const id = value[ '@id' ];
    if ( typeof id === 'string' ) {
      if ( ts.length ) {
        if ( defined.has( id ) ) err( `@id defined twice on one page: ${ id }` );
        defined.set( id, ts[ 0 ] );
      } else referenced.add( id );
    }
    // An entity is a root node or any node with @id. Nested blank nodes only fill a role.
    const isEntity = root || typeof id === 'string';
    for ( const t of ts ) {
      if ( isEntity ) {
        types[ t ] = ( types[ t ] || 0 ) + 1;
        const missing = ( REQUIRED[ t ] || [] ).filter( ( k ) => !has( value[ k ] ) );
        if ( missing.length ) err( `${ t } missing ${ missing.join( ', ' ) }` );
        const e = eligibility( value, t );
        ( elig[ t ] = elig[ t ] || {} )[ e ] = ( elig[ t ][ e ] || 0 ) + 1;
        const ownsPage = typeof id !== 'string' || id.startsWith( canonical || '\u0000' );
        if ( canonical && ownsPage && PAGE_TYPES.has( t ) && typeof value.url === 'string' && value.url !== canonical ) {
          err( `${ t } url ${ value.url } differs from canonical ${ canonical }` );
        }
        if ( t === 'BreadcrumbList' ) {
          asArray( value.itemListElement ).forEach( ( li, i ) => {
            if ( li.position !== i + 1 ) err( `BreadcrumbList position ${ li.position } at index ${ i }` );
          } );
        }
      }
      for ( const k of REFUSED ) if ( k in value ) err( `${ t } carries refused property ${ k }` );
    }
    for ( const [ k, v ] of Object.entries( value ) ) if ( k !== '@context' ) visit( v, false );
  };

  for ( const m of html.matchAll( LD_RE ) ) {
    blocks += 1;
    const raw = m[ 1 ].trim();
    if ( !raw ) { err( 'empty JSON-LD block' ); continue; }
    let parsed;
    try { parsed = JSON.parse( raw ); } catch ( e ) { err( `unparseable JSON-LD (${ e.message })` ); continue; }
    if ( seenBlocks.has( raw ) ) err( 'byte-identical duplicate JSON-LD block' );
    seenBlocks.add( raw );
    const items = Array.isArray( parsed ) ? parsed : [ parsed ];
    for ( const item of items ) {
      if ( !item || typeof item !== 'object' ) { err( 'JSON-LD block is not an object' ); continue; }
      if ( !/schema\.org/.test( JSON.stringify( item[ '@context' ] ?? '' ) ) ) err( 'block has no schema.org @context' );
      const nodes = Array.isArray( item[ '@graph' ] ) ? item[ '@graph' ] : [ item ];
      nodes.forEach( ( n ) => visit( n, true ) );
    }
  }
  if ( blocks && !/\/#organization$/.test( [ ...defined.keys() ].find( ( k ) => /\/#organization$/.test( k ) ) || '' ) ) {
    err( 'page carries JSON-LD but defines no Organization (#organization) entity' );
  }
  for ( const id of referenced ) if ( !defined.has( id ) ) err( `@id reference does not resolve on this page: ${ id }` );
  return { errors, types, eligibility: elig, blocks };
}

function walkHtml( dir, acc = [] ) {
  if ( !fs.existsSync( dir ) ) return acc;
  for ( const e of fs.readdirSync( dir, { withFileTypes: true } ) ) {
    const full = path.join( dir, e.name );
    if ( e.isDirectory() ) { if ( !e.name.startsWith( '_' ) && !e.name.startsWith( '.' ) ) walkHtml( full, acc ); }
    else if ( e.name === 'index.html' ) acc.push( full );
  }
  return acc;
}

async function main() {
  const args = process.argv.slice( 2 );
  const pages = []; // { label, html }
  const i = ( f ) => args.indexOf( f );
  if ( i( '--url' ) >= 0 ) {
    for ( const u of args.slice( i( '--url' ) + 1 ).filter( ( a ) => !a.startsWith( '--' ) ) ) {
      pages.push( { label: u, html: await ( await fetch( u ) ).text() } );
    }
  } else if ( i( '--sitemap' ) >= 0 ) {
    const n = Number( args[ i( '--sitemap' ) + 1 ] ) || 40;
    const xml = await ( await fetch( 'https://wecare.digital/sitemap.xml' ) ).text();
    const urls = [ ...xml.matchAll( /<loc>([^<]+)<\/loc>/g ) ].map( ( m ) => m[ 1 ] );
    const step = Math.max( 1, Math.floor( urls.length / n ) );
    for ( const u of urls.filter( ( _, k ) => k % step === 0 ) ) pages.push( { label: u, html: await ( await fetch( u ) ).text() } );
  } else {
    const out = path.resolve( args[ i( '--out' ) + 1 ] || 'out' );
    const files = walkHtml( out );
    if ( !files.length ) { console.error( `check_jsonld: no index.html under ${ out } (run npm run build first)` ); process.exit( 2 ); }
    for ( const f of files ) pages.push( { label: path.relative( out, f ) || '.', html: fs.readFileSync( f, 'utf8' ) } );
  }
  const errors = [];
  const types = {};
  const elig = {};
  let withLd = 0;
  for ( const p of pages ) {
    const r = analyseHtml( p.html, p.label );
    if ( r.blocks ) withLd += 1;
    errors.push( ...r.errors );
    for ( const [ t, c ] of Object.entries( r.types ) ) types[ t ] = ( types[ t ] || 0 ) + c;
    for ( const [ t, m ] of Object.entries( r.eligibility ) ) for ( const [ k, c ] of Object.entries( m ) ) {
      ( elig[ t ] = elig[ t ] || {} )[ k ] = ( elig[ t ][ k ] || 0 ) + c;
    }
  }
  console.log( `check_jsonld: ${ pages.length } pages, ${ withLd } with JSON-LD` );
  console.log( '\nSCHEMA VALIDITY' );
  console.log( `  entity nodes by type: ${ JSON.stringify( types ) }` );
  console.log( `  errors: ${ errors.length }` );
  errors.slice( 0, 40 ).forEach( ( e ) => console.log( `  ERROR ${ e }` ) );
  if ( errors.length > 40 ) console.log( `  ... ${ errors.length - 40 } more` );
  console.log( '\nGOOGLE RICH-RESULT ELIGIBILITY (not a guarantee; confirm in the Rich Results Test)' );
  for ( const [ t, m ] of Object.entries( elig ) ) console.log( `  ${ t }: ${ JSON.stringify( m ) }` );
  process.exit( errors.length ? 1 : 0 );
}

if ( process.argv[ 1 ] === fileURLToPath( import.meta.url ) ) main();
