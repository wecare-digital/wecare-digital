import { useTaskPolicy } from '../../components/public/CheckoutPolicy';
import Head from 'next/head';
import Link from 'next/link';
import Router, { useRouter } from 'next/router';
import React, { useEffect, useRef, useState } from 'react';
import Button from '../../components/ui/Button';
import RotatingHero from '../../components/RotatingHero';
import { CHECKOUT_REQUEST_HERO } from '../../content/checkoutHero';
import OrderServiceFrame from '../../components/orders/OrderServiceFrame';
import RetiredRequestNotFound from '../../components/orders/RetiredRequestNotFound';
import { isWhatsAppOnlyRequest, needsLegacyPaymentRecovery } from '../../lib/websiteRequestCutover';
import CustomerAccountActions from '../../components/orders/CustomerAccountActions';
import OrderServiceForm, { type AttachedService } from '../../components/orders/OrderServiceForm';
import SubmitRequestJourney from '../../components/orders/SubmitRequestJourney';
import CheckoutDue from '../../components/cart/CheckoutDue';
import OrderDueChooser from '../../components/orders/OrderDueChooser';
import OrderInvoiceChooser from '../../components/orders/OrderInvoiceChooser';
import { useCustomerOrderRequests } from '../../components/orders/CustomerOrderRequests';
import { useCustomerDues } from '../../components/orders/CustomerDues';
import { clearSession, getSession, restoreSession } from '../../lib/customerAuth';
import { fetchOrders, type OrderRow } from '../../lib/customerOrders';
import { fetchInvoiceUrl, triggerDownload } from '../../lib/customerInvoice';
import { isOrderNumber } from '../../lib/paymentVocabulary';
import { featureFlags } from '../../config/featureFlags';
import { parseRequestSelection, requestHref, requestSignInHref, needsOrder, type RequestSelection } from '../../lib/orderActionRoute';

const API = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
const LABELS = {
  'submit-request': 'Submit Request', 'request-amendment': 'Request Amendment', 'drop-docs': 'Drop Docs',
  vault: 'Vault', 'shipments-track': 'Track', 'request-pickup': 'Pickup Request', 'submit-application': 'Submit Application', 'leave-review': 'Leave Review',
  subscribe: 'Subscribe', 'customer-information': 'Customer Information', referral: 'Referral', 'view-response': 'View Response', 'review-pay': 'Review & Pay',
  contribute: 'Contribute', receipts: 'Receipts', invoice: 'Receipts',
};
function done () { void Router.push( '/orders/' ); }

function RequestBody ( { selection }: { selection: RequestSelection } ): React.ReactElement {
  const [ token, setToken ] = useState( '' );
  const [ rows, setRows ] = useState<OrderRow[]>( [] );
  const [ cursor, setCursor ] = useState( '' );
  const [ state, setState ] = useState<'loading' | 'ready' | 'error'>( 'loading' );
  const [ revision, setRevision ] = useState( 0 );
  const [ historyRevision, setHistoryRevision ] = useState( 0 );
  const [ busy, setBusy ] = useState<Record<string, string>>( {} );
  const flight = useRef( false );
  const live = useRef( true );
  const controller = useRef<AbortController | null>( null );
  const title = LABELS[ selection.action ];
  const paid = selection.action === 'submit-request' || selection.action === 'request-amendment' || selection.action === 'request-pickup';
  const readOrders = ( needsOrder( selection.action ) || Boolean( selection.order ) ) && !( paid && selection.order );
  const expire = () => {
    clearSession();
    setToken( '' );
    setRows( [] );
    window.location.replace( requestSignInHref( selection ) );
  };
  useEffect( () => {
    live.current = true;
    const run = new AbortController();
    controller.current = run;
    void ( async () => {
      const session = getSession() || await restoreSession().catch( () => null );
      if ( run.signal.aborted ) return;
      if ( !session ) { window.location.replace( requestSignInHref( selection ) ); return; }
      setToken( session.accessToken );
      if ( !readOrders ) { setState( 'ready' ); return; }
      // Resolve a selected older order through the same owner-scoped history
      // cursor. Never mount an order-bound form from an unverified URL alone.
      let next = '';
      const seen = new Set<string>();
      const found: OrderRow[] = [];
      for ( let page = 0; page < 20; page++ ) {
        const result = await fetchOrders( session.accessToken, next, run.signal );
        if ( run.signal.aborted ) return;
        if ( result.kind === 'expired' ) { expire(); return; }
        if ( result.kind !== 'ok' || !Array.isArray( result.data.orders || [] ) ) { setState( 'error' ); return; }
        found.push( ...( result.data.orders || [] ).filter( row => row && isOrderNumber( row.orderNumber ) ) );
        next = String( result.data.cursor || '' );
        if ( !selection.order || found.some( row => row.orderNumber === selection.order ) || !next ) break;
        if ( seen.has( next ) ) { setState( 'error' ); return; }
        seen.add( next );
      }
      setRows( found ); setCursor( next ); setState( 'ready' );
    } )();
    return () => { live.current = false; run.abort(); };
  // Deliberately keyed on `revision` only: the effect reads `selection`, `readOrders` and `expire`,
  // but the route remounts this component on every selection change, and re-running on a new
  // closure identity would restart the owner-scoped history read and abort the one in flight.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ revision ] );
  const more = async () => {
    if ( !cursor || !token || flight.current ) return;
    flight.current = true;
    const result = await fetchOrders( token, cursor, controller.current?.signal );
    flight.current = false;
    if ( !live.current ) return;
    if ( result.kind === 'expired' ) { expire(); return; }
    if ( result.kind !== 'ok' ) { setState( 'error' ); return; }
    setRows( previous => [...previous, ...( result.data.orders || [] ).filter( row => row && isOrderNumber( row.orderNumber ) )] );
    setCursor( String( result.data.cursor || '' ) );
  };
  const linked = rows.find( row => row.orderNumber === selection.order );
  const history = useCustomerOrderRequests( API, token,
    linked && ( selection.action === 'invoice' || selection.action === 'receipts' || selection.action === 'view-response' || selection.action === 'submit-application' || selection.action === 'vault' ) ? linked.orderNumber : '', historyRevision );
  const dues = useCustomerDues( API, selection.action === 'review-pay' && !selection.invoice ? token : '', expire );
  const invoice = async ( ref: string ) => {
    if ( !linked || !token || !linked.referenceId || !linked.createdAt || flight.current ) return;
    const key = ref || linked.referenceId;
    if ( ref ? !history.payments[ linked.orderNumber ]?.some( row => row.referenceId === ref ) : !['captured','refunded'].includes( linked.status ) ) return;
    flight.current = true;
    setBusy( previous => ({ ...previous, [key]: 'busy' }) );
    try {
      const result = await fetchInvoiceUrl( token, linked.referenceId, linked.createdAt, ref || undefined );
      if ( !live.current ) return;
      if ( result.kind === 'expired' ) { expire(); return; }
      if ( result.kind === 'ok' ) triggerDownload( result.url );
      setBusy( previous => ({ ...previous, [key]: result.kind === 'ok' ? 'idle' : result.kind }) );
    } catch { if ( live.current ) setBusy( previous => ({ ...previous, [key]: 'failed' }) ); }
    finally { flight.current = false; }
  };
  const back = <Button type="button" className="osf-action" variant="ghost" onClick={ done }>Back to orders</Button>;
  const panel = ( heading: string, children: React.ReactNode ) => <OrderServiceFrame title={ title } heading={ heading }><div className="osf-fields">{ children }{ back }</div></OrderServiceFrame>;
  if ( !token || state === 'loading' ) return panel( 'Loading…', <p role="status">Checking your account.</p> );
  if ( state === 'error' ) return panel( 'Request unavailable', <><p role="alert">Could not verify your orders.</p><Button type="button" className="osf-action" variant="secondary" onClick={ () => { setState( 'loading' ); setRevision( n => n + 1 ); } }>Try again</Button></> );
  if ( isWhatsAppOnlyRequest( selection.action ) && !( needsLegacyPaymentRecovery( selection.action ) && selection.order ) )
    return <RetiredRequestNotFound />;
  if ( paid && selection.order ) return <SubmitRequestJourney recoveryOnly orderNumber={ selection.order } service={ selection.action as 'submit-request' | 'request-amendment' | 'request-pickup' }
    accessToken={ token } onDone={ done } onExpired={ expire } />;
  if ( ( needsOrder( selection.action ) || selection.order ) && !linked ) return panel( selection.order ? 'Order unavailable' : 'Choose an order', <>
    { selection.order ? <p role="status">This order could not be found in your verified history.</p> : rows.map( row => <Link key={ row.orderNumber } className="osf-action" data-wc-action="secondary" data-wc-action-arrow="" href={ requestHref( { action: selection.action, order: row.orderNumber } ) }>{ row.orderNumber }</Link> ) }
    { !selection.order && !rows.length && !cursor && <p role="status">No orders available.</p> }
    { cursor && <Button type="button" className="osf-action" variant="secondary" onClick={ () => void more() }>Older orders</Button> }
  </> );
  if ( ( selection.action === 'invoice' || selection.action === 'receipts' ) && linked ) {
    if ( !featureFlags.invoiceDownload || !linked.referenceId || !Number.isInteger( linked.createdAt ) || ( linked.createdAt || 0 ) <= 0 ) return panel( 'Receipt unavailable', null );
    const payments = history.payments[ linked.orderNumber ] || [];
    const ready = Object.prototype.hasOwnProperty.call( history.payments, linked.orderNumber );
    if ( selection.ref && ( !ready || !payments.some( row => row.referenceId === selection.ref ) ) )
      return panel( ready ? 'Receipt unavailable' : 'Checking receipt', <><p role="status">{ ready ? 'This receipt is not available for this order.' : 'Checking the selected receipt.' }</p><Button type="button" className="osf-action" variant="secondary" onClick={ () => setHistoryRevision( n => n + 1 ) }>Refresh</Button></> );
    return <OrderInvoiceChooser orderNumber={ linked.orderNumber } originalRef={ linked.referenceId }
      originalDate={ linked.createdAt } originalAmount={ linked.amountPaise } currency={ linked.currency }
      originalAvailable={ ['captured','refunded'].includes( linked.status ) } payments={ payments } paymentsReady={ ready }
      initialRef={ selection.ref || '' } busy={ busy } token={ token } summariesEndpoint={ API } onExpired={ expire }
      onRefresh={ () => setHistoryRevision( n => n + 1 ) } onDownload={ ref => void invoice( ref ) } onClose={ done } />;
  }
  if ( selection.action === 'review-pay' ) {
    if ( dues.state === 'error' ) return panel( 'Invoice unavailable', <Button type="button" className="osf-action" variant="secondary" onClick={ dues.retry }>Try again</Button> );
    if ( dues.state !== 'ready' ) return panel( 'Checking invoices', null );
    return <OrderDueChooser dues={ dues.rows } onClose={ done } requestPage />;
  }
  return <OrderServiceForm action={ selection.action as AttachedService } token={ token } orderNumber={ linked?.orderNumber } selectionRef={ selection.ref }
    orderNumbers={ rows.map( row => row.orderNumber ) } requestsByOrder={ history.rows } trackUnavailable={ history.trackUnavailable } onClose={ done } onExpired={ expire } />;
}

/** Private selection page. No history table and no payment/send on navigation. */
export default function OrderRequestPage (): React.ReactElement {
  const router = useRouter();
  const [ selection, setSelection ] = useState<RequestSelection | null>( null );
  const [ resolved, setResolved ] = useState( false );
  useEffect( () => {
    if ( !router.isReady ) return;
    let revision = 0;
    const update = () => {
      const current = ++revision;
      const selected = parseRequestSelection( window.location.hash );
      setResolved( false );
      setSelection( null );
      if ( selected && isWhatsAppOnlyRequest( selected.action ) && !( needsLegacyPaymentRecovery( selected.action ) && selected.order ) ) {
        setSelection( selected ); setResolved( true ); return;
      }
      void ( async () => {
        const session = getSession() || await restoreSession().catch( () => null );
        if ( current !== revision ) return;
        if ( !session ) {
          window.location.replace( selected ? requestSignInHref( selected ) : '/auth?return=/orders/' );
          return;
        }
        setSelection( selected );
        setResolved( true );
      } )();
    };
    update();
    window.addEventListener( 'hashchange', update );
    return () => { revision++; window.removeEventListener( 'hashchange', update ); };
  }, [ router.isReady, router.asPath ] );
  const isVault = resolved && selection?.action === 'vault';
  useTaskPolicy( isVault ? '/vault' : null );
  // The static export and unresolved session render no service-specific hero,
  // loading panel, form or price. A valid session is required to mount them.
  if ( !resolved ) return <><Head><title>WECARE.DIGITAL</title><meta name="robots" content="noindex,nofollow" /></Head><main aria-busy="true"><h1 style={ { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)' } }>Request</h1></main></>;
  if ( selection && isWhatsAppOnlyRequest( selection.action ) && !( needsLegacyPaymentRecovery( selection.action ) && selection.order ) ) return <RetiredRequestNotFound />;
  if ( selection?.action === 'review-pay' && selection.invoice ) return <CheckoutDue key={ selection.invoice } invoiceId={ selection.invoice } requestPage />;
  return <>
    <Head><title>{ isVault ? 'Vault | WECARE.DIGITAL' : 'Request | WECARE.DIGITAL' }</title><meta name="robots" content="noindex,nofollow" /></Head>
    <RotatingHero { ...CHECKOUT_REQUEST_HERO } compact mobileFoundation ariaLabel="Order request">
      <div style={ { minWidth: 0 } }>
        <CustomerAccountActions active={ selection?.action } />
        { selection ? <RequestBody key={ requestHref( selection ) } selection={ selection } />
          : <OrderServiceFrame title="Request" heading={ resolved ? 'Choose a service from Orders' : 'Loading…' }><Link className="osf-action" data-wc-action="quiet" data-wc-action-arrow="" href="/orders/">Back to orders</Link></OrderServiceFrame> }
      </div>
    </RotatingHero>
  </>;
}
