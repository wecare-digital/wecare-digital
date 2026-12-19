/**
 * Browser mirror of lambda_utils/ecommerce/payment_state.py.
 *
 * The server derives `paymentState` from the stored attempt and the provider read-back. The
 * browser renders it and never decides whether an ambiguous earlier payment is safe to retry.
 * A closed payment window, a timeout or an expired window is never proof of non-payment, and a
 * stale response must never replace a newer verified one (`mayTransition`).
 */
export const PAYMENT_STATES = [
  'READY', 'PAYMENT_OPEN', 'VERIFYING', 'PENDING', 'RETRY_ALLOWED',
  'FINALIZING', 'SUCCESS', 'CANCELLED', 'UNAVAILABLE',
] as const;
export type PaymentState = typeof PAYMENT_STATES[ number ];

export const PAYMENT_TRANSITIONS: Readonly<Record<PaymentState, ReadonlySet<PaymentState>>> = {
  READY: new Set( [ 'PAYMENT_OPEN', 'UNAVAILABLE' ] ),
  PAYMENT_OPEN: new Set( [ 'VERIFYING', 'CANCELLED', 'RETRY_ALLOWED', 'UNAVAILABLE' ] ),
  VERIFYING: new Set( [ 'VERIFYING', 'PENDING', 'RETRY_ALLOWED', 'CANCELLED', 'FINALIZING', 'SUCCESS', 'UNAVAILABLE' ] ),
  PENDING: new Set( [ 'PENDING', 'VERIFYING', 'RETRY_ALLOWED', 'CANCELLED', 'FINALIZING', 'SUCCESS', 'UNAVAILABLE' ] ),
  RETRY_ALLOWED: new Set( [ 'READY', 'PAYMENT_OPEN', 'VERIFYING', 'FINALIZING', 'SUCCESS', 'UNAVAILABLE' ] ),
  CANCELLED: new Set( [ 'READY', 'PAYMENT_OPEN', 'VERIFYING', 'FINALIZING', 'SUCCESS' ] ),
  FINALIZING: new Set( [ 'FINALIZING', 'SUCCESS' ] ),
  SUCCESS: new Set( [ 'SUCCESS' ] ),
  UNAVAILABLE: new Set( PAYMENT_STATES ),
};

export function parsePaymentState ( value: unknown ): PaymentState {
  return typeof value === 'string' && ( PAYMENT_STATES as readonly string[] ).includes( value )
    ? value as PaymentState : 'UNAVAILABLE';
}

export function mayTransition ( current: PaymentState, proposed: PaymentState ): boolean {
  return PAYMENT_TRANSITIONS[ current ].has( proposed );
}

/** A confirmed payment: nothing may take the customer back to a payable state. */
export function isConfirmedState ( state: PaymentState ): boolean {
  return state === 'SUCCESS' || state === 'FINALIZING';
}
