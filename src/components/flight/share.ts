import type { Offer } from './types';
/**
 * Pure helpers for "Send these results to WhatsApp" (docs/design/travel-whatsapp-share.md).
 *
 * The page only offers the feature when GET /travel/share/status says enabled. The consent
 * strings below are the single copy shown on the page; the Lambda (travel-share/handler.py)
 * holds the same strings and stores its own copy with each record. A contract test keeps the
 * two files identical, so changing one without the other fails the check.
 * No prices, no phone numbers and no free text travel in the request: only validated search fields.
 */
export const SHARE_WA_CONSENT_VERSION = 'TRAVEL-SHARE-WA-consent-v1';
export const SHARE_WA_CONSENT_TEXT = 'Send this search summary to my WhatsApp number. I confirm this number is mine. No prices are sent.';
export const SHARE_CRM_CONSENT_VERSION = 'TRAVEL-SHARE-CRM-consent-v1';
export const SHARE_CRM_CONSENT_TEXT = 'Let WECARE.DIGITAL keep this search summary with my number and contact me about this trip.';

export interface ShareLeg { from: string; to: string; date: string }
/** The search the visible results came from, reduced to codes and counts. */
export interface ShareSearch {
  trip: 'oneway' | 'return' | 'multi';
  legs: ShareLeg[];
  returnDate: string;
  adults: number;
  children: number;
  infants: number;
  infantSeats: number;
  cabin: string;
}
export interface ShareStatus { enabled: boolean; crm: boolean }

const IATA = /^[A-Z]{3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CABINS = new Set( [ 'ECONOMY', 'PREMIUM_ECONOMY', 'BUSINESS', 'FIRST' ] );

/** Anything but an explicit `enabled: true` hides the feature, including network or shape errors. */
export function parseShareStatus ( value: unknown ): ShareStatus {
  const body = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const enabled = body.enabled === true;
  return { enabled, crm: enabled && body.crm === true };
}

/** The request body for POST /travel/share, or null when the search is incomplete. Never includes a phone or price. */
export function buildShareBody ( search: ShareSearch, crm = false ): Record<string, unknown> | null {
  const legs = search.legs.map( leg => ( {
    from: leg.from.replace( '+', '' ).toUpperCase(), to: leg.to.replace( '+', '' ).toUpperCase(), date: leg.date,
  } ) );
  if ( !legs.length || legs.some( leg => !IATA.test( leg.from ) || !IATA.test( leg.to ) || !DATE.test( leg.date ) ) ) return null;
  if ( search.trip === 'return' && !DATE.test( search.returnDate ) ) return null;
  if ( !CABINS.has( search.cabin ) ) return null;
  const body: Record<string, unknown> = {
    trip: search.trip,
    legs,
    adults: search.adults, children: search.children, infants: search.infants, infantSeats: search.infantSeats,
    cabin: search.cabin,
    consentVersion: SHARE_WA_CONSENT_VERSION, whatsappConsent: true,
  };
  if ( search.trip === 'return' ) body.returnDate = search.returnDate;
  if ( crm ) { body.crmConsentVersion = SHARE_CRM_CONSENT_VERSION; body.crmConsent = true; }
  return body;
}

/** Customer-facing text for a refused or failed send. */
export function shareErrorText ( status: number, error: unknown ): string {
  if ( status === 401 ) return 'Verify your WhatsApp number again to send this.';
  if ( status === 429 ) return 'You have reached today\'s limit for sending search summaries. Try again tomorrow.';
  if ( status === 503 ) return 'Sending is paused for a moment. Try again shortly.';
  if ( status === 404 ) return 'Sending to WhatsApp is not available right now.';
  if ( status === 400 && error === 'consent_required' ) return 'Tick the box to confirm before sending.';
  if ( status === 502 ) return 'We could not send the message. Try again.';
  return 'We could not send this. Check your connection and try again.';
}

/** Text for a visitor-initiated WhatsApp share. Nothing is sent or stored by WECARE.DIGITAL:
 * the link opens the visitor's own WhatsApp and they choose the recipient. Times are read from
 * the strings as returned (airport-local), never through Date. */
export function shareText( offers: Offer[], airlines: Record<string, string>, pageUrl: string, money: ( v?: number, c?: string ) => string ): string {
  const lines = offers.slice( 0, 3 ).map( offer => {
    const bounds = ( offer.bounds || [] ).map( bound => {
      const flights = bound.flights || [];
      const first = flights[ 0 ]; const last = flights[ flights.length - 1 ];
      if ( !first || !last ) return '';
      const day = ( first.departs_at || '' ).slice( 5, 10 ).split( '-' ).reverse().join( '/' );
      return `${ first.origin?.airport }→${ last.destination?.airport } ${ day } ${ ( first.departs_at || '' ).slice( 11, 16 ) }`;
    } ).filter( Boolean ).join( ', ' );
    const code = ( offer.merchant || '' ).toUpperCase();
    return `• ${ bounds } · ${ airlines[ code ] || code } · ${ money( offer.fare?.itinerary_price?.total_fare, offer.fare?.currency ) }`;
  } );
  return [ 'Flights I found:', ...lines, 'Fares can change; booking happens on the airline\'s site.', pageUrl ].join( '\n' );
}
export const whatsappShareUrl = ( text: string ) => `https://wa.me/?text=${ encodeURIComponent( text ) }`;
