import { isOrderNumber } from './paymentVocabulary.ts';

/** UI-only service selection. Never initiates payment, a Flow or a send. */
export const ORDER_REQUESTS = [
  { id: 'submit-request', label: 'Submit Request', description: 'Raise a request for an existing order.' },
  { id: 'request-amendment', label: 'Request Amendment', description: 'Ask to change a request linked to your order.' },
  { id: 'drop-docs', label: 'Drop Docs', description: 'Continue to the approved customer document-upload journey.' },
  { id: 'vault', label: 'Vault', description: 'Request access to an eligible private file. Exact-file access remains owner-checked.' },
  { id: 'shipments-track', label: 'Track', description: 'Ask for tracking for your own shipment.' },
  { id: 'request-pickup', label: 'Pickup Request', description: 'Ask about arranging a pickup for an eligible order.' },
] as const;
export type OrderRequestId = typeof ORDER_REQUESTS[number]['id'];
const KEY = 'wecare.orders.requestSelection.v1';
export const ORDER_REQUEST_SIGN_IN = '/auth?return=/orders/';

/** Bookmarkable UI state only; never an order selector, grant or send intent. */
export function orderRequestFromHash ( hash: string ): OrderRequestId | null {
  const fields = new URLSearchParams( hash.replace( /^#/, '' ) );
  if ( [ ...fields.keys() ].length !== 1 || !fields.has( 'request' ) ) return null;
  return orderRequestById( fields.get( 'request' ) )?.id ?? null;
}

const WEBSITE_FORMS = { 'Subscribe': 'subscribe', 'Leave Review': 'leave-review', 'Referral': 'referral' } as const;
export type WebsiteFormId = typeof WEBSITE_FORMS[keyof typeof WEBSITE_FORMS];

export function websiteFormFromHash ( hash: string ): WebsiteFormId | null {
  const fields = new URLSearchParams( hash.replace( /^#/, '' ) );
  const action = fields.get( 'service' );
  return fields.size === 1 && ( action === 'subscribe' || action === 'leave-review' || action === 'referral' ) ? action : null;
}

export function orderRequestMenuHref ( label: string, href: string ): string {
  if ( href !== '/orders/' ) return href;
  const request = orderRequestForLabel( label );
  const form = Object.prototype.hasOwnProperty.call( WEBSITE_FORMS, label ) ? WEBSITE_FORMS[ label as keyof typeof WEBSITE_FORMS ] : null;
  return request ? `/orders/#request=${request.id}` : form ? `/orders/#service=${form}` : href;
}

export type PaidOrderService = 'submit-request' | 'request-amendment' | 'request-pickup';
export const PAID_ORDER_SERVICES = {
  'submit-request': { title: 'Submit Request', sku: 'RSR7M2P9' },
  'request-amendment': { title: 'Request Amendment', sku: 'RAM5Q8K4' },
  'request-pickup': { title: 'Pickup Request', sku: 'SHP7Q4N9' },
} as const;

export function paidOrderServiceFromHash ( hash: string ): PaidOrderService {
  const service = new URLSearchParams( hash.replace( /^#/, '' ) ).get( 'service' );
  return selectedOrderNumberFromHash( hash ) && ( service === 'request-amendment' || service === 'request-pickup' )
    ? service : 'submit-request';
}

export function paidOrderCheckoutHref ( number: string, service: PaidOrderService = 'submit-request' ): string {
  return '/checkout/#order=' + encodeURIComponent( number ) + ( service === 'submit-request' ? '' : '&service=' + service );
}

/** A fragment is only a selection hint. Checkout verifies order ownership. */
export function selectedOrderNumberFromHash ( hash: string ): string | null {
  const fields = new URLSearchParams( hash.replace( /^#/, '' ) );
  const numbers = fields.getAll( 'order' );
  if ( numbers.length !== 1 || ( fields.size !== 1 && !( fields.size === 2 && ( fields.get( 'service' ) === 'request-amendment' || fields.get( 'service' ) === 'request-pickup' ) ) ) ) return null;
  const number = numbers[0].toUpperCase();
  return isOrderNumber( number ) ? number : null;
}

export function dueCheckoutHref ( invoiceId: string ): string | null {
  return /^[A-Za-z0-9_-]{1,128}$/.test( invoiceId ) ? '/checkout/#due=' + encodeURIComponent( invoiceId ) : null;
}

export function selectedDueInvoiceFromHash ( hash: string ): string | null {
  const fields = new URLSearchParams( hash.replace( /^#/, '' ) );
  const id = fields.get( 'due' );
  return fields.size === 1 && id && dueCheckoutHref( id ) ? id : null;
}

/** Selection hint only: the owned order list and authenticated F003 receiver
 * independently prove the original order. No attempt or payment data in URL. */
export function selectedDropDocsOrderFromHash ( hash: string ): string | null {
  const fields = new URLSearchParams( hash.replace( /^#/, '' ) );
  const number = fields.get( 'drop-docs' );
  return fields.size === 1 && number && isOrderNumber( number ) ? number : null;
}

export function preserveOrderRequest ( destination: string, hash: string ): string {
  const dropDocs = selectedDropDocsOrderFromHash( hash );
  if ( dropDocs && ( destination === '/orders/' || destination === '/orders' || destination === ORDER_REQUEST_SIGN_IN ) )
    return destination + '#drop-docs=' + encodeURIComponent( dropDocs );
  const due = selectedDueInvoiceFromHash( hash );
  if ( due && ( destination === '/checkout/' || destination === '/checkout' ) ) return dueCheckoutHref( due )!;
  if ( due && destination === '/auth?return=/checkout/' ) return destination + '#due=' + encodeURIComponent( due );
  if ( hash === '#active=1' && ( destination === '/checkout/' || destination === '/checkout' ) ) return '/checkout/?active=1';
  const number = selectedOrderNumberFromHash( hash );
  if ( number ) {
    // Keep the selection in the browser fragment across the allowlisted sign-in return.
    const selection = paidOrderCheckoutHref( number, paidOrderServiceFromHash( hash ) ).slice( '/checkout/'.length );
    if ( destination === ORDER_REQUEST_SIGN_IN || destination === '/auth?return=/checkout/' ) return '/auth?return=/checkout/' + selection;
    if ( [ '/orders/', '/orders', '/checkout/', '/checkout' ].includes( destination ) ) return '/checkout/' + selection;
    return destination;
  }
  const id = orderRequestFromHash( hash );
  const service = websiteFormFromHash( hash );
  if ( ( !id && !service ) || !destination.startsWith( '/' ) || destination.startsWith( '//' ) ) return destination;
  const url = new URL( destination, 'https://wecare.digital' );
  if ( url.pathname !== '/orders/' && url.pathname !== '/orders'
    && !( /^\/auth\/?$/.test( url.pathname ) && url.searchParams.get( 'return' ) === '/orders/' ) ) return destination;
  url.hash = id ? `request=${id}` : `service=${service}`;
  return url.pathname + url.search + url.hash;
}
export function orderRequestForLabel ( label: string ) {
  return ORDER_REQUESTS.find( item => item.label === label ) ?? null;
}
export function orderRequestById ( id: unknown ) {
  return ORDER_REQUESTS.find( item => item.id === id ) ?? null;
}
export function stashOrderRequest ( id: OrderRequestId ): void {
  if ( !orderRequestById( id ) || typeof window === 'undefined' ) return;
  try { window.sessionStorage.setItem( KEY, JSON.stringify( { id, at: Date.now() } ) ); } catch { /* No storage: history remains usable. */ }
}
export function takeOrderRequest (): OrderRequestId | null {
  if ( typeof window === 'undefined' ) return null;
  const linked = orderRequestFromHash( window.location?.hash || '' );
  try {
    const raw = window.sessionStorage.getItem( KEY );
    window.sessionStorage.removeItem( KEY );
    if ( linked ) return linked;
    if ( !raw ) return null;
    const value = JSON.parse( raw ) as { id?: unknown; at?: number };
    const now = Date.now();
    if ( typeof value.at !== 'number' || !Number.isFinite( value.at ) || value.at > now || now - value.at > 10 * 60 * 1000 ) return null;
    return orderRequestById( value.id )?.id ?? null;
  } catch { return linked; }
}
