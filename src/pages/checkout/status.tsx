import Head from 'next/head';
import Link from 'next/link';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import RotatingHero from '../../components/RotatingHero';
import { PUBLIC_TASK_HERO_WORDS } from '../../lib/publicHeroRotation';
import { getSession, restoreSession, restoreRejectedSession } from '../../lib/customerAuth';
import { orderPagePath } from '../../lib/orderPage';
import Spinner from '../../components/ui/Spinner';
import CheckoutReceipt from '../../components/cart/CheckoutReceipt';
import { parseCheckoutQuote, type CheckoutQuote } from '../../lib/checkoutQuote';
import { fetchInvoiceUrl, triggerDownload } from '../../lib/customerInvoice';
import { featureFlags } from '../../config/featureFlags';
import { settlePaidCheckout } from '../../lib/checkoutHandoff';
import { vaultCheckoutReturnFor, forgetVaultCheckoutReturn } from '../../lib/vaultCheckoutReturn';
import { CHECKOUT_RECOVERY, CHECKOUT_STATUS_RETURN, legacyCheckoutHref, resolveCheckoutRoute, validCheckoutAttemptId } from '../../lib/checkoutRoute';
import { amountLabel, isInFlight, isOrderNumber, isPaid, isRetryable } from '../../lib/paymentVocabulary';
import { trackMetaPurchase, type PaidCatalogEvent } from '../../lib/metaPixel';
import { loadRazorpaySdk, type RazorpaySuccess, SINGLE_PAYMENT_WINDOW_OPTIONS, expireOnPaymentFailure, rememberFailedPaymentWindow, failedPaymentWindow, clearFailedPaymentWindow } from '../../lib/razorpayCheckout';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';
const CHECKOUT_STATUS_URL = `${ API_BASE }/ecommerce/checkout/status`;
const POLL_INTERVAL_MS = 4000;
const POLL_CEILING_MS = 5 * 60 * 1000;

type View = 'confirming' | 'paid' | 'finalizing' | 'failed' | 'unavailable';

interface AttemptView {
  status?: string;
  orderNumber?: string | null;
  amountPaise?: number | null;
  currency?: string | null;
  catalogEvent?: PaidCatalogEvent;
  receipt?: unknown;
  resumeAvailable?: boolean;
  invoiceIdentity?: { referenceId?: unknown; createdAt?: unknown };
}

export function viewFor ( status: string | undefined, orderNumber: string | null | undefined ): View {
  if ( isPaid( status ) ) return isOrderNumber( orderNumber ) ? 'paid' : 'finalizing';
  if ( isRetryable( status ) ) return 'failed';
  if ( isInFlight( status ) ) return 'confirming';
  return 'unavailable';
}

function attemptIdFromUrl (): string {
  if ( typeof window === 'undefined' ) return '';
  const route = resolveCheckoutRoute( window.location.search, window.location.hash );
  return route.kind === 'status' ? route.attempt : '';
}

/** Do not return to an empty payment review if the attempt hint cannot be retained. */
function redirectStatusAuth ( attemptId: string ): void {
  let fragment = '#active=1';
  try {
    if ( validCheckoutAttemptId( attemptId ) ) {
      window.sessionStorage.setItem( CHECKOUT_STATUS_RETURN, attemptId );
      if ( window.sessionStorage.getItem( CHECKOUT_STATUS_RETURN ) === attemptId ) fragment = '';
    }
  } catch { /* Account recovery works without session storage. */ }
  window.location.replace( '/auth?return=/checkout/' + fragment );
}

const COPY: Record<View, { title: string; note: string }> = {
  confirming: { title: 'Confirming payment', note: 'We are checking your payment. Please do not pay again.' },
  paid: { title: 'Payment confirmed', note: '' },
  finalizing: { title: 'Payment confirmed', note: 'Your payment is confirmed. We are preparing your receipt. Please do not pay again.' },
  failed: { title: 'Payment not confirmed', note: 'Check the existing payment before trying again. A delayed confirmation may still arrive.' },
  unavailable: { title: 'Payment status unavailable', note: 'We could not confirm your payment. Check its status before paying again.' },
};

export default function CheckoutStatus (): React.ReactElement {
  const [ view, setView ] = useState<View>( 'confirming' );
  const [ orderNumber, setOrderNumber ] = useState( '' );
  const [ amount, setAmount ] = useState( '' );
  const [ stalled, setStalled ] = useState( false );
  const [ vaultReturnFile, setVaultReturnFile ] = useState( '' );
  const [ receipt, setReceipt ] = useState<CheckoutQuote | null>( null );
  const [ invoiceIdentity, setInvoiceIdentity ] = useState<{ referenceId: string; createdAt: number } | null>( null );
  const [ invoiceBusy, setInvoiceBusy ] = useState( false );
  const [ invoiceNote, setInvoiceNote ] = useState( '' );
  const invoiceInFlight = useRef( false );
  const [ resumeAvailable, setResumeAvailable ] = useState( false );
  const [ resumeBusy, setResumeBusy ] = useState( false );
  const [ resumeNote, setResumeNote ] = useState( '' );
  const [ windowExpired, setWindowExpired ] = useState( false );
  const resumeInFlight = useRef( false );

  const resumePayment = async () => {
    if ( !resumeAvailable || !receipt || resumeInFlight.current || view === 'paid' || view === 'finalizing' ) return;
    resumeInFlight.current = true;
    setResumeBusy( true );
    setResumeNote( '' );
    const attemptId = attemptIdFromUrl();
    if ( !attemptId ) { resumeInFlight.current = false; setResumeBusy( false ); window.location.replace( CHECKOUT_RECOVERY ); return; }
    let opened = false;
    let verifying = false;
    const current = () => attemptIdFromUrl() === attemptId;
    const release = () => { resumeInFlight.current = false; if ( current() ) setResumeBusy( false ); };
    try {
      const session = getSession() || await restoreSession();
      if ( !session ) { redirectStatusAuth( attemptId ); return; }
      const response = await fetch( CHECKOUT_STATUS_URL, {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ session.accessToken }` },
        body: JSON.stringify( { action: 'resume-checkout', paymentAttemptId: attemptId } ),
      } );
      if ( response.status === 401 ) { redirectStatusAuth( attemptId ); return; }
      const data = await response.json();
      if ( !current() ) return;
      if ( response.ok && data.status === 'VERIFIED_PAID' ) { window.location.reload(); return; }
      const options = data.options;
      if ( !response.ok || data.status !== 'CHECKOUT_OPTIONS_READY' || !options
        || options.paymentAttemptId !== attemptId || options.amountPaise !== receipt.charges.totalPaise
        || options.currency !== 'INR' || typeof options.orderId !== 'string' || !/^order_[A-Za-z0-9]+$/.test( options.orderId )
        || typeof options.keyId !== 'string' || !/^rzp_(test|live)_[A-Za-z0-9]+$/.test( options.keyId ) ) {
        setResumeNote( 'Your payment is still being checked. Please check the status again.' );
        return;
      }
      if ( !await loadRazorpaySdk() || !window.Razorpay || !current() ) {
        setResumeNote( 'The payment window is unavailable. Please try again later.' );
        return;
      }
      let failedWindow = false;
      clearFailedPaymentWindow( attemptId );
      setWindowExpired( false );
      const gateway = new window.Razorpay( {
        ...SINGLE_PAYMENT_WINDOW_OPTIONS,
        key: options.keyId, amount: options.amountPaise, currency: 'INR', order_id: options.orderId,
        name: 'WECARE.DIGITAL', description: 'Continue your existing payment',
        theme: { color: '#1a3a2a' },
        handler: async ( result: RazorpaySuccess ) => {
          if ( verifying ) return;
          verifying = true;
          try {
            if ( result.razorpay_order_id === options.orderId ) {
              await fetch( API_BASE + '/ecommerce/verify-callback', {
                method: 'POST', cache: 'no-store',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ session.accessToken }` },
                body: JSON.stringify( { action: 'verify', razorpay_order_id: result.razorpay_order_id,
                  razorpay_payment_id: result.razorpay_payment_id, razorpay_signature: result.razorpay_signature } ),
              } );
            }
          } catch { /* The independent provider status remains the authority. */ }
          finally { if ( current() ) window.location.reload(); else release(); }
        },
        modal: { ondismiss: () => { if ( !verifying && !failedWindow ) { release(); if ( current() ) setResumeNote( 'Payment window closed. Check the existing payment before trying again.' ); } } },
      } );
      expireOnPaymentFailure( gateway, () => {
        if ( verifying ) return;
        failedWindow = true;
        rememberFailedPaymentWindow( attemptId );
        release();
        if ( current() ) { setWindowExpired( true ); window.location.reload(); }
      } );
      gateway.open();
      opened = true;
    } catch { setResumeNote( 'Could not check your existing payment. Please check again.' ); }
    finally { if ( !opened ) release(); }
  };
  const downloadInvoice = async () => {
    if ( view !== 'paid' || !featureFlags.invoiceDownload || !invoiceIdentity || invoiceInFlight.current ) return;
    invoiceInFlight.current = true;
    setInvoiceBusy( true );
    setInvoiceNote( '' );
    const attemptId = attemptIdFromUrl();
    try {
      const session = getSession() || await restoreSession();
      if ( !session ) { redirectStatusAuth( attemptId ); return; }
      const outcome = await fetchInvoiceUrl( session.accessToken, invoiceIdentity.referenceId, invoiceIdentity.createdAt );
      if ( outcome.kind === 'ok' ) { triggerDownload( outcome.url ); return; }
      if ( outcome.kind === 'expired' ) { redirectStatusAuth( attemptId ); return; }
      setInvoiceNote( outcome.kind === 'none' ? 'Your invoice is not available yet. Check again later.'
        : outcome.kind === 'rate' ? 'Please wait a moment before trying again.'
        : 'Could not download your invoice. Please try again.' );
    } catch { setInvoiceNote( 'Could not download your invoice. Please try again.' ); }
    finally { invoiceInFlight.current = false; setInvoiceBusy( false ); }
  };

  useEffect( () => {
    setVaultReturnFile( vaultCheckoutReturnFor( attemptIdFromUrl() ) );
  }, [] );

  const poll = useCallback( async ( attemptId: string, stopped: () => boolean ): Promise<boolean> => {
    const stale = () => stopped() || attemptIdFromUrl() !== attemptId;
    let session;
    try {
      session = getSession() || await restoreSession();
    } catch {
      return false;
    }
    if ( stale() ) return true;
    if ( !session ) {
      redirectStatusAuth( attemptId );
      return true;
    }

    try {
      const readStatus = ( token: string ) => fetch( CHECKOUT_STATUS_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ token }`,
        },
        body: JSON.stringify( { action: 'status', paymentAttemptId: attemptId } ),
      } );
      let response = await readStatus( session.accessToken );
      if ( stale() ) return true;
      if ( response.status === 401 ) {
        // The same opaque refusal covers missing/foreign attempts and stale tokens.
        // Try a single session renewal; never loop or turn a refusal into a new payment.
        const renewed = await restoreRejectedSession( session.accessToken );
        if ( stale() ) return true;
        if ( !renewed ) { redirectStatusAuth( attemptId ); return true; }
        response = await readStatus( renewed.accessToken );
        if ( stale() ) return true;
        if ( response.status === 401 ) { setView( 'unavailable' ); return true; }
      }
      if ( !response.ok ) {
        setView( current => current === 'finalizing' ? current : 'unavailable' );
        return false;
      }

      const data = await response.json() as { attempt?: AttemptView };
      if ( stale() ) return true;
      const attempt = data.attempt || {};
      const nextView = viewFor( attempt.status, attempt.orderNumber );
      if ( isPaid( attempt.status ) ) clearFailedPaymentWindow( attemptId );
      setWindowExpired( !isPaid( attempt.status ) && failedPaymentWindow( attemptId ) );
      const reviewed = parseCheckoutQuote( { status: 'QUOTE_READY', quote: attempt.receipt } );
      setReceipt( reviewed && reviewed.charges.totalPaise === attempt.amountPaise
        && attempt.currency === reviewed.currency ? reviewed : null );
      setResumeAvailable( attempt.resumeAvailable === true && ( nextView === 'confirming' || nextView === 'failed' ) );
      setAmount( amountLabel( attempt.amountPaise, attempt.currency ) );
      if ( isPaid( attempt.status ) ) settlePaidCheckout( attemptId );
      if ( nextView === 'paid' ) {
        setOrderNumber( String( attempt.orderNumber ) );
        const invoice = attempt.invoiceIdentity;
        setInvoiceIdentity( invoice && typeof invoice.referenceId === 'string'
          && /^[A-Za-z0-9_-]+$/.test( invoice.referenceId )
          && typeof invoice.createdAt === 'number' && Number.isSafeInteger( invoice.createdAt ) && invoice.createdAt > 0
          ? { referenceId: invoice.referenceId, createdAt: invoice.createdAt } : null );
        trackMetaPurchase( attemptId, attempt.catalogEvent );
      }
      setView( nextView );
      return nextView !== 'confirming' && nextView !== 'finalizing';
    } catch {
      return false;
    }
  }, [] );

  useEffect( () => {
    const attemptId = attemptIdFromUrl();
    if ( window.location.pathname.replace( /\/$/, '' ) !== '/checkout' ) {
      window.location.replace( legacyCheckoutHref( window.location.search, window.location.hash ) );
      return undefined;
    }
    if ( !attemptId ) {
      window.location.replace( CHECKOUT_RECOVERY );
      return undefined;
    }

    let stopped = false;
    const startedAt = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async (): Promise<void> => {
      if ( stopped ) return;
      const done = await poll( attemptId, () => stopped );
      if ( stopped || done ) return;
      if ( Date.now() - startedAt > POLL_CEILING_MS ) {
        setStalled( true );
        return;
      }
      timer = setTimeout( tick, POLL_INTERVAL_MS );
    };
    void tick();
    return () => {
      stopped = true;
      if ( timer ) clearTimeout( timer );
    };
  }, [ poll ] );

  const copy = windowExpired && ( view === 'confirming' || view === 'failed' )
    ? { title: 'Payment window expired', note: 'The payment failed. No new order is created until payment is verified. We are checking the original payment automatically.' }
    : COPY[ view ];

  return (
    <>
      <Head>
        <title>{ `${ copy.title } | WECARE.DIGITAL` }</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <RotatingHero
        ariaLabel="WECARE.DIGITAL customer"
        frame={ copy.title }
        decorativeRotation
        words={ PUBLIC_TASK_HERO_WORDS.paymentStatus }
        mobileFoundation
        compact
      >
        <section className="co-card unified-checkout-container public-auth-task-container" aria-label="Checkout">
          <div role="status" aria-live="polite"><span className="co-sr-only">{ copy.title }</span>
          { copy.note && <p className="co-note">{ copy.note }</p> }</div>
          { view === 'paid'
            ? <div className="co-mark co-mark-paid" aria-hidden="true"><i className="co-tick" /></div>
            : <div className={ `co-mark co-mark-${ view }` } aria-hidden="true">{ ( view === 'confirming' || view === 'finalizing' ) && <Spinner size="lg" tone="brand" /> }</div> }

          { view === 'paid' && (
            <dl className="co-facts">
              <div className="co-fact">
                <dt>Order number</dt>
                <dd data-wc-no-translate="true">{ orderNumber }</dd>
              </div>
              { amount && !receipt && (
                <div className="co-fact">
                  <dt>Amount paid</dt>
                  <dd data-wc-no-translate="true">{ amount }</dd>
                </div>
              ) }
            </dl>
          ) }

          { ( view === 'confirming' || view === 'failed' ) && receipt && <section aria-label="Review existing payment" className="co-receipt">
            <h2>Price breakdown</h2>
            <CheckoutReceipt quote={ receipt } />
            { resumeAvailable && <div className="co-actions"><button className="co-auth-action co-auth-primary" data-wc-action="primary" data-wc-action-arrow="" type="button"
              disabled={ resumeBusy } aria-busy={ resumeBusy } onClick={ () => { void resumePayment(); } }>
              { resumeBusy ? 'Checking payment…' : windowExpired ? 'Open a new payment window' : 'Continue existing payment' }
            </button></div> }
            { resumeNote && <p role="status" className="co-note">{ resumeNote }</p> }
          </section> }
          { view === 'paid' && receipt && <section aria-label="Order receipt" className="co-receipt">
            <h2>Price breakdown</h2>
            <CheckoutReceipt quote={ receipt } paid />
          </section> }
          { view === 'paid' && !receipt && <p className="co-note" role="status">Your price breakdown is not available yet. You can check again without making another payment.</p> }
          { view === 'paid' && (
            <div className="co-actions">
              { featureFlags.invoiceDownload && <>
                <button className="co-auth-action co-auth-primary" data-wc-action="primary" data-wc-action-arrow="" type="button"
                  disabled={ invoiceBusy || !invoiceIdentity } aria-busy={ invoiceBusy }
                  onClick={ () => void downloadInvoice() }>{ invoiceBusy ? 'Downloading…' : 'Download invoice' }</button>
                { !invoiceIdentity && <p className="co-note" role="status">Your invoice is not available yet.</p> }
                { invoiceNote && <p className="co-note" role="status">{ invoiceNote }</p> }
              </> }
              { (!receipt || (featureFlags.invoiceDownload && !invoiceIdentity)) && <button className="co-auth-action" data-wc-action="secondary" data-wc-action-arrow="" type="button" onClick={ () => window.location.reload() }>Check again</button> }
              { vaultReturnFile && (
                /* A full page load: /vault is rendered without the analytics tags, which a
                   client-side navigation would carry over from this page. */
                <a className="co-auth-action co-auth-primary" data-wc-action="primary" data-wc-action-arrow=""
                  href={ `/vault/?file=${ encodeURIComponent( vaultReturnFile ) }` }
                  onClick={ forgetVaultCheckoutReturn }>
                  Return to Vault
                </a>
              ) }
              <Link className="co-auth-action" data-wc-action="secondary" data-wc-action-arrow="" href={ orderPagePath( orderNumber ) }>View orders</Link>
            </div>
          ) }

          { view === 'finalizing' && !stalled && (
            <div className="co-actions">
              <Link className="co-auth-action" data-wc-action="secondary" data-wc-action-arrow="" href="/orders/">View orders</Link>
            </div>
          ) }

          { stalled && ( view === 'confirming' || view === 'finalizing' || view === 'unavailable' ) && (
            <div className="co-actions">
              <button className="co-auth-action co-auth-primary" data-wc-action="primary" data-wc-action-arrow="" type="button" onClick={ () => window.location.reload() }>Check payment status</button>
              <Link className="co-auth-action" data-wc-action="secondary" data-wc-action-arrow="" href="/orders/">View orders</Link>
            </div>
          ) }

          { view === 'confirming' && !stalled && <div className="co-actions">
            <Link className="co-auth-action" data-wc-action="secondary" data-wc-action-arrow="" href="/orders/">View orders</Link>
          </div> }

          { view === 'failed' && (
            <div className="co-actions">
              <Link className="co-auth-action co-auth-primary" data-wc-action="primary" data-wc-action-arrow="" href={ CHECKOUT_RECOVERY }>Check existing payment</Link>
            </div>
          ) }

          { view === 'unavailable' && !stalled && (
            <div className="co-actions">
              <button className="co-auth-action co-auth-primary" data-wc-action="primary" data-wc-action-arrow="" type="button" onClick={ () => window.location.reload() }>Check payment status</button>
              <Link className="co-auth-action" data-wc-action="secondary" data-wc-action-arrow="" href="/orders/">Orders</Link>
            </div>
          ) }
        </section>

        <style jsx>{`
          .co-card{width:min(100%,560px);max-width:100%;margin:0;padding:clamp(28px,4vw,36px) clamp(24px,4.5vw,40px) clamp(30px,4.5vw,40px);border:1px solid var(--public-hairline);border-top:4px solid var(--public-brand-lime);border-radius:var(--public-card-radius);background:var(--public-bg);box-sizing:border-box;color:var(--public-text);font-family:var(--font-sans)}
          .co-receipt{margin-top:24px}.co-receipt h2{font-size:var(--public-card-size);margin:0 0 16px;color:var(--public-brand-green)}
          .co-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
          .co-mark{inline-size:56px;block-size:56px;margin-block-end:24px;border-radius:50%}
          .co-mark-confirming,.co-mark-finalizing{display:grid;place-items:center;color:#3da35a}
          .co-mark-confirming :global(svg),.co-mark-finalizing :global(svg){inline-size:100%;block-size:100%}
          .co-mark-paid{background:#3da35a;display:flex;align-items:center;justify-content:center}
          .co-tick{inline-size:10px;block-size:20px;box-sizing:border-box;border-right:3px solid #fff;border-bottom:3px solid #fff;transform:rotate(45deg) translateY(-2px)}
          .co-mark-failed,.co-mark-unavailable{background:rgba(0,0,0,.06)}
          .co-facts{margin:0;display:flex;flex-wrap:wrap;gap:24px 48px}
          .co-fact{display:flex;flex-direction:column;gap:6px}
          .co-facts dt{font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;color:var(--public-muted)}
          .co-facts dd{margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-brand-green);font-variant-numeric:tabular-nums}
          .co-note{margin:0 0 18px;font-size:var(--public-supporting-size);line-height:1.55;color:var(--public-brand-green);overflow-wrap:anywhere}
          .co-actions{margin-block-start:28px;display:grid;grid-template-columns:minmax(0,1fr);gap:10px;align-items:stretch}
          @media(max-width:767px){.co-card{width:100%;padding:24px 18px max(24px,env(safe-area-inset-bottom));border-radius:20px}.co-mark{inline-size:48px;block-size:48px;margin-block-end:18px}.co-actions{display:grid;grid-template-columns:1fr;width:100%;margin-block-start:22px}.co-card :global(.co-auth-action){width:100%}}
        `}</style>
      </RotatingHero>
    </>
  );
}
