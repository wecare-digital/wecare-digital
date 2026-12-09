import React, { useEffect, useId, useRef, useState } from 'react';
import { parsePayments, servicePaymentLabel, type ServicePayment } from './CustomerOrderRequests';
import { formatPaiseINR } from '../../lib/money';
import { collectOrderInvoiceArchive, downloadInvoiceArchive } from '../../lib/orderInvoiceArchive';

type Props = {
  orderNumber: string; originalRef: string; originalDate: number | null; originalAmount: number | null;
  currency: string; originalAvailable: boolean; payments: ServicePayment[]; paymentsReady: boolean; initialRef: string;
  token: string; summariesEndpoint: string; onExpired: () => void;
  busy: Record<string, string>; onDownload: ( serviceRef: string ) => void; onClose: () => void; onRefresh: () => void;
};

function date ( stamp: number ) {
  return new Date( stamp * 1000 ).toLocaleString( [], { dateStyle: 'medium', timeStyle: 'short' } );
}

export default function OrderInvoiceChooser ( { orderNumber, originalRef, originalDate, originalAmount, currency,
  originalAvailable, payments, paymentsReady, initialRef, busy, onDownload, onClose, onRefresh, token, summariesEndpoint, onExpired }: Props ): React.ReactElement {
  const id = useId();
  const title = useRef<HTMLHeadingElement>( null );
  const [ chosen, setChosen ] = useState( initialRef );
  useEffect( () => { title.current?.focus( { preventScroll: true } ); title.current?.scrollIntoView( { block: 'start' } ); }, [] );
  const valid = Boolean( originalRef && originalDate && ( chosen ? payments.some( p => p.referenceId === chosen ) : originalAvailable ) );
  const current = busy[ chosen || originalRef ];
  const run = useRef<AbortController | null>( null );
  const [ bulkBusy, setBulkBusy ] = useState( false );
  const [ bulkError, setBulkError ] = useState( '' );
  const anyBusy = busy[ originalRef ] === 'busy' || payments.some( p => busy[ p.referenceId ] === 'busy' );
  useEffect( () => () => { run.current?.abort(); }, [ token, orderNumber ] );

  async function downloadAll () {
    if ( run.current || anyBusy || !token || !originalRef || !originalDate || !Number.isInteger( originalDate ) || originalDate <= 0 ) return;
    const controller = new AbortController();
    run.current = controller;
    setBulkBusy( true );
    setBulkError( '' );
    const { signal } = controller;
    const timeout = setTimeout( () => controller.abort(), 120000 );
    const active = () => run.current === controller;
    try {
      // Always refresh the server's complete owner-scoped payment projection,
      // even if the chooser already displays a previously loaded list.
      const response = await fetch( summariesEndpoint, {
        method: 'POST', cache: 'no-store', signal,
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify( { action: 'request-service-web-summaries', orderNumbers: [ orderNumber ] } ),
      } );
      if ( !active() || signal.aborted ) return;
      if ( response.status === 401 ) { onExpired(); return; }
      if ( !response.ok ) throw new Error( 'Invoice list unavailable' );
      const body = await response.json() as { servicePaymentsByOrder?: Record<string, unknown> };
      const raw = body?.servicePaymentsByOrder?.[ orderNumber ];
      const fresh = parsePayments( raw );
      // Refuse an absent, malformed or incomplete list; never silently omit a payment.
      if ( !Array.isArray( raw ) || fresh.length !== raw.length ) throw new Error( 'Invoice list unavailable' );
      const refs = [ ...( originalAvailable ? [ '' ] : [] ), ...fresh.map( p => p.referenceId ) ];
      const result = await collectOrderInvoiceArchive( token, orderNumber, originalRef, originalDate, refs, signal );
      if ( !active() || signal.aborted ) return;
      if ( result.kind === 'expired' ) { onExpired(); return; }
      if ( result.kind === 'ok' ) { downloadInvoiceArchive( result.blob, result.filename ); return; }
      setBulkError( result.kind === 'none' ? 'Not all invoices are available yet. Download available invoices individually.'
        : result.kind === 'too-large' ? 'The archive is too large. Download invoices individually.'
        : 'Could not download all invoices. Try again or download individually.' );
    } catch {
      if ( active() ) setBulkError( 'Could not download all invoices. Try again or download individually.' );
    } finally {
      clearTimeout( timeout );
      if ( active() ) {
        if ( signal.aborted ) setBulkError( 'Invoice download timed out. Try again or download individually.' );
        run.current = null;
        setBulkBusy( false );
      }
    }
  }
  return <section className="oic public-auth-task-container" aria-labelledby={ id } aria-busy={ bulkBusy }>
    <h2 ref={ title } id={ id } tabIndex={ -1 }>Choose invoice</h2>
    <p>Linked to <strong data-wc-no-translate>{ orderNumber }</strong></p>
    <fieldset disabled={ bulkBusy }>
      <legend>Select the invoice you want to download</legend>
      { originalAvailable && <label><input type="radio" name={ id } checked={ !chosen } onChange={ () => setChosen( '' ) } />
        <span><strong>Order invoice</strong><small>{ originalDate ? date( originalDate ) : '' }</small></span>
        <span data-wc-no-translate>{ formatPaiseINR( originalAmount, currency ) || 'Amount unavailable' }</span></label> }
      { payments.map( ( payment, index ) => <label key={ payment.referenceId }>
        <input type="radio" name={ id } checked={ chosen === payment.referenceId } onChange={ () => setChosen( payment.referenceId ) } />
        <span><strong>{ servicePaymentLabel( payment.sku ) } invoice { payments.slice( index ).filter( item => item.sku === payment.sku ).length }</strong>
          <small>{ date( payment.paidAt ) }</small>
          { payment.requestReference && <small data-wc-no-translate>{ payment.requestReference }</small> }
        </span><span data-wc-no-translate>{ formatPaiseINR( payment.amountPaise, payment.currency ) }</span>
      </label> ) }
    </fieldset>
    { !paymentsReady && <p role="status">Request invoices have not been loaded. <button data-public-action="" data-wc-action="secondary" data-wc-action-size="sm" type="button" className="oic-refresh" disabled={ bulkBusy } onClick={ onRefresh }><span>Refresh</span><span data-wc-action-glyph="" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M2 10s2.005-2.732 3.634-4.362A9 9 0 1 1 12 21a9.004 9.004 0 0 1-8.648-6.5M2 10V4m0 6h6" /></svg></span></button></p> }
    { current === 'none' && <p role="status">This invoice is not available yet. Check again later.</p> }
    { ( current === 'failed' || current === 'rate' ) && <p role="alert">Could not download this invoice. Try again.</p> }
    { bulkError && <p role="alert">{ bulkError }</p> }
    <div className="oic-actions">
      <button data-public-action="" data-wc-action="primary" aria-busy={ current === 'busy' || undefined } type="button" disabled={ !valid || bulkBusy || current === 'busy' } onClick={ () => onDownload( chosen ) }>
        <span>{ current === 'busy' ? 'Preparing invoice…' : 'Download invoice' }</span><span data-wc-action-glyph="" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg></span></button>
      <button data-public-action="" type="button" disabled={ !originalRef || !originalDate || !Number.isInteger( originalDate ) || originalDate <= 0 || bulkBusy || anyBusy }
        data-wc-action="secondary" aria-busy={ bulkBusy || undefined }
        onClick={ () => void downloadAll() }><span>{ bulkBusy ? 'Preparing invoices…' : 'Download all invoices (ZIP)' }</span><span data-wc-action-glyph="" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14" /></svg></span></button>
      <button data-public-action="" data-wc-action="quiet" type="button" onClick={ onClose }><span>Cancel</span><span data-wc-action-glyph="" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" focusable="false"><path d="M18 6 6 18M6 6l12 12" /></svg></span></button>
    </div>
    <style jsx>{`
      .oic{width:min(100%,560px);margin:0 auto 24px;box-sizing:border-box;padding:clamp(28px,4vw,36px) clamp(24px,4.5vw,40px);border:0;border-radius:0;background:transparent;color:var(--public-text);overflow-wrap:anywhere}
      h2{margin:0;font-size:var(--public-card-size);font-weight:var(--public-card-weight);line-height:var(--public-card-leading);scroll-margin-top:128px}p{font-size:var(--public-supporting-size)}fieldset{border:0;padding:0;margin:20px 0;min-width:0}legend{font-size:var(--public-meta-size);margin-bottom:10px}
      label{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:14px 0;border:0;cursor:pointer}
      label input{width:18px;height:18px;accent-color:var(--public-brand-green)}small{display:block;font-size:var(--public-meta-size);color:var(--public-muted);margin-top:4px}
      .oic-actions{display:grid;gap:10px}.oic-actions button{width:100%}input:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      .oic-refresh{display:inline-flex;min-height:44px;width:auto;padding:4px 10px}
      @media(max-width:359px){label>span:last-child{grid-column:2}.oic{padding-inline:16px}}
    `}</style>
  </section>;
}
