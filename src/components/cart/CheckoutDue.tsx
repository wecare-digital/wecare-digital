import Head from 'next/head';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import { getSession, restoreSession, restoreRejectedSession } from '../../lib/customerAuth';
import { formatPaiseINR } from '../../lib/money';
import { dueCheckoutHref } from '../../lib/orderRequestSelection';

const API = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
const lines = [ [ 'subtotal', 'Subtotal' ], [ 'discount', 'Discount' ], [ 'shipping', 'Shipping' ], [ 'handling', 'Handling' ], [ 'tax', 'Tax' ], [ 'convenienceFee', 'Convenience fee (including tax)' ] ] as const;
type Review = { invoiceId: string; invoiceNumber: string; amountPaise: number; currency: 'INR'; breakdownPaise: Record<string, number> | null; paymentAvailable: false; collectionState: 'REVIEW_REQUIRED' | 'DISABLED' };
type State = 'loading' | 'signed-out' | 'ready' | 'error';

/** Existing invoices are reviewed, never converted into a new cart or charged here. */
export default function CheckoutDue ( { invoiceId }: { invoiceId: string } ): React.ReactElement {
  const [ state, setState ] = useState<State>( 'loading' );
  const [ review, setReview ] = useState<Review | null>( null );
  const [ revision, setRevision ] = useState( 0 );
  useEffect( () => {
    const controller = new AbortController();
    let live = true;
    const read = ( token: string ) => fetch( API, {
      method: 'POST', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify( { action: 'customer-dues-review', invoiceId } ),
    } );
    const run = async () => {
      try {
        const session = getSession() || await restoreSession();
        if ( !live ) return;
        if ( !session ) { setState( 'signed-out' ); return; }
        let response = await read( session.accessToken );
        if ( response.status === 401 ) {
          const renewed = await restoreRejectedSession( session.accessToken );
          if ( !live ) return;
          if ( !renewed ) { setState( 'signed-out' ); return; }
          response = await read( renewed.accessToken );
        }
        if ( !live ) return;
        if ( !response.ok ) { setState( response.status === 401 ? 'signed-out' : 'error' ); return; }
        const body = await response.json();
        if ( !live ) return;
        const row = body?.invoice;
        if ( !row || row.invoiceId !== invoiceId || row.currency !== 'INR'
          || typeof row.invoiceNumber !== 'string' || !row.invoiceNumber || row.invoiceNumber.length > 128
          || !Number.isSafeInteger( row.amountPaise ) || row.amountPaise <= 0
          || row.paymentAvailable !== false
          || ( row.collectionState !== undefined && row.collectionState !== 'REVIEW_REQUIRED' && row.collectionState !== 'DISABLED' ) ) { setState( 'error' ); return; }
        const detail = row.breakdownPaise;
        const valid = detail && lines.every( ( [ field ] ) => Number.isSafeInteger( detail[field] ) && detail[field] >= 0 )
          && detail.discount <= detail.subtotal
          && detail.subtotal - detail.discount + detail.shipping + detail.handling + detail.tax + detail.convenienceFee === row.amountPaise;
        setReview( { invoiceId, invoiceNumber: row.invoiceNumber, amountPaise: row.amountPaise, currency: 'INR',
          breakdownPaise: valid ? detail : null, paymentAvailable: false,
          collectionState: row.collectionState === 'DISABLED' ? 'DISABLED' : 'REVIEW_REQUIRED' } );
        setState( 'ready' );
      } catch { if ( live ) setState( 'error' ); }
    };
    void run();
    return () => { live = false; controller.abort(); };
  }, [ invoiceId, revision ] );
  return <><Head><title>Review invoice | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head>
    <main className="unified-checkout-container">
      <h1>Review invoice</h1>
      { state === 'loading' && <p role="status">Checking your invoice…</p> }
      { state === 'signed-out' && <Link className="checkout-action" href={ '/auth?return=' + ( dueCheckoutHref( invoiceId ) || '/checkout/' ) }>Sign in</Link> }
      { state === 'error' && <><p role="alert">This outstanding invoice could not be verified.</p><button type="button" className="checkout-action" onClick={ () => { setState( 'loading' ); setRevision( n => n + 1 ); } }>Check again</button></> }
      { state === 'ready' && review && <section aria-label="Original invoice">
        <p>Invoice <strong data-wc-no-translate>{ review.invoiceNumber }</strong></p>
        { review.breakdownPaise && <dl>{ lines.map( ( [ field, label ] ) => <div key={ field }><dt>{ label }</dt><dd>{ field === 'discount' && review.breakdownPaise![field] > 0 ? '−' : '' }{ formatPaiseINR( review.breakdownPaise![field], 'INR' ) }</dd></div> ) }</dl> }
        <p>Total due <strong>{ formatPaiseINR( review.amountPaise, 'INR' ) }</strong></p>
        <p role="status">{ review.collectionState === 'REVIEW_REQUIRED'
          ? 'This invoice needs payment reconciliation before online collection is available. Do not start another payment for it.'
          : 'Online payment is not available for this invoice yet.' } No payment was initiated on this screen.</p>
      </section> }
      <Link className="checkout-action" href="/orders/">Back to orders</Link>
    </main>
    <style jsx>{`section{overflow-wrap:anywhere} dl>div{display:flex;justify-content:space-between;gap:12px;padding:8px 0} dd{margin:0;white-space:nowrap}`}</style>
  </>;
}
