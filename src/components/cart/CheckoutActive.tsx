import Head from 'next/head';
import Router from 'next/router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePaymentVerification } from '../../hooks/usePaymentVerification';
import { getSession, restoreSession, restoreRejectedSession } from '../../lib/customerAuth';
import { isOrderNumber } from '../../lib/paymentVocabulary';
import { dueCheckoutHref } from '../../lib/orderRequestSelection';
import { requestHref } from '../../lib/orderActionRoute';
import { CHECKOUT_ACTIVE_HOP_KEY, CHECKOUT_ACTIVE_HOP_TTL_MS, CHECKOUT_PATH, checkoutStatusHref, validCheckoutAttemptId } from '../../lib/checkoutRoute';

const API = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout/status';
type State = 'loading' | 'signed-out' | 'review';
type Active = { state?: unknown; paymentAttemptId?: unknown; orderNumber?: unknown; serviceCode?: unknown; dueInvoiceId?: unknown };

/** Account recovery does not read, replace, or clear the local shopping basket. */
export default function CheckoutActive (): React.ReactElement {
  const [ state, setState ] = useState<State>( 'loading' );
  const live = useRef( true );
  useEffect( () => { live.current = true; return () => { live.current = false; }; }, [] );
  useEffect( () => {
    if ( state === 'signed-out' ) window.location.replace( '/auth?return=/checkout/#active=1' );
  }, [ state ] );
  /** Resolves true when the account's payment is routed (or sign-in is needed); false keeps reading. */
  const read = useCallback( async ( signal: AbortSignal ): Promise<boolean> => {
    const send = ( token: string ) => fetch( API, {
      method: 'POST', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ token }` },
      body: JSON.stringify( { action: 'active-checkout' } ),
    } );
    const session = getSession() || await restoreSession();
    if ( !live.current ) return true;
    if ( !session ) { setState( 'signed-out' ); return true; }
    let response = await send( session.accessToken );
    if ( response.status === 401 ) {
      const renewed = await restoreRejectedSession( session.accessToken );
      if ( !live.current ) return true;
      if ( !renewed ) { setState( 'signed-out' ); return true; }
      response = await send( renewed.accessToken );
    }
    if ( !live.current ) return true;
    if ( !response.ok ) { setState( 'review' ); return false; }
    const data = await response.json() as Active;
    if ( !live.current ) return true;
    if ( data.state === 'active' && validCheckoutAttemptId( data.paymentAttemptId ) ) {
      const service = data.serviceCode;
      if ( data.dueInvoiceId !== undefined ) {
        const href = typeof data.dueInvoiceId === 'string' && service === undefined && data.orderNumber === undefined
          && dueCheckoutHref( data.dueInvoiceId ) ? requestHref( { action: 'review-pay', invoice: data.dueInvoiceId } ) : null;
        if ( href ) { await Router.replace( href ); return true; }
      } else if ( typeof data.orderNumber === 'string' && isOrderNumber( data.orderNumber )
        && ( service === 'SUBMIT_REQUEST' || service === 'REQUEST_AMENDMENT' || service === 'REQUEST_PICKUP' ) ) {
        await Router.replace( requestHref( { order: data.orderNumber, action: service === 'REQUEST_PICKUP' ? 'request-pickup' : service === 'REQUEST_AMENDMENT' ? 'request-amendment' : 'submit-request' } ) );
        return true;
      } else if ( service === 'DROP_DOCS' && typeof data.orderNumber === 'string' && isOrderNumber( data.orderNumber ) ) {
        await Router.replace( requestHref( { action: 'drop-docs', order: data.orderNumber } ) );
        return true;
      } else if ( service === undefined && data.orderNumber === undefined ) {
        // One status -> pay -> recovery -> status cycle at most; after that only the verifying copy stays.
        try {
          const last = Number( window.sessionStorage.getItem( CHECKOUT_ACTIVE_HOP_KEY ) );
          if ( last > 0 && Date.now() - last < CHECKOUT_ACTIVE_HOP_TTL_MS ) { setState( 'review' ); return true; }
          window.sessionStorage.setItem( CHECKOUT_ACTIVE_HOP_KEY, String( Date.now() ) );
        } catch { /* Without storage the status page still decides. */ }
        await Router.replace( checkoutStatusHref( data.paymentAttemptId ) );
        return true;
      }
    }
    // Only the authenticated server's exact idle result may leave recovery.
    // Ambiguous, malformed or failed lookups must never invite a new payment.
    if ( data.state === 'idle' && Object.keys( data ).length === 1 ) {
      const redirected = await Router.replace( CHECKOUT_PATH );
      if ( live.current && !redirected ) setState( 'review' );
      return redirected;
    }
    setState( 'review' );
    return false;
  }, [] );
  usePaymentVerification( { enabled: state !== 'signed-out', context: 'active', read, onWindowEnd: () => undefined } );
  return <><Head><title>Payment | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head>
    <main className="co-wrap"><section className="co-panel unified-checkout-container public-auth-task-container" aria-labelledby="co-h" aria-busy={ state === 'loading' } data-public-task-frame={ state === 'loading' ? 'checking' : 'idle' }>
      <h1 id="co-h">{ state === 'signed-out' ? 'Opening sign in' : 'Verifying payment' }</h1>
      <p role="status" aria-live="polite">{ state === 'signed-out' ? '' : 'Please do not pay again.' }</p>
    </section></main>
    <style jsx>{`.co-wrap{display:flex;justify-content:center;padding:clamp(108px,14vw,132px) 16px clamp(24px,5vw,56px)}.co-panel{width:100%;max-width:440px;box-sizing:border-box;display:grid;gap:10px;padding:clamp(18px,4vw,28px);border:2px solid var(--public-brand-lime);border-radius:var(--public-card-radius);font-family:var(--font-sans);color:var(--public-brand-green)}h1{margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight)}p{margin:0}`}</style></>;
}
