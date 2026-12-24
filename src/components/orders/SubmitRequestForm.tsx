import Link from 'next/link';
import React, { useEffect, useId, useRef, useState } from 'react';
import Button from '../ui/Button';
import { formatPaiseINR } from '../../lib/money';
import { parseCheckoutQuote } from '../../lib/checkoutQuote';
import CheckoutLegalLine from '../cart/CheckoutLegalLine';
import CheckoutReceipt from '../cart/CheckoutReceipt';
import Select from '../ui/Select';
import DateField from '../ui/DateField';
import FieldFeedbackFrame from '../ui/FieldFeedback';
import { PAID_ORDER_SERVICES, type PaidOrderService } from '../../lib/orderRequestSelection';
import { requestSignInHref } from '../../lib/orderActionRoute';
import { RETRY_NOTICE } from '../../lib/checkoutRoute';
import { NAV_ICON_PATHS, FILLED_NAV_ICON_LABELS, navIconViewBox } from '../../lib/publicNavigationIcons';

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

const PAYMENT_CHECK_TEXT: Partial<Record<PaymentCheck, string>> = {
  unavailable: 'Payment could not be confirmed.',
  review: 'Contact support about this payment.',
  captured: 'Payment received. Saving request…',
};

// Both services use this same layout and server-authoritative payment summary.

export type PickupFields = { pickup_address: string; preferred_date: string; pickup_window: string; package_description: string };

export interface SubmitRequestFormProps {
  orderNumber: string;
  service?: PaidOrderService;
  savedPickupAddress?: string;
  quote: SubmitRequestQuote | null;
  quoteUnavailable?: boolean;
  paymentState: SubmitRequestPaymentState;
  failureReason?: string;
  onReview: () => void;
  onPay: ( input: { orderNumber: string; note: string; existingRequest?: string; pickup?: PickupFields; expectedTotalPaise: number } ) => void;
  attemptAmount?: number;
  supportReference?: string;
  paymentCheck?: PaymentCheck;
  resumeAvailable?: boolean;
  recoveryBusy?: boolean;
  onResume?: () => void;
  onDone: () => void;
  onNewRequest: () => void;
  canSubmitAnother?: boolean;
}

const MAX_NOTE_LENGTH = 300;

export default function SubmitRequestForm ( {
  orderNumber, service = 'submit-request', savedPickupAddress = '', quote, quoteUnavailable = false, paymentState, failureReason = '',
  onReview, onPay, onDone, onNewRequest, canSubmitAnother = false,
  attemptAmount = 0, supportReference = '', paymentCheck,
  resumeAvailable = false, recoveryBusy = false, onResume,
}: SubmitRequestFormProps ): React.ReactElement {
  const [ note, setNote ] = useState( '' );
  const [ existingRequest, setExistingRequest ] = useState( '' );
  // Null means no explicit edit, so a newly read customer address may
  // populate this field. An empty string is also a deliberate customer edit.
  const [ pickupEdit, setPickupEdit ] = useState<string | null>( null );
  const pickupAddress = pickupEdit ?? savedPickupAddress;
  const [ pickupDate, setPickupDate ] = useState( '' );
  const [ pickupWindow, setPickupWindow ] = useState( '' );
  const isAmendment = service === 'request-amendment';
  const isPickup = service === 'request-pickup';
  const config = PAID_ORDER_SERVICES[ service ];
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
  const noteLimit = isPickup ? 120 : MAX_NOTE_LENGTH;
  const noteValid = cleanNote.length > 0 && note.length <= noteLimit;
  const pickupValid = !isPickup || ( pickupAddress.trim().length > 0 && pickupAddress.length <= 500
    && /^\d{4}-\d{2}-\d{2}$/.test( pickupDate ) && [ 'morning', 'afternoon', 'evening', 'flexible' ].includes( pickupWindow ) );
  const existingValid = !isAmendment || ( existingRequest.trim().length > 0 && existingRequest.length <= 100 );
  const receipt = quote && quote.orderNumber === orderNumber ? parseCheckoutQuote( {
    status: 'QUOTE_READY',
    quote: {
      currency: quote.currency,
      items: [ {
        name: config.title, quantity: 1,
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
  const canPay = Boolean( price && noteValid && existingValid && pickupValid && !starting && !waiting && !received && !quoteUnavailable );
  const draft = !received && !starting && !waiting;
  // The server read the provider order back and reports a safe retry: an ordinary Cancel / Pay row.
  const retry = pending && resumeAvailable && !!onResume && attemptAmount > 0;
  const title = received ? ( isPickup ? 'Pickup request received' : isAmendment ? 'Amendment received' : 'Request received' )
    : saving ? 'Saving request' : starting ? 'Preparing payment' : pending ? ( retry ? 'Payment' : 'Verifying payment' ) : isPickup ? 'Pickup details' : isAmendment ? config.title : 'Add a note';
  const checkMessage = pending && paymentCheck ? PAYMENT_CHECK_TEXT[ paymentCheck ] : undefined;

  useEffect( () => { heading.current?.focus( { preventScroll: true } ); }, [ title ] );
  // The journey owns the synchronous single-flight/phase guard. Do not latch
  // this form when it rejects a click before any payment action starts.

  const pay = () => {
    if ( !noteValid ) { setInvalid( true ); field.current?.focus(); return; }
    if ( !canPay || !quote ) return;
    onPay( { orderNumber, note: cleanNote, ...( isAmendment ? { existingRequest: existingRequest.trim() } : {} ),
      ...( isPickup ? { pickup: { pickup_address: pickupAddress.trim(), preferred_date: pickupDate, pickup_window: pickupWindow, package_description: cleanNote } } : {} ), expectedTotalPaise: quote.totalPayablePaise } );
  };

  return (
    <section className="sr-form unified-checkout-container public-auth-task-container" data-public-task-frame={ starting || saving || recoveryBusy || ( pending && !retry ) ? 'checking' : 'idle' } aria-labelledby={ id + '-heading' }>
      <div className="sr-mark" aria-hidden="true">
        <svg className={ FILLED_NAV_ICON_LABELS.has( config.title ) ? 'sr-service-icon sr-service-icon-fill' : 'sr-service-icon' }
          viewBox={ navIconViewBox( config.title ) } aria-hidden="true" focusable="false">
          <path d={ NAV_ICON_PATHS[ config.title ] } />
        </svg>
      </div>
      <h2 className="sr-title" ref={ isAmendment && draft ? heading : undefined }
        id={ isAmendment && draft ? id + '-heading' : undefined } tabIndex={ isAmendment && draft ? -1 : undefined }>{ config.title }</h2>
      <div className="sr-linked">
        <span className="sr-caption">Linked to</span>
        <strong data-wc-no-translate="true">{ orderNumber }</strong>
      </div>
      { received && <div className="sr-check" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
      </div> }
      { !( isAmendment && draft ) && <h2 ref={ heading } id={ id + '-heading' } tabIndex={ -1 }>{ title }</h2> }
      {/* The linked order and field labels explain the request; retain payment and validation notices. */}
      { received && isPickup && <p className="sr-copy">Our team will confirm your pickup. This is not a courier booking.</p> }
      { draft && <>
        { isPickup && <>
          <div className="public-outlined-field" data-public-integrated-field="">
            <label htmlFor={ id + '-address' }>Pickup address</label>
            <textarea id={ id + '-address' } placeholder="Pickup address" data-public-neutral-placeholder="" rows={ 3 } required maxLength={ 500 } value={ pickupAddress } onChange={ event => setPickupEdit( event.target.value ) } />
          </div>
          <div className="sr-count sr-count-next">{ pickupAddress.length } / 500</div>
          <DateField id={ id + '-date' } label="Preferred date" required value={ pickupDate } onChange={ setPickupDate } />
          <Select id={ id + '-window' } label="Preferred pickup window" required value={ pickupWindow }
            onChange={ setPickupWindow } placeholder="Select a window" menuClassName="public-checkout-select"
            options={ [ { value: 'morning', label: 'Morning' }, { value: 'afternoon', label: 'Afternoon' },
              { value: 'evening', label: 'Evening' }, { value: 'flexible', label: 'Flexible' } ] } />
        </> }
        { isAmendment && <>
          <div className="public-outlined-field" data-public-integrated-field="">
            <label htmlFor={ id + '-existing' }>Existing request</label>
            <input id={ id + '-existing' } placeholder="Existing request" data-public-neutral-placeholder="" type="text" required maxLength={ 100 } value={ existingRequest }
            aria-describedby={ id + '-existing-count' }
            onChange={ event => setExistingRequest( event.target.value ) } />
          </div>
          <div className="sr-count sr-count-next" id={ id + '-existing-count' }>{ existingRequest.length } / 100</div>
        </> }
        <FieldFeedbackFrame state={ invalid ? 'invalid' : undefined } message={ invalid ? ( isPickup ? 'Describe the items to collect.' : isAmendment ? 'Enter the change requested.' : 'Enter a note.' ) : undefined } id={ id + '-error' }>
        <div className="public-outlined-field" data-public-integrated-field="">
          <label htmlFor={ id + '-note' }>{ isPickup ? 'Items to collect' : isAmendment ? 'Change requested' : 'Note' }</label>
          <textarea
          id={ id + '-note' } placeholder={ isPickup ? 'Items to collect' : isAmendment ? 'Change requested' : 'Note' } data-public-neutral-placeholder="" ref={ field } rows={ 3 } maxLength={ noteLimit }
          value={ note } required aria-invalid={ invalid || undefined }
          aria-describedby={ id + '-count' + ( invalid ? ' ' + id + '-error' : '' ) }
          onChange={ event => { setNote( event.target.value ); setInvalid( false ); } }
        />
        </div>
        </FieldFeedbackFrame>
        <div className="sr-count" id={ id + '-count' }>{ note.length } / { noteLimit }</div>
      </> }
      { !received && !starting && !waiting && <>
        { receipt && !quoteUnavailable ? <section className="sr-pricing" aria-label="Payment summary">
          <h3 className="sr-price-title">Order summary</h3>
          <CheckoutReceipt quote={ receipt } consolidateGst itemSku={ config.sku } requestSummary />
        </section> : <p className="sr-copy" role="status">{ quoteUnavailable ? 'Price unavailable.' : 'Checking price…' }</p> }
        { failed && <p className="sr-error" role="alert">{ failureReason === 'PROFILE_REQUIRED'
          ? <a href={ requestSignInHref( { action: service, order: orderNumber } ) }>Complete customer details</a>
          : failureReason === 'SERVICE_PRICE_CHANGED'
            ? ( isPickup ? 'Price changed. Review the pickup details again.' : isAmendment ? 'Price changed. Enter the amendment again.' : 'Price changed. Enter a new note.' )
            : failureReason === 'LEGAL_ACCEPTANCE_REQUIRED' ? 'Could not continue to payment. Please try again. Nothing was charged.'
            : 'Request expired.' }</p> }
      </> }
      { pending && <p className="sr-copy" role="status">{ retry ? RETRY_NOTICE : 'Please do not pay again.' }</p> }
      { saving && <p className="sr-copy" role="status">Payment received. We are saving your request. Do not pay again.</p> }
      { checkMessage && <p className="sr-copy" role="status">{ checkMessage }</p> }
      { received && receipt && receipt.charges.totalPaise === attemptAmount && <section className="sr-pricing" aria-label="Receipt">
        <h3 className="sr-price-title">Price breakdown</h3>
        <CheckoutReceipt quote={ receipt } consolidateGst itemSku={ config.sku } requestSummary paid />
      </section> }
      { ( waiting || received ) && <div className="sr-recovery">
        { attemptAmount > 0 && !( received && receipt && receipt.charges.totalPaise === attemptAmount ) && <p>{ ( received || saving ) ? 'Amount paid' : 'Payment amount' } <strong>{ formatPaiseINR( attemptAmount, 'INR' ) }</strong></p> }
        { supportReference && <p>Support reference <strong data-wc-no-translate="true">{ supportReference }</strong> <Link href="/contact/" className="sr-support">Contact support</Link></p> }
      </div> }
      { !received && !waiting && receipt && !quoteUnavailable && <CheckoutLegalLine className="sr-copy" /> }
      <div className={ !received && !starting && waiting && retry ? 'sr-actions sr-actions--pair' : 'sr-actions' }>
        { received ? <>
          <Button type="button" className="sr-action auth-action" variant="secondary" onClick={ onDone }>Done</Button>
          { canSubmitAnother && <Button type="button" className="sr-action auth-action" variant="secondary" onClick={ onNewRequest }>{ isAmendment ? 'Submit another amendment' : 'Submit another request' }</Button> }
        </>
          : starting ? <Button type="button" className="sr-action auth-action" variant="primary" data-public-action-kind="primary" loading={ true } disabled>Preparing payment…</Button>
            : waiting ? ( retry ? <>
                <Button type="button" className="sr-action auth-action" variant="secondary" disabled={ recoveryBusy } onClick={ onDone }>Cancel</Button>
                <Button type="button" className="sr-action auth-action" variant="primary" data-public-action-kind="primary" loading={ recoveryBusy } disabled={ recoveryBusy } onClick={ onResume }>Pay { formatPaiseINR( attemptAmount, 'INR' ) }</Button>
              </> : <>
                <Button type="button" className="sr-action auth-action" variant="ghost" data-public-action-kind="quiet" onClick={ onDone }>Done</Button>
              </> )
              : <>
                { quoteUnavailable ? <Button type="button" className="sr-action auth-action" variant="secondary" onClick={ onReview }>Try again</Button>
                  : <Button type="button" className="sr-action auth-action" variant="primary" data-public-action-kind="primary" onClick={ pay } disabled={ !price || !noteValid || !canPay }>Checkout</Button> }
              </> }
      </div>
      <style jsx>{`
        .sr-form{width:min(100%,560px);max-width:100%;margin:0 auto;padding:clamp(28px,4vw,36px) clamp(24px,4.5vw,40px) clamp(30px,4.5vw,40px);box-sizing:border-box;border:0;border-radius:0;background:transparent;box-shadow:none;color:var(--public-text);font:var(--public-body-weight) var(--public-body-size)/var(--public-body-leading) var(--font-sans);letter-spacing:var(--public-body-tracking);min-width:0;overflow-wrap:anywhere}
        .sr-mark{display:flex;align-items:center;justify-content:center;width:48px;height:48px;margin:0 0 24px;border:0;border-radius:12px;background:var(--public-brand-lime);color:var(--public-brand-green)}
        .sr-service-icon{width:30px;height:30px;fill:none;stroke:currentColor;stroke-width:var(--public-nav-stroke);stroke-linecap:round;stroke-linejoin:round}
        .sr-service-icon-fill{fill:currentColor;stroke:none}
        .sr-service-icon path{vector-effect:non-scaling-stroke}
        .sr-title{margin:0 0 20px;color:var(--public-brand-green);font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);letter-spacing:var(--public-section-tracking)}
        h2,.sr-price-title{margin:0 0 12px;font-size:var(--public-card-size);line-height:var(--public-card-leading);letter-spacing:var(--public-card-tracking);font-weight:var(--public-card-weight);color:var(--public-heading);overflow-wrap:anywhere}
        h2:focus,.sr-title:focus{outline:none}
        .sr-copy{color:var(--public-body);margin:0 0 20px}.sr-caption{font-size:max(var(--public-meta-size),var(--public-phone-text-floor));color:var(--public-muted)}
        .sr-linked{display:flex;flex-direction:column;gap:2px;margin:0 0 24px}
        .sr-linked strong{font-size:var(--public-data-size);color:var(--public-brand-green);overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
        label{display:block;margin:0 0 10px;font-weight:600;font-size:var(--public-supporting-size)}
        textarea,input,select{width:100%;min-width:0;display:block;border:0;border-bottom:2px solid var(--public-hairline);border-radius:0;padding:10px 2px;box-sizing:border-box;background:transparent;color:var(--public-text);font:inherit;box-shadow:none}
        textarea{min-height:116px;resize:vertical}
        input,select{min-height:48px}
        textarea:focus,input:focus,select:focus{border-bottom-color:var(--public-form-focus-color);box-shadow:none;outline:0}
        @media(forced-colors:active){textarea:focus,input:focus,select:focus{outline:2px solid Highlight}}
        .sr-count{text-align:right;color:var(--public-muted);font-size:max(var(--public-meta-size),var(--public-phone-text-floor));margin:8px 0 0;font-variant-numeric:tabular-nums}
        .sr-count-next{margin-bottom:18px}
        .sr-error{color:var(--public-forest-ink);font-weight:600;font-size:var(--public-supporting-size);margin:8px 0 0;animation:sr-notice-in var(--public-form-motion) both}
        .sr-error-icon{display:inline-grid;place-items:center;width:20px;height:20px;border:1.8px solid var(--public-status-neutral-ink);color:var(--public-status-neutral-ink);border-radius:50%;margin-inline-end:6px;font-size:max(14px,var(--public-phone-text-floor));line-height:1}
        @keyframes sr-notice-in{from{transform:translateY(-4px)}to{transform:none}}
        @media(prefers-reduced-motion:reduce){.sr-error{animation:none}}
        .sr-pricing{margin-top:22px;padding:0;border:0;border-radius:0;min-width:0}
        .sr-recovery{font-size:var(--public-supporting-size);color:var(--public-text);overflow-wrap:anywhere}
        .sr-recovery p{margin:6px 0}.sr-recovery strong,.sr-recovery a{margin-inline-start:5px}
        .sr-recovery :global(.sr-support){color:var(--public-brand-green);text-decoration:underline}
        .sr-actions{display:grid;gap:10px;margin-top:22px;width:100%}
        :global(.sr-action){width:100%;min-width:0}
        /* A server-confirmed retry is ONE side-by-side Cancel / Pay row at every width (as on /checkout/status/). */
        .sr-actions--pair{grid-template-columns:repeat(2,minmax(0,1fr))}
        .sr-check{display:flex;align-items:center;justify-content:center;width:48px;height:48px;margin-bottom:18px;background:var(--public-brand-lime);border-radius:12px;color:var(--public-brand-green)}
        @media(max-width:767px){.sr-form{width:100%;padding:28px 20px max(30px,env(safe-area-inset-bottom))}.sr-mark{width:46px;height:46px;margin-bottom:22px;border-radius:11px}.sr-title{font-size:var(--public-mobile-section-size)}h2,.sr-price-title{font-size:var(--public-mobile-card-size)}textarea,input,select{font-size:var(--public-mobile-form-font-size)}}
        @media(max-width:359px){.sr-form{padding-inline:16px}}
        @media(max-width:279px){.sr-form{padding-inline:10px}}
      `}</style>
    </section>
  );
}
