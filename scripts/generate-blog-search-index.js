#!/usr/bin/env node

/** Build the compact client-side blog archive/search index. Static listing
 * pages still carry only their own slice; the index extends the hydrated
 * horizontal shelf without dropping author bylines or search tags.
 * Run after next build: node scripts/generate-blog-search-index.js
 */

// ESM, not CommonJS: package.json declares "type": "module", so a .js file in this repo is a
// module and `require` is not defined in it. generate-sitemap.js beside this one does the same
// __dirname reconstruction for the same reason.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { mergedAwaySlugs } from './blog-merges.js';

const __dirname = path.dirname( fileURLToPath( import.meta.url ) );

const OUT_DIR = path.join( __dirname, '..', 'out' );
const TARGET = path.join( OUT_DIR, 'blog', 'search-index.json' );

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';

// publishedDate is used for chronological ordering; authorName is rendered on cards.
const FIELDS = [ 'slug', 'title', 'excerpt', 'category', 'publishedDate', 'authorName', 'tags' ];
const ENDPOINT = `${API_BASE}/seo-tools/blog-public?fields=${FIELDS.join( ',' )}`;

/** Same sort as lib/public-blog.ts listBlogCards: newest first, undated last, then by slug. */
function byNewest ( a, b ) {
  const at = a.publishedDate ? Date.parse( a.publishedDate ) : NaN;
  const bt = b.publishedDate ? Date.parse( b.publishedDate ) : NaN;
  if ( Number.isNaN( at ) && Number.isNaN( bt ) ) return String( a.slug ).localeCompare( String( b.slug ) );
  if ( Number.isNaN( at ) ) return 1;
  if ( Number.isNaN( bt ) ) return -1;
  return bt - at;
}

async function main () {
  if ( !fs.existsSync( OUT_DIR ) ) {
    console.error( 'Blog search index: out/ not found — run next build first.' );
    process.exit( 1 );
  }

  let posts = [];
  try {
    const response = await fetch( ENDPOINT, { headers: { Accept: 'application/json' } } );
    if ( !response.ok ) throw new Error( `HTTP ${response.status}` );
    const body = await response.json();
    if ( body?.ok && Array.isArray( body.posts ) ) posts = body.posts;
  } catch ( error ) {
    console.warn( `Blog search index: fetch failed (${error.message}) — writing an empty index.` );
  }

  // Merged-away source slugs now 404 and lead Home; no page is exported. llms.txt reads
  // this index, so dropping them here covers it too.
  const mergedAway = mergedAwaySlugs();
  const cards = posts
    .filter( post => post && post.slug && post.title && !mergedAway.has( post.slug ) )
    .sort( byNewest )
    .map( post => {
      const card = { slug: post.slug, title: post.title };
      if ( post.excerpt ) card.excerpt = post.excerpt;
      if ( post.category ) card.category = post.category;
      if ( post.authorName ) card.authorName = post.authorName;
      // Length-guarded, matching toBlogCard in lib/public-blog.ts: an empty array is bytes on
      // every record for nothing. The two projections have to agree, or a tag search behaves one
      // way on the page's own cards and another way once the index arrives.
      if ( Array.isArray( post.tags ) && post.tags.length ) card.tags = post.tags;
      return card;
    } );

  fs.mkdirSync( path.dirname( TARGET ), { recursive: true } );
  // No pretty-printing: this is fetched, not read. Indentation on 834 records is ~30 kB of
  // whitespace that every searching reader would download.
  fs.writeFileSync( TARGET, JSON.stringify( { ok: true, count: cards.length, posts: cards } ) );

  const kb = Math.round( fs.statSync( TARGET ).size / 1024 );
  console.log( `Blog search index: ${cards.length} posts, ${kb} kB -> ${TARGET}` );

  /**
   * A LOUD WARNING RATHER THAN A FAILURE when the list is empty. The blog lives behind a
   * network call, and generate-sitemap.js documents a real incident where a healthy endpoint
   * returned nothing mid-build. Search degrading for one deploy is recoverable; the notice in
   * BlogIndexView tells the reader what happened. A non-zero exit here would block a deploy
   * whose 834 post pages built perfectly well.
   */
  if ( cards.length === 0 ) {
    console.warn( 'Blog search index: EMPTY. Blog browsing and search will fall back to the current static slice.' );
  }
}

main().catch( error => {
  console.error( `Blog search index: unexpected failure — ${error.stack || error.message}` );
  process.exit( 1 );
} );
