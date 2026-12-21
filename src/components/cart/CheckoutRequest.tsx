import Router from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import SubmitRequestJourney from '../orders/SubmitRequestJourney';
import RotatingHero from '../RotatingHero';
import { CHECKOUT_REQUEST_HERO } from '../../content/checkoutHero';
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
    <RotatingHero { ...CHECKOUT_REQUEST_HERO } compact mobileFoundation ariaLabel={ PAID_ORDER_SERVICES[ service ].title + " checkout" }>
      { token ? <SubmitRequestJourney recoveryOnly key={ token + ':' + orderNumber + ':' + service } orderNumber={ orderNumber } service={ service }
        accessToken={ token } onDone={ () => { void Router.push( '/orders/' ); } }
        onExpired={ () => { clearSession(); signIn( orderNumber, service ); } } />
        : <section className="unified-checkout-container public-auth-task-container request-loading" data-public-task-frame="checking"><p role="status">Loading…</p><Link href="/orders/" className="auth-action" data-wc-action="secondary" data-wc-action-arrow="">Done</Link></section> }
    </RotatingHero>
    <style jsx>{`
      .request-loading :global(.auth-action){width:100%}
    `}</style>
  </>;
}
