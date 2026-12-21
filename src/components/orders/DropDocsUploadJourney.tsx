import RetiredRequestNotFound from './RetiredRequestNotFound';
import React, { useEffect, useRef, useState } from 'react';
import CheckoutReceipt from '../cart/CheckoutReceipt';
import { useAutomaticPaymentRead } from '../../hooks/useAutomaticPaymentRead';
import { loadRazorpaySdk, type RazorpaySuccess, SINGLE_PAYMENT_WINDOW_OPTIONS, expireOnPaymentFailure } from '../../lib/razorpayCheckout';
import { LOGO_URL } from '../../lib/schema';
import { colors } from '../../lib/design-tokens';
import { formatPaiseINR } from '../../lib/money';
import { parseCheckoutQuote, type CheckoutQuote } from '../../lib/checkoutQuote';
import { acceptedFile, metadata, parseUploadStatus, uploadTarget, F003_CONTRACT,
  MAX_DOCS, MAX_FILE_BYTES, MAX_TOTAL_BYTES, type DocumentMetadata, type UploadStatus } from '../../lib/dropDocsUpload';
import Button from '../ui/Button';
import CheckoutLegalLine from '../cart/CheckoutLegalLine';
import { recordLegalAcceptance } from '../../lib/legalAcceptance';
import { RETRY_NOTICE } from '../../lib/checkoutRoute';

const ENDPOINT = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
type Row = { id: number; name: string; file?: File };
type Payment = { state: 'idle' | 'pending' | 'saving' | 'received'; orderNumber: string; amountPaise?: number; paymentAttemptId?: string; canSubmitAnother?: boolean; resumeAvailable?: boolean };
type Options = { keyId: string; orderId: string; amountPaise: number; currency: 'INR'; paymentAttemptId: string };
function paymentFrom ( raw: unknown, orderNumber: string ): Payment {
  if ( !raw || typeof raw !== 'object' ) throw new UploadError( 'PAYMENT_STATUS_UNAVAILABLE' );
  const r = raw as Partial<Payment> & { contract?: unknown };
  if ( r.contract !== F003_CONTRACT || r.orderNumber !== orderNumber ||
    ![ 'idle', 'pending', 'saving', 'received' ].includes( r.state || '' ) ||
    ( r.state !== 'idle' && ( typeof r.paymentAttemptId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test( r.paymentAttemptId )
      || typeof r.amountPaise !== 'number' || !Number.isSafeInteger( r.amountPaise ) || r.amountPaise <= 0 ) ) ||
    ( r.state === 'received' && r.canSubmitAnother !== true ) ) throw new UploadError( 'PAYMENT_STATUS_UNAVAILABLE' );
  return r as Payment;
}
function optionsFrom ( raw: unknown, p: Payment ): Options | null {
  if ( !raw || typeof raw !== 'object' || p.state !== 'pending' ) return null;
  const r = raw as Partial<Options>;
  return typeof r.keyId === 'string' && /^rzp_(test|live)_[A-Za-z0-9]+$/.test( r.keyId )
    && typeof r.orderId === 'string' && /^order_[A-Za-z0-9]+$/.test( r.orderId )
    && r.amountPaise === p.amountPaise && r.paymentAttemptId === p.paymentAttemptId && r.currency === 'INR'
    ? r as Options : null;
}
type Draft = { key: string; note: string; metadata: DocumentMetadata[]; files: File[]; ids?: string[]; sent: Set<string> };
type Props = { token: string; orderNumber: string; onExpired: () => void; onClose: () => void; preview: React.ReactNode; recoveryOnly?: boolean };
class UploadError extends Error { constructor ( readonly code: string ) { super( code ); } }
const WAITING = new Set( [ 'DOCUMENT_SCAN_PENDING_OR_UNAVAILABLE', 'MALWARE_SCAN_NOT_CLEAN', 'DOCUMENT_NOT_UPLOADED', 'UPLOAD_VERIFICATION_RETRY' ] );
const MESSAGE: Record<string, string> = {
  UPLOAD_RATE_LIMIT: 'Please wait a minute before checking again.',
  DAILY_UPLOAD_LIMIT: 'The daily upload limit has been reached.',
  ACTIVE_UPLOAD_EXISTS: 'Another upload is already reserved. Return to that upload or contact support.',
  UPLOAD_EXPIRED: 'This upload window has expired. No payment was taken.',
  DOCUMENT_CONTENT_REJECTED: 'A file did not pass document validation. No payment was taken.',
  UPLOAD_ALREADY_BOUND: 'This upload is already connected to a payment. Check your existing checkout.',
  SESSION_EXPIRED: 'Sign in again to continue.',
};
function receiptFrom ( raw: unknown, orderNumber: string ): CheckoutQuote {
  if ( !raw || typeof raw !== 'object' ) throw new UploadError( 'QUOTE_UNAVAILABLE' );
  const r = raw as Record<string, unknown>;
  if ( r.contract !== F003_CONTRACT || typeof r.paymentAvailable !== 'boolean' || !r.quote || typeof r.quote !== 'object' ) throw new UploadError( 'QUOTE_UNAVAILABLE' );
  const q = r.quote as Record<string, unknown>;
  if ( q.orderNumber !== orderNumber ) throw new UploadError( 'QUOTE_UNAVAILABLE' );
  const result = parseCheckoutQuote( { status: 'QUOTE_READY', quote: {
    currency: q.currency, items: [ { name: 'Drop Docs', quantity: 1, unitPricePaise: q.itemSubtotalPaise, totalPaise: q.itemSubtotalPaise } ],
    charges: { merchandisePaise: q.itemSubtotalPaise, supplyGstPaise: q.supplyGstPaise,
      discountPaise: q.delightPaise, deliveryPaise: q.expressPaise, deliveryLabel: 'Express',
      convenienceFeePaise: q.convenienceFeePaise, convenienceGstPaise: q.convenienceGstPaise, totalPaise: q.totalPayablePaise },
  } } );
  if ( !result ) throw new UploadError( 'QUOTE_UNAVAILABLE' );
  return result;
}

export default function DropDocsUploadJourney ( { token, orderNumber, onExpired, onClose, preview, recoveryOnly = true }: Props ): React.ReactElement {
  const [ ready, setReady ] = useState( false );
  const [ note, setNote ] = useState( '' );
  const [ rows, setRows ] = useState<Row[]>( [ { id: 1, name: '' } ] );
  const [ locked, setLocked ] = useState( false );
  const [ busy, setBusy ] = useState( false );
  const [ status, setStatus ] = useState<UploadStatus>();
  const [ receipt, setReceipt ] = useState<CheckoutQuote>();
  const [ paymentAvailable, setPaymentAvailable ] = useState( false );
  const [ payment, setPayment ] = useState<Payment>();
  const [ paymentUncertain, setPaymentUncertain ] = useState( false );
  const [ windowExpired, setWindowExpired ] = useState( false );
  const paymentStarted = useRef( false );
  const modal = useRef( false );
  const [ gatewayBusy, setGatewayBusy ] = useState( false );
  const verifying = useRef( false );
  const [ message, setMessage ] = useState( '' );
  const [ retryScan, setRetryScan ] = useState( false );
  const [ sentCount, setSentCount ] = useState( 0 );
  const next = useRef( 2 );
  const draft = useRef<Draft | null>( null );
  const running = useRef( false );
  const lifecycle = useRef<AbortController | null>( null );
  const expired = useRef( onExpired );
  useEffect( () => { expired.current = onExpired; }, [ onExpired ] );
  useEffect( () => {
    const controller = new AbortController();
    lifecycle.current = controller;
    if ( !orderNumber ) return () => controller.abort();
    void ( async () => {
      try {
        // Recover the latest owner-bound payment before collecting a fresh file,
        // including on rollback. Do not mark received from a browser callback.
        const recovery = await fetch( ENDPOINT, {
          method: 'POST', cache: 'no-store', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify( { action: 'drop-docs-web-payment-status', orderNumber } ),
        } );
        if ( controller.signal.aborted ) return;
        if ( recovery.status === 401 ) { expired.current(); return; }
        // Older backend: never proceed to data collection when recovery is uncertain.
        if ( !recovery.ok ) { if ( recoveryOnly ) setMessage( 'Could not verify your existing payment. Try again.' ); return; }
        const previous = paymentFrom( await recovery.json(), orderNumber );
        if ( controller.signal.aborted ) return;
        if ( previous.state !== 'idle' && ( recoveryOnly || previous.state !== 'received' ) ) {
          setPayment( previous ); setLocked( true ); setReady( true ); paymentStarted.current = true;
          return;
        }
        if ( recoveryOnly ) { setReady( true ); return; }
        const response = await fetch( ENDPOINT, {
          method: 'POST', cache: 'no-store', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify( { action: 'drop-docs-web-readiness' } ),
        } );
        if ( controller.signal.aborted ) return;
        if ( response.status === 401 ) { expired.current(); return; }
        const r = await response.json();
        if ( !controller.signal.aborted && response.ok && r.contract === F003_CONTRACT && r.available === true
          && r.maxFiles === MAX_DOCS && r.maxFileBytes === MAX_FILE_BYTES && r.maxTotalBytes === MAX_TOTAL_BYTES
          && window.crypto?.subtle ) setReady( true );
      } catch { if ( recoveryOnly && !controller.signal.aborted ) setMessage( 'Could not verify your existing payment. Try again.' ); }
    } )();
    return () => controller.abort();
  }, [ token, orderNumber, recoveryOnly ] );

  const total = rows.reduce( ( sum, row ) => sum + ( row.file?.size || 0 ), 0 );
  const valid = Boolean( note.trim() && note.length <= 300 && total <= MAX_TOTAL_BYTES
    && rows.every( row => row.name.trim() && row.name.length <= 180 && row.file && acceptedFile( row.file ) ) );

  function updateRow ( id: number, patch: Partial<Row> ) {
    if ( locked || running.current ) return;
    setRows( old => old.map( row => row.id === id ? { ...row, ...patch } : row ) );
  }
  async function run () {
    if ( recoveryOnly || running.current || !ready || !lifecycle.current || ( !draft.current && !valid ) ) return;
    running.current = true;
    const signal = lifecycle.current.signal;
    setBusy( true ); setMessage( '' ); setRetryScan( false );
    async function call ( action: string, fields: Record<string, unknown> ) {
      const response = await fetch( ENDPOINT, {
        method: 'POST', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify( { action, orderNumber, ...fields } ),
      } );
      if ( response.status === 401 ) {
        if ( !signal.aborted ) expired.current();
        throw new UploadError( 'SESSION_EXPIRED' );
      }
      const r = await response.json();
      if ( !response.ok ) throw new UploadError( typeof r.error === 'string' ? r.error : 'UPLOAD_UNAVAILABLE' );
      return r;
    }
    try {
      if ( !draft.current ) {
        const files = rows.map( row => row.file! );
        const descriptors: DocumentMetadata[] = [];
        // Hash one bounded file at a time; no 250 MiB aggregate buffer.
        for ( let i = 0; i < files.length; i++ ) {
          if ( signal.aborted ) return;
          descriptors.push( await metadata( files[i], rows[i].name ) );
        }
        const key = Array.from( crypto.getRandomValues( new Uint8Array( 16 ) ), b => b.toString( 16 ).padStart( 2, '0' ) ).join( '' );
        draft.current = { key, note: note.trim(), metadata: descriptors, files, sent: new Set() };
        setLocked( true );
      }
      const d = draft.current;
      if ( !d || signal.aborted ) return;
      const base = { clickKey: d.key };
      let current = parseUploadStatus( await call( 'drop-docs-web-reserve', { ...base, note: d.note, files: d.metadata } ), orderNumber, d.files.length, d.ids );
      const ids = current.documents.map( item => item.documentId );
      d.ids = ids;
      setStatus( current );
      if ( current.expiresAt <= Math.floor( Date.now() / 1000 ) ) throw new UploadError( 'UPLOAD_EXPIRED' );
      for ( let i = 0; i < d.files.length; i++ ) {
        if ( signal.aborted ) return;
        const documentId = ids[i];
        if ( current.documents[i].verified || d.sent.has( documentId ) ) continue;
        const signed = await call( 'drop-docs-web-sign-file', { ...base, documentId } );
        const target = uploadTarget( signed, documentId, orderNumber, d.metadata[i] );
        // Never send the customer session to S3; use only the exact signed headers.
        const response = await fetch( target.url, { method: 'PUT', headers: target.headers, body: d.files[i],
          credentials: 'omit', redirect: 'error', cache: 'no-store', referrerPolicy: 'no-referrer', signal } );
        // 412 means a prior conditional PUT may have succeeded. Only server
        // version/hash/scan verification can establish that the bytes match.
        if ( !response.ok && response.status !== 412 ) throw new UploadError( 'UPLOAD_UNAVAILABLE' );
        d.sent.add( documentId );
        setSentCount( d.sent.size );
      }
      // Bounded manual batches avoid excessive parser traffic. No client-side
      // clean-scan assertion, infinite polling, or bypass after a timeout.
      let checks = 0;
      for ( const doc of current.documents ) {
        if ( signal.aborted ) return;
        if ( doc.verified || checks >= 15 ) continue;
        checks++;
        try {
          current = parseUploadStatus( await call( 'drop-docs-web-verify-file', { ...base, documentId: doc.documentId } ), orderNumber, d.files.length, ids );
          setStatus( current );
        } catch ( error ) {
          if ( !( error instanceof UploadError ) || !WAITING.has( error.code ) ) throw error;
        }
      }
      current = parseUploadStatus( await call( 'drop-docs-web-upload-status', base ), orderNumber, d.files.length, ids );
      setStatus( current );
      if ( !current.readyForPayment ) {
        setRetryScan( true );
        setMessage( 'Files are awaiting security verification. Try again after a minute.' );
        return;
      }
      const reviewed = await call( 'drop-docs-web-quote', base );
      setReceipt( receiptFrom( reviewed, orderNumber ) );
      setPaymentAvailable( reviewed.paymentAvailable === true );
      setMessage( reviewed.paymentAvailable === true ? 'Documents verified. Review the amount and continue to payment.' : 'Documents verified. Payment is not yet available.' );
    } catch ( error ) {
      if ( !signal.aborted ) {
        setRetryScan( Boolean( draft.current ) );
        setMessage( MESSAGE[ error instanceof UploadError ? error.code : '' ] || 'Could not complete this step. Retry the same upload; do not start another batch.' );
      }
    } finally {
      running.current = false;
      if ( !signal.aborted ) setBusy( false );
    }
  }

  async function checkPayment ( resume = false, prepare = false ) {
    const signal = lifecycle.current?.signal;
    if ( !signal || signal.aborted || running.current || modal.current || verifying.current ) return;
    if ( prepare && ( !draft.current || !receipt || !paymentAvailable || paymentStarted.current ) ) return;
    if ( resume && ( payment?.state !== 'pending' || !payment.paymentAttemptId ) ) return;
    running.current = true;
    if ( prepare || resume ) setBusy( true );
    if ( prepare ) {
      // Irreversible UI latch before the network call. Any uncertain result
      // goes to existing-checkout status, never another prepare.
      paymentStarted.current = true;
      setPaymentUncertain( true );
    }
    if ( prepare || resume ) setMessage( '' );
    try {
      const fields = prepare ? { action: 'drop-docs-web-prepare', clickKey: draft.current!.key,
        expectedTotalPaise: receipt!.charges.totalPaise } : resume
        ? { action: 'drop-docs-web-resume', paymentAttemptId: payment!.paymentAttemptId }
        : { action: 'drop-docs-web-payment-status' };
      const send = () => fetch( ENDPOINT, {
        method: 'POST', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify( { ...fields, orderNumber } ),
      } );
      let response = await send();
      if ( signal.aborted ) return;
      // Paying is the explicit action beside the Terms and Privacy line. The server refuses
      // prepare until the current versions are recorded, and that refusal precedes every write,
      // so record once through the shared action and re-post once.
      if ( prepare && response.status === 409 && ( await response.clone().json().catch( () => null ) )?.error === 'LEGAL_ACCEPTANCE_REQUIRED' ) {
        const recorded = await recordLegalAcceptance( token, 'pay-click' );
        if ( signal.aborted ) return;
        if ( recorded.kind === 'ok' && recorded.accepted ) response = await send();
        else {
          paymentStarted.current = false; setPaymentUncertain( false );
          if ( recorded.kind === 'expired' ) { expired.current(); return; }
          setMessage( recorded.kind === 'stale' ? 'Our Terms were updated. Refresh the page, then choose Checkout again. Nothing was charged.'
            : 'Could not continue to payment. Please try again. Nothing was charged.' );
          return;
        }
        if ( signal.aborted ) return;
      }
      if ( response.status === 401 ) { expired.current(); return; }
      if ( !response.ok ) throw new UploadError( 'PAYMENT_STATUS_UNAVAILABLE' );
      const raw = await response.json();
      const p = paymentFrom( raw, orderNumber );
      if ( p.state === 'idle' && paymentStarted.current ) {
        setMessage( 'Payment could not be confirmed yet. We will continue checking. Do not pay twice.' );
        return;
      }
      if ( payment?.paymentAttemptId && p.paymentAttemptId !== payment.paymentAttemptId ) throw new UploadError( 'PAYMENT_STATUS_UNAVAILABLE' );
      const reviewed = prepare ? receipt?.charges.totalPaise : payment?.amountPaise;
      if ( reviewed !== undefined && p.state !== 'idle' && p.amountPaise !== reviewed ) throw new UploadError( 'PAYMENT_STATUS_UNAVAILABLE' );
      setPayment( p ); setPaymentUncertain( false );
      setMessage( '' );
      if ( p.state !== 'pending' || ( !prepare && !resume ) ) return;
      const options = optionsFrom( raw.options, p );
      if ( !options ) return;
      if ( !await loadRazorpaySdk() || signal.aborted || !window.Razorpay ) {
        setMessage( 'Payment window unavailable. Please try again shortly.' ); return;
      }
      const refreshExisting = async () => {
        if ( signal.aborted ) return;
        try {
          const reply = await fetch( ENDPOINT, {
            method: 'POST', cache: 'no-store', signal,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify( { action: 'drop-docs-web-payment-status', orderNumber } ),
          } );
          if ( signal.aborted ) return;
          if ( reply.status === 401 ) { expired.current(); return; }
          if ( !reply.ok ) throw new UploadError( 'PAYMENT_STATUS_UNAVAILABLE' );
          const current = paymentFrom( await reply.json(), orderNumber );
          if ( signal.aborted ) return;
          if ( current.paymentAttemptId !== options.paymentAttemptId || current.amountPaise !== options.amountPaise )
            throw new UploadError( 'PAYMENT_STATUS_UNAVAILABLE' );
          setPayment( prior => prior && prior.paymentAttemptId === current.paymentAttemptId
            && ( prior.state === 'received' || ( prior.state === 'saving' && current.state === 'pending' ) ) ? prior : current );
          setPaymentUncertain( false );
          setMessage( current.state === 'received' ? '' : 'Document publication is being verified automatically.' );
        } catch {
          if ( !signal.aborted ) setMessage( 'Document publication is being verified automatically.' );
        }
      };
      modal.current = true;
      setGatewayBusy( true );
      setWindowExpired( false );
      let failureReadStarted = false;
      const gateway = new window.Razorpay( {
        ...SINGLE_PAYMENT_WINDOW_OPTIONS,
        key: options.keyId, order_id: options.orderId, amount: options.amountPaise, currency: options.currency,
        name: 'WECARE.DIGITAL', description: 'Drop Docs', image: LOGO_URL, theme: { color: colors.primary },
        handler: async ( result: RazorpaySuccess ) => {
          if ( verifying.current || signal.aborted ) return;
          verifying.current = true; modal.current = false;
          try {
            if ( result.razorpay_order_id !== options.orderId ) return;
            const verified = await fetch( ENDPOINT.replace( '/checkout', '/verify-callback' ), {
              method: 'POST', cache: 'no-store', signal,
              headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
              body: JSON.stringify( { action: 'verify', razorpay_order_id: result.razorpay_order_id,
                razorpay_payment_id: result.razorpay_payment_id, razorpay_signature: result.razorpay_signature } ),
            } );
            if ( verified.status === 401 && !signal.aborted ) expired.current();
          } catch { /* The independent verified capture webhook owns recovery. */ }
          finally {
            await refreshExisting();
            verifying.current = false;
            if ( !signal.aborted ) setGatewayBusy( false );
          }
        },
        modal: { ondismiss: () => {
          if ( verifying.current || failureReadStarted ) return;
          // Keep controls blocked until the same attempt has been re-read.
          void refreshExisting().finally( () => {
            modal.current = false;
            if ( !signal.aborted ) setGatewayBusy( false );
          } );
        } },
      } );
      expireOnPaymentFailure( gateway, () => {
        if ( signal.aborted || verifying.current ) return;
        failureReadStarted = true;
        setWindowExpired( true );
        void refreshExisting().finally( () => {
          modal.current = false;
          if ( !signal.aborted ) setGatewayBusy( false );
        } );
      } );
      gateway.open();
    } catch {
      modal.current = false;
      if ( !signal.aborted ) setGatewayBusy( false );
      if ( !signal.aborted ) setMessage( 'Payment is unavailable right now. Please do not pay again; we are verifying automatically.' );
    } finally {
      running.current = false;
      if ( !signal.aborted ) setBusy( false );
    }
  }

  const automaticReadExpired = useAutomaticPaymentRead(
    paymentUncertain || payment?.state === 'pending' || payment?.state === 'saving', orderNumber,
    () => checkPayment(),
  );

  // The server read the same provider order back and reports that no payment exists on it.
  const retry = payment?.state === 'pending' && payment.resumeAvailable === true && !!payment.paymentAttemptId && !paymentUncertain;
  if ( paymentUncertain || ( payment && payment.state !== 'idle' ) ) return <div className="osf-fields" data-public-task-frame={ busy || gatewayBusy || (!retry && !automaticReadExpired && !windowExpired && (paymentUncertain || payment?.state === 'pending' || payment?.state === 'saving')) ? 'checking' : 'idle' }>
    <h3>{ payment?.state === 'received' ? 'Documents received' : payment?.state === 'saving' ? 'Payment received. Saving documents…' : retry ? 'Payment' : 'Verifying payment' }</h3>
    { payment?.amountPaise && <strong>{ formatPaiseINR( payment.amountPaise, 'INR' ) }</strong> }
    <p role="status">{ payment?.state === 'received' ? 'Your verified documents are attached to this order.' : retry ? RETRY_NOTICE : 'Please do not pay again.' }</p>
    { message && <p role="status">{ message }</p> }
    <div className={ retry ? 'osf-actions osf-actions--pair' : 'osf-actions' }>
      { retry ? <>
        <Button variant="secondary" className="osf-action" disabled={ busy || gatewayBusy } onClick={ onClose }>Cancel</Button>
        <Button variant="primary" className="osf-action" aria-busy={ busy || undefined } disabled={ busy || gatewayBusy } onClick={ () => { void checkPayment( true ); } }>Pay { formatPaiseINR( payment!.amountPaise!, 'INR' ) }</Button>
      </> : <Button variant="secondary" className="osf-action" disabled={ busy || gatewayBusy } onClick={ onClose }>Done</Button> }
    </div>
  </div>;
  if ( recoveryOnly && !ready ) return <div className="osf-fields"><p role="status">{ message || 'Checking existing payment…' }</p>{ message && <Button variant="secondary" className="osf-action" onClick={ () => window.location.reload() }>Try again</Button> }<Button variant="ghost" className="osf-action" onClick={ onClose }>Back to orders</Button></div>;
  if ( recoveryOnly ) return <RetiredRequestNotFound />;
  if ( !ready ) return <>{ preview }</>;
  const verifiedCount = status?.documents.filter( d => d.verified ).length ?? 0;
  // A successful/conditional PUT is not a security verification. Only the
  // server's verified flag drives the second meter and payment readiness.
  const submittedCount = Math.min( rows.length, Math.max( sentCount, verifiedCount ) );
  return <div className="osf-fields" data-public-task-frame={ busy || gatewayBusy ? 'checking' : 'idle' }>
    <fieldset className="osf-fields" disabled={ locked || busy }>
      <label className="osf-field" data-public-integrated-field=""><span>Note</span><textarea rows={ 4 } placeholder="Note" data-public-neutral-placeholder="" required maxLength={ 300 } value={ note } onChange={ e => setNote( e.target.value ) } /><small>{ note.length } / 300</small></label>
      <h3>Documents</h3>
      { rows.map( ( row, index ) => <div key={ row.id } className="osf-fields">
        <div className="drop-docs-row-head"><strong>Document { index + 1 }</strong>
          { rows.length > 1 && <Button variant="secondary" className="osf-action" onClick={ () => setRows( old => old.filter( r => r.id !== row.id ) ) }>Remove</Button> }</div>
        <label className="osf-field" data-public-integrated-field=""><span>Document name</span><input type="text" placeholder="Document name" data-public-neutral-placeholder="" required maxLength={ 180 } value={ row.name } onChange={ e => updateRow( row.id, { name: e.target.value } ) } /></label>
        <label className="osf-field" data-public-integrated-field=""><span>Choose file</span><input type="file" data-public-file-field="" required accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={ e => {
          const file = e.target.files?.[0];
          if ( file && !acceptedFile( file ) ) { e.target.value = ''; updateRow( row.id, { file: undefined } ); setMessage( 'Choose a PDF, JPG or PNG file up to 10 MB.' ); return; }
          updateRow( row.id, { file, name: row.name || file?.name.replace( /\.[^.]+$/, '' ) || '' } ); setMessage( '' );
        } } /><small>PDF, JPG or PNG · Max 10 MB each · No archives</small></label>
      </div> ) }
      <Button variant="secondary" className="osf-action" disabled={ rows.length >= MAX_DOCS } onClick={ () => {
        const id = next.current++;
        setRows( old => old.length < MAX_DOCS ? [ ...old, { id, name: '' } ] : old );
      } }>+ Add another document</Button>
    </fieldset>
    <small>{ rows.length } / 50 document slots · { ( total / 1048576 ).toFixed( 2 ) } / 250 MB</small>
    { status && <div className="drop-docs-progress" aria-label="Document progress" role="group">
      <div className="drop-docs-progress-row">
        <span>Submitted for checking</span><span>{ submittedCount } / { rows.length }</span>
      </div>
      <progress className="drop-docs-meter" aria-label="Documents submitted for checking" max={ rows.length } value={ submittedCount } />
      <div className="drop-docs-progress-row">
        <span>Security verified</span><span>{ verifiedCount } / { rows.length }</span>
      </div>
      <progress className="drop-docs-meter is-verified" aria-label="Documents security verified" max={ rows.length } value={ verifiedCount } />
      <p role="status" className="drop-docs-progress-status">{ verifiedCount === rows.length ? 'All documents verified.' : `${verifiedCount} of ${rows.length} documents verified.` }</p>
    </div> }
    { message && <p role="status" className="osf-notice">{ message }</p> }
    { receipt && <CheckoutReceipt quote={ receipt } itemSku="RDD9P3M7" requestSummary /> }
    { receipt && <CheckoutLegalLine className="osf-copy" /> }
    <div className="osf-actions">
      { !receipt && <Button variant="primary" className="osf-action" aria-busy={ busy || undefined } disabled={ busy || ( !locked && !valid ) } onClick={ () => { void run(); } }>{ busy ? 'Checking documents…' : retryScan ? 'Retry / check verification' : 'Upload & review' }</Button> }
      { receipt && <Button variant="primary" className="osf-action" aria-busy={ busy || undefined } disabled={ busy || !paymentAvailable } onClick={ () => { void checkPayment( false, true ); } }>Checkout</Button> }
      <Button variant="ghost" className="osf-action" disabled={ busy } onClick={ onClose }> { locked ? 'Close' : 'Cancel' } </Button>
    </div>
    { locked && !receipt && <small>Keep this page open to retry this upload. Closing may require waiting for the upload window to expire.</small> }
    <style jsx>{`
      .drop-docs-row-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
      .drop-docs-progress{display:grid;gap:8px;min-inline-size:0;padding:12px;border:1px solid var(--public-card-hairline);border-radius:var(--public-cta-radius);background:var(--public-bg)}
      .drop-docs-progress-row{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:var(--public-supporting-size);font-weight:600;color:var(--public-forest-ink)}
      .drop-docs-progress-row>span:last-child{font-variant-numeric:tabular-nums}
      .drop-docs-meter{display:block;width:100%;min-width:0;height:8px;border:0;border-radius:4px;overflow:hidden;background:var(--public-progress-track);accent-color:var(--public-brand-green)}
      .drop-docs-meter::-webkit-progress-bar{background:var(--public-progress-track);border-radius:4px}
      .drop-docs-meter::-webkit-progress-value{background:var(--public-brand-green);border-radius:4px}
      .drop-docs-meter::-moz-progress-bar{background:var(--public-brand-green);border-radius:4px}
      .drop-docs-progress-status{margin:0;color:var(--public-muted);font-size:var(--public-supporting-size);overflow-wrap:anywhere}
      @media(prefers-reduced-motion:no-preference){.drop-docs-meter::-webkit-progress-value{transition:width var(--public-form-motion)}}
      @media(forced-colors:active){.drop-docs-meter{forced-color-adjust:auto;border:1px solid ButtonText;accent-color:Highlight}}
    `}</style>
  </div>;
}
