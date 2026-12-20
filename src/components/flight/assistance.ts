import type { Offer } from './types';
import type { ShareSearch } from './share';

export const tripLabel = { oneway: 'One-way', return: 'Round trip', multi: 'Multi-city' };

export function assistanceSummary( offer: Offer, search: ShareSearch ) {
  const routes = ( offer.bounds || [] ).map( bound => ( bound.flights || [] ).map( f =>
    [ ( f.departs_at || '' ).slice( 0, 16 ).replace( 'T', ' ' ), f.origin?.airport, '→', f.destination?.airport,
      ( f.marketing_airline || '' ) + ( f.flight_number || '' ) ].join( ' ' )
  ).join( ' · ' ) );
  return [ tripLabel[ search.trip ], ...routes, search.cabin.replace( /_/g, ' ' ),
    ...[ [ search.adults, 'Adults' ], [ search.children, 'Children' ], [ search.infants, 'Lap infants' ],
      [ search.infantSeats, 'Infants with seats' ] ].filter( ( [ n ] ) => n ).map( ( [ n, label ] ) => label + ' ' + n ),
  ].join( '\n' );
}
