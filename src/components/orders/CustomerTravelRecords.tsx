import React, { useEffect, useState } from 'react';
import { fetchTravelRecords, type TravelRecord } from '../../lib/customerTravelRecords';
const STATUS: Record<string, string> = { results: 'Results shown', no_results: 'No fares found', requested: 'Request received' };
/** The signed-in customer's own flight searches and booking requests. Renders nothing when there are none. */
export default function CustomerTravelRecords ( { token }: { token: string } ): React.ReactElement | null {
  const [ loaded, setLoaded ] = useState<{ token: string; rows: TravelRecord[] }>();
  useEffect( () => {
    if ( !token ) return undefined;
    let current = true;
    void fetchTravelRecords( token ).then( rows => { if ( current ) setLoaded( { token, rows } ); } );
    return () => { current = false; };
  }, [ token ] );
  const rows = loaded?.token === token ? loaded.rows : [];
  if ( rows.length === 0 ) return null;
  return <details className="ord-trips">
    <summary>Flight searches and booking requests</summary>
    <ul>
      { rows.map( row => <li key={ row.referenceId }>
        <div className="ord-trip-head">
          <strong data-wc-no-translate>{ row.referenceId }</strong>
          <span>{ row.kind === 'booking_request' ? 'Booking request' : 'Flight search' } · { STATUS[ row.status ] || 'Status unavailable' }</span>
        </div>
        { row.route && <div>{ row.route }{ row.dates ? ' · ' + row.dates : '' }</div> }
        { row.kind === 'booking_request' && row.flightSearchId && <div>Flight search ID: <span data-wc-no-translate>{ row.flightSearchId }</span></div> }
        <div>{ row.channel === 'whatsapp' ? 'WhatsApp' : 'Website' } · <time dateTime={ row.createdAt }>{ new Date( row.createdAt ).toLocaleString( [], { dateStyle: 'medium', timeStyle: 'short' } ) }</time></div>
      </li> ) }
    </ul>
    <style jsx>{`
      .ord-trips{max-inline-size:100%;overflow-wrap:anywhere;color:var(--public-text);font-size:var(--public-supporting-size)}
      summary{cursor:pointer;color:var(--public-brand-green);font-weight:600;text-decoration:underline;text-underline-offset:3px;min-block-size:44px;display:flex;align-items:center}
      ul{list-style:none;margin:0;padding:0}
      li{padding:10px 0;border-block-start:1px solid var(--public-hairline)}
      .ord-trip-head{display:flex;flex-wrap:wrap;gap:4px 10px;align-items:baseline}
    `}</style>
  </details>;
}
