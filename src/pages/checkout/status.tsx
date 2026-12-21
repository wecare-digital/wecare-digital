import { scheduleRequest } from '../../lib/scheduleRequest';
import Head from 'next/head';
import { useTaskPolicy } from '../../components/public/CheckoutPolicy';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import { getSession, restoreSession, restoreRejectedSession } from '../../lib/customerAuth';
import Spinner from '../../components/ui/Spinner';
import CheckoutReceipt from '../../components/cart/CheckoutReceipt';
import Button from '../../components/ui/Button';
import { parseCheckoutQuote, type CheckoutQuote } from '../../lib/checkoutQuote';
import { fetchInvoiceUrl, triggerDownload } from '../../lib/customerInvoice';
import { featureFlags } from '../../config/featureFlags';
import { settlePaidCheckout } from '../../lib/checkoutHandoff';
import { vaultCheckoutReturnFor, forgetVaultCheckoutReturn } from '../../lib/vaultCheckoutReturn';
import { CHECKOUT_ACTIVE_HOP_KEY, CHECKOUT_NOTICE_KEY, CHECKOUT_PATH, CHECKOUT_RECOVERY, CHECKOUT_STATUS_RETURN, RETRY_NOTICE, legacyCheckoutHref, resolveCheckoutRoute, validCheckoutAttemptId } from '../../lib/checkoutRoute';
import { amountLabel, isPaid } from '../../lib/paymentVocabulary';
import { trackMetaPurchase, type PaidCatalogEvent } from '../../lib/metaPixel';
import { isConfirmedState, mayTransition, parsePaymentState, type PaymentState } from '../../lib/paymentState';
import { loadRazorpaySdk, type RazorpaySuccess, SINGLE_PAYMENT_WINDOW_OPTIONS } from '../../lib/razorpayCheckout';
import { usePaymentVerification } from '../../hooks/usePaymentVerification';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';
const CHECKOUT_STATUS_URL = `${ API_BASE }/ecommerce/checkout/status`;

interface AttemptView {
  status?: string;
  paymentState?: string;
  orderNumber?: string | null;
  amountPaise?: number | null;
  currency?: string | null;
  catalogEvent?: PaidCatalogEvent;
  receipt?: unknown;
  resumeAvailable?: boolean;
  checkoutReplaced?: boolean;
  invoiceIdentity?: { referenceId?: unknown; createdAt?: unknown };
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

/** Back to the ordinary Pay screen. The earlier attempt is already confirmed unpaid by the server. */
function returnToPay (): void {
  try { window.sessionStorage.setItem( CHECKOUT_NOTICE_KEY, RETRY_NOTICE ); } catch { /* Notice is optional. */ }
  window.location.replace( CHECKOUT_PATH );
}

const HEADLINE: Partial<Record<PaymentState, { title: string; note: string }>> = {
  VERIFYING: { title: 'Verifying payment', note: 'Please do not pay again.' },
  PENDING: { title: 'Payment pending', note: 'We haven’t received payment confirmation yet. Please do not pay again. If you were charged, contact customer care using Policy details below.' },
  FINALIZING: { title: 'Payment confirmed', note: 'Your receipt is being prepared. Please do not pay again.' },
  SUCCESS: { title: 'Payment successful', note: 'Your payment is complete.' },
  // Server-confirmed unpaid. These two leave for the Pay screen at once; the copy only covers the frame before that.
  CANCELLED: { title: 'Payment not completed', note: RETRY_NOTICE },
  RETRY_ALLOWED: { title: 'Payment not completed', note: RETRY_NOTICE },
  UNAVAILABLE: { title: 'Payment status unavailable', note: 'Please do not pay again. We will keep checking while this page is open.' },
};

export default function CheckoutStatus (): React.ReactElement {
  const [ state, setState ] = useState<PaymentState>( 'VERIFYING' );
  const stateRef = useRef<PaymentState>( 'VERIFYING' );
  const [ amount, setAmount ] = useState( '' );
  const [ receipt, setReceipt ] = useState<CheckoutQuote | null>( null );
  const [ replaced, setReplaced ] = useState( false );
  const [ resumeAvailable, setResumeAvailable ] = useState( false );
  const [ invoiceIdentity, setInvoiceIdentity ] = useState<{ referenceId: string; createdAt: number } | null>( null );
  const [ vaultReturnFile, setVaultReturnFile ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const [ note, setNote ] = useState( '' );
  const [ attemptId, setAttemptId ] = useState( '' );
  const payInFlight = useRef( false );
  const invoiceInFlight = useRef( false );
  const tracked = useRef( false );
  const readSeq = useRef( 0 );
  const readFailures = useRef( 0 );
  const invoiceReads = useRef( 0 );
  const [ awaitingInvoice, setAwaitingInvoice ] = useState( false );

  /** `local` marks a customer-initiated change (a payment window just ran); server reads never reset PENDING. */
  const apply = useCallback( ( next: PaymentState, local = false ): boolean => {
    if ( !mayTransition( stateRef.current, next ) ) return false;
    if ( !local && stateRef.current === 'PENDING' && next === 'VERIFYING' ) return false;
    stateRef.current = next;
    setState( next );
    return true;
  }, [] );

  useEffect( () => scheduleRequest( () => {
    const id = attemptIdFromUrl();
    if ( window.location.pathname.replace( /\/$/, '' ) !== '/checkout' ) {
      window.location.replace( legacyCheckoutHref( window.location.search, window.location.hash ) );
      return;
    }
    if ( !id ) { window.location.replace( CHECKOUT_RECOVERY ); return; }
    setAttemptId( id );
    setVaultReturnFile( vaultCheckoutReturnFor( id ) );
  } ), [] );

  // Navigate only after the unpaid notice has committed and had a paint opportunity.
  useEffect( () => {
    if ( !attemptId || !( state === 'CANCELLED' || ( state === 'RETRY_ALLOWED' && !resumeAvailable ) ) ) return;
    let frame = requestAnimationFrame( () => {
      frame = requestAnimationFrame( () => {
        if ( stateRef.current === state && attemptIdFromUrl() === attemptId ) returnToPay();
      } );
    } );
    return () => cancelAnimationFrame( frame );
  }, [ attemptId, state, resumeAvailable ] );

  /** One read-only status request. The server also reconciles the provider order on each read. */
  const read = useCallback( async ( signal: AbortSignal ): Promise<boolean> => {
    const id = attemptId;
    const seq = ++readSeq.current;
    const stale = () => signal.aborted || seq !== readSeq.current || attemptIdFromUrl() !== id;
    const session = getSession() || await restoreSession();
    if ( stale() ) return true;
    if ( !session ) { redirectStatusAuth( id ); return true; }
    const send = ( token: string ) => fetch( CHECKOUT_STATUS_URL, {
      method: 'POST', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ token }` },
      body: JSON.stringify( { action: 'status', paymentAttemptId: id } ),
    } );
    /** A failed read is never a payment outcome. After three in a row the screen says so and keeps reading on wake-ups. */
    const failed = (): boolean => {
      readFailures.current += 1;
      if ( readFailures.current >= 3 ) apply( 'UNAVAILABLE' );
      return false;
    };
    let response: Response;
    try { response = await send( session.accessToken ); }
    catch { return stale() ? true : failed(); }
    if ( stale() ) return true;
    if ( response.status === 401 ) {
      const renewed = await restoreRejectedSession( session.accessToken );
      if ( stale() ) return true;
      if ( !renewed ) { redirectStatusAuth( id ); return true; }
      try { response = await send( renewed.accessToken ); }
      catch { return stale() ? true : failed(); }
      if ( stale() ) return true;
      if ( response.status === 401 ) { apply( 'UNAVAILABLE' ); return false; }
    }
    if ( !response.ok ) return failed();
    let data: { attempt?: AttemptView };
    try { data = await response.json() as { attempt?: AttemptView }; }
    catch { return stale() ? true : failed(); }
    readFailures.current = 0;
    if ( stale() ) return true;
    const attempt = data.attempt || {};
    const paid = isPaid( attempt.status );
    let next = parsePaymentState( attempt.paymentState );
    if ( paid && next !== 'SUCCESS' && next !== 'FINALIZING' ) next = 'FINALIZING';
    const reviewed = parseCheckoutQuote( { status: 'QUOTE_READY', quote: attempt.receipt } );
    // "Safe to retry" without a receipt this screen can show would be a blank panel: keep verifying.
    if ( next === 'RETRY_ALLOWED' && attempt.resumeAvailable === true && !( reviewed
      && reviewed.charges.totalPaise === attempt.amountPaise && attempt.currency === reviewed.currency ) ) next = 'VERIFYING';
    // A late, older answer never downgrades a confirmed payment.
    if ( isConfirmedState( stateRef.current ) && !isConfirmedState( next ) ) return false;
    const leaving = ( next === 'RETRY_ALLOWED' && attempt.resumeAvailable !== true ) || next === 'CANCELLED';
    if ( !leaving ) { try { window.sessionStorage.removeItem( CHECKOUT_ACTIVE_HOP_KEY ); } catch { /* One-shot loop guard only. */ } }
    setReceipt( reviewed && reviewed.charges.totalPaise === attempt.amountPaise
      && attempt.currency === reviewed.currency ? reviewed : null );
    setAmount( amountLabel( attempt.amountPaise, attempt.currency ) );
    setResumeAvailable( attempt.resumeAvailable === true );
    setReplaced( attempt.checkoutReplaced === true && !paid );
    if ( paid ) settlePaidCheckout( id );
    if ( next === 'SUCCESS' ) {
      const invoice = attempt.invoiceIdentity;
      setInvoiceIdentity( invoice && typeof invoice.referenceId === 'string'
        && /^[A-Za-z0-9_-]+$/.test( invoice.referenceId )
        && typeof invoice.createdAt === 'number' && Number.isSafeInteger( invoice.createdAt ) && invoice.createdAt > 0
        ? { referenceId: invoice.referenceId, createdAt: invoice.createdAt } : null );
      if ( !tracked.current ) { tracked.current = true; trackMetaPurchase( id, attempt.catalogEvent ); }
      // The receipt appears without a reload: keep reading (bounded) until the invoice identity exists.
      invoiceReads.current += 1;
      const waiting = featureFlags.invoiceDownload && !( invoice && typeof invoice.referenceId === 'string' ) && invoiceReads.current < 10;
      setAwaitingInvoice( waiting );
      if ( stateRef.current === 'SUCCESS' || apply( 'SUCCESS' ) ) return !waiting;
    }
    // Server-confirmed unpaid and no same-order reopen: back to the ordinary Pay screen.
    if ( leaving ) {
      apply( next );
      return true;
    }
    apply( next );
    return next === 'RETRY_ALLOWED' && stateRef.current === 'RETRY_ALLOWED';
  }, [ attemptId, apply ] );

  const verifying = !!attemptId && ( state === 'VERIFYING' || state === 'PENDING' || state === 'FINALIZING' || state === 'UNAVAILABLE' );
  const { refresh } = usePaymentVerification( {
    enabled: verifying || awaitingInvoice, context: attemptId, read,
    onWindowEnd: () => { if ( stateRef.current === 'VERIFYING' ) apply( 'PENDING' ); },
  } );

  /** Pay on the SAME provider order, only after the server read back that no payment exists on it. */
  const pay = async () => {
    if ( payInFlight.current || state !== 'RETRY_ALLOWED' || !resumeAvailable || !receipt ) return;
    payInFlight.current = true;
    setBusy( true );
    setNote( '' );
    const id = attemptId;
    let opened = false;
    let verifyingCallback = false;
    const release = () => { payInFlight.current = false; setBusy( false ); };
    try {
      const session = getSession() || await restoreSession();
      if ( !session ) { redirectStatusAuth( id ); return; }
      const response = await fetch( CHECKOUT_STATUS_URL, {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ session.accessToken }` },
        body: JSON.stringify( { action: 'resume-checkout', paymentAttemptId: id } ),
      } );
      if ( response.status === 401 ) { redirectStatusAuth( id ); return; }
      const data = await response.json();
      if ( response.ok && data.status === 'VERIFIED_PAID' ) { apply( 'VERIFYING', true ); refresh(); return; }
      const options = data.options;
      if ( !response.ok || data.status !== 'CHECKOUT_OPTIONS_READY' || !options
        || options.paymentAttemptId !== id || options.amountPaise !== receipt.charges.totalPaise
        || options.currency !== 'INR' || typeof options.orderId !== 'string' || !/^order_[A-Za-z0-9]+$/.test( options.orderId )
        || typeof options.keyId !== 'string' || !/^rzp_(test|live)_[A-Za-z0-9]+$/.test( options.keyId ) ) {
        // The server no longer says retry is safe. Return to verification, never to a new charge.
        apply( 'VERIFYING', true );
        refresh();
        return;
      }
      if ( !await loadRazorpaySdk() || !window.Razorpay ) { setNote( 'Payment is unavailable right now. Please try again shortly.' ); return; }
      const gateway = new window.Razorpay( {
        ...SINGLE_PAYMENT_WINDOW_OPTIONS,
        key: options.keyId, amount: options.amountPaise, currency: 'INR', order_id: options.orderId,
        name: 'WECARE.DIGITAL', description: 'WECARE.DIGITAL payment',
        theme: { color: '#1a3a2a' },
        handler: async ( result: RazorpaySuccess ) => {
          if ( verifyingCallback ) return;
          verifyingCallback = true;
          apply( 'VERIFYING', true );
          try {
            if ( result.razorpay_order_id === options.orderId ) {
              await fetch( API_BASE + '/ecommerce/verify-callback', {
                method: 'POST', cache: 'no-store',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ session.accessToken }` },
                body: JSON.stringify( { action: 'verify', razorpay_order_id: result.razorpay_order_id,
                  razorpay_payment_id: result.razorpay_payment_id, razorpay_signature: result.razorpay_signature } ),
              } );
            }
          } catch { /* The provider read-back remains the authority. */ }
          finally { release(); refresh(); }
        },
        // A closed window proves nothing: read the authoritative state, never reopen or recreate.
        modal: { ondismiss: () => { if ( !verifyingCallback ) { apply( 'VERIFYING', true ); release(); refresh(); } } },
      } );
      gateway.open();
      opened = true;
    } catch { setNote( 'Payment is unavailable right now. Please try again shortly.' ); }
    finally { if ( !opened ) release(); }
  };

  const downloadReceipt = async () => {
    if ( state !== 'SUCCESS' || !featureFlags.invoiceDownload || !invoiceIdentity || invoiceInFlight.current ) return;
    invoiceInFlight.current = true;
    setBusy( true );
    setNote( '' );
    try {
      const session = getSession() || await restoreSession();
      if ( !session ) { redirectStatusAuth( attemptId ); return; }
      const outcome = await fetchInvoiceUrl( session.accessToken, invoiceIdentity.referenceId, invoiceIdentity.createdAt );
      if ( outcome.kind === 'ok' ) { triggerDownload( outcome.url ); return; }
      if ( outcome.kind === 'expired' ) { redirectStatusAuth( attemptId ); return; }
      setNote( 'Your receipt is not ready yet.' );
    } catch { setNote( 'Your receipt is not ready yet.' ); }
    finally { invoiceInFlight.current = false; setBusy( false ); }
  };

  const product = receipt?.items?.[ 0 ]?.name || '';
  const payable = state === 'RETRY_ALLOWED' && resumeAvailable && !!receipt;
  // Keep listening for a late capture without asking the customer to wait on an old link.
  const oldLink = replaced && ( state === 'VERIFYING' || state === 'PENDING' );
  const checking = verifying && state !== 'PENDING' && !oldLink;
  const head = oldLink ? {
    title: 'Checkout replaced',
    note: 'A newer checkout replaced this link. If you were charged, please do not pay again. Contact customer care using Policy details below.',
  } : HEADLINE[ state ];
  const exitHref = vaultReturnFile ? `/vault/?file=${ encodeURIComponent( vaultReturnFile ) }` : '/';
  useTaskPolicy( payable ? null : state === 'SUCCESS' ? '/checkout/success' : '/checkout/status' );
  const title = payable ? 'Payment' : head?.title || 'Payment';

  return (
    <>
      <Head>
        <title>{ `${ title } | WECARE.DIGITAL` }</title>
        <meta name="robots" content="noindex,nofollow" />
      </Head>
      <main className="pay-wrap">
        <section className="pay-panel unified-checkout-container public-auth-task-container" aria-labelledby="pay-heading" aria-busy={ checking }
          data-public-task-frame={ checking ? 'checking' : 'idle' } data-payment-state={ state }>
          <h1 id="pay-heading" className="pay-heading">{ title }</h1>
          { product && <p className="pay-product">{ product }</p> }
          { amount && <p className="pay-amount" data-wc-no-translate="true">{ amount }</p> }
          { !payable && <p className="pay-note" role="status" aria-live="polite">{ head?.note }</p> }
          { checking && state !== 'UNAVAILABLE' && <Spinner size="md" tone="brand" /> }

          { payable && receipt && <>
            <p className="pay-note" role="status">{ RETRY_NOTICE }</p>
            <details className="pay-breakdown">
              <summary>Price breakdown</summary>
              <CheckoutReceipt quote={ receipt } />
            </details>
            <div className="pay-actions">
              <Button className="pay-action" variant="secondary" glyph={ false } type="button" disabled={ busy }
                onClick={ () => window.location.assign( exitHref ) }>Cancel</Button>
              <Button className="pay-action" variant="primary" type="button" loading={ busy }
                onClick={ () => { void pay(); } }>{ amount ? `Pay ${ amount }` : 'Pay' }</Button>
            </div>
          </> }

          { !payable && state !== 'SUCCESS' && state !== 'RETRY_ALLOWED' && (
            <a className="pay-exit" href={ exitHref }>Done</a>
          ) }
          { state === 'SUCCESS' && (
            <div className="pay-actions">
              { featureFlags.invoiceDownload && invoiceIdentity && <Button className="pay-action" variant="secondary" icon="download" type="button"
                loading={ busy } onClick={ () => { void downloadReceipt(); } }>Receipt</Button> }
              <a className="pay-action" data-wc-action="primary" data-wc-action-arrow="" href={ exitHref }
                onClick={ vaultReturnFile ? forgetVaultCheckoutReturn : undefined }>Done</a>
            </div>
          ) }
          { note && <p className="pay-note" role="status">{ note }</p> }
        </section>
        <style jsx>{`
          .pay-wrap{display:flex;justify-content:center;padding:clamp(108px,14vw,132px) 16px clamp(24px,5vw,56px)}
          .pay-panel{width:100%;max-width:440px;box-sizing:border-box;display:grid;gap:10px;padding:clamp(18px,4vw,28px);border:2px solid var(--public-brand-lime);border-radius:var(--public-card-radius);color:var(--public-text);font-family:var(--font-sans);background:#fff}
          .pay-heading{margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);color:var(--public-brand-green)}
          .pay-product{margin:0;font-size:var(--public-supporting-size);color:var(--public-muted);overflow-wrap:anywhere}
          .pay-amount{margin:0;font-size:clamp(24px,5vw,32px);font-weight:var(--public-card-weight);font-variant-numeric:tabular-nums;color:var(--public-brand-green)}
          .pay-note:empty{display:none}
          .pay-note{margin:0;font-size:var(--public-supporting-size);line-height:1.5;color:var(--public-brand-green);overflow-wrap:anywhere}
          .pay-breakdown summary{cursor:pointer;font-size:var(--public-supporting-size);color:var(--public-brand-green);padding:12px 0}
          .pay-exit{justify-self:start;min-height:44px;display:inline-flex;align-items:center;font-size:var(--public-supporting-size);color:var(--public-brand-green)}
          .pay-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-block-start:6px}
          .pay-panel :global(.pay-action){min-height:44px;width:100%}
        `}</style>
      </main>
    </>
  );
}
