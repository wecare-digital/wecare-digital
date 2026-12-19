import { isOrderNumber } from './paymentVocabulary.ts';
import { selectedDueInvoiceFromHash, selectedOrderNumberFromHash, paidOrderServiceFromHash, type PaidOrderService } from './orderRequestSelection.ts';

/** Every website payment journey has one public checkout pathname. URL values are
 * selection hints only, never proof of ownership, amount, or payment state. */
export const CHECKOUT_PATH = '/checkout/';
export const CHECKOUT_RECOVERY = '/checkout/?active=1';
export const CHECKOUT_STATUS_RETURN = 'wecare.checkout.statusReturn';
/** One-shot hint read by the cart page: the earlier payment is confirmed unpaid, so Pay is ordinary again. */
/** Set when account recovery routes to a status page; cleared once that page keeps the customer. Stops a status -> pay -> recovery -> status cycle. */
export const CHECKOUT_ACTIVE_HOP_KEY = 'wecare.checkout.activeHop';
export const CHECKOUT_ACTIVE_HOP_TTL_MS = 120000;
export const CHECKOUT_NOTICE_KEY = 'wecare.checkout.notice';
export const RETRY_NOTICE = 'Payment not completed. You can safely try again.';

export type CheckoutRoute =
  | { kind: 'review'; explicit: boolean }
  | { kind: 'active' }
  | { kind: 'status'; attempt: string }
  | { kind: 'request'; number: string; service: PaidOrderService }
  | { kind: 'due'; invoiceId: string }
  | { kind: 'recover' };

export function validCheckoutAttemptId ( value: unknown ): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test( value );
}

export function checkoutStatusHref ( attempt: string ): string {
  return validCheckoutAttemptId( attempt ) ? CHECKOUT_PATH + '?a=' + encodeURIComponent( attempt ) : CHECKOUT_RECOVERY;
}

const SELECTORS = [ 'active', 'a', 'due', 'order', 'service', 'basket', 'contribute', 'subscribe', 'test' ];

/** Refuse ambiguous selectors instead of guessing which basket/invoice/attempt
 * to open. Unrelated analytics parameters and ordinary anchors are ignored.
 * Cart-prefill hints still require the existing cart and server validation. */
export function resolveCheckoutRoute ( search: string, hash: string ): CheckoutRoute {
  const query = new URLSearchParams( search );
  const fragment = new URLSearchParams( hash.replace( /^#/, '' ) );
  const q = SELECTORS.filter( key => query.has( key ) );
  const h = SELECTORS.filter( key => fragment.has( key ) );
  if ( fragment.has( 'requestOrder' ) || ( query.has( 'requestOrder' ) &&
    ( query.getAll( 'requestOrder' ).length !== 1 || ( query.get( 'contribute' ) !== '1' && query.get( 'subscribe' ) !== '1' ) || !isOrderNumber( query.get( 'requestOrder' ) ) ) ) ) return { kind: 'recover' };
  if ( q.some( key => query.getAll( key ).length !== 1 )
    || h.some( key => fragment.getAll( key ).length !== 1 )
    || q.length > 1 || ( q.length && h.length ) ) return { kind: 'recover' };

  if ( q.length ) {
    const key = q[0];
    const value = query.get( key );
    if ( key === 'a' && validCheckoutAttemptId( value ) ) return { kind: 'status', attempt: value };
    if ( key === 'active' && value === '1' ) return { kind: 'active' };
    if ( ( key === 'contribute' || key === 'subscribe' ) && value === '1' ) return { kind: 'review', explicit: true };
    if ( key === 'basket' && value && value.length <= 100 && !/[\u0000-\u001f\u007f]/.test( value ) ) return { kind: 'review', explicit: true };
    if ( key === 'test' && validCheckoutAttemptId( value ) ) return { kind: 'review', explicit: true };
    return { kind: 'recover' };
  }

  if ( h.length ) {
    if ( hash === '#active=1' ) return { kind: 'active' };
    const invoiceId = selectedDueInvoiceFromHash( hash );
    if ( invoiceId ) return { kind: 'due', invoiceId };
    const number = selectedOrderNumberFromHash( hash );
    if ( number ) return { kind: 'request', number, service: paidOrderServiceFromHash( hash ) };
    return { kind: 'recover' };
  }
  return { kind: 'review', explicit: false };
}

/** Old status/success URLs may recover an attempt, but never open a new cart. */
export function legacyCheckoutHref ( search: string, hash: string ): string {
  const route = resolveCheckoutRoute( search, hash );
  return route.kind === 'status' ? checkoutStatusHref( route.attempt ) : CHECKOUT_RECOVERY;
}
