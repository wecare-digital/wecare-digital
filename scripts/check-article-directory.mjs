// Run after static export to verify that every published article is two links from Home.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] || 'out';
const read = path => readFileSync( join( root, path ), 'utf8' );
const articles = Array.from( read( 'sitemap.xml' ).matchAll( /<loc>https:\/\/wecare\.digital(\/post\/[^/]+\/)<\/loc>/g ), m => m[1] );
assert.ok( articles.length, 'No articles in sitemap' );
assert.match( read( 'index.html' ), /<a\b[^>]*href="\/blog\/"/ );
const directory = read( 'blog/index.html' ).match( /<nav\b[^>]*aria-label="All articles"[^>]*>([\s\S]*?)<\/nav>/ );
assert.ok( directory, 'Missing article directory' );
const links = Array.from( directory[1].matchAll( /<a\b[^>]*href="([^"]+)"/g ), m => m[1] );
assert.equal( new Set( links ).size, links.length, 'Duplicate directory links' );
assert.deepEqual( links.sort(), articles.sort() );
console.log( 'All', links.length, 'articles linked directly from Blog.' );
