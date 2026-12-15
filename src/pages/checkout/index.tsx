import Head from 'next/head';
import { useRouter } from 'next/router';
import React, { useEffect, useState } from 'react';
import CartPage from '../../components/cart/CartPage';
import RotatingHero from '../../components/RotatingHero';
import { CHECKOUT_REVIEW_HERO } from '../../content/checkoutHero';
import CheckoutStatus from './status';
import CheckoutActive from '../../components/cart/CheckoutActive';
import { requestHref, requestSignInHref } from '../../lib/orderActionRoute';
import { getSession, restoreSession } from '../../lib/customerAuth';
import { discardBasketToken } from '../../lib/whatsappBasket';
import { CHECKOUT_RECOVERY, CHECKOUT_STATUS_RETURN, checkoutStatusHref, resolveCheckoutRoute, type CheckoutRoute } from '../../lib/checkoutRoute';

/** Review and payment outcomes share one pathname; a URL hint is never proof of payment. */
export default function CheckoutPage (): React.ReactElement {
  const router = useRouter();
  const [ screen, setScreen ] = useState<Exclude<CheckoutRoute, { kind: 'recover' | 'request' | 'due' }> | null>( null );
  useEffect( () => {
    if ( !router.isReady ) return;
    let revision = 0;
    const update = () => {
      const current = ++revision;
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
      // Previously issued checkout fragments still work, but all service and
      // original-invoice forms now resolve to the single Request pathname.
      if ( route.kind === 'request' || route.kind === 'due' ) {
        setScreen( null );
        const selection = route.kind === 'request'
          ? { action: route.service, order: route.number }
          : { action: 'review-pay' as const, invoice: route.invoiceId };
        void ( async () => {
          const session = getSession() || await restoreSession().catch( () => null );
          if ( current !== revision ) return;
          window.location.replace( session ? requestHref( selection ) : requestSignInHref( selection ) );
        } )();
        return;
      }
      setScreen( route );
    };
    const timer = window.setTimeout( update, 0 );
    window.addEventListener( 'hashchange', update );
    return () => { revision++; window.clearTimeout( timer ); window.removeEventListener( 'hashchange', update ); };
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
          ariaLabel="WECARE.DIGITAL customer"
          { ...CHECKOUT_REVIEW_HERO }
          mobileFoundation
          compact
        >
          <div className="unified-checkout-container public-auth-task-container checkout-route-loading-panel" data-public-task-frame="checking">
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


  return <CartPage />;
}
