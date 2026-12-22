import type { ParsedFlightQuery } from './parseQuery';
import { withBrowserDeadline } from '../../lib/browserDeadline.ts';

export type FlightIntent = ParsedFlightQuery & { infantSeats?: number; review?: boolean; checkInfant?: boolean };

interface Reply {
  trip: 'One-way' | 'Return' | 'Multi-city';
  legs: [string, string, string][];
  pax: Record<string, string>;
  filters: Pick<ParsedFlightQuery, 'airlines' | 'times' | 'nonstop' | 'maxPrice'>;
  assisted: boolean;
  checkInfant: boolean;
}

/** Keep the local parser for offline use and website-specific syntax. */
export async function sharedIntent( endpoint: string, text: string, local: ParsedFlightQuery ): Promise<FlightIntent> {
  if ( /@|https?:|(?:\d[\s().+-]*){10}/i.test( text ) ) return { ...local, review: true };
  try {
    const data = await withBrowserDeadline( async signal => {
      const response = await fetch( endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify( { text } ), signal,
      } );
      return response.ok ? await response.json() as Reply : null;
    }, 5000 );
    if ( !data || !Array.isArray( data.legs ) || !data.legs.length || data.legs.length > 6 ) return local;
    if ( ![ 'One-way', 'Return', 'Multi-city' ].includes( data.trip ) ) return local;
    const trip = ( { 'One-way': 'oneway', Return: 'return', 'Multi-city': 'multi' } as const )[ data.trip ];
    if ( !trip || ( trip === 'oneway' && data.legs.length !== 1 ) ||
      ( trip === 'return' && data.legs.length !== 2 ) || ( trip === 'multi' && data.legs.length < 2 ) ||
      data.legs.some( leg => !Array.isArray( leg ) || leg.length !== 3 ||
        leg.some( value => typeof value !== 'string' ) ) || !data.pax || typeof data.pax !== 'object' ) return local;
    const legs = data.legs.slice( 0, trip === 'return' ? 1 : 6 ).map( ( [ from, to, date ] ) => ( { from, to, date } ) );
    const sameRoute = trip === local.trip && legs.length === local.legs.length && legs.every( ( leg, i ) =>
      leg.from.toLowerCase() === local.legs[ i ].from.toLowerCase() && leg.to.toLowerCase() === local.legs[ i ].to.toLowerCase() );
    if ( sameRoute ) legs.forEach( ( leg, i ) => { leg.date ||= local.legs[ i ].date; } );
    const returnDate = trip === 'return' ? data.legs[ 1 ][ 2 ] || ( sameRoute ? local.returnDate : '' ) : '';
    const missing = new Set<string>();
    for ( const leg of legs ) {
      if ( !leg.from ) missing.add( 'From' );
      if ( !leg.to ) missing.add( 'To' );
      if ( !leg.date ) missing.add( 'Depart date' );
    }
    if ( trip === 'return' && !returnDate ) missing.add( 'Return date' );
    const pax = data.pax;
    return {
      ...local, ...data.filters, trip, legs, returnDate, missing: [ ...missing ],
      adults: pax.adults === undefined ? local.adults : Number( pax.adults ),
      children: pax.children === undefined ? local.children : Number( pax.children ),
      infants: pax.infants === undefined && pax.infant_seats === undefined ? local.infants : Number( pax.infants ?? 0 ),
      infantSeats: pax.infant_seats === undefined && pax.infants === undefined ? undefined : Number( pax.infant_seats ?? 0 ),
      cabin: ( pax.cabin?.toUpperCase().replace( ' ', '_' ) as ParsedFlightQuery['cabin'] ) ?? local.cabin,
      checkInfant: data.checkInfant, review: data.assisted,
    };
  } catch {
    return local;
  }
}
