import React, { useEffect, useState } from 'react';
import Button from '../ui/Button';
import { fetchTravelPage, type TravelRecord } from '../../lib/customerTravelRecords';
const STATUS: Record<string, string> = { results: 'Results shown', no_results: 'No results found', requested: 'Request received',
  in_progress: 'In progress', booked: 'Booked', cancelled: 'Cancelled' };
const LABEL: Record<TravelRecord['kind'], string> = { search: 'Flight search', booking_request: 'Booking request',
  activity_search: 'Activity search', activity_request: 'Activity request' };
/** The signed-in customer's own flight and activity searches and requests. Renders nothing when there are none. */
export default function CustomerTravelRecords ( { token }: { token: string } ): React.ReactElement | null {
  const [ loaded, setLoaded ] = useState<{ token: string; rows: TravelRecord[]; next?: string }>();
  const [ busy, setBusy ] = useState( false );
  useEffect( () => {
    if ( !token ) return undefined;
    let current = true;
    void fetchTravelPage( token ).then( page => { if ( current ) setLoaded( { token, rows: page.records, next: page.nextCursor } ); } );
    return () => { current = false; };
  }, [ token ] );
  const more = async ( cursor: string ) => {
    if ( busy ) return;
    setBusy( true );
    const page = await fetchTravelPage( token, cursor );
    setBusy( false );
    if ( !page.ok ) return;
    setLoaded( prev => {
      if ( !prev || prev.token !== token ) return prev;
      const seen = new Set( prev.rows.map( row => row.referenceId ) );
      return { token, rows: [ ...prev.rows, ...page.records.filter( row => !seen.has( row.referenceId ) ) ], next: page.nextCursor };
    } );
  };
  const rows = loaded?.token === token ? loaded.rows : [];
  const next = loaded?.token === token ? loaded.next : undefined;
  if ( rows.length === 0 ) return null;
  return <details className="ord-trips">
    <summary>Travel searches and requests</summary>
    <ul>
      { rows.map( row => <li key={ row.referenceId }>
        <div className="ord-trip-head">
          <strong className="ord-trip-id" data-wc-no-translate>{ row.referenceId }</strong>
          <span>{ LABEL[ row.kind ] } · { STATUS[ row.status ] || 'Status unavailable' }</span>
        </div>
        { row.route && <div>{ row.route }{ row.dates ? ' · ' + row.dates : '' }</div> }
        { row.kind === 'booking_request' && row.flightSearchId && <div>Flight search ID: <span className="ord-trip-id" data-wc-no-translate>{ row.flightSearchId }</span></div> }
        { row.kind === 'activity_request' && row.activitySearchId && <div>Activity search ID: <span className="ord-trip-id" data-wc-no-translate>{ row.activitySearchId }</span></div> }
        { row.bookingReference && <div>Booking reference: <span className="ord-trip-id" data-wc-no-translate>{ row.bookingReference }</span></div> }
        { row.staffNote && <div className="ord-trip-note">{ row.staffNote }</div> }
        <div>{ row.channel === 'whatsapp' ? 'WhatsApp' : 'Website' } · <time dateTime={ row.createdAt }>{ new Date( row.createdAt ).toLocaleString( [], { dateStyle: 'medium', timeStyle: 'short' } ) }</time></div>
      </li> ) }
    </ul>
    { next && <Button variant="secondary" size="sm" disabled={ busy } onClick={ () => void more( next ) }>Show more</Button> }
    <style jsx>{`
      .ord-trips{max-inline-size:100%;overflow-wrap:anywhere;color:var(--public-text);font-size:var(--public-supporting-size)}
      summary{cursor:pointer;color:var(--public-brand-green);font-weight:600;text-decoration:underline;text-underline-offset:3px;min-block-size:44px;display:flex;align-items:center}
      ul{list-style:none;margin:0;padding:0}
      li{padding:10px 0;border-block-start:1px solid var(--public-hairline)}
      .ord-trip-id{user-select:all;overflow-wrap:anywhere}
      .ord-trip-note{white-space:pre-line}
      .ord-trip-head{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
    `}</style>
  </details>;
}
