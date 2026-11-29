import React, { useEffect, useRef, useState } from 'react';
import { formatPaiseINR } from '../../lib/money';
import OrderServiceFrame from './OrderServiceFrame';

type Due = { invoiceId: string; invoiceNumber: string; amountPaise: number; currency: 'INR' };
type State = 'loading' | 'ready' | 'error';

function parseDues ( value: unknown ): Due[] | null {
  if ( !Array.isArray( value ) || value.length > 500 ) return null;
  const seen = new Set<string>();
  const rows: Due[] = [];
  for ( const row of value ) {
    if ( !row || typeof row.invoiceId !== 'string' || !row.invoiceId || row.invoiceId.length > 128
      || typeof row.invoiceNumber !== 'string' || !row.invoiceNumber || row.invoiceNumber.length > 128
      || row.currency !== 'INR' || !Number.isSafeInteger( row.amountPaise ) || row.amountPaise <= 0
      || seen.has( row.invoiceId ) ) return null;
    seen.add( row.invoiceId );
    rows.push( { invoiceId: row.invoiceId, invoiceNumber: row.invoiceNumber,
      amountPaise: row.amountPaise, currency: 'INR' } );
  }
  return rows;
}

export default function CustomerDues ( { endpoint, token, onClose, onExpired }: {
  endpoint: string; token: string; onClose: () => void; onExpired: () => void;
} ): React.ReactElement {
  const expire = useRef( onExpired );
  useEffect( () => { expire.current = onExpired; }, [ onExpired ] );
  const [ state, setState ] = useState<State>( 'loading' );
  const [ rows, setRows ] = useState<Due[]>( [] );
  const [ revision, setRevision ] = useState( 0 );

  useEffect( () => {
    const run = new AbortController();
    const load = async () => {
      try {
        const response = await fetch( endpoint, {
          method: 'POST', cache: 'no-store', signal: run.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify( { action: 'customer-dues-list' } ),
        } );
        if ( run.signal.aborted ) return;
        if ( response.status === 401 ) { expire.current(); return; }
        if ( !response.ok ) { setState( 'error' ); return; }
        const body = await response.json();
        if ( run.signal.aborted ) return;
        const dues = parseDues( body?.invoices );
        if ( dues === null ) { setState( 'error' ); return; }
        setRows( dues );
        setState( 'ready' );
      } catch {
        if ( !run.signal.aborted ) setState( 'error' );
      }
    };
    void load();
    return () => run.abort();
  }, [ endpoint, token, revision ] );

  return <OrderServiceFrame title="Review & Pay" heading="Outstanding dues" description="Review verified unpaid invoices linked to your account.">
    <div className="customer-dues">
    { state === 'loading' && <p role="status">Checking your dues…</p> }
    { state === 'error' && <p role="alert">Dues could not be verified. Try refreshing or contact us.</p> }
    { state === 'ready' && !rows.length && <p role="status">No verified outstanding invoices found.</p> }
    { state === 'ready' && rows.length > 0 && <>
      <ul>
        { rows.map( due => <li key={ due.invoiceId }>
          <strong data-wc-no-translate>{ due.invoiceNumber }</strong>
          <span data-wc-no-translate>{ formatPaiseINR( due.amountPaise, due.currency ) }</span>
        </li> ) }
      </ul>
      <p role="status">Website payment for outstanding invoices is not available yet. No payment request has been created.</p>
    </> }
    <div className="osf-actions">
    { state === 'ready' && rows.length > 0 && <button type="button" className="osf-action" disabled>Pay</button> }
    <button type="button" className="osf-action" disabled={ state === 'loading' } onClick={ () => {
      setState( 'loading' ); setRows( [] ); setRevision( n => n + 1 );
    } }>Refresh dues</button>
    <button type="button" className="osf-action" onClick={ onClose }>Done</button>
    </div>
    <style jsx>{`
      .customer-dues{min-width:0;overflow-wrap:anywhere}
      li{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px}
      ul{list-style:none;margin:16px 0;padding:0}
      li{padding:12px 0;border-block-start:1px solid var(--public-hairline)}
      p{font-size:var(--public-supporting-size);line-height:1.5}
    `}</style>
    </div>
  </OrderServiceFrame>;
}
