import Router from 'next/router';
import React, { useEffect, useRef, useState } from 'react';

import PageMeta from '../PageMeta';
import Breadcrumbs from '../Breadcrumbs';
import RotatingHero from '../RotatingHero';
import { PUBLIC_TASK_HERO_WORDS } from '../../lib/publicHeroRotation';
// The MODULE is the mockable seam, and the boolean is read as a property access INSIDE the
// render body - never captured in a module-scope const. An ESM const cannot be spied and
// vi.stubEnv runs strictly after module evaluation, which is exactly why API_BASE below is not
// overridable today. There is deliberately no local alias either: two names for one fact.
import { featureFlags } from '../../config/featureFlags';
import { clearSession, getSession, restoreSession } from '../../lib/customerAuth';
import { takeCustomerMenuAction } from '../../lib/customerMenuActions';
import { formatPaiseINR } from '../../lib/money';
import { fetchOrders, type OrderRow, type OrdersResponse } from '../../lib/customerOrders';
import { PAYMENT_STATUS_LABEL, PAYMENT_STATUS_NOTE } from '../../lib/orderStatusLabels';
import Table from '../ui/Table';
import Pagination from '../ui/Pagination';
import WorkspaceSearchField from '../ui/WorkspaceSearchField';
import PolicyDetails from '../public/PolicyDetails';
import { ORDERS_POLICY_DETAILS } from '../../content/publicPolicyDetails';
import OrderActionIcon from './OrderActionIcon';
import OrderActionsMenu from './OrderActionsMenu';
import CustomerAccountActions from './CustomerAccountActions';
import { useCustomerDues } from './CustomerDues';
import CustomerOrderRequests, { servicePaymentLabel, useCustomerOrderRequests, type ServicePayment } from './CustomerOrderRequests';
import PublicNotice from '../public/PublicNotice';
import { publicActionText } from '../../lib/publicActionNotices';
import { FieldGlyph } from '../ui/FieldFeedback';
import { takeOrderRequest } from '../../lib/orderRequestSelection';
import { parseRequestSelection, requestHref, requestSignInHref, type RequestSelection } from '../../lib/orderActionRoute';
import Button from '../ui/Button';
import IconButton from '../ui/IconButton';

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
const REQUEST_SUMMARIES_URL = `${ API_BASE }/ecommerce/checkout`;
const PROFILE_URL = `${ API_BASE }/customer/profile`;

/**
 * How long after an empty FIRST page we ask once more. The arrival path that needs it is real:
 * cart.tsx's terminal rail links straight here after a payment, and the index is eventually
 * consistent, so a just-created order can be briefly absent. One extra read per visit, no poll.
 */
const RECHECK_DELAY_MS = 4000;

/** One page is 20 server-side; the request sends no `limit` and takes that default. */
/** A single history table, without per-order detail views. */
type View = 'loading' | 'ready' | 'empty' | 'error';
type Failure = 'rate' | 'unavailable';

type AlertSource = 'orders' | 'link' | 'pagination' | 'invoice' | 'service' | 'copy';
interface OrdersAlert { source: AlertSource; message: string; key?: string; tone?: 'info' | 'error'; }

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

/** Orders shown per client page. The server page (20) is loaded into these pages, then older orders on demand. */
const ORDERS_PER_PAGE = 10;

type TableRow = {
  key: string;
  kind: 'order' | 'service' | 'due';
  order?: OrderRow;
  index?: number;
  paid?: ServicePayment;
  due?: { invoiceId: string; invoiceNumber: string; amountPaise: number; currency: string };
};

/** The ONE ladder for the visible text, the row header's accessible name and the copy label. */
const orderDisplayId = ( order: OrderRow ): string =>
  order.orderNumber || order.referenceId || dateLabel( order.createdAt ) || '';

/**
 * Pure per-order display values. Invoice eligibility is unchanged: FIRST MATCH WINS, and the
 * feature gate plus the three structural refusals are evaluated before any state is consulted.
 */
function orderView ( order: OrderRow ) {
  // Deliberately NOT the display ladder: it stops at the two real identifiers and never falls
  // through to the date, because copying a date into a support ticket is worse than no control.
  const copyValue = order.orderNumber || order.referenceId || '';
  const amount = order.currencyUnexpected ? '' : formatPaiseINR( order.amountPaise, order.currency );
  const label = STATUS_LABEL[ order.status ] || publicActionText( 'blocked' );
  const note = order.status ? ( STATUS_NOTE[ order.status ] || '' ) : 'Contact us and we will check.';
  const invoiceCell: 'absent' | 'ineligible' | 'idle' =
    !featureFlags.invoiceDownload ? 'absent'
      : !INVOICE_ELIGIBLE.has( order.status ) ? 'ineligible'
        : !order.referenceId ? 'ineligible'
          : !Number.isInteger( order.createdAt ) || ( order.createdAt as number ) <= 0 ? 'ineligible'
            : 'idle';
  return { copyValue, amount, label, note, invoiceCell };
}

/** Case-insensitive match on the order number, reference, status label and visible date. */
function orderMatches ( order: OrderRow, query: string ): boolean {
  const needle = query.trim().toLowerCase();
  if ( !needle ) return true;
  const { label } = orderView( order );
  return [ order.orderNumber, order.referenceId, label, dateLabel( order.createdAt ) ]
    .some( value => String( value || '' ).toLowerCase().includes( needle ) );
}

/** Per-row invoice request state, never a second receipt display. */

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


export default function OrdersPage (): React.ReactElement {
  const [ view, setView ] = useState<View>( 'loading' );
  const [ token, setToken ] = useState( '' );
  const [ orders, setOrders ] = useState<OrderRow[]>( [] );
  const [ linkSettled, setLinkSettled ] = useState( false );
  const { rows: requestSummaries, payments: servicePayments } = useCustomerOrderRequests(
    REQUEST_SUMMARIES_URL, token, orders.map( order => order.orderNumber ).join( ',' ),
  );
  const [ cursor, setCursor ] = useState( '' );
  const [ rechecked, setRechecked ] = useState( false );
  const [ loadingMore, setLoadingMore ] = useState( false );
  const hasPaginatedRef = useRef( false );
  const [ query, setQuery ] = useState( '' );
  const [ page, setPage ] = useState( 1 );
  const [ copiedId, setCopiedId ] = useState( '' );
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>( null );
  const copyRequestId = useRef( 0 );
  // One actionable inline failure across invoices, Orders and copy fallback.
  const [ ordersAlert, setOrdersAlert ] = useState<OrdersAlert | null>( null );

  const liveRef = useRef( true );
  useEffect( () => {
    liveRef.current = true;
    return () => { liveRef.current = false; if ( copyTimer.current !== null ) clearTimeout( copyTimer.current ); };
  }, [] );

  // Copy stays visible for every real order identifier. Clipboard availability
  // differs across browsers; hiding the button was hiding the fallback too.
  // This page renders customer orders only after client-side authentication,
  // so no session or private data is exposed in the static first render.

  /**
   * A real clipboard write shows a check on that exact Copy action. If the Clipboard API
   * is unavailable or permission is denied, try selecting only the actual
   * identifier and leave a persistent keyboard-copy instruction. Never claim
   * the text was selected if the browser refused selection too.
   */
  const copyId = async ( value: string, index: number ) => {
    const requestId = ++copyRequestId.current;
    if ( copyTimer.current !== null ) clearTimeout( copyTimer.current );
    setCopiedId( '' );
    setOrdersAlert( current => current?.source === 'copy' ? null : current );
    try
    {
      if ( !navigator.clipboard?.writeText ) throw new Error( 'Clipboard unavailable' );
      await navigator.clipboard.writeText( value );
      // The user may have tapped another Copy or navigated away meanwhile.
      if ( !liveRef.current || requestId !== copyRequestId.current ) return;
      setCopiedId( value );
      copyTimer.current = setTimeout( () => { if ( liveRef.current && requestId === copyRequestId.current ) setCopiedId( '' ); }, 5000 );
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
    setLinkSettled( false );
    ++copyRequestId.current;
    setCopiedId( '' );
    setOrders( [] );
    setCursor( '' );
    window.location.replace( '/auth?return=/orders/' );
  };
  const openRequest = ( selection: RequestSelection ) => { void Router.push( requestHref( selection ) ); };

  const signOut = () => {
    ++copyRequestId.current;
    setCopiedId( '' );
    clearSession();
    window.location.replace( '/auth/' );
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
      const selection = parseRequestSelection( window.location.hash );
      const storedRequest = takeOrderRequest();
      const storedAction = takeCustomerMenuAction();
      const selected = selection || ( storedRequest ? { action: storedRequest } : storedAction ? { action: storedAction } : null );
      let session = getSession();
      if ( !session )
      {
        try { session = await restoreSession(); }
        catch { session = null; }
      }
      if ( !live ) return;
      if ( !session )
      {
        window.location.replace( selected ? requestSignInHref( selected ) : '/auth?return=/orders/' );
        return;
      }
      if ( selected ) { window.location.replace( requestHref( selected ) ); return; }
      setToken( session.accessToken );
      // Start the authorised history request first. Never prefetch another customer's data.
      setView( 'loading' );
      const firstPagePromise = fetchOrders( session.accessToken, '' );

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
      setLinkSettled( true );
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

  const loadMore = async (): Promise<boolean> => {
    if ( !token || !cursor || loadingMore ) return false;
    hasPaginatedRef.current = true;
    setLoadingMore( true );
    dismissAlertFor( 'pagination' );
    const outcome = await fetchOrders( token, cursor );
    if ( !liveRef.current ) return false;
    setLoadingMore( false );
    if ( outcome.kind === 'expired' ) { expire(); return false; }
    if ( outcome.kind !== 'ok' )
    {
      // The rows already on screen stay, and so does the button, so a second tap retries. An
      // error view here would throw away a list the customer is reading over a pagination hiccup.
      setOrdersAlert( { source: 'pagination',
        message: publicActionText( outcome.kind === 'rate' ? 'blocked' : 'failure' ) } );
      return false;
    }
    const rows = outcome.data.orders || [];
    setOrders( prev => [ ...prev, ...rows ] );
    // An empty cursored page appends nothing and drops the button, silently: DynamoDB hands out
    // a cursor whenever a query stops at Limit, so a customer with exactly 20 orders gets one.
    // There is no "no more orders" message, because there is nothing to tell them.
    setCursor( String( outcome.data.cursor || '' ) );
    return true;
  };

  useEffect( () => {
    let revision = 0;
    const onHashChange = () => {
      const selected = parseRequestSelection( window.location.hash );
      const current = ++revision;
      if ( !selected ) return;
      void ( async () => {
        const session = getSession() || await restoreSession().catch( () => null );
        if ( current !== revision ) return;
        window.location.replace( session ? requestHref( selected ) : requestSignInHref( selected ) );
      } )();
    };
    window.addEventListener( 'hashchange', onHashChange );
    return () => { revision++; window.removeEventListener( 'hashchange', onHashChange ); };
  }, [] );

  const signedIn = Boolean( token );
  const dues = useCustomerDues( REQUEST_SUMMARIES_URL,
    linkSettled && ( view === 'ready' || view === 'empty' ) ? token : '', expire );
  // Client pages over the orders loaded so far. One extra page is offered while the server still
  // holds a cursor; choosing it loads the next server page. Ownership is enforced server-side.
  const matchingOrders = orders
    .map( ( order, index ) => ( { order, index } ) )
    .filter( ( { order } ) => orderMatches( order, query ) );
  const loadedPages = Math.max( 1, Math.ceil( matchingOrders.length / ORDERS_PER_PAGE ) );
  const totalPages = loadedPages + ( cursor ? 1 : 0 );
  const safePage = Math.min( Math.max( 1, page ), totalPages );
  const pageRows: TableRow[] = [];
  for ( const { order, index } of matchingOrders.slice( ( safePage - 1 ) * ORDERS_PER_PAGE, safePage * ORDERS_PER_PAGE ) )
  {
    const rowId = rowKey( order, index );
    pageRows.push( { key: rowId, kind: 'order', order, index } );
    for ( const paid of servicePayments[ order.orderNumber ] || [] )
      pageRows.push( { key: `${ rowId }:paid:${ paid.referenceId }`, kind: 'service', order, index, paid } );
  }
  if ( safePage === 1 )
    for ( const due of dues.rows.filter( row => !query.trim() || String( row.invoiceNumber ).toLowerCase().includes( query.trim().toLowerCase() ) ) )
      pageRows.push( { key: 'due:' + due.invoiceId, kind: 'due', due } );
  const changePage = ( target: number ) => {
    if ( target <= loadedPages ) { setPage( target ); return; }
    void loadMore().then( loaded => { if ( loaded && liveRef.current ) setPage( target ); } );
  };
  // Direct visits also fail closed: do not flash the Orders hero or table
  // while resolving the customer session or forwarding a legacy action.
  if ( !signedIn ) return <><PageMeta title="Your orders" description="Your orders, payment status and invoices in one place." path="/orders/" /><main aria-busy="true"><h1 style={ { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' } }>Your orders</h1></main></>;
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
        compact
        enlargedMobileType
        badgeLabel="Orders"
        frame="Orders"
        decorativeRotation
        words={ PUBLIC_TASK_HERO_WORDS.orders }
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

          {/* Exactly one persistent, contextual error. Feedback is
              rendered inline by each page; there is no global toast. */}
          <span data-field-feedback-announcement="" role="status" aria-live="polite" aria-atomic="true">{ copiedId ? 'Order ID copied.' : '' }</span>
          { ordersAlert && (
            <div className="ord-inline-rail">
              <PublicNotice mode="inline" tone={ ordersAlert.tone ?? 'error' } message={ ordersAlert.message } />
            </div>
          ) }

          { view === 'error' && (
            <div className="ord-gate">
              <Button data-wcs="components-orders-orderspage" variant="secondary"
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
              </Button>
            </div>
          ) }

          { signedIn && (
            <div className="ord-shell">
              { /* Account details stay private; explicit account actions open the authenticated form. */ }

              { /* RIGHT: the order history. Keep the real table mounted even with zero verified rows. */ }
              <div className="ord-main">
            <section className="ord-list" aria-labelledby="ord-history" aria-busy={ view === 'loading' || checking || dues.state === 'loading' || undefined }>
              <div className="ord-list-head">
                <h2 className="ord-h2" id="ord-history">Your orders</h2>
                <CustomerAccountActions />
                <IconButton data-wcs="components-orders-orderspage" className="ord-account-action ord-signout"
                  ariaLabel="Sign out" title="Sign out" onClick={ signOut }>
                  <OrderActionIcon name="logout" />
                </IconButton>
              </div>

              <div className="ord-search">
                <WorkspaceSearchField id="ord-search-input" label="Search" value={ query }
                  autoComplete="off" style={ { maxInlineSize: 360 } }
                  onChange={ value => { setQuery( value ); setPage( 1 ); } } />
              </div>

              { /* The shared Table renders one real table at every width; the scroll region
                   is keyboard focusable and keeps a local overflow so the page never scrolls
                   sideways. Rows are flattened into order, paid-service and unpaid-invoice
                   rows, each with the same four columns. */ }
              <Table<TableRow>
                appearance="public"
                ariaLabel="Your orders"
                keyField="key"
                regionClassName="ord-tablewrap"
                tableClassName="ord-table"
                rowClassName={ row => row.kind === 'service' ? 'ord-tr ord-service-row' : row.kind === 'due' ? 'ord-tr ord-due-row' : 'ord-tr' }
                data={ pageRows }
                columns={ [
                  { key: 'order', header: 'Order #', rowHeader: true, headerClassName: 'ord-th', cellClassName: 'ord-td',
                    cellAriaLabel: row => row.kind === 'order' && row.order ? `${ orderDisplayId( row.order ) }, ${ dateLabel( row.order.createdAt ) }` : undefined,
                    render: row => {
                      if ( row.kind === 'due' && row.due )
                        return <span className="ord-ordno" data-wc-no-translate>{ row.due.invoiceNumber }</span>;
                      const order = row.order as OrderRow;
                      if ( row.kind === 'service' && row.paid )
                        return (
                          <span className="ord-id-text">
                            <span className="ord-ordno" data-wc-no-translate>{ order.orderNumber }</span>
                            <span className="ord-subdate">{ servicePaymentLabel( row.paid.sku, row.paid.application ) } · { dateLabel( row.paid.paidAt ) }</span>
                            { row.paid.requestReference && <span className="ord-subdate" data-wc-no-translate>{ row.paid.requestReference }</span> }
                          </span>
                        );
                      const index = row.index as number;
                      const requests = requestSummaries[ order.orderNumber ] || [];
                      const date = dateLabel( order.createdAt );
                      const { copyValue } = orderView( order );
                      return (
                        <>
                          { /* Static order label: no hidden receipt/individual-order trigger. */ }
                          <span className="ord-id-line">
                            <span className="ord-id-text">
                              <span className="ord-ordno" id={ `ord-id-${ index }` } data-wc-no-translate>
                                { orderDisplayId( order ) }
                              </span>
                              { /* Preserve the localised date, once at every viewport. */ }
                              <span className="ord-subdate">{ date }</span>
                            </span>
                            { /* The real identifier always gets a visible Copy control.
                                 A denied or absent Clipboard API uses inline keyboard
                                 recovery; only successful writes show the local check glyph. */ }
                            { copyValue && (
                              <IconButton data-wcs="components-orders-orderspage" variant="ghost"
                                className="ord-copy" data-public-icon-action="quiet"
                                ariaLabel={ `Copy order ID ${ copyValue }${ copiedId === copyValue ? ", copied" : "" }` }
                                title={ copiedId === copyValue ? "Copied" : "Copy order ID" }
                                onClick={ () => copyId( copyValue, index ) }
                              >
                                { copiedId === copyValue ? <FieldGlyph state="valid" /> : <OrderActionIcon name="copy_all" /> }
                              </IconButton>
                            ) }
                          </span>
                          { requests.length > 0 && <CustomerOrderRequests id={ `ord-requests-${ index }` } requests={ requests } /> }
                        </>
                      );
                    } },
                  { key: 'amount', header: 'Amount', headerClassName: 'ord-th ord-th-num', cellClassName: 'ord-td ord-td-num',
                    render: row => {
                      if ( row.kind === 'due' && row.due )
                        return <span className="ord-amount" data-wc-no-translate>{ formatPaiseINR( row.due.amountPaise, row.due.currency ) }</span>;
                      if ( row.kind === 'service' && row.paid )
                        return <span className="ord-amount" data-wc-no-translate>{ formatPaiseINR( row.paid.amountPaise, row.paid.currency ) }</span>;
                      const { amount } = orderView( row.order as OrderRow );
                      // Flagged because SupportWidget rewrites text-node values, and a regrouped
                      // or renumbered amount would make this page lie about money.
                      return amount
                        ? <span className="ord-amount" data-wc-no-translate>{ amount }</span>
                        : 'Amount unavailable';
                    } },
                  { key: 'status', header: 'Status', headerClassName: 'ord-th', cellClassName: 'ord-td',
                    render: row => {
                      if ( row.kind === 'due' ) return <span className="ord-status">Unpaid</span>;
                      if ( row.kind === 'service' && row.paid )
                        return (
                          <>
                            <span className="ord-status ord-status-firm">Paid</span>
                            { !row.paid.saved && <span className="ord-subdate">Saving request</span> }
                          </>
                        );
                      const order = row.order as OrderRow;
                      const { label, note } = orderView( order );
                      return (
                        <span
                          className={ STATUS_FIRM.has( order.status ) ? 'ord-status ord-status-firm' : 'ord-status' }
                          data-payment-state={ order.status }
                          title={ note || undefined }
                          aria-label={ note ? `${ label }. ${ note }` : label }
                        >
                          <span className="ord-status-label">{ label }</span>
                        </span>
                      );
                    } },
                  { key: 'actions', header: 'Actions', headerClassName: 'ord-th', cellClassName: 'ord-td ord-invoice-cell',
                    render: row => {
                      if ( row.kind === 'due' && row.due )
                        return <OrderActionsMenu reviewOnly orderNumber={ row.due.invoiceNumber } reviewPayHref={ requestHref( { action: 'review-pay', invoice: row.due.invoiceId } ) } />;
                      const order = row.order as OrderRow;
                      if ( row.kind === 'service' && row.paid )
                      {
                        const paid = row.paid;
                        return featureFlags.invoiceDownload && order.referenceId && Number.isInteger( order.createdAt )
                          && ( order.createdAt as number ) > 0 && paid.referenceId
                          ? <OrderActionsMenu invoiceOnly
                              orderNumber={ order.orderNumber } invoiceTarget={ paid.requestReference || paid.referenceId }
                              onInvoiceDownload={ () => openRequest( { action: 'invoice', order: order.orderNumber, ref: paid.referenceId } ) } />
                          : null;
                      }
                      const { invoiceCell } = orderView( order );
                      const paidRequests = servicePayments[ order.orderNumber ] || [];
                      return (
                        <span className="ord-invoice-actions">
                          <OrderActionsMenu orderNumber={ order.orderNumber }
                            onInvoiceDownload={ invoiceCell === 'idle' ? () => openRequest( { action: 'invoice', order: order.orderNumber } ) : undefined }
                            reviewPayHref={ dues.rows.length === 1 ? requestHref( { action: 'review-pay', invoice: dues.rows[0].invoiceId } ) : undefined }
                            onReviewPay={ dues.rows.length > 1 ? () => openRequest( { action: 'review-pay' } ) : undefined }
                            serviceInvoices={ featureFlags.invoiceDownload && order.referenceId && Number.isInteger( order.createdAt ) && ( order.createdAt as number ) > 0
                              ? paidRequests.map( paid => ( { id: paid.referenceId, label: servicePaymentLabel( paid.sku, paid.application ) + ' invoice',
                                subtitle: [ dateLabel( paid.paidAt ), paid.requestReference || paid.referenceId ].filter( Boolean ).join( ' · ' ),
                                busy: false, download: () => openRequest( { action: 'invoice', order: order.orderNumber, ref: paid.referenceId } ) } ) ) : [] }
                            onAllInvoices={ featureFlags.invoiceDownload && order.referenceId && Number.isInteger( order.createdAt )
                              && ( order.createdAt as number ) > 0 && ( INVOICE_ELIGIBLE.has( order.status ) || paidRequests.length > 0 )
                              ? () => openRequest( { action: 'invoice', order: order.orderNumber } ) : undefined }
                            onService={ action => openRequest( { action } ) }
                            onResponse={ () => openRequest( { action: 'view-response', order: order.orderNumber } ) }
                            onRequest={ action => openRequest( action === 'vault' ? { action } : { action, order: order.orderNumber } ) } />
                        </span>
                      );
                    } },
                ] }
              />

              { dues.state === 'error' && (
                <div className="ord-due-error" role="alert">
                  <span>Could not verify invoices.</span>
                  <Button data-wcs="components-orders-orderspage" variant="secondary" className="ord-quiet" onClick={ dues.retry }>Try again</Button>
                </div>
              ) }
              { totalPages > 1 && (
                <div className="ord-pager">
                  <Pagination currentPage={ safePage } totalPages={ totalPages } ariaLabel="Pagination"
                    onPageChange={ changePage } />
                </div>
              ) }
            </section>
              </div>
            </div>
          ) }
          <div className="ord-policy-section"><PolicyDetails { ...ORDERS_POLICY_DETAILS } /></div>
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
             On phones, fill the available gutter-safe width; only :global(.ord-tablewrap) scrolls. */
          .ord-page{
            color-scheme:light;display:flex;flex-direction:column;gap:var(--public-section-gap);
            inline-size:100%;max-inline-size:1100px;min-inline-size:0;margin-inline:auto;
          }

          /* One customer history column. No legacy account/receipt panel layout. */
          .ord-shell{display:grid;grid-template-columns:minmax(0,1fr);gap:40px}
          .ord-main{display:flex;flex-direction:column;gap:24px;min-inline-size:0}

           .ord-service-row .ord-subdate{display:block;overflow-wrap:anywhere}

          /* A separate card below the Orders history, inside the same page measure. */
          .ord-policy-section{inline-size:100%;min-inline-size:0}
          .ord-pager{width:100%;margin-top:4px}
          .ord-pager .ord-quiet{margin-top:12px} .ord-pager :global([data-wcs="components-orders-orderspage"].ord-quiet){margin-top:12px}

          /* The section rung: 700 against the band's 600 h1. That inversion is the site's and is
             deliberate - PageTopBand says not to "correct" it. Font stack DECLARED, not
             inherited: with the global body rule absent an inheriting lockup falls to a serif
             while a declaring headline stays on Inter. */
          .ord-h2{
            font-family:var(--font-sans);
            font-size:var(--public-section-size);font-weight:var(--public-section-weight);line-height:var(--public-section-leading);
            letter-spacing:var(--public-section-tracking);color:var(--public-heading);margin:0 0 14px;
          }
          /* The one body rung: 20px/400/1.4/-.125px at rgba(0,0,0,.898), 18px under 767px. */
          .ord-p,.ord-aside{
            font-family:var(--font-sans);
            font-size:var(--public-body-size);font-weight:var(--public-body-weight);line-height:var(--public-body-leading);letter-spacing:var(--public-body-tracking);
            color:var(--public-body);margin:0;
          }
          .ord-gate{display:flex;flex-direction:column;align-items:flex-start;gap:20px}

          /* The ONE persistent error belongs to the affected Orders page, not
             the single global transient toast. */
          .ord-inline-rail{display:flex;justify-content:flex-end;inline-size:100%;min-inline-size:0}

          /* One four-column Orders table at every viewport, with mobile overflow in
             the table wrapper rather than the page. No detail/receipt rows. */
          :global(.ord-table){
            width:100%;border-collapse:collapse;
            font-family:var(--font-sans);
          }
          /* max-inline-size:100% IS WHAT MAKES THE SCROLL CONTAINER SCROLL. .ord-list lays its
             children out with align-items:flex-start, so without a cap this wrapper is
             fit-content wide, and overflow lands on the DOCUMENT instead of here.
             Capping the wrapper keeps the table's scroll local at narrow widths. */
          :global(.ord-tablewrap){overflow-x:auto;max-inline-size:100%;border:0;border-block-start:1px solid var(--public-hairline);border-radius:0;background:transparent}
          /* Shared public table region owns the keyboard focus ring. */

          /* Static 1px separators; the heading strip alone may tint on hover. */
          :global(.ord-th){
            text-align:start;padding:14px 16px;border-block-end:1px solid var(--public-hairline);
            font-size:12px;font-weight:700;letter-spacing:0;color:var(--public-brand-green);white-space:nowrap;
            background:transparent;
          }
          :global(.ord-th-num){text-align:end}
          :global(.ord-tr){border-block-start:1px solid var(--public-hairline)}
          /* Data rows are static and have no hover fill or click affordance. */

          /* text-align:start and font-weight:400 are RESETS, and required rather than tidy:
             :global(.ord-td) is also carried by the <th scope="row"> in column 1, where the UA stylesheet
             gives font-weight:bold;text-align:center. :global(.ord-th)'s start alignment does not reach
             it (that class is on the column headers only), so without these two the widest cell
             on the page renders CENTRED against three start/end-aligned columns with its loose
             text in bold. "start", never "left" - the source gate forbids physical directions
             and text-align:left matches it. */
          :global(.ord-td){
            padding:16px;font-size:16px;line-height:1.5;color:var(--public-text);vertical-align:top;
            text-align:start;font-weight:400;
          }
          :global(.ord-td-num){text-align:end;font-variant-numeric:tabular-nums}
          /* Order number and date share one text column. Copy stays in its
             own aligned 44px target, without truncating the reference or
             forcing an unnecessary minimum reference lane. */
          .ord-id-line{display:flex;align-items:center;justify-content:space-between;gap:8px}
          .ord-id-text{display:flex;flex-direction:column;gap:4px;min-inline-size:0}
          .ord-ordno{flex:none;font-size:16px;font-weight:700;letter-spacing:-.25px;color:var(--public-text);white-space:nowrap}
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

          .ord-quiet{align-self:flex-start} :global([data-wcs="components-orders-orderspage"].ord-quiet){align-self:flex-start}
          .ord-due-error{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:12px 14px;font-size:var(--public-supporting-size)}
          .ord-list{
            width:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:stretch;gap:18px;
            padding:clamp(24px,3.2vw,32px);border:1px solid var(--public-hairline);
            border-top:4px solid var(--public-brand-lime);border-radius:24px;background:var(--public-bg);
            box-shadow:0 14px 38px rgba(26,26,26,.08);
          }
          .ord-list-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
          .ord-account-action{
            display:inline-flex;align-items:center;justify-content:center;min-height:44px;
            padding:8px 16px;border:2px solid transparent;border-radius:11px;
            color:var(--public-brand-green);font:inherit;font-size:16px;font-weight:700;line-height:1.35;
            cursor:pointer;transition:background-color .18s,transform .18s,box-shadow .18s;
          } :global([data-wcs="components-orders-orderspage"].ord-account-action){
            display:inline-flex;align-items:center;justify-content:center;min-height:44px;
            padding:8px 16px;border:2px solid transparent;border-radius:11px;
            color:var(--public-brand-green);font:inherit;font-size:16px;font-weight:700;line-height:1.35;
            cursor:pointer;transition:background-color .18s,transform .18s,box-shadow .18s;
          }
          .ord-account-action:hover:not(:disabled){background:var(--public-button-hover);transform:translateY(-1px);box-shadow:var(--public-lift-shadow)} :global([data-wcs="components-orders-orderspage"].ord-account-action:hover:not(:disabled)){background:var(--public-button-hover);transform:translateY(-1px);box-shadow:var(--public-lift-shadow)}
          .ord-account-action:focus-visible{outline:3px solid var(--public-control-focus);outline-offset:3px} :global([data-wcs="components-orders-orderspage"].ord-account-action:focus-visible){outline:3px solid var(--public-control-focus);outline-offset:3px}
          .ord-account-action:disabled{opacity:.55;cursor:default} :global([data-wcs="components-orders-orderspage"].ord-account-action:disabled){opacity:.55;cursor:default}
          .ord-account-action[aria-busy='true']{cursor:progress} :global([data-wcs="components-orders-orderspage"].ord-account-action[aria-busy='true']){cursor:progress}
          .ord-list .ord-h2{margin:0}
          .ord-search{display:flex;flex-direction:column;gap:6px;padding:0 14px 10px}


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
          } :global([data-wcs="components-orders-orderspage"].ord-account-action), :global([data-wcs="components-orders-orderspage"].ord-copy){
            box-sizing:border-box;inline-size:44px;min-inline-size:44px;block-size:44px;
            min-height:44px;display:inline-flex;align-items:center;justify-content:center;
            padding:0;margin:0;border:0;border-radius:var(--public-hover-radius);
            background:transparent;color:var(--public-brand-green);
            font:inherit;cursor:pointer;
            transition:background-color .18s ease,box-shadow .18s ease;
          }
          /* Icon-only 44px tap target beside the ID. Aria-label and title keep
             the action named without widening the first table column. */
          .ord-copy{flex:none;align-self:center;inline-size:44px;min-inline-size:44px;padding:0} :global([data-wcs="components-orders-orderspage"].ord-copy){flex:none;align-self:center;inline-size:44px;min-inline-size:44px;padding:0}
          .ord-account-action:hover:not(:disabled){
            background:var(--public-button-hover);color:var(--public-brand-green);
            border:0;box-shadow:none;
            transform:none;opacity:1;
          } :global([data-wcs="components-orders-orderspage"].ord-account-action:hover:not(:disabled)){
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
            background:transparent;outline:2px solid var(--public-control-focus);
            outline-offset:2px;
          } :global([data-wcs="components-orders-orderspage"].ord-account-action:focus-visible), :global([data-wcs="components-orders-orderspage"].ord-copy:focus-visible){
            background:transparent;outline:2px solid var(--public-control-focus);
            outline-offset:2px;
          }
          .ord-account-action:disabled,.ord-copy:disabled,.ord-inv:disabled{
            opacity:.55;cursor:default;
          } :global([data-wcs="components-orders-orderspage"].ord-account-action:disabled), :global([data-wcs="components-orders-orderspage"].ord-copy:disabled){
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
          :global(.ord-table){
            min-inline-size:600px;background:transparent;
            font-family:var(--font-sans);color:var(--public-body);
          }
          :global(.ord-tablewrap){
            border-block-start:0;overflow-x:auto;background:transparent;
          }
          :global(.ord-th){
            padding:10px var(--public-table-cell-inline);background:var(--public-brand-lime);
            border-block-end:1px solid var(--public-hairline);
            color:var(--public-brand-green);
            font-family:var(--font-sans);font-size:var(--public-meta-size);
            font-weight:700;
          }
          :global(.ord-td){
            padding:var(--public-table-cell-block) var(--public-table-cell-inline);vertical-align:middle;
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
          :global(.ord-tr){background:transparent}
          /* The approved brand accent is the default heading surface at
             every viewport; data rows remain neutral and the header is static. */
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
          /* Neutral pending marker distinguishes an unsettled payment; all existing canonical
             labels and notes remain authoritative. No coloured status pills. */
          .ord-status[data-payment-state='pending']::before,
          .ord-status[data-payment-state='authorized']::before{background:var(--status-pending)}
          .ord-status-label,.ord-status-firm .ord-status-label{
            font-family:var(--font-sans);font-size:var(--public-meta-size);
            font-weight:600;white-space:normal;overflow-wrap:anywhere;
          }
          .ord-status-firm .ord-status-label{font-weight:700}
          /* One row action menu; invoice eligibility is enforced inside the menu. */
          :global(.ord-th):last-child,:global(.ord-invoice-cell){inline-size:1%;white-space:nowrap}
          :global(.ord-th):last-child{text-align:center}
          :global(.ord-invoice-cell){text-align:end}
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
            .ord-list{padding:0;border-radius:var(--public-card-radius)}
            :global(.ord-table){min-inline-size:480px}
            :global(.ord-th){padding:10px 8px}
            :global(.ord-td){padding:8px 8px}
            :global(.ord-th):first-child,:global(.ord-td):first-child{padding-inline-start:10px}
            :global(.ord-tablewrap){overflow-x:auto;border-inline:0;border-radius:0}
          }

          /* Orders-specific data scale: keep the table and attached form contracts intact.
             Only the table scrolls horizontally; labels and statuses may wrap. */
          @media (min-width:280px) and (max-width:767px), (min-width:280px) and (max-width:1024px) and (any-pointer:coarse), (min-width:280px) and (horizontal-viewport-segments:2) {
            .ord-list{--ord-history-detail-size:18px}
            .ord-page :global(.ord-th),.ord-page .ord-subdate{font-size:16px}
            .ord-page :global(.ord-td),.ord-page .ord-ordno,.ord-page .ord-status,.ord-page .ord-status-label,.ord-page .ord-status-firm .ord-status-label{font-size:18px}
            .ord-page .ord-amount{font-size:20px}
            .ord-page .ord-due-error,.ord-page .ord-quiet{font-size:18px} .ord-page :global([data-wcs="components-orders-orderspage"].ord-quiet){font-size:18px}
          }

          /* NO ENTRANCE ANIMATION OF ITS OWN, and the absence is the point: opacity:0 does not
             remove an element from the tab order, and this page's children contain buttons, a
             link and a form. PageTopBand arms only its heading and sub-line, never children. */
        `}</style>
      </RotatingHero>
    </>
  );
}
