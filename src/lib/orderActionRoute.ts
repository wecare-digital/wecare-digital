import { isOrderNumber } from './paymentVocabulary.ts';
import { orderRequestFromHash, websiteFormFromHash, selectedOrderNumberFromHash, paidOrderServiceFromHash, selectedDropDocsOrderFromHash, selectedDueInvoiceFromHash } from './orderRequestSelection.ts';

export const REQUEST_PATH = '/orders/request/';
export const REQUEST_ACTIONS = ['submit-request', 'request-amendment', 'drop-docs', 'vault', 'shipments-track', 'request-pickup', 'leave-review', 'subscribe', 'customer-information', 'referral', 'view-response', 'review-pay', 'contribute', 'invoice'] as const;
export type RequestAction = typeof REQUEST_ACTIONS[number];
export type RequestSelection = { action: RequestAction; order?: string; invoice?: string; ref?: string };
const ACTIONS = new Set<string>( REQUEST_ACTIONS );
const ORDER_ACTIONS = new Set<RequestAction>( ['submit-request','request-amendment','drop-docs','shipments-track','request-pickup','view-response','invoice'] );
export function needsOrder ( action: RequestAction ): boolean { return ORDER_ACTIONS.has( action ); }
const ID = /^[A-Za-z0-9_-]{1,128}$/;

/** Selection only, never authority to read or mutate a customer's resources. */
export function requestHref ( selection: RequestSelection ): string {
  const params = new URLSearchParams( { action: selection.action } );
  if ( selection.order ) params.set( 'order', selection.order );
  if ( selection.invoice ) params.set( 'invoice', selection.invoice );
  if ( selection.ref ) params.set( 'ref', selection.ref );
  return REQUEST_PATH + '#' + params.toString();
}

export function parseRequestSelection ( hash: string ): RequestSelection | null {
  const fields = new URLSearchParams( hash.replace( /^#/, '' ) );
  if ( !fields.has( 'action' ) ) {
    const number = selectedOrderNumberFromHash( hash );
    if ( number ) return { action: paidOrderServiceFromHash( hash ), order: number };
    const docs = selectedDropDocsOrderFromHash( hash );
    if ( docs ) return { action: 'drop-docs', order: docs };
    const due = selectedDueInvoiceFromHash( hash );
    if ( due ) return { action: 'review-pay', invoice: due };
    const action = orderRequestFromHash( hash ) || websiteFormFromHash( hash );
    return action ? { action } : null;
  }
  if ( new Set( fields.keys() ).size !== fields.size || [ ...fields.keys() ].some( key => !['action','order','invoice','ref'].includes( key ) ) ) return null;
  const action = fields.get( 'action' ) as RequestAction;
  if ( !ACTIONS.has( action ) ) return null;
  const order = fields.get( 'order' );
  const invoice = fields.get( 'invoice' );
  const ref = fields.get( 'ref' );
  if ( ( order !== null && ( !needsOrder( action ) || !isOrderNumber( order ) ) )
    || ( invoice !== null && ( action !== 'review-pay' || !ID.test( invoice ) ) )
    || ( ref !== null && ( action !== 'invoice' || !order || !ID.test( ref ) ) ) ) return null;
  return { action, ...( order ? { order } : {} ), ...( invoice ? { invoice } : {} ), ...( ref ? { ref } : {} ) };
}

/** Use the existing allowlisted Orders auth return, preserving only a validated fragment. */
export function requestSignInHref ( selection: RequestSelection ): string {
  return '/auth?return=/orders/' + requestHref( selection ).slice( REQUEST_PATH.length );
}
