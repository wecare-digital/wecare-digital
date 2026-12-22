import { parseSearchToken, type LinkedSearch } from './link.ts';
import type { ShareSearch } from './share';

const KEY = 'wecare.flight.pendingSearch.v1';
const TRIPS = { oneway: 'o', return: 'r', multi: 'm' } as const;
const CABINS: Record<string, string> = { ECONOMY: 'E', PREMIUM_ECONOMY: 'P', BUSINESS: 'B', FIRST: 'F' };
const airport = ( code: string ) => code.endsWith( '+' ) ? code.slice( 0, -1 ).toLowerCase() : code.toUpperCase();

/** Only the itinerary is preserved; never the prompt, profile, token, or reference ID. */
export function encodeFlightResume( search: ShareSearch ): string | null {
  const legs = [ ...search.legs ];
  if ( search.trip === 'return' && legs.length === 1 ) legs.push( { from: legs[0].to, to: legs[0].from, date: search.returnDate } );
  const cabin = CABINS[ search.cabin ];
  const value = [ TRIPS[ search.trip ], legs.map( leg => [ airport( leg.from ), airport( leg.to ), leg.date.replace( /-/g, '' ) ].join( '-' ) ).join( '_' ),
    [ search.adults, search.children, search.infants, search.infantSeats ].join( '.' ), cabin ].join( '~' );
  return parseSearchToken( value ) ? value : null;
}

export function saveFlightResume( search: ShareSearch, currency: string ): void {
  try {
    const token = encodeFlightResume( search );
    sessionStorage.removeItem( KEY );
    if ( token ) sessionStorage.setItem( KEY, JSON.stringify( { token, currency, at: Date.now() } ) );
  } catch { /* Storage blocked: return to manual form entry after sign-in. */ }
}

export function takeFlightResume(): { search: LinkedSearch; currency: string } | null {
  try {
    const raw = sessionStorage.getItem( KEY );
    sessionStorage.removeItem( KEY );
    if ( !raw || raw.length > 500 ) return null;
    const item = JSON.parse( raw );
    const age = typeof item?.at === 'number' ? Date.now() - item.at : NaN;
    const search = parseSearchToken( typeof item.token === 'string' ? item.token : null );
    if ( !search || !Number.isFinite( age ) || age < 0 || age > 30 * 60 * 1000 || !/^[A-Z]{3}$/.test( item.currency ) ) return null;
    return { search, currency: item.currency };
  } catch { return null; }
}
