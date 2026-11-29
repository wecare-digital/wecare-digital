import Router from 'next/router';
import Head from 'next/head';
import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import RotatingHero from '../RotatingHero';
import SubmitRequestJourney from '../orders/SubmitRequestJourney';
import { clearSession, getSession, restoreSession } from '../../lib/customerAuth';

function signIn ( number: string ) {
  window.location.replace( '/auth?return=/checkout/#order=' + encodeURIComponent( number ) );
}

/** The fragment selects a candidate order; the authenticated checkout API proves ownership. */
export default function CheckoutRequest ( { orderNumber }: { orderNumber: string } ): React.ReactElement {
  const [ token, setToken ] = useState( '' );
  useEffect( () => {
    let live = true;
    void ( async () => {
      let session = getSession();
      if ( !session ) {
        try { session = await restoreSession(); } catch { session = null; }
      }
      if ( !live ) return;
      if ( !session ) { signIn( orderNumber ); return; }
      setToken( session.accessToken );
    } )();
    return () => { live = false; };
  }, [ orderNumber ] );

  return <>
    <Head><title>Checkout | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head>
    <RotatingHero badgeLabel="Checkout" ariaLabel="Checkout" frame="Checkout" words={ [
      { word: 'review', tint: '#e0f7c8', dot: '#3da35a' },
      { word: 'payment', tint: '#dbeafe', dot: '#3b82f6' },
    ] } sub="Review your request and pay securely." mobileFoundation compact>
      { token ? <SubmitRequestJourney key={ token + ':' + orderNumber } orderNumber={ orderNumber }
        accessToken={ token } onDone={ () => { void Router.push( '/orders/' ); } }
        onExpired={ () => { clearSession(); signIn( orderNumber ); } } />
        : <section className="unified-checkout-container"><p role="status">Checking your details…</p><Link href="/orders/">Back to orders</Link></section> }
    </RotatingHero>
  </>;
}
