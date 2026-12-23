import React, { useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import CheckoutProfile, { checkoutDetailsComplete, type CheckoutProfileValue } from '../CheckoutProfile';
import { whatsappServiceLink } from '../../config/whatsappServiceEntries';
import CustomerOrderRequests, { assignedApplications, vaultAttachmentIds, type CustomerRequest } from './CustomerOrderRequests';
import Application from './RequestApplication';
import { requestHref } from '../../lib/orderActionRoute';
import ActionLink from '../ui/ActionLink';
import OrderServiceFrame from './OrderServiceFrame';
import DropDocsOrderHistory from './DropDocsOrderHistory';
import DropDocsUploadJourney from './DropDocsUploadJourney';
import RetiredRequestNotFound from './RetiredRequestNotFound';
import { isWhatsAppOnlyRequest } from '../../lib/websiteRequestCutover';
import VaultOrderDirectory from './VaultOrderDirectory';
import { type OrderRequestId } from '../../lib/orderRequestSelection';
import { type CustomerMenuAction } from '../../lib/customerMenuActions';
import { CONTRIBUTION_AMOUNT_LABEL, CONTRIBUTE_CTA_HREF } from '../../config/contribution';

export type AttachedService = Exclude<OrderRequestId, 'submit-request'> | CustomerMenuAction | 'view-response' | 'customer-information' | 'submit-application';
const PROFILE_URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/customer/profile';

function CustomerInformationForm ( { token, onExpired, onClose, orderNumber }: { token: string; onExpired: () => void; onClose: () => void; orderNumber?: string } ): React.ReactElement {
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
  const title = 'Customer Information';
  return <OrderServiceFrame title={ title } orderNumber={ orderNumber } checking={ state === 'loading' } heading={ state === 'saved' ? 'Details saved' : title }
    description={ state === 'saved' ? 'You can now use your saved details across WECARE.DIGITAL services.' : 'Review and update your customer details.' }>
    { state === 'loading' && <p role="status">Checking your profile…</p> }
    { state === 'error' && <p role="alert">Your profile could not be loaded.</p> }
    { state === 'ready' && profile && profile.addressComplete && checkoutDetailsComplete( profile ) && <>
      <p className="osf-copy">Your customer details are saved. To change them, use Subscribe in WhatsApp.</p>
      <div className="osf-actions"><ActionLink variant="primary" href={ whatsappServiceLink( 'subscribe' ) } target="_blank">Update via Subscribe</ActionLink>
        <Button type="button" className="osf-action" variant="secondary" onClick={ onClose }>Done</Button></div>
    </> }
    { state === 'ready' && profile && !( profile.addressComplete && checkoutDetailsComplete( profile ) ) && <>
      <div className="osf-linked"><span>Verified WhatsApp number (read-only)</span><strong data-wc-no-translate="true">{ profile.phone }</strong></div>
      <p className="osf-copy">This number identifies your customer account and cannot be changed in this form.</p>
      <CheckoutProfile accessToken={ token } mode="create" initial={ profile } saveLabel="Save details" subscribeCopy
        regionLabel="Customer information" patchOptionalDetails
        onReady={ () => setState( 'saved' ) } onSessionExpired={ onExpired } onCancel={ onClose } />
    </> }
    { state !== 'ready' && <div className="osf-actions">
      { state === 'error' && <Button type="button" className="osf-action" variant="secondary" onClick={ () => { setState( 'loading' ); setRevision( n => n + 1 ); } }>Try again</Button> }
      <Button type="button" className="osf-action" variant="secondary" onClick={ onClose }>{ state === 'saved' ? 'Done' : 'Cancel' }</Button>
    </div> }
  </OrderServiceFrame>;
}

type Props = {
  action: AttachedService; token: string; orderNumber?: string; selectionRef?: string; orderNumbers: readonly string[];
  requestsByOrder: Record<string, CustomerRequest[]>; trackUnavailable?: Record<string, boolean>; onClose: () => void; onExpired: () => void;
 };

/** Attached service forms. Working website rails are reused; unimplemented
 * write/payment contracts are explicitly disabled rather than simulating receipt. */
export default function OrderServiceForm ( { action, token, orderNumber, selectionRef, orderNumbers, requestsByOrder,
  trackUnavailable, onClose, onExpired }: Props ): React.ReactElement {
  const linked = orderNumber && orderNumbers.includes( orderNumber ) ? orderNumber : '';
  const close = <Button type="button" className="osf-action" variant="ghost" onClick={ onClose }>Cancel</Button>;
  if ( isWhatsAppOnlyRequest( action ) && action !== 'drop-docs' )
    return <RetiredRequestNotFound />;
  if ( action === 'customer-information' ) return <CustomerInformationForm token={ token } onExpired={ onExpired } orderNumber={ linked || undefined } onClose={ onClose } />;
  if ( action === 'contribute' ) return <OrderServiceFrame title="Contribute" orderNumber={ linked || undefined } heading="Give back" description="Review your contribution before continuing to website checkout.">
    <div className="osf-price"><span>Contribution before taxes and charges</span><strong>{ CONTRIBUTION_AMOUNT_LABEL }</strong></div>
    <p className="osf-notice">Final amount and applicable charges are confirmed at checkout.</p>
    <div className="osf-actions"><a className="osf-action" data-wc-action="primary" data-wc-action-arrow="" href={ CONTRIBUTE_CTA_HREF + ( linked ? '&requestOrder=' + encodeURIComponent( linked ) : '' ) }>Review &amp; Pay</a>{ close }</div>
  </OrderServiceFrame>;
  if ( action === 'vault' ) return <OrderServiceFrame title="Vault" heading="Access your files" iconLabel="Vault" orderNumber={ linked || undefined }>
    <VaultOrderDirectory key={ token + ':' + linked } token={ token } orderNumber={ linked || undefined } selectionRef={ selectionRef }
      attachedIds={ linked ? ( requestsByOrder[ linked ] || [] ).flatMap( request => request.updates.flatMap( vaultAttachmentIds ) ) : [] }
      historyReady={ !linked || Object.prototype.hasOwnProperty.call( requestsByOrder, linked ) } onExpired={ onExpired } onClose={ onClose } />
  </OrderServiceFrame>;
  if ( action === 'submit-application' ) {
    const loaded = Boolean( linked && Object.prototype.hasOwnProperty.call( requestsByOrder, linked ) );
    const forms = assignedApplications( linked ? requestsByOrder[ linked ] || [] : [] );
    const selected = selectionRef ? forms.find( item => item.ref === selectionRef ) : undefined;
    return <OrderServiceFrame title="Submit Application" heading={ selected ? selected.form.title : 'Choose an application' } orderNumber={ linked }
      description="Open a form shared by our team for this order. Each application has its own saved details and payment.">
      <div className="osf-fields">
        { !loaded ? <p role="status">Application forms are not available yet. Return to Orders and try again.</p>
          : selectionRef && !selected ? <p role="status">This application is not available for the selected order.</p>
          : selected ? <Application key={ selected.ref } token={ token } order={ linked }
              reference={ selected.reference } response={ selected.response } form={ selected.form } />
          : forms.length ? forms.map( item => <div className="osf-linked" key={ item.ref }>
              <strong>{ item.form.title }</strong>
              <span data-wc-no-translate>{ item.reference }</span>
              <ActionLink href={ requestHref( { action: 'submit-application', order: linked, ref: item.ref } ) }>Open application</ActionLink>
            </div> ) : <p role="status">No application has been shared for this order yet.</p> }
        { selectionRef && <ActionLink href={ requestHref( { action: 'submit-application', order: linked } ) }>All applications for this order</ActionLink> }
        <div className="osf-actions">{ close }</div>
      </div>
    </OrderServiceFrame>;
  }
  if ( action === 'view-response' ) {
    const loaded = Boolean( linked && Object.prototype.hasOwnProperty.call( requestsByOrder, linked ) );
    const rows = linked ? requestsByOrder[ linked ] || [] : [];
    return <OrderServiceFrame title="View Response" heading="Read your replies" orderNumber={ linked } description="Responses shared by our team for this order.">
      { loaded ? rows.length ? <CustomerOrderRequests id="attached-response-history" requests={ rows } application={ { order: linked, token } } initiallyOpen />
        : <p role="status">{ trackUnavailable?.[ linked ] ? "No paid-service response has been shared for this order yet." : "No response has been shared for this order yet." }</p>
        : <p role="status">Responses are not available. Refresh My Orders and try again.</p> }
      { linked && trackUnavailable?.[ linked ] && <p role="alert">Tracking replies are temporarily unavailable. Refresh Orders to try again.</p> }
      { linked && <DropDocsOrderHistory key={ linked } token={ token } orderNumber={ linked } /> }
      <div className="osf-actions"><Button type="button" className="osf-action" variant="secondary" onClick={ onClose }>Done</Button></div>
    </OrderServiceFrame>;
  }
  if ( action === 'drop-docs' ) return <OrderServiceFrame title="Drop Docs" heading="Existing payment" iconLabel="Drop Docs" orderNumber={ linked || undefined }>
    { linked ? <DropDocsUploadJourney recoveryOnly key={ token + ':' + linked } token={ token } orderNumber={ linked } onExpired={ onExpired } onClose={ onClose } preview={ null } />
      : <RetiredRequestNotFound /> }
  </OrderServiceFrame>;
  return <RetiredRequestNotFound />;
}
