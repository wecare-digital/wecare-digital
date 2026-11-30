import React, { useEffect, useRef, useState } from 'react';
import CheckoutReceipt from '../cart/CheckoutReceipt';
import { parseCheckoutQuote, type CheckoutQuote } from '../../lib/checkoutQuote';
import { acceptedFile, metadata, parseUploadStatus, uploadTarget, F003_CONTRACT,
  MAX_DOCS, MAX_FILE_BYTES, MAX_TOTAL_BYTES, type DocumentMetadata, type UploadStatus } from '../../lib/dropDocsUpload';

const ENDPOINT = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
type Row = { id: number; name: string; file?: File };
type Draft = { key: string; note: string; metadata: DocumentMetadata[]; files: File[]; ids?: string[]; sent: Set<string> };
type Props = { token: string; orderNumber: string; onExpired: () => void; onClose: () => void; preview: React.ReactNode };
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
  if ( r.contract !== F003_CONTRACT || r.paymentAvailable !== false || !r.quote || typeof r.quote !== 'object' ) throw new UploadError( 'QUOTE_UNAVAILABLE' );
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

export default function DropDocsUploadJourney ( { token, orderNumber, onExpired, onClose, preview }: Props ): React.ReactElement {
  const [ ready, setReady ] = useState( false );
  const [ note, setNote ] = useState( '' );
  const [ rows, setRows ] = useState<Row[]>( [ { id: 1, name: '' } ] );
  const [ locked, setLocked ] = useState( false );
  const [ busy, setBusy ] = useState( false );
  const [ status, setStatus ] = useState<UploadStatus>();
  const [ receipt, setReceipt ] = useState<CheckoutQuote>();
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
      } catch { /* Remain a disabled preview. Never collect files without readiness. */ }
    } )();
    return () => controller.abort();
  }, [ token, orderNumber ] );

  const total = rows.reduce( ( sum, row ) => sum + ( row.file?.size || 0 ), 0 );
  const valid = Boolean( note.trim() && note.length <= 300 && total <= MAX_TOTAL_BYTES
    && rows.every( row => row.name.trim() && row.name.length <= 180 && row.file && acceptedFile( row.file ) ) );

  function updateRow ( id: number, patch: Partial<Row> ) {
    if ( locked || running.current ) return;
    setRows( old => old.map( row => row.id === id ? { ...row, ...patch } : row ) );
  }
  async function run () {
    if ( running.current || !ready || !lifecycle.current || ( !draft.current && !valid ) ) return;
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
        setMessage( 'Files are awaiting security verification. Check again after a minute.' );
        return;
      }
      setReceipt( receiptFrom( await call( 'drop-docs-web-quote', base ), orderNumber ) );
      setMessage( 'Documents verified. Review the amount below. Payment is not yet available.' );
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

  if ( !ready ) return <>{ preview }</>;
  return <div className="osf-fields">
    <fieldset className="osf-fields" disabled={ locked || busy }>
      <label className="osf-field"><span>Note</span><textarea rows={ 4 } required maxLength={ 300 } value={ note } onChange={ e => setNote( e.target.value ) } /><small>{ note.length } / 300</small></label>
      <h3>Documents</h3>
      { rows.map( ( row, index ) => <div key={ row.id } className="osf-fields">
        <div className="drop-docs-row-head"><strong>Document { index + 1 }</strong>
          { rows.length > 1 && <button type="button" className="osf-action" onClick={ () => setRows( old => old.filter( r => r.id !== row.id ) ) }>Remove</button> }</div>
        <label className="osf-field"><span>Document name</span><input type="text" required maxLength={ 180 } value={ row.name } onChange={ e => updateRow( row.id, { name: e.target.value } ) } /></label>
        <label className="osf-field"><span>Choose file</span><input type="file" required accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={ e => {
          const file = e.target.files?.[0];
          if ( file && !acceptedFile( file ) ) { e.target.value = ''; updateRow( row.id, { file: undefined } ); setMessage( 'Choose a PDF, JPG or PNG file up to 10 MB.' ); return; }
          updateRow( row.id, { file, name: row.name || file?.name.replace( /\.[^.]+$/, '' ) || '' } ); setMessage( '' );
        } } /><small>PDF, JPG or PNG · Max 10 MB each · No archives</small></label>
      </div> ) }
      <button type="button" className="osf-action" disabled={ rows.length >= MAX_DOCS } onClick={ () => {
        const id = next.current++;
        setRows( old => old.length < MAX_DOCS ? [ ...old, { id, name: '' } ] : old );
      } }>+ Add another document</button>
    </fieldset>
    <small>{ rows.length } / 50 document slots · { ( total / 1048576 ).toFixed( 2 ) } / 250 MB</small>
    { status && <p role="status">{ Math.max( sentCount, status.documents.filter( d => d.verified ).length ) } / { rows.length } uploaded · { status.documents.filter( d => d.verified ).length } verified</p> }
    { message && <p role="status" className="osf-notice">{ message }</p> }
    { receipt && <CheckoutReceipt quote={ receipt } itemSku="RDD9P3M7" requestSummary /> }
    <div className="osf-actions">
      { !receipt && <button type="button" className="osf-action" disabled={ busy || ( !locked && !valid ) } onClick={ () => { void run(); } }>{ busy ? 'Checking documents…' : retryScan ? 'Retry / check verification' : 'Upload & review' }</button> }
      { receipt && <button type="button" className="osf-action" disabled>Pay</button> }
      <button type="button" className="osf-action" disabled={ busy } onClick={ onClose }> { locked ? 'Close' : 'Cancel' } </button>
    </div>
    { locked && !receipt && <small>Keep this page open to retry this upload. Closing may require waiting for the upload window to expire.</small> }
    <style jsx>{`.drop-docs-row-head{display:flex;justify-content:space-between;align-items:center;gap:8px}`}</style>
  </div>;
}
