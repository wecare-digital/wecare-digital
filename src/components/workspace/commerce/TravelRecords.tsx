import React, { useEffect, useState } from 'react';
import { API_BASE } from '../../../config/constants';
import { apiCallResult, listFlowSubmissionsResult } from '../../../api/client';
import { searchReference } from '../../../lib/searchReference';
import Link from 'next/link';
import Button from '../../ui/Button';
import Select from '../../ui/Select';
import { useInlineNotice } from '../../../hooks/useInlineNotice';

type Kind = 'search' | 'booking_request' | 'activity_search' | 'activity_request';
type RecordRow = { referenceId: string; flightSearchId?: string; activitySearchId?: string; product?: string; criteria?: Record<string, string>; selection?: { title?: string; displayPrice?: string }; kind: Kind; channel: string; status: string;
  createdAt: string; itinerary?: Record<string, string>; offerCount?: number; preference?: string;
  staffNote?: string; bookingReference?: string };
type RecordPage = { records: RecordRow[]; nextCursor?: string };
type Product = 'flight' | 'activities';
type Props = { kind?: Kind; product?: Product; searchId?: string; customerId?: string; contactId?: string; phone?: string };
type Load = { key: string; rows: RecordRow[]; next?: string; errors: string[] };
const HEADING: Record<string, string> = { search: 'Flight searches', booking_request: 'Booking requests',
  activity_search: 'Activity searches', activity_request: 'Activity requests' };
const LABEL: Record<string, string> = { search: 'Flight search', booking_request: 'Booking request',
  activity_search: 'Activity search', activity_request: 'Activity request' };
/** Server-enforced allowlist; the UI offers only the moves the server will accept. */
const NEXT_STATUS: Record<string, { value: string; label: string }[]> = {
  requested: [ { value: 'in_progress', label: 'In progress' } ],
  in_progress: [ { value: 'booked', label: 'Booked' }, { value: 'cancelled', label: 'Cancelled' } ],
};
const REFERENCE = /^[A-Za-z0-9][A-Za-z0-9 /-]{2,31}$/;
/** One request's status move. Nothing changes locally: the list is reloaded after the server accepts it. */
function StatusControls( { row, done }: { row: RecordRow; done: () => void } ) {
  const options = NEXT_STATUS[ row.status ] || [];
  const [ status, setStatus ] = useState( options[ 0 ]?.value || '' );
  const [ note, setNote ] = useState( '' );
  const [ reference, setReference ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const { toast, feedback } = useInlineNotice();
  if ( !options.length ) return row.bookingReference ? <span>Booking reference: { row.bookingReference }</span> : null;
  const referenceOk = !reference.trim() || REFERENCE.test( reference.trim() );
  const submit = async () => {
    if ( busy || !status || !referenceOk ) return;
    setBusy( true );
    const body: Record<string, string> = { referenceId: row.referenceId, status };
    if ( note.trim() ) body.note = note.trim();
    if ( reference.trim() && status !== 'cancelled' ) body.bookingReference = reference.trim();
    const result = await apiCallResult( `${ API_BASE }/travel/staff-records/status`, { method: 'POST', body: JSON.stringify( body ) } );
    setBusy( false );
    if ( result.ok ) { done(); return; }
    toast.error( result.failure.status === 409 ? 'This request changed. Refresh and try again.'
      : result.failure.status === 400 ? 'Check the note and booking reference, then try again.' : 'Status could not be changed. Try again.' );
  };
  return <div className="status-controls">
    { feedback }
    <Select label="Change status" value={ status } options={ options } onChange={ setStatus } disabled={ busy } />
    <label><span>Note shown to customer</span><textarea data-public-ui="" rows={ 2 } maxLength={ 500 } value={ note } disabled={ busy }
      onChange={ event => setNote( event.target.value ) } /></label>
    { status !== 'cancelled' && <label><span>Booking reference</span><input data-public-ui="" type="text" maxLength={ 32 } value={ reference } disabled={ busy }
      aria-invalid={ !referenceOk } onChange={ event => setReference( event.target.value ) } /></label> }
    <Button variant="secondary" size="sm" loading={ busy } disabled={ !status || !referenceOk } onClick={ () => void submit() }>Update status</Button>
  </div>;
}
const flightCode = 'WD-F009-FLIGHT';

/** Staff-authenticated records only. WA history uses the existing submission API and exact contact link. */
export default function TravelRecords( { kind, product, searchId, customerId, contactId, phone }: Props ) {
  const [ page, setPage ] = useState<Load | null>( null );
  const [ before, setBefore ] = useState( '' );
  const [ revision, setRevision ] = useState( 0 );
  const key = JSON.stringify( [kind, product, customerId, contactId, phone, before, revision] );
  useEffect( () => {
    let cancelled = false;
    const run = async () => {
      const query = new URLSearchParams();
      if ( kind ) query.set( 'kind', kind );
      if ( product ) query.set( 'product', product );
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
      if ( !before && ( !kind || kind === 'search' ) && ( !product || product === 'flight' ) && ( contactId ? !!phone : !customerId ) ) {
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
  }, [ kind, product, customerId, contactId, phone, before, key ] );
  const loaded = page?.key === key ? page : null;
  const current = loaded && searchId ? { ...loaded, rows: loaded.rows.filter( row => ( row.flightSearchId || row.activitySearchId ) === searchId ) } : loaded;
  return <section aria-label="Travel records" className="travel-records">
    <h3>{ HEADING[ kind || '' ] || 'Customer travel history' }</h3>
    { !current ? <p role="status">Loading travel records…</p> : <>
      { current.errors.map( error => <p role="status" key={ error }>{ error }</p> ) }
      { !current.rows.length && !current.errors.length && <p>No matching records{ searchId && current.next ? ' on this page' : '' }.</p> }
      { current.rows.map( row => <article key={ row.referenceId }>
        <strong>{ LABEL[ row.kind ] || 'Travel record' }</strong>
        <span>Product: { row.product === 'activities' ? 'Activities' : 'Flight' }</span>
        <span>{ row.channel } · { row.status } · { new Date(row.createdAt).toLocaleString('en-IN') }</span>
        <code>{ row.referenceId }</code>
        { row.kind === 'search' && row.channel !== 'whatsapp' && <Link href={ `/ws/commerce?view=bookings&search=${ row.referenceId }` }>Booking requests for this search</Link> }
        { row.kind === 'activity_search' && <Link href={ `/ws/commerce?view=activity-requests&search=${ row.referenceId }` }>Activity requests for this search</Link> }
        { row.flightSearchId && <span>Flight search ID: { row.flightSearchId }</span> }
        { row.activitySearchId && <span>Activity search ID: { row.activitySearchId }</span> }
        { row.criteria?.place && <span>{ [ row.criteria.place, row.criteria.mode, row.criteria.interest, row.criteria.travelerType ].filter( Boolean ).join( ' · ' ) }</span> }
        { row.selection?.title && <span>{ row.selection.title }{ row.selection.displayPrice ? ' · ' + row.selection.displayPrice : '' }</span> }
        { row.itinerary?.origins && <span>{ row.itinerary.origins } → { row.itinerary.destinations } · { row.itinerary.dates }</span> }
        { Object.entries(row.itinerary || {}).filter(([name]) => name.startsWith('Leg ')).map(([name,value]) => <span key={name}>{value}</span>) }
        { row.preference && <span>{ row.preference }</span> }
        { row.staffNote && <span>Note: { row.staffNote }</span> }
        { ( row.kind === 'booking_request' || row.kind === 'activity_request' ) && row.channel !== 'whatsapp' &&
          <StatusControls key={ row.referenceId + row.status } row={ row } done={ () => setRevision( n => n + 1 ) } /> }
      </article> ) }
      <p><Button variant="secondary" size="sm" onClick={ () => { setBefore(''); setRevision(n => n+1); } }>Refresh</Button>{ current.next && <Button variant="secondary" size="sm" onClick={ () => setBefore(current.next || '') }>Older shared records</Button> }</p>
    </> }
    <style jsx>{`
      .travel-records{display:grid;gap:12px;min-width:0}.travel-records h3,.travel-records p{margin:0}
      article{display:grid;gap:6px;border:1px solid var(--border);padding:14px;border-radius:10px;min-width:0}
      article code{user-select:all}
      .status-controls{display:grid;gap:8px;min-width:0}.status-controls label{display:grid;gap:4px;min-width:0}
      article span,article code{overflow-wrap:anywhere;font-size:var(--text-sm)}
    `}</style>
  </section>;
}
