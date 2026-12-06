import { useEffect, useRef, useState } from 'react';
import { dueCheckoutHref } from '../../lib/orderRequestSelection';

export type Due = { invoiceId: string; invoiceNumber: string; amountPaise: number; currency: 'INR' };
type State = 'idle' | 'loading' | 'ready' | 'error';

function parseDues ( value: unknown ): Due[] | null {
  if ( !Array.isArray( value ) || value.length > 500 ) return null;
  const seen = new Set<string>();
  const rows: Due[] = [];
  for ( const row of value ) {
    if ( !row || typeof row.invoiceId !== 'string' || !row.invoiceId || row.invoiceId.length > 128
      || !dueCheckoutHref( row.invoiceId ) || typeof row.invoiceNumber !== 'string' || !row.invoiceNumber || row.invoiceNumber.length > 128
      || row.currency !== 'INR' || !Number.isSafeInteger( row.amountPaise ) || row.amountPaise <= 0
      || seen.has( row.invoiceId ) ) return null;
    seen.add( row.invoiceId );
    rows.push( { invoiceId: row.invoiceId, invoiceNumber: row.invoiceNumber,
      amountPaise: row.amountPaise, currency: 'INR' } );
  }
  return rows;
}


type Result = { token: string; revision: number; state: State; rows: Due[] };

/** Read only the authenticated, owner-checked invoice projection.
 * Never reuse stale rows after a retry or session change. CheckoutDue reviews
 * the selected invoice and enforces collection/recovery flags before Pay.
 */
export function useCustomerDues ( endpoint: string, token: string, onExpired: () => void ) {
  const expire = useRef( onExpired );
  useEffect( () => { expire.current = onExpired; }, [ onExpired ] );
  const [ revision, setRevision ] = useState( 0 );
  const [ result, setResult ] = useState<Result>( { token: '', revision: -1, state: 'idle', rows: [] } );
  useEffect( () => {
    if ( !token ) {
      setResult( { token: '', revision: -1, state: 'idle', rows: [] } );
      return undefined;
    }
    const run = new AbortController();
    const finish = ( state: State, rows: Due[] = [] ) => {
      if ( !run.signal.aborted ) setResult( { token, revision, state, rows } );
    };
    void ( async () => {
      try {
        const response = await fetch( endpoint, {
          method: 'POST', cache: 'no-store', signal: run.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify( { action: 'customer-dues-list' } ),
        } );
        if ( run.signal.aborted ) return;
        if ( response.status === 401 ) { expire.current(); return; }
        if ( !response.ok ) { finish( 'error' ); return; }
        const body = await response.json();
        const rows = parseDues( body?.invoices );
        finish( rows === null ? 'error' : 'ready', rows || [] );
      } catch { finish( 'error' ); }
    } )();
    return () => run.abort();
  }, [ endpoint, token, revision ] );
  const current = token && result.token === token && result.revision === revision;
  return {
    state: ( !token ? 'idle' : current ? result.state : 'loading' ) as State,
    rows: current && result.state === 'ready' ? result.rows : [],
    retry: () => setRevision( previous => previous + 1 ),
  };
}
