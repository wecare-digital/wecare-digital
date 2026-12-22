import { API_BASE } from '../config/constants';
import { searchReference } from './searchReference';
import { withBrowserDeadline } from './browserDeadline';
export type TravelRecord = {
  referenceId: string; flightSearchId?: string; kind: 'search' | 'booking_request'; channel: 'website' | 'whatsapp';
  createdAt: string; status: string; route: string; dates: string; offerCount?: number; preference?: string;
};
const text = ( value: unknown, max: number ) => typeof value === 'string' ? value.slice( 0, max ) : '';
/** Keeps only fields the Orders section displays. The server already limits rows to the verified owner. */
export function parseTravelRecords( body: unknown ): TravelRecord[] {
  const rows = ( body as { records?: unknown } )?.records;
  if ( !Array.isArray( rows ) ) return [];
  return rows.slice( 0, 50 ).flatMap( ( row: Record<string, unknown> | null ) => {
    const referenceId = searchReference( row?.referenceId );
    const kind = row?.kind === 'search' || row?.kind === 'booking_request' ? row.kind : undefined;
    const created = typeof row?.createdAt === 'string' && Number.isFinite( Date.parse( row.createdAt ) ) ? row.createdAt : '';
    if ( !row || !referenceId || !kind || !created ) return [];
    const itinerary = ( row.itinerary || {} ) as Record<string, unknown>;
    return [ {
      referenceId, kind, createdAt: created, status: text( row.status, 24 ),
      channel: row.channel === 'whatsapp' ? 'whatsapp' as const : 'website' as const,
      flightSearchId: searchReference( row.flightSearchId ),
      route: [ text( itinerary.origins, 40 ), text( itinerary.destinations, 40 ) ].filter( Boolean ).join( ' → ' ),
      dates: text( itinerary.dates, 80 ).replace( /,/g, ' · ' ),
      offerCount: typeof row.offerCount === 'number' ? row.offerCount : undefined,
      preference: text( row.preference, 60 ) || undefined,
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
export async function fetchTravelPage( accessToken: string, before = '' ): Promise<TravelPage & { ok: boolean }> {
  try {
    return await withBrowserDeadline( async signal => {
      const query = before && CURSOR.test( before ) ? `?before=${ encodeURIComponent( before ) }` : '';
      const response = await fetch( `${ API_BASE }/travel/my-records${ query }`, { cache: 'no-store', signal,
        headers: { Authorization: `Bearer ${ accessToken }` } } );
      return response.ok ? { ...parseTravelPage( await response.json() ), ok: true } : { records: [], ok: false };
    }, 15000 );
  } catch { return { records: [], ok: false }; }
}
export async function fetchTravelRecords( accessToken: string ): Promise<TravelRecord[]> {
  return ( await fetchTravelPage( accessToken ) ).records;
}
