import { API_BASE } from '../config/constants';
import { searchReference } from './searchReference';
import { withBrowserDeadline } from './browserDeadline';
export type TravelKind = 'search' | 'booking_request' | 'activity_search' | 'activity_request';
export type TravelRecord = {
  activitySearchId?: string;
  referenceId: string; flightSearchId?: string; product: 'flight' | 'activities'; kind: TravelKind; channel: 'website' | 'whatsapp';
  createdAt: string; status: string; route: string; dates: string; offerCount?: number; preference?: string;
  staffNote?: string; bookingReference?: string;
};
const KINDS: TravelKind[] = [ 'search', 'booking_request', 'activity_search', 'activity_request' ];
const text = ( value: unknown, max: number ) => typeof value === 'string' ? value.slice( 0, max ) : '';
/** Keeps only fields the Orders section displays. The server already limits rows to the verified owner. */
export function parseTravelRecords( body: unknown ): TravelRecord[] {
  const rows = ( body as { records?: unknown } )?.records;
  if ( !Array.isArray( rows ) ) return [];
  return rows.slice( 0, 50 ).flatMap( ( row: Record<string, unknown> | null ) => {
    const referenceId = searchReference( row?.referenceId );
    const kind = KINDS.includes( row?.kind as TravelKind ) ? row!.kind as TravelKind : undefined;
    const created = typeof row?.createdAt === 'string' && Number.isFinite( Date.parse( row.createdAt ) ) ? row.createdAt : '';
    if ( !row || !referenceId || !kind || !created ) return [];
    const itinerary = ( row.itinerary || {} ) as Record<string, unknown>;
    const criteria = ( row.criteria || {} ) as Record<string, unknown>;
    const activity = kind === 'activity_search' || kind === 'activity_request';
    return [ {
      referenceId, kind, product: activity ? 'activities' as const : 'flight' as const, createdAt: created, status: text( row.status, 24 ),
      channel: row.channel === 'whatsapp' ? 'whatsapp' as const : 'website' as const,
      flightSearchId: searchReference( row.flightSearchId ),
      activitySearchId: searchReference( row.activitySearchId ),
      route: activity ? text( criteria.place, 80 ).replace( /^[a-z]+:/, '' )
        : [ text( itinerary.origins, 40 ), text( itinerary.destinations, 40 ) ].filter( Boolean ).join( ' → ' ),
      dates: activity ? [ text( criteria.interest, 40 ), text( criteria.travelerType, 12 ) ].filter( Boolean ).join( ' · ' )
        : text( itinerary.dates, 80 ).replace( /,/g, ' · ' ),
      offerCount: typeof row.offerCount === 'number' ? row.offerCount : undefined,
      preference: text( row.preference, 60 ) || undefined,
      staffNote: text( row.staffNote, 500 ) || undefined,
      bookingReference: /^[A-Za-z0-9][A-Za-z0-9 /-]{2,31}$/.test( text( row.bookingReference, 32 ) ) ? text( row.bookingReference, 32 ) : undefined,
    } ];
  } );
}
const CURSOR = /^[0-9T:+.\-]{20,40}#[a-f0-9-]{36}$/;
export type TravelPage = { records: TravelRecord[]; nextCursor?: string };
/** Only a cursor the server could have issued is passed back as `before`. */
export function parseTravelPage( body: unknown ): TravelPage {
  const cursor = ( body as { nextCursor?: unknown } )?.nextCursor;
  return { records: parseTravelRecords( body ), nextCursor: typeof cursor === 'string' && CURSOR.test( cursor ) ? cursor : undefined };
}
export type TravelProduct = TravelRecord['product'];
/** `product` is filtered by the server, so a page is never emptied by a client-side filter. */
export async function fetchTravelPage( accessToken: string, before = '', product?: TravelProduct ): Promise<TravelPage & { ok: boolean }> {
  try {
    return await withBrowserDeadline( async signal => {
      const params = new URLSearchParams();
      if ( before && CURSOR.test( before ) ) params.set( 'before', before );
      if ( product === 'flight' || product === 'activities' ) params.set( 'product', product );
      const query = params.toString() ? `?${ params }` : '';
      const response = await fetch( `${ API_BASE }/travel/my-records${ query }`, { cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${ accessToken }` } } );
      return response.ok ? { ...parseTravelPage( await response.json() ), ok: true } : { records: [], ok: false };
    }, 15000 );
  } catch { return { records: [], ok: false }; }
}
export async function fetchTravelRecords( accessToken: string ): Promise<TravelRecord[]> {
  return ( await fetchTravelPage( accessToken ) ).records;
}
