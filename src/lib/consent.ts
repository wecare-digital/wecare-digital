/**
 * Visitor consent for advertising and analytics tags (one model for Google, Meta and OpenAI).
 *
 * WHAT IT DECIDES
 *   - Nothing is loaded for Meta or OpenAI until the visitor presses Accept.
 *   - Google Consent Mode starts denied (see _document.tsx) and is updated here on every choice.
 *   - The choice is stored first-party in localStorage as { v, status, ts }: a version, a status
 *     and the time it was recorded. No identifier of the visitor is stored. Bumping
 *     CONSENT_VERSION asks everyone again.
 *
 * SINGLE LOADER RULE. The Meta Pixel (fbq) and the OpenAI Pixel (oaiq) are initialised here and
 * nowhere else: not in _document.tsx, not in a page, not in GTM. loadAdPixels() is idempotent, so
 * a second call (banner re-render, storage event, a second tab) cannot initialise a pixel twice.
 *
 * Only META.pixelId is used for the browser Pixel. META.datasetId is the server-side Conversions
 * API destination and must never appear in browser code. The OpenAI Conversions API key is a
 * server-side secret and does not belong here either.
 */
import { META } from '../config/analytics';

export const CONSENT_STORAGE_KEY = 'wc-consent';
export const CONSENT_VERSION = 1;
/** Dispatched on window after every change, with detail = the new ConsentStatus. */
export const CONSENT_CHANGE_EVENT = 'wc-consent-change';
/** Dispatch on window to re-open the banner (the footer "Cookie settings" control does this). */
export const CONSENT_OPEN_EVENT = 'wc-consent-open';

export type ConsentStatus = 'granted' | 'denied';
export interface ConsentRecord { v: number; status: ConsentStatus; ts: string }

/** Set NEXT_PUBLIC_OPENAI_PIXEL_ID to '' to disable the OpenAI Pixel at build time. */
const OPENAI_PIXEL_ID = process.env.NEXT_PUBLIC_OPENAI_PIXEL_ID ?? 'SeJnm9pfoyex1LyNkDzsbM';
const META_SCRIPT_SRC = 'https://connect.facebook.net/en_US/fbevents.js';
const OPENAI_SCRIPT_SRC = 'https://bzrcdn.openai.com/sdk/oaiq.min.js';

/**
 * Routes that carry no tracking and no banner: staff apps keep Cognito tokens and customer data in
 * the page, and /auth and /vault are sign-in and file hand-off screens. A link from a tracked page
 * into one of these must be a full page load so already-loaded trackers leave the document.
 */
export const UNTRACKED_ROUTE_PREFIXES = [ '/workspace', '/ws', '/auth', '/vault' ];
export const isUntrackedRoute = ( page: string ): boolean =>
  UNTRACKED_ROUTE_PREFIXES.some( ( prefix ) => page === prefix || page.startsWith( `${prefix}/` ) );

const GOOGLE_SIGNALS = [ 'ad_storage', 'analytics_storage', 'ad_user_data', 'ad_personalization' ] as const;

/** Inline snippet for _document.tsx: re-applies a stored grant to Google before the container loads. */
export const googleConsentRestoreSnippet = `
try{var c=JSON.parse(localStorage.getItem('${CONSENT_STORAGE_KEY}'));
if(c&&c.v===${CONSENT_VERSION}&&c.status==='granted'){gtag('consent','update',{${
  GOOGLE_SIGNALS.map( ( s ) => `${s}:'granted'` ).join( ',' ) }});}}catch(e){}
`.trim();

type Win = Window & typeof globalThis & {
  dataLayer?: unknown[];
  gtag?: ( ...args: unknown[] ) => void;
  fbq?: ( ( ...args: unknown[] ) => void ) & { queue?: unknown[]; loaded?: boolean; callMethod?: unknown; push?: unknown; version?: string };
  _fbq?: unknown;
  oaiq?: ( ( ...args: unknown[] ) => void ) & { q?: unknown[] };
  __wcAdPixelsLoaded?: boolean;
};

export function readConsent (): ConsentRecord | null {
  if ( typeof window === 'undefined' ) return null;
  try {
    const raw = window.localStorage.getItem( CONSENT_STORAGE_KEY );
    if ( !raw ) return null;
    const parsed = JSON.parse( raw ) as Partial<ConsentRecord> | null;
    if ( !parsed || parsed.v !== CONSENT_VERSION ) return null;
    if ( parsed.status !== 'granted' && parsed.status !== 'denied' ) return null;
    if ( typeof parsed.ts !== 'string' ) return null;
    return { v: parsed.v, status: parsed.status, ts: parsed.ts };
  } catch {
    return null;
  }
}

function updateGoogleConsent ( status: ConsentStatus ): void {
  const w = window as Win;
  w.dataLayer = w.dataLayer || [];
  // The same call shape as the gtag() stub in _document.tsx: an Arguments object, not an array.
  const gtag = w.gtag ?? function () { w.dataLayer!.push( arguments ); };
  const update: Record<string, ConsentStatus> = {};
  GOOGLE_SIGNALS.forEach( ( s ) => { update[ s ] = status; } );
  gtag( 'consent', 'update', update );
}

function initMetaPixel ( w: Win ): void {
  if ( !META.pixelId || w.fbq ) return;
  const n = function ( ...args: unknown[] ) {
    if ( n.callMethod ) ( n.callMethod as ( ...a: unknown[] ) => void )( ...args );
    else n.queue.push( args );
  } as unknown as NonNullable<Win[ 'fbq' ]> & { queue: unknown[] };
  w.fbq = n;
  if ( !w._fbq ) w._fbq = n;
  n.push = n;
  n.loaded = true;
  n.version = '2.0';
  n.queue = [];
  const s = document.createElement( 'script' );
  s.async = true;
  s.src = META_SCRIPT_SRC;
  document.head.appendChild( s );
  w.fbq( 'init', META.pixelId );
  w.fbq( 'track', 'PageView' );
}

function initOpenAiPixel ( w: Win ): void {
  if ( !OPENAI_PIXEL_ID || w.oaiq ) return;
  const q = function ( ...args: unknown[] ) { q.q.push( args ); } as unknown as NonNullable<Win[ 'oaiq' ]> & { q: unknown[] };
  q.q = [];
  w.oaiq = q;
  const s = document.createElement( 'script' );
  s.async = true;
  s.src = OPENAI_SCRIPT_SRC;
  document.head.appendChild( s );
  w.oaiq( 'init', { pixelId: OPENAI_PIXEL_ID, debug: false } );
}

/** Loads the Meta and OpenAI pixels once. Call only after a grant, and never on an untracked route. */
export function loadAdPixels (): void {
  if ( typeof window === 'undefined' ) return;
  const w = window as Win;
  if ( w.__wcAdPixelsLoaded ) return;
  if ( isUntrackedRoute( window.location.pathname.replace( /\/+$/, '' ) || '/' ) ) return;
  if ( readConsent()?.status !== 'granted' ) return;
  w.__wcAdPixelsLoaded = true;
  initMetaPixel( w );
  initOpenAiPixel( w );
}

function clearAdCookies (): void {
  // First-party cookies the pixels write on this site. Best effort; the reload that follows a
  // withdrawal stops any further events regardless.
  const host = window.location.hostname;
  const parts = host.split( '.' );
  const domains = [ '', host, `.${host}`, parts.length > 2 ? `.${parts.slice( -2 ).join( '.' )}` : '' ];
  [ '_fbp', '_fbc', '__oppref', '__obref' ].forEach( ( name ) => {
    domains.forEach( ( d ) => {
      document.cookie = `${name}=; Max-Age=0; path=/${d ? `; domain=${d}` : ''}`;
    } );
  } );
}

/** Records the choice, updates Google Consent Mode and, on grant, loads the pixels. */
export function setConsent ( status: ConsentStatus ): ConsentRecord {
  const previous = readConsent();
  const record: ConsentRecord = { v: CONSENT_VERSION, status, ts: new Date().toISOString() };
  try { window.localStorage.setItem( CONSENT_STORAGE_KEY, JSON.stringify( record ) ); } catch { /* storage blocked: choice lasts for this page only */ }
  updateGoogleConsent( status );
  const w = window as Win;
  if ( status === 'granted' ) {
    loadAdPixels();
    // Made explicit for pixels that were created before a withdrawal on this page.
    if ( typeof w.oaiq === 'function' ) w.oaiq( 'consent', true );
  } else {
    // Withdrawal after a grant: tell the pixels, drop their cookies, and reload so that the
    // loaded scripts are gone and nothing more is sent. A first-time reject needs no reload.
    if ( typeof w.fbq === 'function' ) w.fbq( 'consent', 'revoke' );
    if ( typeof w.oaiq === 'function' ) w.oaiq( 'consent', false );
    if ( w.__wcAdPixelsLoaded || previous?.status === 'granted' ) {
      clearAdCookies();
      window.dispatchEvent( new CustomEvent( CONSENT_CHANGE_EVENT, { detail: status } ) );
      window.location.reload();
      return record;
    }
  }
  window.dispatchEvent( new CustomEvent( CONSENT_CHANGE_EVENT, { detail: status } ) );
  return record;
}

export function openConsentSettings (): void {
  if ( typeof window !== 'undefined' ) window.dispatchEvent( new Event( CONSENT_OPEN_EVENT ) );
}
