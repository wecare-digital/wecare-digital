import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePublicToast } from '../public/PublicToastProvider';
import { loadRazorpaySdk, type RazorpaySuccess } from '../../lib/razorpayCheckout';
import { colors } from '../../lib/design-tokens';
import { LOGO_URL } from '../../lib/schema';
import SubmitRequestForm, { type SubmitRequestPaymentState, type SubmitRequestQuote, type PaymentCheck } from './SubmitRequestForm';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';
const ENDPOINT = `${API_BASE}/ecommerce/checkout`;
// Only documented pre-provider validation refusals may discard a draft.
// An arbitrary HTTP 4xx (for example gateway throttling) is not evidence that no payment exists.
const PRE_PAYMENT_REFUSALS = new Set( [ 'INVALID_REQUEST_FIELDS', 'INVALID_ORDER_NUMBER',
  'ORDER_NOT_AVAILABLE', 'INVALID_NOTE', 'INVALID_REQUEST', 'PROFILE_REQUIRED',
  'SERVICE_PRICE_CHANGED', 'SERVICE_CONTEXT_INVALID' ] );
type Phase = Exclude<SubmitRequestPaymentState, 'starting'>;
type State = { state: Phase; orderNumber: string; requestKey?: string; resumeAmount: number; amountPaise: number; supportReference?: string; paymentCheck?: PaymentCheck; canSubmitAnother: boolean };
type Reply = { state?: unknown; orderNumber?: unknown; requestKey?: unknown; canSubmitAnother?: unknown; quote?: SubmitRequestQuote; error?: string; resumeAvailable?: unknown; amountPaise?: unknown; supportReference?: unknown; paymentCheck?: unknown; options?: unknown };
type GatewayOptions = { keyId: string; orderId: string; amountPaise: number; currency: 'INR'; paymentAttemptId: string };

function parseOptions ( value: unknown, amount: number ): GatewayOptions | null {
  if ( !value || typeof value !== 'object' || !Number.isSafeInteger( amount ) || amount <= 0 ) return null;
  const o = value as Partial<GatewayOptions>;
  if ( typeof o.keyId !== 'string' || !o.keyId.startsWith( 'rzp_' )
    || typeof o.orderId !== 'string' || !o.orderId.startsWith( 'order_' )
    || typeof o.paymentAttemptId !== 'string' || !o.paymentAttemptId
    || o.currency !== 'INR' || o.amountPaise !== amount ) return null;
  return o as GatewayOptions;
}
type Props = { orderNumber: string; accessToken: string; onDone: () => void; onExpired: () => void; onSaved?: () => void };

function parseState ( reply: Reply, orderNumber: string ): State | null {
  const phase = reply.state;
  if ( reply.orderNumber !== orderNumber
    || ( phase !== 'idle' && phase !== 'pending' && phase !== 'saving' && phase !== 'received' && phase !== 'failed' ) ) return null;
  const key = typeof reply.requestKey === 'string' && /^[a-f0-9]{32}$/.test( reply.requestKey ) ? reply.requestKey : undefined;
  if ( phase !== 'idle' && !key && !( phase === 'received' && reply.canSubmitAnother === false ) ) return null;
  const amountPaise = typeof reply.amountPaise === 'number' && Number.isSafeInteger( reply.amountPaise )
    && reply.amountPaise > 0 ? reply.amountPaise : 0;
  const supportReference = typeof reply.supportReference === 'string'
    && /^(?:WD-PAY-[A-Z0-9]{6,28}|WD-ORD-[A-Z0-9]{8})$/.test( reply.supportReference )
    ? reply.supportReference : undefined;
  const paymentCheck = reply.paymentCheck;
  return {
    state: phase, orderNumber, requestKey: key, amountPaise, supportReference,
    resumeAmount: phase === 'pending' && reply.resumeAvailable === true ? amountPaise : 0,
    paymentCheck: paymentCheck === 'not_captured' || paymentCheck === 'unavailable' || paymentCheck === 'review'
      || paymentCheck === 'recent' || paymentCheck === 'captured' ? paymentCheck : undefined,
    canSubmitAnother: phase === 'received' && reply.canSubmitAnother === true,
  };
}

export default function SubmitRequestJourney ( { orderNumber, accessToken, onDone, onExpired, onSaved }: Props ): React.ReactElement {
  const [ ready, setReady ] = useState( false );
  const [ unavailable, setUnavailable ] = useState( false );
  const [ quote, setQuote ] = useState<SubmitRequestQuote | null>( null );
  const [ quoteUnavailable, setQuoteUnavailable ] = useState( false );
  const [ paymentState, setPaymentState ] = useState<SubmitRequestPaymentState>( 'idle' );
  const [ generation, setGeneration ] = useState( 0 );
  const [ failureReason, setFailureReason ] = useState( '' );
  const [ resumeAmount, setResumeAmount ] = useState( 0 );
  const [ attemptAmount, setAttemptAmount ] = useState( 0 );
  const [ supportReference, setSupportReference ] = useState( '' );
  const [ paymentCheck, setPaymentCheck ] = useState<PaymentCheck>();
  const [ lastCheckedAt, setLastCheckedAt ] = useState( 0 );
  const [ manualCheck, setManualCheck ] = useState( false );
  const [ canSubmitAnother, setCanSubmitAnother ] = useState( false );
  const [ modalOpen, setModalOpen ] = useState( false );
  const [ verificationStarted, setVerificationStarted ] = useState( false );
  const modalRef = useRef( false );
  const verifyingRef = useRef( false );
  const callbackRunning = useRef( false );
  const manualQueued = useRef( false );
  const { showToast } = usePublicToast();
  const toastRef = useRef( showToast );
  useEffect( () => { toastRef.current = showToast; }, [ showToast ] );
  const mounted = useRef( false );
  const checking = useRef( false );
  const starting = useRef( false );
  const quoting = useRef( false );
  const requestKey = useRef( '' );
  const acceptedKey = useRef( '' );
  const previousKey = useRef( '' );
  const ambiguous = useRef( false );
  const phaseRef = useRef<SubmitRequestPaymentState>( 'idle' );
  const expired = useRef( onExpired );
  const savedCallback = useRef( onSaved );
  useEffect( () => { expired.current = onExpired; }, [ onExpired ] );
  useEffect( () => { savedCallback.current = onSaved; }, [ onSaved ] );

  const changePhase = useCallback( ( phase: SubmitRequestPaymentState ) => {
    phaseRef.current = phase;
    if ( mounted.current ) setPaymentState( phase );
  }, [] );

  const call = useCallback( async ( action: string, fields: Record<string, unknown> = {} ) => {
    const response = await fetch( ENDPOINT, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify( { action, selectedOrderNumber: orderNumber, ...fields } ),
    } );
    if ( response.status === 401 ) {
      if ( mounted.current ) expired.current();
      throw new Error( 'SESSION_EXPIRED' );
    }
    const data = await response.json() as Reply;
    return { ok: response.ok, status: response.status, data };
  }, [ accessToken, orderNumber ] );

  const applyState = useCallback( ( state: State ) => {
    // A prior receipt can never complete a newer, unconfirmed payment.
    if ( state.requestKey && state.requestKey === previousKey.current ) return false;
    if ( state.state === 'idle' && ambiguous.current ) return false;
    if ( state.state === 'received' && state.canSubmitAnother && requestKey.current && !acceptedKey.current
      && state.requestKey !== requestKey.current ) return false;
    const confirmsActivePayment = state.requestKey && state.requestKey === ( requestKey.current || acceptedKey.current )
      && ( phaseRef.current === 'starting' || phaseRef.current === 'pending' || phaseRef.current === 'saving' );
    if ( acceptedKey.current !== ( state.requestKey || '' ) ) setPaymentCheck( undefined );
    acceptedKey.current = state.requestKey || '';
    if ( state.state !== 'idle' ) ambiguous.current = false;
    if ( state.state === 'failed' && phaseRef.current !== 'failed' ) {
      requestKey.current = '';
      setQuote( null );
      setQuoteUnavailable( true );
      setFailureReason( '' );
      // Remount the note form. A definitively unpaid request is not reusable.
      setGeneration( value => value + 1 );
    }
    setResumeAmount( state.resumeAmount );
    setAttemptAmount( state.amountPaise );
    setSupportReference( state.supportReference || '' );
    if ( state.state !== 'pending' ) setPaymentCheck( undefined );
    else if ( state.paymentCheck ) {
      setPaymentCheck( state.paymentCheck );
      if ( state.paymentCheck === 'not_captured' && !callbackRunning.current ) {
        verifyingRef.current = false;
        setVerificationStarted( false );
      }
    }
    setCanSubmitAnother( state.canSubmitAnother );
    if ( state.state === 'received' && confirmsActivePayment ) {
      toastRef.current( 'success' );
      savedCallback.current?.();
    }
    changePhase( state.state );
    return true;
  }, [ changePhase ] );

  const checkStatus = useCallback( async ( initial = false, notify = false ) => {
    if ( starting.current ) return;
    if ( checking.current ) {
      if ( notify ) manualQueued.current = true;
      return;
    }
    checking.current = true;
    const refresh = async ( manual: boolean ) => {
      try {
        const result = await call( 'request-service-web-status', manual ? { reconcile: true } : {} );
        if ( !mounted.current ) return;
        const state = result.ok ? parseState( result.data, orderNumber ) : null;
        if ( !state ) {
          if ( initial ) setUnavailable( true );
          else if ( manual ) toastRef.current( 'failure' );
          return;
        }
        // A durable prior receipt opens a fresh note and quote directly.
        // Recovery of pending/saving attempts remains intact.
        if ( initial && state.state === 'received' && state.canSubmitAnother ) {
          previousKey.current = state.requestKey || '';
          changePhase( 'idle' );
          setLastCheckedAt( Date.now() );
        } else if ( applyState( state ) ) {
          if ( initial || manual ) setLastCheckedAt( Date.now() );
        } else if ( manual ) toastRef.current( 'blocked' );
        setReady( true );
        setUnavailable( false );
      } catch {
        if ( !mounted.current ) return;
        if ( initial ) setUnavailable( true );
        else if ( manual ) toastRef.current( 'failure' );
      }
    };
    try {
      if ( notify ) setManualCheck( true );
      await refresh( notify );
      if ( !notify && manualQueued.current && mounted.current ) {
        setManualCheck( true );
        await refresh( true );
      }
    } finally {
      manualQueued.current = false;
      checking.current = false;
      if ( mounted.current ) setManualCheck( false );
    }
  }, [ applyState, call, orderNumber, changePhase ] );

  useEffect( () => {
    mounted.current = true;
    const initial = window.setTimeout( () => { void checkStatus( true ); }, 0 );
    return () => {
      window.clearTimeout( initial );
      mounted.current = false;
    };
  }, [ checkStatus ] );

  useEffect( () => {
    if ( paymentState !== 'pending' && paymentState !== 'saving' ) return undefined;
    const refresh = () => { if ( document.visibilityState === 'visible' ) void checkStatus(); };
    const interval = window.setInterval( refresh, 4000 );
    const timeout = window.setTimeout( () => window.clearInterval( interval ), 5 * 60 * 1000 );
    window.addEventListener( 'focus', refresh );
    document.addEventListener( 'visibilitychange', refresh );
    return () => {
      window.clearInterval( interval );
      window.clearTimeout( timeout );
      window.removeEventListener( 'focus', refresh );
      document.removeEventListener( 'visibilitychange', refresh );
    };
  }, [ checkStatus, paymentState ] );

  const review = useCallback( async () => {
    if ( quoting.current || starting.current || ambiguous.current ) return;
    quoting.current = true;
    // A definitive failure permits a fresh, reviewed click, not a resend of
    // the old immutable key.
    if ( phaseRef.current === 'failed' ) previousKey.current = acceptedKey.current;
    setQuote( null );
    setQuoteUnavailable( false );
    try {
      const result = await call( 'request-service-web-quote' );
      if ( !mounted.current ) return;
      const state = result.ok ? parseState( result.data, orderNumber ) : null;
      if ( state && applyState( state ) ) return;
      const { quote: next, requestKey: key } = result.data;
      if ( !result.ok || !next || next.orderNumber !== orderNumber || typeof key !== 'string'
        || !/^[a-f0-9]{32}$/.test( key ) ) {
        setQuoteUnavailable( true );
        return;
      }
      requestKey.current = key;
      setQuote( next );
    }
    catch { if ( mounted.current ) setQuoteUnavailable( true ); }
    finally { quoting.current = false; }
  }, [ applyState, call, orderNumber ] );

  useEffect( () => {
    if ( !ready || ( paymentState !== 'idle' && paymentState !== 'failed' ) ) return undefined;
    const timer = window.setTimeout( () => { void review(); }, 0 );
    return () => window.clearTimeout( timer );
  }, [ ready, generation, paymentState, review ] );

  const openGateway = async ( value: unknown, amount: number ) => {
    const options = parseOptions( value, amount );
    if ( !options || modalRef.current || verifyingRef.current || !mounted.current ) return;
    if ( !await loadRazorpaySdk() || !window.Razorpay || !mounted.current ) {
      if ( mounted.current ) toastRef.current( 'failure' );
      return;
    }
    if ( phaseRef.current !== 'pending' || modalRef.current || verifyingRef.current ) return;
    modalRef.current = true;
    setModalOpen( true );
    const close = () => {
      modalRef.current = false;
      if ( mounted.current ) {
        setModalOpen( false );
        void checkStatus();
      }
    };
    try {
      const gateway = new window.Razorpay( {
        key: options.keyId, order_id: options.orderId,
        amount: options.amountPaise, currency: options.currency,
        name: 'WECARE.DIGITAL', description: 'Submit Request', image: LOGO_URL,
        theme: { color: colors.primary },
        handler: async ( result: RazorpaySuccess ) => {
          if ( verifyingRef.current ) return;
          verifyingRef.current = true;
          callbackRunning.current = true;
          if ( mounted.current ) setVerificationStarted( true );
          close();
          try {
            // The server verifies signature AND captured payment. The modal's
            // callback is never proof of a completed request.
            const response = await fetch( `${API_BASE}/ecommerce/verify-callback`, {
              method: 'POST', cache: 'no-store',
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
              body: JSON.stringify( {
                action: 'verify', razorpay_order_id: result.razorpay_order_id,
                razorpay_payment_id: result.razorpay_payment_id, razorpay_signature: result.razorpay_signature,
              } ),
            } );
            if ( response.status === 401 && mounted.current ) expired.current();
          } catch { /* Independent webhook and owned status polling settle uncertain callbacks. */ }
          finally {
            callbackRunning.current = false;
            if ( mounted.current ) void checkStatus();
          }
        },
        modal: { ondismiss: () => {
          close();
          // Dismissal is not proof of failure; reconcile immediately.
          if ( mounted.current && !callbackRunning.current ) void checkStatus( false, true );
        } },
      } );
      gateway.on( 'payment.failed', () => { if ( mounted.current ) void checkStatus(); } );
      gateway.open();
    } catch {
      close();
      if ( mounted.current ) toastRef.current( 'failure' );
    }
  };

  const resumePayment = async () => {
    if ( starting.current || checking.current || modalRef.current || verifyingRef.current || !resumeAmount ) return;
    starting.current = true;
    try {
      const key = acceptedKey.current;
      const result = await call( 'request-service-web-resume' );
      if ( !mounted.current ) return;
      const state = result.ok ? parseState( result.data, orderNumber ) : null;
      if ( !state || state.requestKey !== key || !applyState( state ) ) {
        toastRef.current( 'blocked' );
        return;
      }
      if ( state.state === 'pending' && state.resumeAmount === resumeAmount && result.data.options ) {
        await openGateway( result.data.options, resumeAmount );
      }
    } catch { if ( mounted.current ) toastRef.current( 'failure' ); }
    finally { starting.current = false; if ( mounted.current ) void checkStatus(); }
  };

  const pay = async ( input: { orderNumber: string; note: string; expectedTotalPaise: number } ) => {
    // Async callbacks and changePhase mutate this ref. Read the current value
    // at reconciliation time, outside TypeScript's initial idle/failed narrowing.
    const needsPendingRecheck = () => phaseRef.current === 'pending';
    if ( ( phaseRef.current !== 'idle' && phaseRef.current !== 'failed' )
      || starting.current || checking.current || quoting.current || ambiguous.current
      || !requestKey.current || !quote || quote.orderNumber !== orderNumber
      || input.orderNumber !== orderNumber || input.expectedTotalPaise !== quote.totalPayablePaise ) return;
    starting.current = true;
    acceptedKey.current = '';
    setFailureReason( '' );
    changePhase( 'starting' );

    try {
      const result = await call( 'request-service-web-prepare', {
        requestKey: requestKey.current, note: input.note, expectedTotalPaise: input.expectedTotalPaise,
      } );
      if ( !mounted.current ) return;
      const state = result.ok ? parseState( result.data, orderNumber ) : null;
      if ( state && state.state !== 'idle' && applyState( state ) ) {
        if ( state.state === 'failed' ) {
          previousKey.current = state.requestKey || '';
          setQuoteUnavailable( true );
          requestKey.current = '';
        } else if ( state.state === 'pending' && state.requestKey === requestKey.current
          && result.data.options ) {
          await openGateway( result.data.options, input.expectedTotalPaise );
        }
        return;
      }
      // Only explicit client refusals can unlock a new reviewed payment.
      // Server errors and lost replies may already have created an attempt.
      if ( !result.ok && [ 400, 404, 409 ].includes( result.status )
        && typeof result.data.error === 'string' && PRE_PAYMENT_REFUSALS.has( result.data.error ) ) {
        requestKey.current = '';
        setQuote( null );
        setQuoteUnavailable( true );
        setFailureReason( result.data.error );
        setGeneration( value => value + 1 );
        changePhase( 'failed' );
      } else {
        ambiguous.current = true;
        changePhase( 'pending' );
      }
    }
    catch {
      if ( mounted.current ) {
        ambiguous.current = true;
        changePhase( 'pending' );
      }
    }
    finally {
      starting.current = false;
      if ( mounted.current && needsPendingRecheck() ) void checkStatus();
    }
  };

  const newRequest = () => {
    if ( !canSubmitAnother ) return;
    previousKey.current = acceptedKey.current;
    acceptedKey.current = '';
    requestKey.current = '';
    ambiguous.current = false;
    setQuote( null );
    setQuoteUnavailable( false );

    verifyingRef.current = false;
    setVerificationStarted( false );
    setResumeAmount( 0 );
    setAttemptAmount( 0 );
    setSupportReference( '' );
    setPaymentCheck( undefined );
    setLastCheckedAt( 0 );
    setCanSubmitAnother( false );
    setFailureReason( '' );
    setGeneration( value => value + 1 );
    changePhase( 'idle' );
  };

  const waitingForSupport = paymentCheck === 'review' || paymentCheck === 'unavailable' || paymentCheck === 'captured';

  return (
    <div className="sr-journey">
      { ready ? <>
        <SubmitRequestForm key={ generation } orderNumber={ orderNumber } quote={ quote }
          quoteUnavailable={ quoteUnavailable } paymentState={ paymentState } failureReason={ failureReason }
          onReview={ () => { void review(); } } onPay={ input => { void pay( input ); } }
          onCheckStatus={ () => { void checkStatus( false, true ); } } onDone={ onDone } onNewRequest={ newRequest } canSubmitAnother={ canSubmitAnother }
          resumeAmount={ !modalOpen && !verificationStarted && !waitingForSupport ? resumeAmount : 0 }
          attemptAmount={ attemptAmount } supportReference={ supportReference }
          paymentCheck={ paymentCheck } lastCheckedAt={ lastCheckedAt } checkingStatus={ manualCheck }
          onResume={ () => { void resumePayment(); } } />
      </> : <section className="sr-journey-loading" aria-label="Submit Request">
        <h2>Submit Request</h2>
        <p role="status">{ unavailable ? 'Submit Request is temporarily unavailable.' : 'Checking request status…' }</p>
        { unavailable && <button type="button" className="sr-journey-action" onClick={ () => { void checkStatus( true ); } }>Try again</button> }
        <button type="button" className="sr-journey-action" onClick={ onDone }>Back to orders</button>
      </section> }
      <style jsx>{ `
        .sr-journey{width:100%;max-width:440px;min-width:0;margin:0 auto}
        .sr-journey-loading{padding:24px 22px;margin:0 auto;color:var(--public-brand-green)}
        .sr-journey-loading h2{font-size:26px;margin:0 0 12px}
        .sr-journey-loading p{color:var(--public-text);font-size:15px;line-height:1.5}
        .sr-journey-action{display:flex;align-items:center;justify-content:center;min-height:52px;width:100%;margin-top:10px;padding:10px 18px;border:0;border-radius:var(--public-hover-radius);background:var(--public-lime-tint);color:var(--public-brand-green);font:700 var(--public-responsive-cta-size)/1.35 var(--font-sans);text-align:center;text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:4px;cursor:pointer}
        @media(hover:hover) and (pointer:fine){.sr-journey-action:hover{background:var(--public-button-hover)}}
        .sr-journey-action:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      ` }</style>
    </div>
  );
}
