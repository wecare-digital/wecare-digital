import React, { useEffect, useRef, useState } from 'react';
import { formatPaiseINR } from '../../lib/money';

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
  const heading = useRef<HTMLHeadingElement>( null );
  const expire = useRef( onExpired );
  useEffect( () => { expire.current = onExpired; }, [ onExpired ] );
  const [ state, setState ] = useState<State>( 'loading' );
  const [ rows, setRows ] = useState<Due[]>( [] );
  const [ revision, setRevision ] = useState( 0 );

  useEffect( () => {
    heading.current?.focus();
    heading.current?.scrollIntoView( { block: 'nearest' } );
  }, [] );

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

  return <section className="customer-dues" aria-labelledby="customer-dues-title">
    <header>
      <h2 id="customer-dues-title" ref={ heading } tabIndex={ -1 }>Outstanding dues</h2>
      <button type="button" onClick={ onClose }>Close</button>
    </header>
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
    <button type="button" disabled={ state === 'loading' } onClick={ () => {
      setState( 'loading' ); setRows( [] ); setRevision( n => n + 1 );
    } }>Refresh dues</button>
    <style jsx>{`
      .customer-dues{width:100%;min-width:0;box-sizing:border-box;padding:16px;margin-block:0 16px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);color:var(--public-text);overflow-wrap:anywhere;scroll-margin-top:128px}
      header,li{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px}
      h2{font-size:18px;margin:0}
      ul{list-style:none;margin:16px 0;padding:0}
      li{padding:12px 0;border-block-start:1px solid var(--public-hairline)}
      button{font:inherit;min-height:44px;color:var(--public-brand-green);border:1px solid var(--public-hairline);background:var(--public-bg);border-radius:8px;padding:8px 12px;cursor:pointer}
      button:disabled{opacity:.6;cursor:default}
      p{font-size:var(--public-supporting-size);line-height:1.5}
    `}</style>
  </section>;
}
