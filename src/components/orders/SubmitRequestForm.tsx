import Link from 'next/link';
import React, { useEffect, useId, useRef, useState } from 'react';
import { formatPaiseINR } from '../../lib/money';
import { parseCheckoutQuote } from '../../lib/checkoutQuote';
import CheckoutReceipt from '../cart/CheckoutReceipt';

/**
 * F004 website form. Presentation only: the authenticated checkout controller owns
 * the selected order, authoritative quote, idempotent checkout and payment status.
 * Mount with key={orderNumber}. Never mark "received" from a click, a sent payment
 * request or a captured payment alone: require the durable F004 submission receipt.
 */
export interface SubmitRequestQuote {
  orderNumber: string;
  currency: string;
  totalPayablePaise: number;
  itemSubtotalPaise: number;
  supplyGstPaise: number;
  delightPaise: number;
  expressPaise: number;
  convenienceFeePaise: number;
  convenienceGstPaise: number;
}

export type SubmitRequestPaymentState = 'idle' | 'starting' | 'pending' | 'saving' | 'received' | 'failed';

export type PaymentCheck = 'not_captured' | 'unavailable' | 'review' | 'recent' | 'captured';

const PAYMENT_CHECK_TEXT: Record<PaymentCheck, string> = {
  not_captured: 'No payment is confirmed. You can continue the same payment or return to Orders. A late payment may still be confirmed.',
  unavailable: 'We could not confirm your payment. Check again or contact support.',
  review: 'This payment needs a support review. Share the reference below with us.',
  recent: 'This payment was checked recently. Wait a moment before checking again.',
  captured: 'Payment confirmed. Your request is being saved.',
};

export interface SubmitRequestFormProps {
  orderNumber: string;
  quote: SubmitRequestQuote | null;
  quoteUnavailable?: boolean;
  paymentState: SubmitRequestPaymentState;
  failureReason?: string;
  onReview: () => void;
  onPay: ( input: { orderNumber: string; note: string; expectedTotalPaise: number } ) => void;
  onCheckStatus: () => void;
  resumeAmount?: number;
  attemptAmount?: number;
  supportReference?: string;
  paymentCheck?: PaymentCheck;
  lastCheckedAt?: number;
  checkingStatus?: boolean;
  onResume?: () => void;
  onDone: () => void;
  onNewRequest: () => void;
  canSubmitAnother?: boolean;
}

const MAX_NOTE_LENGTH = 300;

export default function SubmitRequestForm ( {
  orderNumber, quote, quoteUnavailable = false, paymentState, failureReason = '',
  onReview, onPay, onCheckStatus, onDone, onNewRequest, canSubmitAnother = false, resumeAmount = 0, onResume,
  attemptAmount = 0, supportReference = '', paymentCheck, lastCheckedAt = 0, checkingStatus = false,
}: SubmitRequestFormProps ): React.ReactElement {
  const [ note, setNote ] = useState( '' );
  const [ invalid, setInvalid ] = useState( false );
  const id = useId();
  const field = useRef<HTMLTextAreaElement>( null );
  const heading = useRef<HTMLHeadingElement>( null );
  const starting = paymentState === 'starting';
  const pending = paymentState === 'pending';
  const saving = paymentState === 'saving';
  const waiting = pending || saving;
  const received = paymentState === 'received';
  const failed = paymentState === 'failed';
  const cleanNote = note.trim();
  const noteValid = cleanNote.length > 0 && note.length <= MAX_NOTE_LENGTH;
  const receipt = quote && quote.orderNumber === orderNumber ? parseCheckoutQuote( {
    status: 'QUOTE_READY',
    quote: {
      currency: quote.currency,
      items: [ {
        name: 'Submit Request', quantity: 1,
        unitPricePaise: quote.itemSubtotalPaise, totalPaise: quote.itemSubtotalPaise,
      } ],
      charges: {
        merchandisePaise: quote.itemSubtotalPaise,
        supplyGstPaise: quote.supplyGstPaise,
        discountPaise: quote.delightPaise,
        deliveryPaise: quote.expressPaise,
        deliveryLabel: 'Express',
        convenienceFeePaise: quote.convenienceFeePaise,
        convenienceGstPaise: quote.convenienceGstPaise,
        totalPaise: quote.totalPayablePaise,
      },
    },
  } ) : null;
  const price = receipt ? formatPaiseINR( receipt.charges.totalPaise, receipt.currency ) : '';
  const canPay = Boolean( price && noteValid && !starting && !waiting && !received && !quoteUnavailable );
  const canResume = pending && resumeAmount > 0 && Boolean( onResume );
  const pendingTitle = canResume ? 'Continue payment' : 'Payment status pending';
  const title = received ? 'Request received'
    : saving ? 'Saving request' : starting ? 'Preparing payment' : pending ? pendingTitle : 'Add a note';

  useEffect( () => { heading.current?.focus( { preventScroll: true } ); }, [ title ] );
  // The journey owns the synchronous single-flight/phase guard. Do not latch
  // this form when it rejects a click before any payment action starts.

  const pay = () => {
    if ( !noteValid ) { setInvalid( true ); field.current?.focus(); return; }
    if ( !canPay || !quote ) return;
    onPay( { orderNumber, note: cleanNote, expectedTotalPaise: quote.totalPayablePaise } );
  };

  return (
    <section className="sr-form unified-checkout-container" aria-labelledby={ id + '-heading' }>
      <div className="sr-brand" aria-label="WECARE.DIGITAL" data-wc-no-translate="true">
        <span className="sr-mark" aria-hidden="true" />
        <span className="sr-wordmark"><span>WECARE<span className="sr-dot">.</span></span><span>DIGITAL</span></span>
      </div>
      
      <p className="sr-title">Submit Request</p>
      { received && <div className="sr-check" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
      </div> }
      <h2 ref={ heading } id={ id + '-heading' } tabIndex={ -1 }>{ title }</h2>
      { received ? <p className="sr-copy">{ canSubmitAnother
        ? 'You can submit another request for this order.'
        : 'Your request has been received. Return to orders to see its status.' }</p>
        : !starting && !waiting ? <p className="sr-copy">Tell our team what you need help with.</p> : null }
      <div className="sr-linked">
        <span className="sr-caption">Linked to</span>
        <strong data-wc-no-translate="true">{ orderNumber }</strong>
      </div>
      { !received && !starting && !waiting && <>
        <label htmlFor={ id + '-note' }>Note</label>
        <textarea
          id={ id + '-note' } ref={ field } rows={ 4 } maxLength={ MAX_NOTE_LENGTH }
          value={ note } required aria-invalid={ invalid || undefined }
          aria-describedby={ id + '-count' + ( invalid ? ' ' + id + '-error' : '' ) }
          onChange={ event => { setNote( event.target.value ); setInvalid( false ); } }
        />
        <div className="sr-count" id={ id + '-count' }>{ note.length } / { MAX_NOTE_LENGTH }</div>
        { invalid && <p className="sr-error" id={ id + '-error' } role="alert">Enter a note.</p> }
      </> }
      { !received && !starting && !waiting && <>
        { receipt && !quoteUnavailable ? <section className="sr-pricing" aria-label="Payment summary">
          <h3 className="sr-price-title">Payment summary</h3>
          <CheckoutReceipt quote={ receipt } consolidateGst />
        </section> : <p className="sr-copy" role="status">{ quoteUnavailable ? 'Price unavailable.' : 'Checking price…' }</p> }
        { failed && <p className="sr-error" role="alert">{ failureReason === 'PROFILE_REQUIRED'
          ? 'Complete your profile under Subscribe, then start a new request.'
          : failureReason === 'SERVICE_PRICE_CHANGED'
            ? 'The price changed. Your unpaid draft has expired. Review the new price and add a new note.'
            : 'Your unpaid draft has expired. Add a new note to start another request.' }</p> }
        <p className="sr-copy">A request is created only after confirmed payment. Cancel before opening checkout to discard this draft immediately.</p>
      </> }
      { starting && <p className="sr-copy" role="status">Preparing payment…</p> }
      { pending && <p className="sr-copy" role="status">{ paymentCheck ? PAYMENT_CHECK_TEXT[ paymentCheck ]
        : canResume ? 'Payment is not confirmed. Check its status or complete the same payment.' : 'Checking the existing payment before another request can be started.' }</p> }
      { saving && <p className="sr-copy" role="status">Payment received. Saving your request.</p> }
      { received && receipt && receipt.charges.totalPaise === attemptAmount && <section className="sr-pricing" aria-label="Receipt">
        <h3 className="sr-price-title">Price breakdown</h3>
        <CheckoutReceipt quote={ receipt } consolidateGst paid />
      </section> }
      { ( waiting || received ) && <div className="sr-recovery">
        { attemptAmount > 0 && !( received && receipt && receipt.charges.totalPaise === attemptAmount ) && <p>{ received ? 'Amount paid' : 'Payment amount' } <strong>{ formatPaiseINR( attemptAmount, 'INR' ) }</strong></p> }
        { lastCheckedAt > 0 && <p>Last checked <time dateTime={ new Date( lastCheckedAt ).toISOString() }>{ new Date( lastCheckedAt ).toLocaleTimeString( [], { hour: 'numeric', minute: '2-digit' } ) }</time></p> }
        { supportReference && <p>Support reference <strong data-wc-no-translate="true">{ supportReference }</strong> <Link href="/contact/" className="sr-support">Contact support</Link></p> }
      </div> }
      <div className="sr-actions">
        { received ? <>
          <button type="button" className="sr-action" onClick={ onDone }>Done</button>
          { canSubmitAnother
            ? <button type="button" className="sr-action" onClick={ onNewRequest }>Submit another request</button>
            : <button type="button" className="sr-action" onClick={ onCheckStatus } disabled={ checkingStatus }>{ checkingStatus ? 'Checking…' : 'Refresh request status' }</button> }
        </>
          : starting ? <button type="button" className="sr-action" disabled>Preparing payment…</button>
            : waiting ? <>
              { canResume && <button type="button" className="sr-action" onClick={ onResume } disabled={ checkingStatus }>Continue payment · { formatPaiseINR( resumeAmount, 'INR' ) }</button> }
              <button type="button" className="sr-action" onClick={ onCheckStatus } disabled={ checkingStatus }>{ checkingStatus ? 'Checking…' : 'Check status' }</button>
              <button type="button" className="sr-action" onClick={ onDone }>Back to orders</button>
              { pending && <p className="sr-copy">No completed request is shown until payment is confirmed. If a payment is still processing, we must check it before starting another payment.</p> }
            </>
              : <>
                { quoteUnavailable ? <button type="button" className="sr-action" onClick={ onReview }>Try again</button>
                  : <button type="button" className="sr-action" onClick={ pay } disabled={ !price || !noteValid || !canPay }>Pay{ price ? ' ' + price : '' }</button> }
                <button type="button" className="sr-action" onClick={ onDone }>Cancel</button>
              </> }
      </div>
      <style jsx>{`
        .sr-form{width:min(100%,440px);max-width:100%;margin:0 auto;padding:24px 22px max(24px,env(safe-area-inset-bottom));box-sizing:border-box;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);background:#fff;color:var(--public-text);font:400 16px/1.5 var(--font-sans)}
        .sr-brand{display:flex;align-items:center;justify-content:center;gap:8px;min-height:66px;color:var(--public-text);font-size:20px;font-weight:800;line-height:1.04;letter-spacing:-.5px}
        .sr-mark{width:54px;height:54px;border-radius:10px;background:url('https://wecare.digital/get/o/stream/media/m/wecaredigital.png') center/contain no-repeat;filter:grayscale(1)}
        .sr-wordmark{display:flex;flex-direction:column}.sr-dot{color:var(--public-brand-green)}
        .sr-accent{height:8px;margin:14px 0 24px;background:url('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUgAAAAICAIAAAAUWfG8AAAAtUlEQVR42u2TMRKDQAwDlbw4X81f0osCcMyhY9KkSXZpwCd0smd8e74elmxZsm1J27uG+vreTu2glHLd+2mvB6WmztHhkK2d5mz7853uwuh8+n0M3E2UAp+GM3VQrrvfvn1LrR+9Z1rtVdBRuXrNlGXSlTWdqKwwXbnmVnnl2AdlhYnKMunK1OD5ulmDnypTsKHBi8kPDV5M/tjgXQDwc7DYACw2ALDYAMBiAwCLDQAsNsD/sADMw7edeU5bDwAAAABJRU5ErkJggg==') center/100% 100% no-repeat}
        .sr-title{margin:0 0 8px;color:var(--public-brand-green);font-size:15px;font-weight:600}
        h2{margin:0 0 8px;font-size:30px;line-height:1.15;letter-spacing:-.8px;font-weight:700;outline:none;overflow-wrap:anywhere}
        .sr-copy{color:#444;margin:0 0 20px}.sr-caption{font-size:13px;color:#626262}
        .sr-linked{display:flex;flex-direction:column;gap:2px;padding:14px;margin:0 0 24px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius)}
        .sr-linked strong{font-size:16px;color:var(--public-brand-green);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
        label{display:block;margin:0 0 10px;font-weight:600}
        textarea{width:100%;min-height:116px;display:block;resize:vertical;border:1px solid #bfc5c1;border-radius:var(--public-hover-radius);padding:12px;box-sizing:border-box;background:transparent;color:var(--public-text);font:inherit;outline:none}
        textarea:focus,textarea[aria-invalid=true]{border-color:var(--public-brand-green);box-shadow:0 0 0 1px var(--public-brand-green)}
        .sr-count{text-align:right;color:#626262;font-size:12px;margin:8px 0 0;font-variant-numeric:tabular-nums}
        .sr-error{color:var(--public-brand-green);font-weight:600;font-size:14px;margin:8px 0 0}
        .sr-price-title{font-size:16px;margin:0 0 12px;color:var(--public-text)}
        .sr-pricing{margin-top:20px;padding:12px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius);min-width:0}
        .sr-recovery{font-size:14px;color:var(--public-text);overflow-wrap:anywhere}
        .sr-recovery p{margin:6px 0}.sr-recovery strong,.sr-recovery time,.sr-recovery a{margin-inline-start:5px}
        .sr-recovery :global(.sr-support){color:var(--public-brand-green);text-decoration:underline}
        .sr-actions{display:grid;gap:10px;margin-top:26px}
        .sr-action{display:inline-flex;align-items:center;justify-content:center;min-height:52px;width:100%;max-width:100%;box-sizing:border-box;padding:10px 18px;border:0;border-radius:var(--public-hover-radius);background:var(--public-lime-tint);color:var(--public-brand-green);font:700 var(--public-responsive-cta-size)/1.35 var(--font-sans);text-align:center;text-decoration:underline;text-decoration-thickness:1.5px;text-underline-offset:4px;white-space:normal;overflow-wrap:anywhere;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background-color .18s,transform .18s,box-shadow .18s,text-decoration-color .18s}
        @media(hover:hover) and (pointer:fine){.sr-action:hover:not(:disabled){background:var(--public-button-hover);text-decoration-color:transparent}}
        .sr-action:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
        .sr-action:disabled{opacity:.6;cursor:not-allowed;transform:none;box-shadow:none}
        .sr-check{display:flex;align-items:center;justify-content:center;width:48px;height:48px;margin-bottom:18px;background:var(--public-lime-tint);border-radius:var(--public-hover-radius);color:var(--public-brand-green)}
        @media(min-width:768px){.sr-form{margin:32px auto;padding:24px 32px 32px;border:1px solid var(--public-hairline);border-radius:var(--public-card-radius)}.sr-actions{margin-top:32px}}
        @media(max-width:359px){.sr-form{padding-inline:16px}.sr-brand{font-size:18px}h2{font-size:27px}}
        @media(prefers-reduced-motion:reduce){.sr-action{transition:none}.sr-action:hover:not(:disabled){transform:none;box-shadow:none}}
      `}</style>
    </section>
  );
}
