import React, { useEffect, useRef, useState } from 'react';
import CheckoutProfile, { type CheckoutProfileValue } from '../CheckoutProfile';
import CustomerOrderRequests, { type CustomerRequest } from './CustomerOrderRequests';
import OrderServiceFrame from './OrderServiceFrame';
import { type OrderRequestId } from '../../lib/orderRequestSelection';
import { type CustomerMenuAction } from '../../lib/customerMenuActions';
import { whatsappServiceLink } from '../../config/whatsappServiceEntries';
import { CONTRIBUTION_AMOUNT_LABEL, CONTRIBUTE_CTA_HREF } from '../../config/contribution';

export type AttachedService = Exclude<OrderRequestId, 'submit-request'> | CustomerMenuAction | 'view-response';
const PROFILE_URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/customer/profile';

type Field = { label: string; kind: 'text' | 'note' | 'date' | 'select' | 'file'; limit?: number; placeholder?: string; options?: readonly string[] };
type Preview = { title: string; heading: string; description: string; fields: readonly Field[]; paid: boolean };
const PREVIEWS: Partial<Record<AttachedService, Preview>> = {
  'request-amendment': { title: 'Request Amendment', heading: 'Request a change', description: 'Tell us which request you want to change.', paid: true, fields: [
    { label: 'Existing request', kind: 'text', placeholder: 'Request reference' },
    { label: 'Change requested', kind: 'note', limit: 300, placeholder: 'Describe the change' },
  ] },
  'drop-docs': { title: 'Drop Docs', heading: 'Upload documents', description: 'Tell us what these documents are for.', paid: true, fields: [
    { label: 'Note', kind: 'note', limit: 300 },
    { label: 'Documents', kind: 'file' },
  ] },
  vault: { title: 'Vault', heading: 'Access your files', description: 'Select an eligible private file.', paid: true, fields: [
    { label: 'Available private files', kind: 'select', placeholder: 'No verified file list available' },
  ] },
  'shipments-track': { title: 'Track', heading: 'Tracking details', description: 'Add any tracking reference or delivery details you have.', paid: false, fields: [
    { label: 'Note', kind: 'note', limit: 300 },
  ] },
  'request-pickup': { title: 'Pickup Request', heading: 'Pickup details', description: 'Tell us where and when you would like us to arrange the pickup.', paid: true, fields: [
    { label: 'Pickup address', kind: 'note', limit: 500 },
    { label: 'Preferred pickup date', kind: 'date' },
    { label: 'Preferred time', kind: 'select', options: [ 'Morning · 9 AM–12 PM', 'Afternoon · 12–4 PM', 'Evening · 4–7 PM', 'Flexible' ] },
    { label: 'Items to collect', kind: 'text' },
  ] },
  'leave-review': { title: 'Leave Review', heading: 'Shape what’s next', description: 'Share an idea, improvement or experience worth building on.', paid: false, fields: [
    { label: 'What’s on your mind?', kind: 'select', options: [ 'A feature I’d love', 'Something to improve', 'Something I liked', 'Another thought' ] },
    { label: 'Your thought', kind: 'note' },
  ] },
};

function PreviewFields ( { fields }: { fields: readonly Field[] } ): React.ReactElement {
  // These schemas reflect the approved service forms. Until a website-specific
  // submission endpoint exists, never collect real document, note or address data.
  return <fieldset className="osf-fields" disabled aria-label="Form preview">
    { fields.map( field => <label key={ field.label } className="osf-field">
      <span>{ field.label }</span>
      { field.kind === 'note' ? <textarea rows={ 4 } maxLength={ field.limit } placeholder={ field.placeholder } />
        : field.kind === 'select' ? <select defaultValue=""><option value="">{ field.placeholder || 'Choose an option' }</option>
          { ( field.options || [] ).map( option => <option key={ option }>{ option }</option> ) }</select>
        : <input type={ field.kind } placeholder={ field.placeholder } multiple={ field.kind === 'file' } /> }
      { field.kind === 'note' && field.limit && <small>0 / { field.limit }</small> }
    </label> ) }
  </fieldset>;
}

function SubscribeForm ( { token, onExpired, onClose }: { token: string; onExpired: () => void; onClose: () => void } ): React.ReactElement {
  const [ profile, setProfile ] = useState<CheckoutProfileValue | null>( null );
  const [ state, setState ] = useState<'loading' | 'ready' | 'error' | 'saved'>( 'loading' );
  const [ revision, setRevision ] = useState( 0 );
  const expire = useRef( onExpired );
  useEffect( () => { expire.current = onExpired; }, [ onExpired ] );
  useEffect( () => {
    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch( PROFILE_URL, {
          method: 'POST', cache: 'no-store', signal: controller.signal,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: 'Bearer ' + token },
          body: '{}',
        } );
        if ( controller.signal.aborted ) return;
        if ( response.status === 401 ) { expire.current(); return; }
        const body = await response.json();
        if ( controller.signal.aborted ) return;
        if ( !response.ok || body.status !== 'PROFILE_READY' || typeof body.contactId !== 'string'
          || !body.contactId || typeof body.phone !== 'string' || !body.phone ) { setState( 'error' ); return; }
        setProfile( body as CheckoutProfileValue );
        setState( 'ready' );
      } catch { if ( !controller.signal.aborted ) setState( 'error' ); }
    };
    void load();
    return () => controller.abort();
  }, [ token, revision ] );
  return <OrderServiceFrame title="Subscribe" heading={ state === 'saved' ? 'Details saved' : 'Update your profile' }
    description="Save your details for faster service.">
    { state === 'loading' && <p role="status">Checking your profile…</p> }
    { state === 'error' && <p role="alert">Your profile could not be loaded.</p> }
    { state === 'ready' && profile && <>
      <div className="osf-linked"><span>Verified number</span><strong data-wc-no-translate="true">{ profile.phone }</strong></div>
      <CheckoutProfile accessToken={ token } mode="create" initial={ profile }
        onReady={ () => setState( 'saved' ) } onSessionExpired={ onExpired } onCancel={ onClose } />
    </> }
    { state !== 'ready' && <div className="osf-actions">
      { state === 'error' && <button type="button" className="osf-action" onClick={ () => { setState( 'loading' ); setRevision( n => n + 1 ); } }>Try again</button> }
      <button type="button" className="osf-action" onClick={ onClose }>{ state === 'saved' ? 'Done' : 'Cancel' }</button>
    </div> }
  </OrderServiceFrame>;
}

type Props = {
  action: AttachedService; token: string; orderNumber?: string; orderNumbers: readonly string[];
  requestsByOrder: Record<string, CustomerRequest[]>; onClose: () => void; onExpired: () => void;
  onInvite: ( action: CustomerMenuAction ) => void; inviteBusy: boolean;
};

/** Attached service forms. Working website rails are reused; unimplemented
 * write/payment contracts are explicitly disabled rather than simulating receipt. */
export default function OrderServiceForm ( { action, token, orderNumber, orderNumbers, requestsByOrder,
  onClose, onExpired, onInvite, inviteBusy }: Props ): React.ReactElement {
  const [ chosen, setChosen ] = useState( orderNumber || '' );
  const linked = orderNumbers.includes( chosen ) ? chosen : '';
  const preview = PREVIEWS[ action ];
  const [ invitationRequested, setInvitationRequested ] = useState( false );
  const invite = ( kind: CustomerMenuAction ) => {
    if ( invitationRequested || inviteBusy ) return;
    setInvitationRequested( true );
    onInvite( kind );
  };
  const close = <button type="button" className="osf-action" onClick={ onClose }>Cancel</button>;
  if ( action === 'subscribe' ) return <SubscribeForm token={ token } onExpired={ onExpired } onClose={ onClose } />;
  if ( action === 'contribute' ) return <OrderServiceFrame title="Contribute" heading="Give back" description="Review your contribution before continuing to website checkout.">
    <div className="osf-price"><span>Contribution</span><strong>{ CONTRIBUTION_AMOUNT_LABEL }</strong></div>
    <p className="osf-notice">Final amount and applicable charges are confirmed at checkout.</p>
    <div className="osf-actions"><a className="osf-action" href={ CONTRIBUTE_CTA_HREF }>Review &amp; Pay</a>{ close }</div>
  </OrderServiceFrame>;
  if ( action === 'referral' ) return <OrderServiceFrame title="Referral" heading="Refer & earn" description="Request your referral details using your verified account.">
    <p className="osf-notice">Referral details are currently delivered to your verified WhatsApp number.</p>
    <div className="osf-actions"><button type="button" className="osf-action" disabled={ inviteBusy || invitationRequested }
      onClick={ () => invite( 'referral' ) }>{ invitationRequested ? 'Invitation requested' : 'Get referral details' }</button>{ close }</div>
  </OrderServiceFrame>;
  if ( action === 'view-response' ) {
    const loaded = Boolean( linked && Object.prototype.hasOwnProperty.call( requestsByOrder, linked ) );
    const rows = linked ? requestsByOrder[ linked ] || [] : [];
    return <OrderServiceFrame title="View Response" heading="Read your replies" orderNumber={ linked } description="Responses shared by our team for this order.">
      { loaded ? rows.length ? <CustomerOrderRequests id="attached-response-history" requests={ rows } initiallyOpen />
        : <p role="status">No response has been shared for this order yet.</p>
        : <p role="status">Responses are not available. Refresh My Orders and try again.</p> }
      <div className="osf-actions"><button type="button" className="osf-action" onClick={ onClose }>Done</button></div>
    </OrderServiceFrame>;
  }
  if ( !preview ) return <OrderServiceFrame title="Request" heading="Service unavailable"><div className="osf-actions">{ close }</div></OrderServiceFrame>;
  const orderRequired = action !== 'leave-review';
  const trackLink = action === 'shipments-track' ? whatsappServiceLink( action ) : undefined;
  return <OrderServiceFrame title={ preview.title } heading={ preview.heading } description={ preview.description } orderNumber={ orderRequired ? linked : undefined }>
    { orderRequired && !linked && <label className="osf-field"><span>Order number</span>
      <select value={ chosen } onChange={ event => setChosen( event.target.value ) }>
        <option value="">Choose an order</option>
        { orderNumbers.map( number => <option key={ number } value={ number }>{ number }</option> ) }
      </select>
    </label> }
    <PreviewFields fields={ preview.fields } />
    <p className="osf-notice" role="status">{ preview.paid
      ? 'Website submission and payment for this service are not available yet. No payment has been created.'
      : 'Website submission is not available yet. The fields above are a preview; no details have been collected.' }</p>
    <div className="osf-actions">
      <button type="button" className="osf-action" disabled>{ preview.paid ? 'Review & Pay' : action === 'leave-review' ? 'Submit idea' : 'Submit request' }</button>
      { trackLink && <a href={ trackLink } className="osf-action">Open tracking in WhatsApp</a> }
      { action === 'leave-review' && <button type="button" className="osf-action" disabled={ inviteBusy || invitationRequested }
        onClick={ () => invite( 'leave-review' ) }>{ invitationRequested ? 'Invitation requested' : 'Open review form in WhatsApp' }</button> }
      { close }
    </div>
  </OrderServiceFrame>;
}
