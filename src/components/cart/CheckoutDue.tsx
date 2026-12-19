import Head from 'next/head';
import Link from 'next/link';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import { getSession, restoreSession, restoreRejectedSession } from '../../lib/customerAuth';
import { formatPaiseINR } from '../../lib/money';
import { requestSignInHref } from '../../lib/orderActionRoute';
import { dueCheckoutHref } from '../../lib/orderRequestSelection';
import { validCheckoutAttemptId } from '../../lib/checkoutRoute';
import { loadRazorpaySdk, type RazorpaySuccess, SINGLE_PAYMENT_WINDOW_OPTIONS, expireOnPaymentFailure } from '../../lib/razorpayCheckout';
import { fetchDueInvoiceUrl, triggerDownload } from '../../lib/customerInvoice';
import RotatingHero from '../RotatingHero';
import { PUBLIC_TASK_HERO_WORDS } from '../../lib/publicHeroRotation';
import { CHECKOUT_REQUEST_HERO } from '../../content/checkoutHero';
import { usePaymentVerification } from '../../hooks/usePaymentVerification';

const API = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
const lines = [ [ 'subtotal', 'Items Subtotal' ], [ 'discount', 'Discount' ], [ 'shipping', 'Shipping' ], [ 'handling', 'Handling' ], [ 'tax', 'Tax' ], [ 'convenienceFee', 'Convenience fee (including tax)' ] ] as const;
type Review = { invoiceId: string; invoiceNumber: string; amountPaise: number; currency: 'INR'; breakdownPaise: Record<string, number> | null; paymentAvailable: boolean; collectionState: 'REVIEW_REQUIRED' | 'DISABLED' | 'READY' };
type Progress = { amountPaise: number; resumeAvailable: boolean; invoiceNumber?: string; receiptAvailable?: boolean; slotReleased?: boolean };
type State = 'loading' | 'signed-out' | 'ready' | 'pending' | 'paid' | 'error';

function positivePaise ( value: unknown ): value is number {
  return typeof value === 'number' && Number.isSafeInteger( value ) && value > 0;
}

function parseReview ( value: unknown, invoiceId: string ): Review | null {
  if ( !value || typeof value !== 'object' ) return null;
  const row = value as Partial<Review> & { collectionSequence?: unknown };
  if ( row.invoiceId !== invoiceId || row.currency !== 'INR'
    || typeof row.invoiceNumber !== 'string' || !row.invoiceNumber || row.invoiceNumber.length > 128
    || !positivePaise( row.amountPaise ) || typeof row.paymentAvailable !== 'boolean' ) return null;
  const ready = row.paymentAvailable === true && row.collectionState === 'READY' && row.collectionSequence === 0;
  if ( row.paymentAvailable && !ready ) return null;
  const detail = row.breakdownPaise;
  const valid = detail && lines.every( ( [ field ] ) => Number.isSafeInteger( detail[field] ) && detail[field] >= 0 )
    && detail.discount <= detail.subtotal
    && detail.subtotal - detail.discount + detail.shipping + detail.handling + detail.tax + detail.convenienceFee === row.amountPaise;
  return { invoiceId, invoiceNumber: row.invoiceNumber, amountPaise: row.amountPaise, currency: 'INR',
    breakdownPaise: valid && detail ? detail : null, paymentAvailable: ready,
    collectionState: ready ? 'READY' : row.collectionState === 'DISABLED' ? 'DISABLED' : 'REVIEW_REQUIRED' };
}

/** An existing invoice is never converted into a cart. Only the server can offer
 * payment options; this component does not enable the production release gate. */
export default function CheckoutDue ( { invoiceId, requestPage = false }: { invoiceId: string; requestPage?: boolean } ): React.ReactElement {
  const [ state, setState ] = useState<State>( 'loading' );
  const [ review, setReview ] = useState<Review | null>( null );
  const [ progress, setProgress ] = useState<Progress | null>( null );
  const [ note, setNote ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const [ slow, setSlow ] = useState( false );
  const [ revision, setRevision ] = useState( 0 );
  useEffect( () => {
    if ( state === 'signed-out' ) window.location.replace( requestPage ? requestSignInHref( { action: 'review-pay', invoice: invoiceId } ) : '/auth?return=' + ( dueCheckoutHref( invoiceId ) || '/checkout/' ) );
  }, [ state, requestPage, invoiceId ] );
  const mounted = useRef( false );
  const operation = useRef( false );
  const callback = useRef( false );
  const statusRead = useRef( 0 );
  const settled = useRef( false );
  const progressRef = useRef<Progress | null>( null );
  useEffect( () => { progressRef.current = progress; }, [ progress ] );

  const call = useCallback( async ( action: string, fields: Record<string, unknown> = {} ) => {
    let session = getSession() || await restoreSession();
    if ( !session ) throw new Error( 'SESSION_EXPIRED' );
    const send = ( token: string ) => fetch( API, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify( { ...fields, action, invoiceId } ),
    } );
    let response = await send( session.accessToken );
    if ( response.status === 401 ) {
      session = await restoreRejectedSession( session.accessToken );
      if ( !session ) throw new Error( 'SESSION_EXPIRED' );
      response = await send( session.accessToken );
    }
    if ( response.status === 401 ) throw new Error( 'SESSION_EXPIRED' );
    return { ok: response.ok, data: await response.json() };
  }, [ invoiceId ] );

  const apply = useCallback( ( data: Record<string, unknown>, expected?: number ): boolean => {
    if ( !mounted.current || data.invoiceId !== invoiceId || data.currency !== 'INR'
      || !positivePaise( data.amountPaise ) || ( expected !== undefined && data.amountPaise !== expected ) ) return false;
    if ( data.status === 'ORIGINAL_INVOICE_PAID' && typeof data.invoiceNumber === 'string'
      && !!data.invoiceNumber && data.invoiceNumber.length <= 128 ) {
      settled.current = true;
      setProgress( { amountPaise: data.amountPaise, resumeAvailable: false, invoiceNumber: data.invoiceNumber,
        receiptAvailable: data.receiptAvailable === true, slotReleased: data.slotReleased === true } );
      setState( 'paid' );
      setSlow( false );
      setNote( '' );
      return true;
    }
    if ( data.status === 'DUES_PAYMENT_CONFIRMING' && !settled.current ) {
      setProgress( { amountPaise: data.amountPaise, resumeAvailable: data.resumeAvailable === true } );
      setState( 'pending' );
      setNote( '' );
      return true;
    }
    return false;
  }, [ invoiceId ] );

  /** 'applied': the server reported paid or confirming. 'unconfirmed': a successful read that reported neither. 'unread': no usable read. */
  const checkStatus = useCallback( async ( expected?: number ): Promise<'applied' | 'unconfirmed' | 'unread'> => {
    const read = ++statusRead.current;
    try {
      const result = await call( 'customer-dues-payment-status' );
      if ( !mounted.current || read !== statusRead.current ) return 'unread';
      if ( result.ok && apply( result.data, expected ) ) return 'applied';
      if ( settled.current ) return 'applied';
      // A failed read says nothing about the payment: only a successful read that is not confirming clears Pay-again.
      if ( !result.ok ) return 'unread';
      setProgress( prior => prior ? { ...prior, resumeAvailable: false } : null );
      return 'unconfirmed';
    } catch ( error ) {
      if ( !mounted.current || read !== statusRead.current || settled.current ) return 'unread';
      if ( error instanceof Error && error.message === 'SESSION_EXPIRED' ) setState( 'signed-out' );
      return 'unread';
    }
  }, [ apply, call ] );

  useEffect( () => {
    mounted.current = true;
    let current = true;
    const run = async () => {
      try {
        const result = await call( 'customer-dues-review' );
        if ( !current ) return;
        const value = result.ok ? parseReview( result.data?.invoice, invoiceId ) : null;
        if ( value ) {
          setReview( value );
          setState( 'ready' );
          if ( value.collectionState !== 'REVIEW_REQUIRED' ) return;
        }
        // A paid invoice is no longer in the outstanding list. Read the
        // exact collection status to recover a closed tab or paid receipt.
        const status = await call( 'customer-dues-payment-status' );
        if ( !current ) return;
        if ( status.ok && apply( status.data, value?.amountPaise ) ) return;
        if ( !value ) setState( 'error' );
      } catch ( error ) {
        if ( current ) setState( error instanceof Error && error.message === 'SESSION_EXPIRED' ? 'signed-out' : 'error' );
      }
    };
    void run();
    return () => { current = false; mounted.current = false; };
  }, [ invoiceId, revision, call, apply ] );

  usePaymentVerification( {
    enabled: state === 'pending', context: invoiceId,
    read: async () => {
      if ( operation.current || callback.current || settled.current ) return settled.current;
      await checkStatus( progress?.amountPaise );
      return settled.current;
    },
    onWindowEnd: () => setSlow( true ),
  } );
  // A recorded payment whose receipt is still being prepared completes automatically.
  usePaymentVerification( {
    enabled: state === 'paid' && !!progress && !progress.receiptAvailable, context: invoiceId + ':receipt',
    read: async () => {
      if ( operation.current || callback.current ) return false;
      try {
        const result = await call( 'customer-dues-payment-complete' );
        if ( result.ok && apply( result.data, progress?.amountPaise ) ) return progressRef.current?.receiptAvailable === true;
      } catch { /* Receipt preparation is independent of the payment. */ }
      return false;
    },
    onWindowEnd: () => undefined,
  } );
  // A transient verification failure of the invoice itself retries without a button.
  usePaymentVerification( {
    enabled: state === 'error', context: invoiceId + ':review', activeMs: 20000, totalMs: 60000,
    read: async () => { setRevision( n => n + 1 ); return false; },
    onWindowEnd: () => undefined,
  } );

  const pay = async ( resume: boolean ) => {
    if ( operation.current || callback.current || settled.current ) return;
    const amount = resume ? progress?.amountPaise : review?.amountPaise;
    if ( !positivePaise( amount ) || ( resume ? state !== 'pending' || !progress?.resumeAvailable
      : state !== 'ready' || !review?.paymentAvailable ) ) return;
    operation.current = true;
    statusRead.current += 1;
    setBusy( true );
    setNote( '' );
    const before = { progress, state: state === 'pending' ? 'pending' as const : 'ready' as const };
    setProgress( { amountPaise: amount, resumeAvailable: false } );
    setState( 'pending' );
    let opened = false;
    /** Nothing reached the provider and the server does not report a payment in progress: Pay is ordinary again. */
    const rollBack = async () => {
      const outcome = await checkStatus( amount );
      if ( opened || outcome === 'applied' || !mounted.current || settled.current ) return;
      setProgress( before.progress );
      setState( before.state );
    };
    const release = () => {
      operation.current = false;
      if ( mounted.current ) setBusy( false );
    };
    try {
      const result = await call( resume ? 'customer-dues-payment-resume' : 'customer-dues-payment-prepare',
        { expectedTotalPaise: amount, ...( resume ? {} : { collectionSequence: 0 } ) } );
      if ( !mounted.current ) return;
      if ( result.ok && apply( result.data, amount ) ) return;
      const options = result.data?.options;
      if ( !result.ok || result.data.status !== 'CHECKOUT_OPTIONS_READY' || !options
        || options.amountPaise !== amount || options.currency !== 'INR'
        || typeof options.keyId !== 'string' || !/^rzp_(test|live)_[A-Za-z0-9]+$/.test( options.keyId )
        || typeof options.orderId !== 'string' || !/^order_[A-Za-z0-9]+$/.test( options.orderId )
        || !validCheckoutAttemptId( options.paymentAttemptId ) ) {
        await rollBack();
        return;
      }
      if ( !await loadRazorpaySdk() || !window.Razorpay || !mounted.current ) {
        setNote( 'Payment window unavailable. Please try again shortly.' );
        await rollBack();
        return;
      }
      let failureReadStarted = false;
      const gateway = new window.Razorpay( {
        ...SINGLE_PAYMENT_WINDOW_OPTIONS,
        key: options.keyId, order_id: options.orderId, amount, currency: 'INR',
        name: 'WECARE.DIGITAL', description: 'Original invoice payment',
        theme: { color: '#1a3a2a' },
        handler: async ( result: RazorpaySuccess ) => {
          if ( callback.current || settled.current ) return;
          callback.current = true;
          statusRead.current += 1;
          try {
            if ( result.razorpay_order_id === options.orderId ) {
              const verified = await call( 'customer-dues-payment-verify', {
                razorpay_order_id: result.razorpay_order_id, razorpay_payment_id: result.razorpay_payment_id,
                razorpay_signature: result.razorpay_signature,
              } );
              if ( verified.ok && apply( verified.data, amount ) ) return;
            }
            await checkStatus( amount );
          } catch { await checkStatus( amount ); }
          finally { callback.current = false; release(); }
        },
        modal: { ondismiss: () => {
          if ( !callback.current && !failureReadStarted ) {
            // Hold the local operation until the status read completes. A
            // dismissed modal has not made a fresh retry safe.
            void checkStatus( amount ).finally( release );
          }
        } },
      } );
      expireOnPaymentFailure( gateway, () => {
        if ( !mounted.current || callback.current || settled.current ) return;
        failureReadStarted = true;
        void checkStatus( amount ).finally( release );
      } );
      gateway.open();
      opened = true;
    } catch { await rollBack(); }
    finally { if ( !opened ) release(); }
  };

  const download = async () => {
    if ( operation.current || !progress?.receiptAvailable || state !== 'paid' ) return;
    operation.current = true; setBusy( true );
    try {
      const session = getSession() || await restoreSession();
      if ( !session ) { setState( 'signed-out' ); return; }
      const result = await fetchDueInvoiceUrl( session.accessToken, invoiceId );
      if ( !mounted.current ) return;
      if ( result.kind === 'ok' ) triggerDownload( result.url );
      else if ( result.kind === 'expired' ) setState( 'signed-out' );
      else setNote( 'Your receipt is not ready yet.' );
    } catch { if ( mounted.current ) setNote( 'Invoice download unavailable.' ); }
    finally { operation.current = false; if ( mounted.current ) setBusy( false ); }
  };

  return <><Head><title>{ requestPage ? "Request" : "Invoice checkout" } | WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head>
    <RotatingHero ariaLabel="Original invoice checkout" { ...( requestPage ? CHECKOUT_REQUEST_HERO : { badgeLabel: "Invoice", frame: "Invoice", words: PUBLIC_TASK_HERO_WORDS.invoice, decorativeRotation: true } ) } compact mobileFoundation>
      <section className="unified-checkout-container public-auth-task-container" aria-label="Original invoice" data-public-task-frame={ state === 'loading' || busy ? 'checking' : 'idle' } aria-busy={ state === 'loading' || ( state === 'pending' && !( progress && progress.resumeAvailable ) ) }>
        { state === 'loading' && <p role="status" className="due-sr-only">Checking your invoice</p> }
        { state === 'signed-out' && <p role="status">Opening sign in…</p> }
        { state === 'error' && <p role="status">This invoice could not be verified yet. We will keep trying.</p> }
        { state === 'ready' && review && <>
          <h2>Payment</h2>
          <p>Invoice <strong data-wc-no-translate>{ review.invoiceNumber }</strong></p>
          { review.breakdownPaise && <details><summary>Price breakdown</summary><dl>{ lines.map( ( [ field, label ] ) => <div key={ field }><dt>{ label }</dt><dd>{ field === 'discount' && review.breakdownPaise![field] > 0 ? '−' : '' }{ formatPaiseINR( review.breakdownPaise![field], 'INR' ) }</dd></div> ) }</dl></details> }
          <p>Total payable <strong>{ formatPaiseINR( review.amountPaise, 'INR' ) }</strong></p>
          { review.paymentAvailable ? <div className="due-actions">
              <Link className="checkout-action" data-wc-action="secondary" href="/orders/">Cancel</Link>
              <Button className="checkout-action" variant="primary" type="button" disabled={ busy } onClick={ () => { void pay( false ); } }>Pay { formatPaiseINR( review.amountPaise, 'INR' ) }</Button>
            </div>
            : <><p role="status">{ review.collectionState === 'REVIEW_REQUIRED' ? 'This invoice is being reconciled. Please do not pay again.' : 'Online payment is not available for this invoice yet.' }</p>
              <Link className="checkout-action" data-wc-action="secondary" href="/orders/">Cancel</Link></> }
        </> }
        { state === 'pending' && progress && progress.resumeAvailable && <>
          <h2>Payment</h2><p role="status">Payment not completed. You can safely try again.</p>
          <p>Total payable <strong>{ formatPaiseINR( progress.amountPaise, 'INR' ) }</strong></p>
          <div className="due-actions">
            <Link className="checkout-action" data-wc-action="secondary" href="/orders/">Cancel</Link>
            <Button className="checkout-action" variant="primary" type="button" disabled={ busy } onClick={ () => { void pay( true ); } }>Pay { formatPaiseINR( progress.amountPaise, 'INR' ) }</Button>
          </div>
        </> }
        { state === 'pending' && !( progress && progress.resumeAvailable ) && <>
          <h2>{ slow ? 'Payment pending' : 'Verifying payment' }</h2>
          { progress && <p><strong>{ formatPaiseINR( progress.amountPaise, 'INR' ) }</strong></p> }
          <p role="status" aria-live="polite">{ slow ? 'Your bank has not confirmed yet. Please do not pay again. We will update this invoice automatically.' : 'Please do not pay again.' }</p>
          <Link className="checkout-action" data-wc-action="secondary" href="/orders/">Done</Link>
        </> }
        { state === 'paid' && progress && <><h2>Payment successful</h2>
          <p><strong>{ formatPaiseINR( progress.amountPaise, 'INR' ) }</strong></p>
          { !progress.receiptAvailable && <p role="status">Your receipt is being prepared. Please do not pay again.</p> }
          <div className="due-actions">
            { progress.receiptAvailable && <Button className="checkout-action" variant="secondary" type="button" disabled={ busy } onClick={ () => { void download(); } }>Receipt</Button> }
            <Link className="checkout-action" data-wc-action="primary" href="/orders/">Done</Link>
          </div>
        </> }
        { note && <p role="status">{ note }</p> }
      </section>
    </RotatingHero>
    <style jsx>{`section{overflow-wrap:anywhere;display:grid;gap:12px;min-width:0} dl>div{display:flex;justify-content:space-between;gap:12px;padding:8px 0} dd{margin:0;white-space:nowrap} p,h2{margin:0}.due-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}details summary{cursor:pointer;padding:6px 0}.due-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}`}</style>
  </>;
}
