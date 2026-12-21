import Router from 'next/router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { loadRazorpaySdk, type RazorpaySuccess, SINGLE_PAYMENT_WINDOW_OPTIONS, expireOnPaymentFailure } from '../../lib/razorpayCheckout';
import { colors } from '../../lib/design-tokens';
import { LOGO_URL } from '../../lib/schema';
import { PAID_ORDER_SERVICES, type PaidOrderService } from '../../lib/orderRequestSelection';
import { profileFrom, readCustomerProfile } from '../../lib/customerProfile';
import { getSession } from '../../lib/customerAuth';
import { CHECKOUT_RECOVERY, validCheckoutAttemptId } from '../../lib/checkoutRoute';
import SubmitRequestForm, { type SubmitRequestPaymentState, type SubmitRequestQuote, type PaymentCheck, type PickupFields } from './SubmitRequestForm';
import Button from '../ui/Button';
import RetiredRequestNotFound from './RetiredRequestNotFound';
import { recordLegalAcceptance } from '../../lib/legalAcceptance';
import { scrollBehavior } from '../../lib/motion';

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';
const ENDPOINT = `${API_BASE}/ecommerce/checkout`;
// Only documented pre-provider validation refusals may discard a draft.
// An arbitrary HTTP 4xx (for example gateway throttling) is not evidence that no payment exists.
const PRE_PAYMENT_REFUSALS = new Set( [ 'INVALID_REQUEST_FIELDS', 'INVALID_ORDER_NUMBER',
  'ORDER_NOT_AVAILABLE', 'INVALID_NOTE', 'INVALID_EXISTING_REQUEST', 'INVALID_PICKUP_FIELDS', 'INVALID_REQUEST', 'PROFILE_REQUIRED',
  'SERVICE_PRICE_CHANGED', 'SERVICE_CONTEXT_INVALID' ] );
type Phase = Exclude<SubmitRequestPaymentState, 'starting'>;
type State = { state: Phase; orderNumber: string; requestKey?: string; amountPaise: number; supportReference?: string; paymentCheck?: PaymentCheck; canSubmitAnother: boolean; resumeAvailable: boolean };
type Reply = { serviceCode?: unknown; state?: unknown; orderNumber?: unknown; requestKey?: unknown; canSubmitAnother?: unknown; quote?: SubmitRequestQuote; error?: string; amountPaise?: unknown; supportReference?: unknown; paymentCheck?: unknown; options?: unknown; resumeAvailable?: unknown };
type GatewayOptions = { keyId: string; orderId: string; amountPaise: number; currency: 'INR'; paymentAttemptId: string };

function parseOptions ( value: unknown, amount: number ): GatewayOptions | null {
  if ( !value || typeof value !== 'object' || !Number.isSafeInteger( amount ) || amount <= 0 ) return null;
  const o = value as Partial<GatewayOptions>;
  if ( typeof o.keyId !== 'string' || !/^rzp_(test|live)_[A-Za-z0-9]+$/.test( o.keyId )
    || typeof o.orderId !== 'string' || !/^order_[A-Za-z0-9]+$/.test( o.orderId )
    || !validCheckoutAttemptId( o.paymentAttemptId )
    || o.currency !== 'INR' || o.amountPaise !== amount ) return null;
  return o as GatewayOptions;
}
type Props = { orderNumber: string; service?: PaidOrderService; accessToken: string; onDone: () => void; onExpired: () => void; onSaved?: () => void; recoveryOnly?: boolean };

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
    paymentCheck: paymentCheck === 'not_captured' || paymentCheck === 'unavailable' || paymentCheck === 'review'
      || paymentCheck === 'recent' || paymentCheck === 'captured' ? paymentCheck : undefined,
    canSubmitAnother: phase === 'received' && reply.canSubmitAnother === true,
    resumeAvailable: phase === 'pending' && !!key && amountPaise > 0 && reply.resumeAvailable === true,
  };
}

export default function SubmitRequestJourney ( { orderNumber, service = 'submit-request', accessToken, onDone, onExpired, onSaved, recoveryOnly = true }: Props ): React.ReactElement {
  const config = PAID_ORDER_SERVICES[ service ];
  const isAmendment = service === 'request-amendment';
  const isPickup = service === 'request-pickup';
  const [ savedPickup, setSavedPickup ] = useState<{ token: string; address: string } | null>( null );
  const [ ready, setReady ] = useState( false );
  const [ unavailable, setUnavailable ] = useState( false );
  const [ quote, setQuote ] = useState<SubmitRequestQuote | null>( null );
  const [ quoteUnavailable, setQuoteUnavailable ] = useState( false );
  const [ paymentState, setPaymentState ] = useState<SubmitRequestPaymentState>( 'idle' );
  const [ generation, setGeneration ] = useState( 0 );
  // Reuse only the signed-in customer's current address; never overwrite an
  // explicit pickup edit or write back a delivery address merely by opening.
  useEffect( () => {
    if ( recoveryOnly || !isPickup || !accessToken ) return;
    let controller: AbortController | undefined;
    const refresh = () => {
      controller?.abort();
      if ( getSession()?.accessToken !== accessToken ) { setSavedPickup( null ); return; }
      const run = new AbortController();
      controller = run;
      void readCustomerProfile( accessToken, run.signal ).then( result => {
        if ( run.signal.aborted ) return;
        if ( getSession()?.accessToken !== accessToken || result.kind !== 'ok' ) { setSavedPickup( null ); return; }
        const customer = profileFrom( result.reply );
        const address = String( customer?.address?.fullAddress || '' ).trim();
        setSavedPickup( customer?.addressComplete && address && address.length <= 500 ? { token: accessToken, address } : null );
      } );
    };
    const accountChanged = ( event: StorageEvent ) => {
      if ( event.key === 'wecare.customer.sessionHint' || event.key === null ) { controller?.abort(); setSavedPickup( null ); }
    };
    refresh();
    window.addEventListener( 'focus', refresh );
    window.addEventListener( 'storage', accountChanged );
    return () => {
      controller?.abort();
      window.removeEventListener( 'focus', refresh );
      window.removeEventListener( 'storage', accountChanged );
    };
  }, [ isPickup, accessToken, generation, recoveryOnly ] );
  const [ failureReason, setFailureReason ] = useState( '' );
  const [ attemptAmount, setAttemptAmount ] = useState( 0 );
  const [ supportReference, setSupportReference ] = useState( '' );
  const [ paymentCheck, setPaymentCheck ] = useState<PaymentCheck>();
  const [ canSubmitAnother, setCanSubmitAnother ] = useState( false );
  const [ resumeAvailable, setResumeAvailable ] = useState( false );
  const [ resumeBusy, setResumeBusy ] = useState( false );
  const [ modalOpen, setModalOpen ] = useState( false );
  const modalRef = useRef( false );
  const verifyingRef = useRef( false );
  const callbackRunning = useRef( false );
  const reconcileQueued = useRef( false );
  // Persistent inline payment failure (role=alert). Cleared only by a new attempt.
  const [ gatewayFailed, setGatewayFailed ] = useState( false );
  const gatewayAlertRef = useRef<HTMLParagraphElement>( null );
  // The pay control can be below the fold on phones; bring the failure into view.
  useEffect( () => {
    if ( gatewayFailed && typeof gatewayAlertRef.current?.scrollIntoView === 'function' ) {
      gatewayAlertRef.current.scrollIntoView( { block: 'nearest', behavior: scrollBehavior() } );
    }
  }, [ gatewayFailed ] );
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
      body: JSON.stringify( { action: isPickup ? action.replace( 'request-service-web-', 'request-pickup-web-' ) : isAmendment ? action.replace( 'request-service-web-', 'request-amendment-web-' ) : action, selectedOrderNumber: orderNumber, ...fields } ),
    } );
    if ( response.status === 401 ) {
      if ( mounted.current ) expired.current();
      throw new Error( 'SESSION_EXPIRED' );
    }
    const data = await response.json() as Reply;
    if ( response.ok && ( ( isAmendment && data.serviceCode !== 'REQUEST_AMENDMENT' ) || ( isPickup && data.serviceCode !== 'REQUEST_PICKUP' ) ) ) throw new Error( 'SERVICE_CONTEXT_INVALID' );
    return { ok: response.ok, status: response.status, data };
  }, [ accessToken, orderNumber, isAmendment, isPickup ] );

  const applyState = useCallback( ( state: State ) => {
    // A prior receipt can never complete a newer, unconfirmed payment.
    if ( state.requestKey && state.requestKey === previousKey.current ) return false;
    if ( state.state === 'idle' && ambiguous.current ) return false;
    const pinned = requestKey.current || acceptedKey.current;
    if ( pinned && state.state !== 'idle' && state.requestKey !== pinned
      && ( ambiguous.current || [ 'starting', 'pending', 'saving' ].includes( phaseRef.current ) ) ) {
      setResumeAvailable( false );
      ambiguous.current = true;
      void Router.replace( CHECKOUT_RECOVERY );
      return false;
    }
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
    setAttemptAmount( state.amountPaise );
    setSupportReference( state.supportReference || '' );
    if ( state.state !== 'pending' ) setPaymentCheck( undefined );
    else if ( state.paymentCheck ) {
      setPaymentCheck( state.paymentCheck );
      if ( state.paymentCheck === 'not_captured' && !callbackRunning.current ) {
        verifyingRef.current = false;
      }
    }
    setCanSubmitAnother( state.canSubmitAnother );
    setResumeAvailable( state.resumeAvailable );
    if ( state.state === 'received' && confirmsActivePayment ) {
      setGatewayFailed( false );
      savedCallback.current?.();
    }
    changePhase( state.state );
    return true;
  }, [ changePhase ] );

  const checkStatus = useCallback( async ( initial = false, reconcile = false ) => {
    if ( starting.current ) return;
    if ( checking.current ) {
      if ( reconcile ) reconcileQueued.current = true;
      return;
    }
    checking.current = true;
    const refresh = async ( providerRead: boolean ) => {
      try {
        const result = await call( 'request-service-web-status', providerRead ? { reconcile: true } : {} );
        if ( !mounted.current ) return;
        const state = result.ok ? parseState( result.data, orderNumber ) : null;
        if ( !state ) {
          if ( initial ) setUnavailable( true );
          return;
        }
        // Reopening checkout must preserve the durable receipt and amount.
        // A new paid request starts only through the explicit newRequest action.
        // Pending/saving attempts continue to use the existing recovery path.
        applyState( state );
        setReady( true );
        setUnavailable( false );
      } catch {
        if ( !mounted.current ) return;
        if ( initial ) setUnavailable( true );
      }
    };
    try {
      await refresh( reconcile );
      if ( !reconcile && reconcileQueued.current && mounted.current ) await refresh( true );
    } finally {
      reconcileQueued.current = false;
      checking.current = false;
    }
  }, [ applyState, call, orderNumber ] );

  useEffect( () => {
    mounted.current = true;
    const initial = window.setTimeout( () => { void checkStatus( true ); }, 0 );
    return () => {
      window.clearTimeout( initial );
      mounted.current = false;
    };
  }, [ checkStatus ] );

  useEffect( () => {
    if ( paymentState !== 'pending' && paymentState !== 'saving'
      && !( paymentState === 'received' && !canSubmitAnother ) ) return undefined;
    // Read durable state every four seconds while visible. Request a bounded
    // provider reconciliation at most once per minute in this visible session,
    // never while the modal or verification callback is active. The server's
    // own cooldown remains the authority across tabs and devices.
    let lastProviderRead = 0;
    const refresh = () => {
      if ( document.visibilityState !== 'visible' || starting.current || checking.current ) return;
      const now = Date.now();
      const reconcile = paymentState === 'pending' && !modalRef.current && !callbackRunning.current
        && now - lastProviderRead >= 60_000;
      if ( reconcile ) lastProviderRead = now;
      void checkStatus( false, reconcile );
    };
    const first = window.setTimeout( refresh, 0 );
    const interval = window.setInterval( refresh, 4000 );
    const timeout = window.setTimeout( () => window.clearInterval( interval ), 5 * 60 * 1000 );
    window.addEventListener( 'focus', refresh );
    document.addEventListener( 'visibilitychange', refresh );
    return () => {
      window.clearTimeout( first );
      window.clearInterval( interval );
      window.clearTimeout( timeout );
      window.removeEventListener( 'focus', refresh );
      document.removeEventListener( 'visibilitychange', refresh );
    };
  }, [ checkStatus, paymentState, canSubmitAnother ] );

  const review = useCallback( async () => {
    if ( recoveryOnly || quoting.current || starting.current || ambiguous.current ) return;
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
  }, [ applyState, call, orderNumber, recoveryOnly ] );

  useEffect( () => {
    if ( recoveryOnly || !ready || ( paymentState !== 'idle' && paymentState !== 'failed' ) ) return undefined;
    const timer = window.setTimeout( () => { void review(); }, 0 );
    return () => window.clearTimeout( timer );
  }, [ ready, generation, paymentState, review, recoveryOnly ] );

  const openGateway = async ( value: unknown, amount: number ) => {
    const options = parseOptions( value, amount );
    if ( !options || modalRef.current || verifyingRef.current || !mounted.current ) return;
    if ( !await loadRazorpaySdk() || !window.Razorpay || !mounted.current ) {
      if ( mounted.current ) setGatewayFailed( true );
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
        ...SINGLE_PAYMENT_WINDOW_OPTIONS,
        key: options.keyId, order_id: options.orderId,
        amount: options.amountPaise, currency: options.currency,
        name: 'WECARE.DIGITAL', description: config.title, image: LOGO_URL,
        theme: { color: colors.primary },
        handler: async ( result: RazorpaySuccess ) => {
          if ( verifyingRef.current ) return;
          verifyingRef.current = true;
          callbackRunning.current = true;
          close();
          try {
            // The server verifies signature AND captured payment. The modal's
            // callback is never proof of a completed request.
            if ( result.razorpay_order_id !== options.orderId ) return;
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
      expireOnPaymentFailure( gateway, () => {
        if ( !mounted.current || callbackRunning.current ) return;
        close();
        void checkStatus( false, true );
      } );
      gateway.open();
    } catch {
      close();
      if ( mounted.current ) setGatewayFailed( true );
    }
  };

  const pay = async ( input: { orderNumber: string; note: string; existingRequest?: string; pickup?: PickupFields; expectedTotalPaise: number } ) => {
    // Async callbacks and changePhase mutate this ref. Read the current value
    // at reconciliation time, outside TypeScript's initial idle/failed narrowing.
    const needsPendingRecheck = () => phaseRef.current === 'pending';
    if ( recoveryOnly || ( phaseRef.current !== 'idle' && phaseRef.current !== 'failed' )
      || starting.current || checking.current || quoting.current || ambiguous.current
      || !requestKey.current || !quote || quote.orderNumber !== orderNumber
      || input.orderNumber !== orderNumber || input.expectedTotalPaise !== quote.totalPayablePaise ) return;
    starting.current = true;
    setGatewayFailed( false );
    acceptedKey.current = '';
    setFailureReason( '' );
    changePhase( 'starting' );

    try {
      const prepareFields = {
        requestKey: requestKey.current, expectedTotalPaise: input.expectedTotalPaise,
        ...( isPickup ? { pickup: input.pickup } : { note: input.note, ...( isAmendment ? { existingRequest: input.existingRequest } : {} ) } ),
      };
      let result = await call( 'request-service-web-prepare', prepareFields );
      // Paying is the explicit action beside the Terms and Privacy line. The server refuses
      // prepare before any write until the current versions are recorded, so record once through
      // the shared action and re-post once.
      if ( mounted.current && result.status === 409 && result.data.error === 'LEGAL_ACCEPTANCE_REQUIRED' ) {
        const recorded = await recordLegalAcceptance( accessToken, 'pay-click' );
        if ( !mounted.current ) return;
        if ( recorded.kind === 'expired' ) { expired.current(); changePhase( 'idle' ); return; }
        if ( recorded.kind === 'ok' && recorded.accepted ) result = await call( 'request-service-web-prepare', prepareFields );
        else {
          // Nothing was charged or written: return to a reviewed, payable form.
          setFailureReason( recorded.kind === 'profile-required' ? 'PROFILE_REQUIRED' : 'LEGAL_ACCEPTANCE_REQUIRED' );
          setGeneration( value => value + 1 );
          changePhase( 'failed' );
          return;
        }
      }
      if ( !mounted.current ) return;
      if ( result.status === 409 && ( result.data.error === 'CUSTOMER_PAYMENT_IN_FLIGHT'
        || result.data.error === 'CUSTOMER_PAYMENT_REVIEW_REQUIRED' ) ) {
        void Router.replace( CHECKOUT_RECOVERY );
        return;
      }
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
      if ( mounted.current && needsPendingRecheck() ) void checkStatus( false, !modalRef.current && !callbackRunning.current );
    }
  };

  const resume = async () => {
    const key = acceptedKey.current;
    const amount = attemptAmount;
    if ( !resumeAvailable || phaseRef.current !== 'pending' || !key || amount <= 0
      || starting.current || checking.current || modalRef.current || callbackRunning.current ) return;
    starting.current = true;
    setResumeBusy( true );
    setResumeAvailable( false );
    try {
      const result = await call( 'request-service-web-resume', { requestKey: key, expectedTotalPaise: amount } );
      if ( !mounted.current ) return;
      const state = result.ok ? parseState( result.data, orderNumber ) : null;
      if ( !state || state.requestKey !== key || state.amountPaise !== amount || !applyState( state ) ) {
        setPaymentCheck( 'review' );
        return;
      }
      if ( state.state === 'pending' && state.paymentCheck === 'not_captured'
        && parseOptions( result.data.options, amount ) ) {
        // Only a fresh provider-checked response can clear an uncertain
        // callback latch. The backend returns the same bound order.
        verifyingRef.current = false;
        await openGateway( result.data.options, amount );
      }
    } catch {
      if ( mounted.current ) setPaymentCheck( 'unavailable' );
    } finally {
      starting.current = false;
      if ( mounted.current ) {
        setResumeBusy( false );
        if ( !modalRef.current && !callbackRunning.current ) void checkStatus( false, true );
      }
    }
  };

  const newRequest = () => {
    if ( recoveryOnly || !canSubmitAnother ) return;
    previousKey.current = acceptedKey.current;
    acceptedKey.current = '';
    requestKey.current = '';
    ambiguous.current = false;
    setQuote( null );
    setQuoteUnavailable( false );

    verifyingRef.current = false;
    setAttemptAmount( 0 );
    setSupportReference( '' );
    setPaymentCheck( undefined );
    setCanSubmitAnother( false );
    setResumeAvailable( false );
    setFailureReason( '' );
    setGeneration( value => value + 1 );
    changePhase( 'idle' );
  };

  return (
    <div className="sr-journey">
      { gatewayFailed && <p ref={ gatewayAlertRef } className="sr-journey-alert" role="alert" aria-live="assertive">
        Couldn&apos;t complete. Try again.
      </p> }
      { ready ? recoveryOnly && ( paymentState === 'idle' || paymentState === 'failed' ) ? <RetiredRequestNotFound /> : <>
        <SubmitRequestForm key={ generation } orderNumber={ orderNumber } service={ service } quote={ quote } savedPickupAddress={ savedPickup?.token === accessToken ? savedPickup.address : '' }
          quoteUnavailable={ quoteUnavailable } paymentState={ paymentState } failureReason={ failureReason }
          onReview={ () => { void review(); } } onPay={ input => { void pay( input ); } }
          onDone={ onDone } onNewRequest={ newRequest } canSubmitAnother={ !recoveryOnly && canSubmitAnother }
          attemptAmount={ attemptAmount } supportReference={ supportReference }
          paymentCheck={ paymentCheck } recoveryBusy={ resumeBusy || modalOpen }
          resumeAvailable={ resumeAvailable } onResume={ () => { void resume(); } } />
      </> : <section className="sr-journey-loading unified-checkout-container public-auth-task-container" data-public-task-frame={ unavailable ? 'idle' : 'checking' } aria-label={ config.title }>
        <h2>{ config.title }</h2>
        <p role="status">{ unavailable ? config.title + ' is temporarily unavailable.' : 'Loading…' }</p>
        { unavailable && <Button data-wcs="components-orders-submitrequestjourney" variant="secondary" glyph={ false } className="sr-journey-action auth-action" onClick={ () => { void checkStatus( true ); } }>Try again</Button> }
        <Button data-wcs="components-orders-submitrequestjourney" variant="secondary" glyph={ false } className="sr-journey-action auth-action" onClick={ onDone }>Done</Button>
      </section> }
      <style jsx>{ `
        .sr-journey{width:100%;max-width:var(--public-task-measure);min-width:0;margin:0}
        .sr-journey-loading{margin:0 auto;color:var(--public-brand-green)}
        .sr-journey-loading h2{font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking);margin:0 0 12px}
        .sr-journey-loading p{color:var(--public-body);font:var(--public-body-weight) var(--public-body-size)/var(--public-body-leading) var(--font-sans)}
        .sr-journey-alert{margin:0 0 12px;padding-block:10px;padding-inline:12px;border-inline-start:4px solid #b42318;border-radius:8px;background:#fef3f2;color:#7a271a;font:var(--public-body-weight) var(--public-body-size)/var(--public-body-leading) var(--font-sans)}
        .sr-journey-action{width:100%;margin-top:10px} :global([data-wcs="components-orders-submitrequestjourney"].sr-journey-action){width:100%;margin-top:10px}
        @media(max-width:767px){.sr-journey-loading h2{font-size:var(--public-mobile-section-size)}}
      ` }</style>
    </div>
  );
}
