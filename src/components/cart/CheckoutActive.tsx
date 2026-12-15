import Head from 'next/head';
import Router from 'next/router';
import React, { useEffect, useState } from 'react';
import Button from '../ui/Button';
import { getSession, restoreSession, restoreRejectedSession } from '../../lib/customerAuth';
import { isOrderNumber } from '../../lib/paymentVocabulary';
import { dueCheckoutHref } from '../../lib/orderRequestSelection';
import { requestHref } from '../../lib/orderActionRoute';
import { CHECKOUT_PATH, checkoutStatusHref, validCheckoutAttemptId } from '../../lib/checkoutRoute';
import RotatingHero from '../RotatingHero';
import { PUBLIC_TASK_HERO_WORDS } from '../../lib/publicHeroRotation';

const API = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout/status';
type State = 'loading' | 'signed-out' | 'review' | 'error';
type Active = { state?: unknown; paymentAttemptId?: unknown; orderNumber?: unknown; serviceCode?: unknown; dueInvoiceId?: unknown };

/** Account recovery does not read, replace, or clear the local shopping basket. */
export default function CheckoutActive (): React.ReactElement {
  const [ state, setState ] = useState<State>( 'loading' );
  const [ revision, setRevision ] = useState( 0 );
  useEffect( () => {
    if ( state === 'signed-out' ) window.location.replace( '/auth?return=/checkout/#active=1' );
  }, [ state ] );
  useEffect( () => {
    let live = true;
    const controller = new AbortController();
    const read = ( token: string ) => fetch( API, {
      method: 'POST', cache: 'no-store', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ token }` },
      body: JSON.stringify( { action: 'active-checkout' } ),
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
        if ( !response.ok ) { setState( 'error' ); return; }
        const data = await response.json() as Active;
        if ( !live ) return;
        if ( data.state === 'active' && validCheckoutAttemptId( data.paymentAttemptId ) ) {
          const service = data.serviceCode;
          if ( data.dueInvoiceId !== undefined ) {
            const href = typeof data.dueInvoiceId === 'string' && service === undefined && data.orderNumber === undefined
              && dueCheckoutHref( data.dueInvoiceId ) ? requestHref( { action: 'review-pay', invoice: data.dueInvoiceId } ) : null;
            if ( href ) await Router.replace( href ); else setState( 'review' );
          } else if ( typeof data.orderNumber === 'string' && isOrderNumber( data.orderNumber )
            && ( service === 'SUBMIT_REQUEST' || service === 'REQUEST_AMENDMENT' || service === 'REQUEST_PICKUP' ) ) {
            await Router.replace( requestHref( { order: data.orderNumber, action: service === 'REQUEST_PICKUP' ? 'request-pickup' : service === 'REQUEST_AMENDMENT' ? 'request-amendment' : 'submit-request' } ) );
          } else if ( service === 'DROP_DOCS' && typeof data.orderNumber === 'string' && isOrderNumber( data.orderNumber ) ) {
            await Router.replace( requestHref( { action: 'drop-docs', order: data.orderNumber } ) );
          } else if ( service === undefined && data.orderNumber === undefined ) {
            await Router.replace( checkoutStatusHref( data.paymentAttemptId ) );
          } else setState( 'review' );
          return;
        }
        // Only the authenticated server's exact idle result may leave recovery.
        // Ambiguous, malformed or failed lookups must never invite a new payment.
        if ( data.state === 'idle' && Object.keys( data ).length === 1 ) {
          const redirected = await Router.replace( CHECKOUT_PATH );
          if ( live && !redirected ) setState( 'error' );
          return;
        }
        setState( 'review' );
      } catch { if ( live ) setState( 'error' ); }
    };
    void run();
    return () => { live = false; controller.abort(); };
  }, [ revision ] );
  return <><Head><title>Checkout | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head>
    <RotatingHero ariaLabel="Payment recovery" badgeLabel="Payment status" frame="Payment status" decorativeRotation words={ PUBLIC_TASK_HERO_WORDS.paymentRecovery } compact mobileFoundation>
      <section className="co-card unified-checkout-container public-auth-task-container" data-public-task-frame={ state === 'loading' ? 'checking' : 'idle' } aria-label="Existing payment">
      <p role="status">{ state === 'loading' ? 'Checking your existing payment…'
        : state === 'signed-out' ? 'Opening sign in…'
        : 'Your earlier payment could not be confirmed yet. Please check again before paying.' }</p>
      { ( state === 'review' || state === 'error' ) && <Button className="checkout-action" variant="secondary" type="button" onClick={ () => { setState( 'loading' ); setRevision( n => n + 1 ); } }>Check again</Button> }
      </section>
    </RotatingHero>
    <style jsx>{`section{display:grid;gap:12px;min-width:0;overflow-wrap:anywhere}section p{margin:0}`}</style>
  </>;
}
