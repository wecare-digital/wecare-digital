import Router from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import SubmitRequestJourney from '../orders/SubmitRequestJourney';
import { clearSession, getSession, restoreSession } from '../../lib/customerAuth';
import { paidOrderCheckoutHref, PAID_ORDER_SERVICES, type PaidOrderService } from '../../lib/orderRequestSelection';

function signIn ( number: string, service: PaidOrderService ) {
  window.location.replace( '/auth?return=' + paidOrderCheckoutHref( number, service ) );
}

/** The fragment selects a candidate order; the authenticated checkout API proves ownership. */
export default function CheckoutRequest ( { orderNumber, service = 'submit-request' }: { orderNumber: string; service?: PaidOrderService } ): React.ReactElement {
  const [ token, setToken ] = useState( '' );
  useEffect( () => {
    let live = true;
    void ( async () => {
      let session = getSession();
      if ( !session ) {
        try { session = await restoreSession(); } catch { session = null; }
      }
      if ( !live ) return;
      if ( !session ) { signIn( orderNumber, service ); return; }
      setToken( session.accessToken );
    } )();
    return () => { live = false; };
  }, [ orderNumber, service ] );

  return <>
    <Head><title>Checkout | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head>
    <main className="request-checkout-page" aria-label={ PAID_ORDER_SERVICES[ service ].title + " checkout" }>
      { token ? <SubmitRequestJourney key={ token + ':' + orderNumber + ':' + service } orderNumber={ orderNumber } service={ service }
        accessToken={ token } onDone={ () => { void Router.push( '/orders/' ); } }
        onExpired={ () => { clearSession(); signIn( orderNumber, service ); } } />
        : <section className="unified-checkout-container request-loading"><p role="status">Loading…</p><Link href="/orders/" className="auth-action">Back to orders</Link></section> }
    </main>
    <style jsx>{`
      .request-checkout-page{min-height:0;padding:108px var(--public-responsive-gutter) 32px;box-sizing:border-box;background:var(--public-bg);color:var(--public-text);font:var(--public-body-weight) var(--public-body-size)/var(--public-body-leading) var(--font-sans);display:flex;justify-content:center;min-width:0}
      .request-loading{margin:0 auto}
      .request-loading :global(.auth-action){width:100%}
      @media(max-width:767px){.request-checkout-page{padding:96px 0 24px}}
    `}</style>
  </>;
}
