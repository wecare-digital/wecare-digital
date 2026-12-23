/**
 * Visitor cookie-consent state: one place for the storage contract, the untracked-route list and
 * the code that applies a choice to the trackers loaded by src/pages/_document.tsx.
 *
 * The choice is stored first-party in localStorage only (no PII, never sent to a server):
 *   { v: CONSENT_VERSION, t: <ISO timestamp>, analytics: boolean, advertising: boolean }
 * Bump CONSENT_VERSION when the categories or their wording change; a stored record with another
 * version is ignored and the banner asks again.
 *
 * _document.tsx reads the same record in an inline script BEFORE any tracker, so returning visitors
 * are applied synchronously on load (Consent Mode update, then the Meta and OpenAI loaders).
 */
export const CONSENT_STORAGE_KEY = 'wc-consent';
export const CONSENT_VERSION = 1;
/** Window event that re-opens the banner on its preferences view (privacy page link, banner). */
export const CONSENT_OPEN_EVENT = 'wc:open-consent';
/**
 * Routes that load no GTM, Meta Pixel or OpenAI pixel, with their sub-paths. Staff apps keep
 * Cognito tokens and customer data in the page; /auth and /vault are sign-in and file hand-off.
 * Shared by _document.tsx (decides whether trackers render) and the banner (never shown there).
 */
export const UNTRACKED_ROUTE_PREFIXES = [ '/workspace', '/ws', '/auth', '/vault' ] as const;
export const isUntrackedRoute = ( page: string ): boolean =>
  UNTRACKED_ROUTE_PREFIXES.some( ( prefix ) => page === prefix || page.startsWith( `${prefix}/` ) );
export interface ConsentChoice {
  v: number;
  t: string;
  analytics: boolean;
  advertising: boolean;
}
type Fn = ( ...args: unknown[] ) => void;
interface ConsentWindow extends Window {
  dataLayer?: unknown[];
  gtag?: Fn;
  fbq?: Fn;
  oaiq?: Fn & { __wcStub?: boolean };
  wcGrantAds?: () => void;
  __wcConsent?: ConsentChoice | null;
}
export const parseConsent = ( raw: string | null ): ConsentChoice | null => {
  if ( !raw ) return null;
  try {
    const r = JSON.parse( raw ) as Partial<ConsentChoice> | null;
    if ( r && r.v === CONSENT_VERSION && typeof r.t === 'string'
      && typeof r.analytics === 'boolean' && typeof r.advertising === 'boolean' ) return r as ConsentChoice;
  } catch { /* corrupt record counts as no choice */ }
  return null;
};
export const readConsent = (): ConsentChoice | null => {
  try { return parseConsent( window.localStorage.getItem( CONSENT_STORAGE_KEY ) ); } catch { return null; }
};
export const consentSignals = ( c: Pick<ConsentChoice, 'analytics' | 'advertising'> ) => ( {
  analytics_storage: c.analytics ? 'granted' : 'denied',
  ad_storage: c.advertising ? 'granted' : 'denied',
  ad_user_data: c.advertising ? 'granted' : 'denied',
  ad_personalization: c.advertising ? 'granted' : 'denied',
} );
/** Persist the choice and apply it to every tracker on the current page. Returns the stored record. */
export const saveConsent = ( choice: Pick<ConsentChoice, 'analytics' | 'advertising'> ): ConsentChoice => {
  const record: ConsentChoice = { v: CONSENT_VERSION, t: new Date().toISOString(), analytics: choice.analytics, advertising: choice.advertising };
  try { window.localStorage.setItem( CONSENT_STORAGE_KEY, JSON.stringify( record ) ); } catch { /* choice still applies to this page */ }
  applyConsent( record );
  return record;
};
export const applyConsent = ( c: ConsentChoice ): void => {
  const w = window as ConsentWindow;
  w.__wcConsent = c;
  w.dataLayer = w.dataLayer || [];
  if ( typeof w.gtag !== 'function' ) w.gtag = function () { w.dataLayer!.push( arguments ); };
  w.gtag( 'consent', 'update', consentSignals( c ) );
  w.dataLayer.push( { event: 'wc_consent_update', wc_consent: { analytics: c.analytics, advertising: c.advertising, version: c.v } } );
  if ( c.advertising ) {
    // First grant on this page loads the Meta and OpenAI loaders; a re-grant after a revoke only flips the switches.
    w.wcGrantAds?.();
    if ( typeof w.fbq === 'function' ) w.fbq( 'consent', 'grant' );
    if ( typeof w.oaiq === 'function' && !w.oaiq.__wcStub ) w.oaiq( 'consent', true );
  } else {
    if ( typeof w.fbq === 'function' ) w.fbq( 'consent', 'revoke' );
    if ( typeof w.oaiq === 'function' && !w.oaiq.__wcStub ) w.oaiq( 'consent', false );
  }
};
