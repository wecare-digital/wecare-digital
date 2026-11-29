import Head from 'next/head';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';
import CartPage from '../../components/cart/CartPage';
import CheckoutStatus from './status';

/** Review and payment outcomes share one pathname; a URL hint is never proof of payment. */
export default function CheckoutPage (): React.ReactElement {
  const router = useRouter();
  const [ attempt, setAttempt ] = useState<string | null>( null );
  useEffect( () => {
    if ( !router.isReady ) return;
    const id = new URLSearchParams( window.location.search ).get( 'a' )?.trim();
    if ( id ) { setAttempt( id ); return; }
    try {
      const resume = window.sessionStorage.getItem( 'wecare.checkout.statusReturn' );
      window.sessionStorage.removeItem( 'wecare.checkout.statusReturn' );
      if ( resume ) { window.location.replace( '/checkout/?a=' + encodeURIComponent( resume ) ); return; }
    } catch { /* Storage is optional. */ }
    setAttempt( '' );
  }, [ router.isReady, router.asPath ] );
  if ( attempt === null ) return <><Head><title>Checkout | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head><main aria-busy="true" /></>;
  return attempt ? <CheckoutStatus key={ attempt } /> : <CartPage />;
}
