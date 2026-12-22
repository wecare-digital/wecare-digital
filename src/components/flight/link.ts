/** Reads the `?s=` search token that the WhatsApp share message links back with.
 * Format (built by amplify/functions/core/travel-share/handler.py):
 *   <trip o|r|m>~<FROM-TO-YYYYMMDD legs joined by _>~<adults.children.infants.infantSeats>~<cabin E|P|B|F>
 * Codes: upper case as before; lower case means one specific airport and comes back as "LCY+".
 * A return trip carries both legs; the page keeps the outbound leg and a return date.
 * Pure: no network, no storage. Anything malformed returns null and the page stays empty. */
import type { TripType } from './types';
export interface LinkedSearch {
  trip: TripType;
  legs: { from: string; to: string; date: string }[];
  returnDate: string;
  adults: number; children: number; infants: number; infantSeats: number;
  cabin: 'ECONOMY' | 'PREMIUM_ECONOMY' | 'BUSINESS' | 'FIRST';
}
const TRIPS: Record<string, TripType> = { o: 'oneway', r: 'return', m: 'multi' };
const CABINS: Record<string, LinkedSearch[ 'cabin' ]> = { E: 'ECONOMY', P: 'PREMIUM_ECONOMY', B: 'BUSINESS', F: 'FIRST' };
/** A real calendar day: rejects month 13, day 00 and 31 February that a string compare would accept. */
function realDate( y: string, m: string, d: string ): boolean {
  const probe = new Date( Date.UTC( Number( y ), Number( m ) - 1, Number( d ) ) );
  return probe.getUTCFullYear() === Number( y ) && probe.getUTCMonth() === Number( m ) - 1 && probe.getUTCDate() === Number( d );
}
// Upper case = city or airport as picked before; lower case = that one airport (old links stay valid).
const LEG = /^([A-Z]{3}|[a-z]{3})-([A-Z]{3}|[a-z]{3})-([0-9]{4})([0-9]{2})([0-9]{2})$/;
const place = ( c: string ) => ( c === c.toLowerCase() ? c.toUpperCase() + '+' : c );
export function parseSearchToken( raw: string | null | undefined ): LinkedSearch | null {
  const text = ( raw || '' ).trim();
  if ( !text || text.length > 200 ) return null;
  const parts = text.split( '~' );
  if ( parts.length !== 4 ) return null;
  if ( !Object.prototype.hasOwnProperty.call( TRIPS, parts[ 0 ] ) || !Object.prototype.hasOwnProperty.call( CABINS, parts[ 3 ] ) ) return null;
  const trip = TRIPS[ parts[ 0 ] ];
  const cabin = CABINS[ parts[ 3 ] ];
  const pax = parts[ 2 ].split( '.' ).map( n => ( /^[0-9]$/.test( n ) ? Number( n ) : NaN ) );
  if ( !trip || !cabin || pax.length !== 4 || pax.some( n => !Number.isFinite( n ) ) ) return null;
  const legs: LinkedSearch[ 'legs' ] = [];
  for ( const item of parts[ 1 ].split( '_' ) ) {
    const m = LEG.exec( item );
    if ( !m || m[ 1 ].toUpperCase() === m[ 2 ].toUpperCase() || !realDate( m[ 3 ], m[ 4 ], m[ 5 ] ) ) return null;
    const date = `${ m[ 3 ] }-${ m[ 4 ] }-${ m[ 5 ] }`;
    if ( legs.length && date < legs[ legs.length - 1 ].date ) return null;
    legs.push( { from: place( m[ 1 ] ), to: place( m[ 2 ] ), date } );
  }
  if ( !legs.length || legs.length > 6 ) return null;
  if ( trip === 'oneway' && legs.length !== 1 ) return null;
  if ( trip === 'return' && ( legs.length !== 2 || legs[ 1 ].from !== legs[ 0 ].to || legs[ 1 ].to !== legs[ 0 ].from ) ) return null;
  if ( trip === 'multi' && legs.length < 2 ) return null;
  const [ adults, children, infants, infantSeats ] = pax;
  if ( adults + children < 1 || adults + children + infantSeats > 9 || infants + infantSeats > adults ) return null;
  return {
    trip,
    legs: trip === 'return' ? [ legs[ 0 ] ] : legs,
    returnDate: trip === 'return' ? legs[ 1 ].date : '',
    adults, children, infants, infantSeats, cabin,
  };
}
/** True when every date is today or later (local date, YYYY-MM-DD compare). */
export function datesStillValid( search: LinkedSearch, today: string ): boolean {
  return [ ...search.legs.map( l => l.date ), search.returnDate ].filter( Boolean ).every( d => d >= today );
}
