import Head from 'next/head';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';
import CartPage from '../../components/cart/CartPage';
import CheckoutStatus from './status';
import CheckoutRequest from '../../components/cart/CheckoutRequest';
import CheckoutActive from '../../components/cart/CheckoutActive';
import CheckoutDue from '../../components/cart/CheckoutDue';
import { discardBasketToken } from '../../lib/whatsappBasket';
import { CHECKOUT_RECOVERY, CHECKOUT_STATUS_RETURN, checkoutStatusHref, resolveCheckoutRoute, type CheckoutRoute } from '../../lib/checkoutRoute';

/** Review and payment outcomes share one pathname; a URL hint is never proof of payment. */
export default function CheckoutPage (): React.ReactElement {
  const router = useRouter();
  const [ screen, setScreen ] = useState<Exclude<CheckoutRoute, { kind: 'recover' }> | null>( null );
  useEffect( () => {
    if ( !router.isReady ) return;
    const update = () => {
      const route = resolveCheckoutRoute( window.location.search, window.location.hash );
      // A legacy auth return is single-use and may only restore on a bare
      // checkout. An explicit current selection supersedes an old tab hint.
      let resume: string | null = null;
      try {
        resume = window.sessionStorage.getItem( CHECKOUT_STATUS_RETURN );
        window.sessionStorage.removeItem( CHECKOUT_STATUS_RETURN );
      } catch { /* Account recovery also works without storage. */ }
      // A new explicit route supersedes any prior basket sign-in handoff.
      // Do this before mounting CartPage, which may consume a test selector.
      if ( route.kind !== 'review' || route.explicit || resume !== null ) discardBasketToken();
      if ( route.kind === 'recover' ) {
        setScreen( null );
        window.location.replace( CHECKOUT_RECOVERY );
        return;
      }
      if ( route.kind === 'review' && !route.explicit && resume !== null ) {
        setScreen( null );
        window.location.replace( checkoutStatusHref( resume ) );
        return;
      }
      setScreen( route );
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
