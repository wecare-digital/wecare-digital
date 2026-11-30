import Head from 'next/head';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';
import CartPage from '../../components/cart/CartPage';
import CheckoutStatus from './status';
import CheckoutRequest from '../../components/cart/CheckoutRequest';
import CheckoutActive from '../../components/cart/CheckoutActive';
import CheckoutDue from '../../components/cart/CheckoutDue';
import { selectedOrderNumberFromHash, selectedDueInvoiceFromHash, paidOrderServiceFromHash, type PaidOrderService } from '../../lib/orderRequestSelection';

/** Review and payment outcomes share one pathname; a URL hint is never proof of payment. */
export default function CheckoutPage (): React.ReactElement {
  const router = useRouter();
  const [ screen, setScreen ] = useState<{ kind: 'review' } | { kind: 'active' } | { kind: 'status'; attempt: string } | { kind: 'request'; number: string; service: PaidOrderService } | { kind: 'due'; invoiceId: string } | null>( null );
  useEffect( () => {
    if ( !router.isReady ) return;
    const update = () => {
      const params = new URLSearchParams( window.location.search );
      if ( params.get( 'active' ) === '1' || window.location.hash === '#active=1' ) { setScreen( { kind: 'active' } ); return; }
      const id = params.get( 'a' )?.trim();
      if ( id ) { setScreen( { kind: 'status', attempt: id } ); return; }
      const due = selectedDueInvoiceFromHash( window.location.hash );
      if ( due ) { setScreen( { kind: 'due', invoiceId: due } ); return; }
      const number = selectedOrderNumberFromHash( window.location.hash );
      if ( number ) { setScreen( { kind: 'request', number, service: paidOrderServiceFromHash( window.location.hash ) } ); return; }
      try {
        const resume = window.sessionStorage.getItem( 'wecare.checkout.statusReturn' );
        window.sessionStorage.removeItem( 'wecare.checkout.statusReturn' );
        if ( resume ) { window.location.replace( '/checkout/?a=' + encodeURIComponent( resume ) ); return; }
      } catch { /* Storage is optional. */ }
      setScreen( { kind: 'review' } );
    };
    const timer = window.setTimeout( update, 0 );
    window.addEventListener( 'hashchange', update );
    return () => { window.clearTimeout( timer ); window.removeEventListener( 'hashchange', update ); };
  }, [ router.isReady, router.asPath ] );
  if ( screen === null ) return <><Head><title>Checkout | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head><main aria-busy="true" className="unified-checkout-container"><h1>Checkout</h1><p role="status">Loading checkout…</p></main></>;
  if ( screen.kind === 'active' ) return <CheckoutActive />;
  if ( screen.kind === 'status' ) return <CheckoutStatus key={ screen.attempt } />;
  if ( screen.kind === 'due' ) return <CheckoutDue key={ screen.invoiceId } invoiceId={ screen.invoiceId } />;
  if ( screen.kind === 'request' ) return <CheckoutRequest key={ screen.number + ':' + screen.service } orderNumber={ screen.number } service={ screen.service } />;
  return <CartPage />;
}
