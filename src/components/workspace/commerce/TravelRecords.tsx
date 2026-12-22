import React, { useEffect, useState } from 'react';
import { API_BASE } from '../../../config/constants';
import { apiCallResult, listFlowSubmissionsResult } from '../../../api/client';
import { searchReference } from '../../../lib/searchReference';
import Link from 'next/link';
import Button from '../../ui/Button';

type Kind = 'search' | 'booking_request';
type RecordRow = { referenceId: string; flightSearchId?: string; kind: Kind; channel: string; status: string;
  createdAt: string; itinerary?: Record<string, string>; offerCount?: number; preference?: string };
type RecordPage = { records: RecordRow[]; nextCursor?: string };
type Props = { kind?: Kind; searchId?: string; customerId?: string; contactId?: string; phone?: string };
type Load = { key: string; rows: RecordRow[]; next?: string; errors: string[] };
const flightCode = 'WD-F009-FLIGHT';

/** Staff-authenticated records only. WA history uses the existing submission API and exact contact link. */
export default function TravelRecords( { kind, searchId, customerId, contactId, phone }: Props ) {
  const [ page, setPage ] = useState<Load | null>( null );
  const [ before, setBefore ] = useState( '' );
  const [ revision, setRevision ] = useState( 0 );
  const key = JSON.stringify( [kind, customerId, contactId, phone, before, revision] );
  useEffect( () => {
    let cancelled = false;
    const run = async () => {
      const query = new URLSearchParams();
      if ( kind ) query.set( 'kind', kind );
      if ( customerId ) query.set( 'customerId', customerId );
      if ( before ) query.set( 'before', before );
      const errors: string[] = [];
      const rows: RecordRow[] = [];
      let next: string | undefined;
      if ( customerId || !contactId ) {
        const result = await apiCallResult<RecordPage>( `${ API_BASE }/travel/staff-records?${ query }` );
        if ( result.ok ) { rows.push( ...result.data.records ); next = result.data.nextCursor; }
        else errors.push( 'Shared travel records could not be loaded.' );
      }
      if ( !before && kind !== 'booking_request' && ( contactId ? !!phone : !customerId ) ) {
        const wa = await listFlowSubmissionsResult( { flowCode: flightCode, phone, limit: 50 } );
        if ( wa.ok ) for ( const row of wa.data.submissions ) {
          if ( contactId && row.contactId !== contactId ) continue;
          let body: Record<string, unknown> = {};
          try { body = JSON.parse( row.formData || '{}' ); } catch { /* historical malformed payload */ }
          const referenceId = searchReference( body?.flightSearchId );
          if ( !referenceId ) continue;
          if ( !body || typeof body !== 'object' ) continue;
          const itinerary: Record<string, string> = {};
          if ( Array.isArray( body.legs ) ) for ( const [i, leg] of body.legs.entries() ) {
            if ( Array.isArray( leg ) && leg.length === 3 && leg.every( x => typeof x === 'string' ) )
              itinerary[`Leg ${ i + 1 }`] = `${ leg[0] } → ${ leg[1] } · ${ leg[2] }`;
          }
          for ( let i = 1; i <= 6; i++ ) {
            const from = body[`from_${ i }`], to = body[`to_${ i }`], date = body[`date_${ i }`];
            if ( typeof from === 'string' && typeof to === 'string' && typeof date === 'string' )
              itinerary[`Leg ${ i }`] = `${ from } → ${ to } · ${ date }`;
          }
          if ( rows.some( item => item.referenceId === referenceId ) ) continue;
          const created = new Date( row.createdAt * 1000 );
          if ( !Number.isFinite( created.getTime() ) ) continue;
          rows.push( { referenceId, kind: 'search', channel: 'whatsapp', status: row.status || 'submitted',
            createdAt: created.toISOString(), itinerary } );
        } else errors.push( 'WhatsApp search submissions could not be loaded.' );
      }
      const unique = Array.from( new Map( rows.map( row => [row.referenceId, row] ) ).values() );
      unique.sort( (a,b) => b.createdAt.localeCompare( a.createdAt ) );
      if ( !cancelled ) setPage( { key, rows: unique, next, errors } );
    };
    void run().catch( () => { if ( !cancelled ) setPage( { key, rows: [], errors: ['Could not load travel records.'] } ); } );
    return () => { cancelled = true; };
  }, [ kind, customerId, contactId, phone, before, key ] );
  const loaded = page?.key === key ? page : null;
  const current = loaded && searchId ? { ...loaded, rows: loaded.rows.filter( row => row.flightSearchId === searchId ) } : loaded;
  return <section aria-label="Travel records" className="travel-records">
    <h3>{ kind === 'search' ? 'Flight searches' : kind === 'booking_request' ? 'Booking requests' : 'Customer travel history' }</h3>
    { !current ? <p role="status">Loading travel records…</p> : <>
      { current.errors.map( error => <p role="status" key={ error }>{ error }</p> ) }
      { !current.rows.length && !current.errors.length && <p>No matching records{ searchId && current.next ? ' on this page' : '' }.</p> }
      { current.rows.map( row => <article key={ row.referenceId }>
        <strong>{ row.kind === 'search' ? 'Flight search' : 'Booking request' }</strong>
        <span>{ row.channel } · { row.status } · { new Date(row.createdAt).toLocaleString('en-IN') }</span>
        <code>{ row.referenceId }</code>
        { row.kind === 'search' && row.channel !== 'whatsapp' && <Link href={ `/ws/commerce?view=bookings&search=${ row.referenceId }` }>Booking requests for this search</Link> }
        { row.flightSearchId && <span>Flight search ID: { row.flightSearchId }</span> }
        { row.itinerary?.origins && <span>{ row.itinerary.origins } → { row.itinerary.destinations } · { row.itinerary.dates }</span> }
        { Object.entries(row.itinerary || {}).filter(([name]) => name.startsWith('Leg ')).map(([name,value]) => <span key={name}>{value}</span>) }
        { row.preference && <span>{ row.preference }</span> }
      </article> ) }
      <p><Button variant="secondary" size="sm" onClick={ () => { setBefore(''); setRevision(n => n+1); } }>Refresh</Button>{ current.next && <Button variant="secondary" size="sm" onClick={ () => setBefore(current.next || '') }>Older shared records</Button> }</p>
    </> }
    <style jsx>{`
      .travel-records{display:grid;gap:12px;min-width:0}.travel-records h3,.travel-records p{margin:0}
      article{display:grid;gap:6px;border:1px solid var(--border);padding:14px;border-radius:10px;min-width:0}
      article code{user-select:all}
      article span,article code{overflow-wrap:anywhere;font-size:var(--text-sm)}
    `}</style>
  </section>;
}
