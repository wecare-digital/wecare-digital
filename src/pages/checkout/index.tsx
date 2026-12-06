import Head from 'next/head';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';
import CartPage from '../../components/cart/CartPage';
import RotatingHero from '../../components/RotatingHero';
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
  if ( screen === null ) return (
    <>
      <Head><title>Checkout | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head>
      {/* Static export cannot know the query/hash or the single-use recovery hint.
          Use the actual compact hero geometry before routing, not a short plain
          main that pushes the page below it down after hydration. No checkout
          child mounts or offers a payment action until route resolution. */}
      <div data-checkout-route-loading="" aria-busy="true">
        <RotatingHero
          badgeLabel="Checkout"
          ariaLabel="WECARE.DIGITAL customer"
          frame="Checkout: review and"
          words={ [
            { word: 'confirm', tint: '#e0f7c8', dot: '#3da35a' },
            { word: 'verify', tint: '#dbeafe', dot: '#2563eb' },
            { word: 'pay', tint: '#ede9fe', dot: '#9849e8' },
          ] }
          sub="Review your order and pay securely."
          mobileFoundation
          compact
        >
          <div className="unified-checkout-container checkout-route-loading-panel">
            <span className="checkout-route-sr-status" role="status">Preparing your checkout</span>
          </div>
        </RotatingHero>
      </div>
      <style jsx>{`
        /* Reserve a modest transactional body footprint using the approved
           control and body tokens. This is not a fixed screen height: translated
           copy and text zoom can grow freely, and resolved screens stay unchanged. */
        .checkout-route-loading-panel{
          min-block-size:calc(2 * var(--public-form-control-height) + 4 * var(--public-body-size));
          min-width:0;overflow-wrap:anywhere;
        }
        .checkout-route-sr-status{
          position:absolute;width:1px;height:1px;padding:0;margin:-1px;
          overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;
        }
      `}</style>
    </>
  );
  if ( screen.kind === 'active' ) return <CheckoutActive />;
  if ( screen.kind === 'status' ) return <CheckoutStatus key={ screen.attempt } />;
  if ( screen.kind === 'due' ) return <CheckoutDue key={ screen.invoiceId } invoiceId={ screen.invoiceId } />;
  if ( screen.kind === 'request' ) return <CheckoutRequest key={ screen.number + ':' + screen.service } orderNumber={ screen.number } service={ screen.service } />;
  return <CartPage />;
}
