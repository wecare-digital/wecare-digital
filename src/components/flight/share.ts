import type { Offer } from './types';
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
