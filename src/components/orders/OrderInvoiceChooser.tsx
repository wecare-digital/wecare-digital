import React, { useEffect, useId, useRef, useState } from 'react';
import { servicePaymentLabel, type ServicePayment } from './CustomerOrderRequests';
import { formatPaiseINR } from '../../lib/money';

type Props = {
  orderNumber: string; originalRef: string; originalDate: number | null; originalAmount: number | null;
  currency: string; originalAvailable: boolean; payments: ServicePayment[]; paymentsReady: boolean; initialRef: string;
  busy: Record<string, string>; onDownload: ( serviceRef: string ) => void; onClose: () => void; onRefresh: () => void;
};

function date ( stamp: number ) {
  return new Date( stamp * 1000 ).toLocaleString( [], { dateStyle: 'medium', timeStyle: 'short' } );
}

export default function OrderInvoiceChooser ( { orderNumber, originalRef, originalDate, originalAmount, currency,
  originalAvailable, payments, paymentsReady, initialRef, busy, onDownload, onClose, onRefresh }: Props ): React.ReactElement {
  const id = useId();
  const title = useRef<HTMLHeadingElement>( null );
  const [ chosen, setChosen ] = useState( initialRef );
  useEffect( () => { title.current?.focus( { preventScroll: true } ); title.current?.scrollIntoView( { block: 'start' } ); }, [] );
  const valid = Boolean( originalRef && originalDate && ( chosen ? payments.some( p => p.referenceId === chosen ) : originalAvailable ) );
  const current = busy[ chosen || originalRef ];
  return <section className="oic" aria-labelledby={ id }>
    <h2 ref={ title } id={ id } tabIndex={ -1 }>Choose invoice</h2>
    <p>Linked to <strong data-wc-no-translate>{ orderNumber }</strong></p>
    <fieldset>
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
    { !paymentsReady && <p role="status">Request invoices have not been loaded. <button type="button" className="oic-refresh" onClick={ onRefresh }>Refresh</button></p> }
    { current === 'none' && <p role="status">This invoice is not available yet. Check again later.</p> }
    { ( current === 'failed' || current === 'rate' ) && <p role="alert">Could not download this invoice. Try again.</p> }
    <div className="oic-actions">
      <button type="button" disabled={ !valid || current === 'busy' } onClick={ () => onDownload( chosen ) }>
        { current === 'busy' ? 'Preparing invoice…' : 'Download invoice' }</button>
      <button type="button" onClick={ onClose }>Cancel</button>
    </div>
    <style jsx>{`
      .oic{width:min(100%,440px);margin:0 auto 24px;box-sizing:border-box;padding:24px 22px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:#fff;color:var(--public-text);overflow-wrap:anywhere}
      h2{margin:0;font-size:26px;scroll-margin-top:128px}p{font-size:15px}fieldset{border:0;padding:0;margin:20px 0;min-width:0}legend{font-size:14px;margin-bottom:10px}
      label{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:14px 0;border-block-start:1px solid var(--public-hairline);cursor:pointer}
      label input{width:18px;height:18px;accent-color:var(--public-brand-green)}small{display:block;font-size:12px;color:var(--public-muted);margin-top:4px}
      .oic-actions{display:grid;gap:10px}button{min-height:52px;width:100%;padding:10px 18px;border:0;border-radius:var(--public-hover-radius);background:var(--public-lime-tint);color:var(--public-brand-green);font:700 var(--public-responsive-cta-size)/1.35 var(--font-sans);text-decoration:underline;cursor:pointer}button:disabled{opacity:.6;cursor:default}button:focus-visible,input:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
      .oic-refresh{display:inline-flex;min-height:44px;width:auto;padding:4px 10px}
      @media(max-width:359px){label>span:last-child{grid-column:2}.oic{padding-inline:16px}}
    `}</style>
  </section>;
}
