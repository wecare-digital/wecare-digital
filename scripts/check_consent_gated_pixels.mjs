#!/usr/bin/env node
/**
 * Consent gate for advertising pixels.
 *   node scripts/check_consent_gated_pixels.mjs [--out out]
 *
 * Source checks (always):
 *  - src/pages/_document.tsx has no fbq/oaiq call, no fbevents.js / oaiq.min.js loader and no Meta noscript image.
 *  - src/lib/consent.ts is the only source file that initialises the pixels, once each, and loadAdPixels()
 *    returns before init unless a stored grant exists and the route is tracked.
 *  - Accept calls gtag consent update with all four signals; withdrawal reverts them and reloads.
 *  - The banner offers Accept and Reject with the same variant and size, and the footer has a settings control.
 *  - customHttp.yml still allows only the already-listed pixel hosts (no wildcard script-src added).
 * Built output (when --out DIR exists): no HTML page contains fbq(/oaiq( calls, a pixel loader URL or the Meta noscript image.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve( path.dirname( fileURLToPath( import.meta.url ) ), '..' );
const read = ( rel ) => fs.readFileSync( path.join( ROOT, rel ), 'utf8' );
const problems = [];
const must = ( ok, msg ) => { if ( !ok ) problems.push( msg ); };

const doc = read( 'src/pages/_document.tsx' );
const code = ( s ) => s.replace( /\/\*[\s\S]*?\*\//g, '' ).replace( /^\s*\/\/.*$/gm, '' );
const docCode = code( doc );
must( !/\bfbq\s*\(/.test( docCode ), '_document.tsx must not call fbq()' );
must( !/\boaiq\s*\(/.test( docCode ), '_document.tsx must not call oaiq()' );
must( !/fbevents\.js|oaiq\.min\.js/.test( docCode ), '_document.tsx must not load a pixel script' );
must( !/facebook\.com\/tr/.test( docCode ), '_document.tsx must not render the Meta noscript image' );
must( /gtag\('consent', 'default'/.test( doc ), '_document.tsx must keep the Consent Mode default' );
must( doc.indexOf( 'consentBootstrap' ) < doc.indexOf( 'gtmLoader } }' ), 'Consent Mode must be emitted before the GTM loader' );

const lib = read( 'src/lib/consent.ts' );
const libCode = code( lib );
const count = ( re, s = libCode ) => ( s.match( re ) || [] ).length;
must( count( /w\.fbq\(\s*'init'/g ) === 1, "consent.ts must contain exactly one fbq('init')" );
must( count( /w\.oaiq\(\s*'init'/g ) === 1, "consent.ts must contain exactly one oaiq('init')" );
must( count( /fbevents\.js/g ) === 1 && count( /oaiq\.min\.js/g ) === 1, 'consent.ts must name each pixel script once' );
const load = libCode.slice( libCode.indexOf( 'export function loadAdPixels' ), libCode.indexOf( 'function clearAdCookies' ) );
const iGuard = load.indexOf( '__wcAdPixelsLoaded ) return' );
const iConsent = load.indexOf( "readConsent()?.status !== 'granted'" );
const iRoute = load.indexOf( 'isUntrackedRoute' );
const iInit = load.indexOf( 'initMetaPixel( w )' );
must( iGuard >= 0 && iConsent > iGuard && iRoute >= 0 && iInit > iConsent && iInit > iRoute, 'loadAdPixels must guard against double init, check stored consent and route before any init' );
must( !/^\s*(initMetaPixel|initOpenAiPixel|loadAdPixels)\(/m.test( libCode.replace( /export function[\s\S]*$/m, '' ) ), 'consent.ts must not load pixels at import time' );
must( /GOOGLE_SIGNALS = \[ 'ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization' \]/.test( lib ), 'All four Google consent signals are updated' );
must( /gtag\( 'consent', 'update'/.test( lib ), "consent.ts must call gtag('consent','update')" );
must( /status === 'granted'[\s\S]*loadAdPixels\(\)/.test( libCode ), 'Pixels load on grant' );
must( /window\.location\.reload\(\)/.test( libCode ) && /oaiq\( 'consent', false \)/.test( libCode ), 'Withdrawal revokes and reloads' );
must( /v: CONSENT_VERSION, status, ts: new Date\(\)\.toISOString\(\)/.test( lib ), 'Consent record carries version, status and timestamp' );
must( !/email|phone|user_?id/i.test( libCode.replace( /ad_user_data/g, '' ) ), 'Consent record must hold no personal data' );
must( !/datasetId|4554612361454941/.test( libCode ), 'Meta dataset id (Conversions API) must not appear in browser code' );

const banner = read( 'src/components/ConsentBanner.tsx' );
const btn = ( label ) => banner.split( '\n' ).find( ( l ) => l.includes( `>${label}</Button>` ) )
  ?.replace( /onClick=\{ \(\) => choose\( '\w+' \) \}/, '' ).replace( /aria-pressed=\{[^}]*\}/, '' ).replace( `>${label}</Button>`, '' ).trim();
must( btn( 'Accept' ) && btn( 'Accept' ) === btn( 'Reject' ), 'Accept and Reject must use identical Button props (equal prominence)' );
must( /aria-labelledby/.test( banner ) && !/aria-modal/.test( banner ), 'Banner is labelled and non-modal' );
must( /CONSENT_OPEN_EVENT/.test( read( 'src/lib/consent.ts' ) ) && /openConsentSettings/.test( read( 'src/components/Footer.tsx' ) ), 'Footer must expose Cookie settings' );
must( /<ConsentBanner \/>/.test( read( 'src/pages/_app.tsx' ) ), '_app.tsx must mount the banner' );

// Only the pixel scripts, as before: connect.facebook.net and bzrcdn.openai.com stay the sole pixel script origins.
const csp = read( 'customHttp.yml' );
must( /script-src 'self' 'unsafe-inline'[^;]*connect\.facebook\.net[^;]*bzrcdn\.openai\.com/.test( csp ), 'CSP script-src still lists the pixel origins' );
must( !/script-src[^;]*\*\.facebook|script-src[^;]*https:\s*;/.test( csp ), 'CSP script-src must not be loosened' );

// Built output.
const outArg = process.argv.indexOf( '--out' );
const outDir = path.resolve( ROOT, outArg > 0 ? process.argv[ outArg + 1 ] : 'out' );
let pages = 0;
if ( fs.existsSync( outDir ) ) {
  const walk = ( d ) => fs.readdirSync( d, { withFileTypes: true } ).flatMap( ( e ) => e.isDirectory() ? walk( path.join( d, e.name ) ) : [ path.join( d, e.name ) ] );
  for ( const f of walk( outDir ).filter( ( x ) => x.endsWith( '.html' ) ) ) {
    pages += 1;
    const html = fs.readFileSync( f, 'utf8' );
    const rel = path.relative( outDir, f );
    must( !/\bfbq\s*\(\s*['"]init/.test( html ), `${rel}: unconditional fbq init in HTML` );
    must( !/\boaiq\s*\(\s*["']init/.test( html ), `${rel}: unconditional oaiq init in HTML` );
    must( !/fbevents\.js|oaiq\.min\.js/.test( html ), `${rel}: pixel loader URL in HTML` );
    must( !/facebook\.com\/tr\?/.test( html ), `${rel}: Meta noscript image in HTML` );
  }
}
for ( const p of problems ) console.error( 'FAIL:', p );
if ( problems.length ) process.exit( 1 );
console.log( `Consent-gated pixels OK (${outDir && pages ? `${pages} built pages scanned` : 'source only; no build output found'}).` );
