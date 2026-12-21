import DocumentPrint from '../documents/DocumentPrint';
import React, { useEffect, useRef, useState } from 'react';
import Button from '../ui/Button';
import CheckoutProfile, { type CheckoutProfileValue } from '../CheckoutProfile';
import CustomerOrderRequests, { assignedApplications, vaultAttachmentIds, type CustomerRequest } from './CustomerOrderRequests';
import Application from './RequestApplication';
import { requestHref } from '../../lib/orderActionRoute';
import ActionLink from '../ui/ActionLink';
import OrderServiceFrame from './OrderServiceFrame';
import DropDocsOrderHistory from './DropDocsOrderHistory';
import DropDocsUploadJourney from './DropDocsUploadJourney';
import WebsiteNonpaymentJourney from './WebsiteNonpaymentJourney';
import VaultOrderDirectory from './VaultOrderDirectory';
import Select from '../ui/Select';
import { type OrderRequestId } from '../../lib/orderRequestSelection';
import { type CustomerMenuAction } from '../../lib/customerMenuActions';
import flowInventory from '../../lib/websiteFlowForms.json';
import { CONTRIBUTION_AMOUNT_LABEL, CONTRIBUTE_CTA_HREF } from '../../config/contribution';
import Radio from '../ui/Radio';
import Checkbox from '../ui/Checkbox';

export type AttachedService = Exclude<OrderRequestId, 'submit-request'> | CustomerMenuAction | 'view-response' | 'customer-information' | 'submit-application';
const PROFILE_URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/customer/profile';

type Field = {
  type: string; name: string; label: string; required: boolean; maxLength?: number;
  helperText?: string; description?: string; options?: string | { id: string; title: string }[];
  minFiles?: number; maxFiles?: number; maxFileSizeKb?: number; allowedMimeTypes?: string[];
};
type Screen = { id: string; title: string; copy: { type: string; text: string }[]; fields: Field[] };
type Flow = { screens: Screen[] };
const FLOWS: Partial<Record<AttachedService, Flow>> = flowInventory;
const PAID_PREVIEWS = new Set<AttachedService>( [ 'request-amendment', 'drop-docs', 'request-pickup' ] );

function PreviewFields ( { fields }: { fields: readonly Field[] } ): React.ReactElement {
  // The published questions are the source of truth. Until native server validation,
  // persistence and checkout are wired, never collect real document or personal data.
  return <fieldset className="osf-fields" disabled aria-label="Form preview">
    { fields.map( field => {
      const options = Array.isArray( field.options ) ? field.options : [];
      if ( field.type === 'RadioButtonsGroup' ) return <fieldset key={ field.name } className="osf-fields">
        <legend>{ field.label }{ !field.required && ' (optional)' }</legend>
        { options.map( option => <label key={ option.id }><Radio name={ field.name } value={ option.id } /> { option.title }</label> ) }
      </fieldset>;
      if ( field.type === 'Dropdown' ) return <div key={ field.name } className="osf-field">
        <Select label={ field.label } name={ field.name } value="" disabled required={ field.required } menuClassName="public-checkout-select"
          options={ [ { value: '', label: 'Choose an option' }, ...options.map( option => ( { value: option.id, label: option.title } ) ) ] }
          onChange={ () => { /* The source-driven preview must never collect data. */ } } />
        { field.description && <span className="osf-copy">{ field.description }</span> }
        { field.helperText && <span className="osf-copy">{ field.helperText }</span> }
      </div>;
      if ( field.type === 'Consent' ) return <label key={ field.name }>
        <Checkbox name={ field.name } required={ field.required } /> <span>{ field.label }</span>
        { field.description && <span className="osf-copy">{ field.description }</span> }
        { field.helperText && <span className="osf-copy">{ field.helperText }</span> }
      </label>;
      return <label key={ field.name } className="osf-field" data-public-integrated-field="">
        <span>{ field.label }</span>
        { field.type === 'TextArea' ? <textarea data-public-ui="" name={ field.name } rows={ 4 } maxLength={ field.maxLength } required={ field.required } />
          : field.type === 'DocumentPicker' ? <input data-public-ui="" name={ field.name } type="file" data-public-file-field="" accept={ field.allowedMimeTypes?.join( ',' ) }
            multiple={ ( field.maxFiles || 1 ) > 1 } required={ field.required } />
          : <input data-public-ui="" name={ field.name } type={ field.type === 'DatePicker' ? 'date' : 'text' }
            maxLength={ field.maxLength } required={ field.required } /> }
        { field.description && <span className="osf-copy">{ field.description }</span> }
        { field.helperText && <span className="osf-copy">{ field.helperText }</span> }
        { field.minFiles && <small>{ field.minFiles }–{ field.maxFiles } files · Max { ( field.maxFileSizeKb || 0 ) / 1024 } MB each</small> }
        { field.type === 'TextArea' && field.maxLength && <small>0 / { field.maxLength }</small> }
      </label>;
    } ) }
  </fieldset>;
}

function SourceSections ( { screens }: { screens: Screen[] } ): React.ReactElement {
  const questions=screens.flatMap(screen=>screen.fields)
    .filter(field=>field.label && !field.label.includes('${'))
    .map(({label,required})=>({label,required}));
  return <>
    {!!questions.length&&<DocumentPrint title={screens[0].title} category="SERVICE WORKSHEET"
      action="Print blank questions" heading="Service questions" questions={questions}
      notice="For preparation only. No request is submitted by printing this sheet."/>}
    { screens.map( ( screen, index ) => <section key={ screen.id }>
    { screen.copy.filter( copy => !copy.text.includes( '${' ) ).map( ( copy, i ) => {
      if ( copy.type === 'TextHeading' ) return index === 0 ? null : <h3 key={ i }>{ copy.text }</h3>;
      return <p key={ i } className="osf-copy">{ copy.text }</p>;
    } ) }
    <PreviewFields fields={ screen.fields } />
  </section> ) }</>;
}

function SubscribeForm ( { token, onExpired, onClose, orderNumber, editing = false, paidSubscribe = false }: { token: string; onExpired: () => void; onClose: () => void; orderNumber?: string; editing?: boolean; paidSubscribe?: boolean } ): React.ReactElement {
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
  const title = editing ? 'Customer Information' : 'Subscribe';
  return <OrderServiceFrame title={ title } orderNumber={ orderNumber } checking={ state === 'loading' } heading={ state === 'saved' ? 'Details saved' : title }
    description={ state === 'saved' ? 'You can now use your saved details across WECARE.DIGITAL services.' : editing ? 'Review and update your customer details.' : 'Save your details once for faster service on WECARE.DIGITAL.' }>
    { state === 'loading' && <p role="status">Checking your profile…</p> }
    { state === 'error' && <p role="alert">Your profile could not be loaded.</p> }
    { state === 'ready' && profile && <>
      <div className="osf-linked"><span>Verified WhatsApp number (read-only)</span><strong data-wc-no-translate="true">{ profile.phone }</strong></div>
      <p className="osf-copy">This number identifies your customer account and cannot be changed in this form.</p>
      {paidSubscribe && <p className="osf-copy">Subscribe · ₹25 plus applicable charges. Review the verified total after saving. This is a one-time payment, not recurring billing.</p>}
      <CheckoutProfile accessToken={ token } mode="create" initial={ profile } saveLabel="Save details" subscribeCopy
        regionLabel={ editing ? 'Customer information' : 'Subscribe customer details' } patchOptionalDetails={ editing }
        onReady={ () => setState( 'saved' ) } onSessionExpired={ onExpired } onCancel={ onClose } />
    </> }
    { state !== 'ready' && <div className="osf-actions">
      {state === 'saved' && paidSubscribe && <ActionLink className="osf-action" href={'/checkout/?subscribe=1' + (orderNumber ? '&requestOrder=' + encodeURIComponent(orderNumber) : '')}>Review &amp; Pay</ActionLink>}
      { state === 'error' && <Button type="button" className="osf-action" variant="secondary" onClick={ () => { setState( 'loading' ); setRevision( n => n + 1 ); } }>Try again</Button> }
      <Button type="button" className="osf-action" variant="secondary" onClick={ onClose }>{ state === 'saved' ? 'Done' : 'Cancel' }</Button>
    </div> }
  </OrderServiceFrame>;
}

/** Preview-only row controls: show the exact repeated layout without collecting
 * names, notes or local files before the upload/payment receiver is ready. */
function DropDocsPreviewFields (): React.ReactElement {
  const [ids, setIds] = useState( [ 1 ] );
  const next = useRef( 2 );
  return <div className="osf-fields">
    <fieldset className="osf-fields" disabled aria-label="Drop Docs note preview">
      <label className="osf-field" data-public-integrated-field=""><span>Note</span><textarea rows={ 4 } maxLength={ 300 } placeholder="Note" data-public-neutral-placeholder="" /><small>0 / 300</small></label>
    </fieldset>
    <h3>Documents</h3>
    { ids.map( ( id, index ) => <div key={ id } className="osf-fields">
      <div className="drop-docs-row-head"><strong>Document { index + 1 }</strong>
        { ids.length > 1 && <Button data-wcs="components-orders-orderserviceform" variant="secondary" glyph={ false } className="drop-docs-remove" onClick={ () => setIds( old => old.filter( value => value !== id ) ) } aria-label={ `Remove document ${index + 1}` }>Remove</Button> }</div>
      <fieldset className="osf-fields" disabled aria-label={ `Document ${index + 1} preview` }>
        <label className="osf-field" data-public-integrated-field=""><span>Document name</span><input type="text" maxLength={ 180 } placeholder="Document name" data-public-neutral-placeholder="" /></label>
        <label className="osf-field" data-public-integrated-field=""><span>Choose file</span><input type="file" data-public-file-field="" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" />
          <small>PDF, JPG or PNG · Max 10 MB each · No ZIP or other archives</small></label>
      </fieldset>
    </div> ) }
    <Button type="button" className="osf-action" variant="secondary" disabled={ ids.length >= 50 } onClick={ () => { const id = next.current++; setIds( old => old.length < 50 ? [ ...old, id ] : old ); } }>+ Add another document</Button>
    <small>{ ids.length } / 50 document slots · Max 250 MB total</small>
    <style jsx>{`
      .drop-docs-row-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .drop-docs-remove{border:0;background:transparent;color:var(--public-brand-green);text-decoration:underline;font:inherit;cursor:pointer} :global([data-wcs="components-orders-orderserviceform"].drop-docs-remove){border:0;background:transparent;color:var(--public-brand-green);text-decoration:underline;font:inherit;cursor:pointer}
      .drop-docs-remove:focus-visible{outline:2px solid var(--public-brand-green);outline-offset:2px} :global([data-wcs="components-orders-orderserviceform"].drop-docs-remove:focus-visible){outline:2px solid var(--public-brand-green);outline-offset:2px}
    `}</style>
  </div>;
}

type Props = {
  action: AttachedService; token: string; orderNumber?: string; selectionRef?: string; orderNumbers: readonly string[];
  requestsByOrder: Record<string, CustomerRequest[]>; trackUnavailable?: Record<string, boolean>; onClose: () => void; onExpired: () => void;
 };

/** Attached service forms. Working website rails are reused; unimplemented
 * write/payment contracts are explicitly disabled rather than simulating receipt. */
export default function OrderServiceForm ( { action, token, orderNumber, selectionRef, orderNumbers, requestsByOrder,
  trackUnavailable, onClose, onExpired }: Props ): React.ReactElement {
  const [ chosen, setChosen ] = useState( orderNumber || '' );
  const linked = orderNumbers.includes( chosen ) ? chosen : '';
  const flow = FLOWS[ action ];
  const close = <Button type="button" className="osf-action" variant="ghost" onClick={ onClose }>Cancel</Button>;
  if ( action === 'subscribe' || action === 'customer-information' ) return <SubscribeForm token={ token } onExpired={ onExpired } orderNumber={ linked || undefined } onClose={ onClose } editing paidSubscribe={action === 'subscribe'} />;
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
  if ( action === 'referral' ) return <OrderServiceFrame title="Referral" orderNumber={ linked || undefined } heading="Share a referral">
    <WebsiteNonpaymentJourney key={ token + ':referral' } service="referral" token={ token } orderNumber={ linked }
      onExpired={ onExpired } onClose={ onClose } preview={ <>
        <PreviewFields fields={ [
          { type: 'TextInput', name: 'referred_name', label: 'Their name', required: true, maxLength: 120 },
          { type: 'TextInput', name: 'referred_whatsapp', label: 'WhatsApp number', required: true, maxLength: 30 },
          { type: 'TextArea', name: 'referral_details', label: 'Tell us more', required: true, maxLength: 300 },
          { type: 'Consent', name: 'permission_confirmed', label: 'I confirm this person agreed to share their details with WECARE.DIGITAL for this referral.', required: true },
        ] } />
        <p className="osf-notice" role="status">Referral is not available on the website yet. No details have been collected.</p>
        <div className="osf-actions"><Button type="button" className="osf-action" variant="primary" disabled>Submit referral</Button>{ close }</div>
      </> } />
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
  if ( action === 'drop-docs' ) return <OrderServiceFrame title="Drop Docs" heading="Upload documents" iconLabel="Drop Docs" orderNumber={ linked || undefined }>
    { !linked && <div className="osf-field"><Select label="Order number" value={ chosen } onChange={ setChosen } menuClassName="public-checkout-select"
      options={ [ { value: '', label: 'Choose an order' }, ...orderNumbers.map( number => ( { value: number, label: number } ) ) ] } /></div> }
    <DropDocsUploadJourney key={ token + ':' + linked } token={ token } orderNumber={ linked } onExpired={ onExpired } onClose={ onClose }
      preview={ <><DropDocsPreviewFields />
        <p className="osf-notice" role="status">Website upload and payment are not available yet. This preview does not collect files or details.</p>
        <div className="osf-actions"><Button type="button" className="osf-action" variant="primary" disabled>Review &amp; Pay</Button>{ close }</div></> } />
  </OrderServiceFrame>;
  const screens = flow?.screens.filter( screen => screen.id !== 'SELECT_TARGET' && screen.fields.length > 0 ) || [];
  const target = flow?.screens.find( screen => screen.id === 'SELECT_TARGET' );
  if ( !screens.length ) return <OrderServiceFrame title="Request" heading="Service unavailable"><div className="osf-actions">{ close }</div></OrderServiceFrame>;
  if ( action === 'leave-review' || action === 'shipments-track' ) {
    const track = action === 'shipments-track';
    return <OrderServiceFrame title={ track ? 'Track Shipping' : 'Leave Review' }
      heading={ track ? 'Tracking details' : "What would you love us to make possible?" }
      iconLabel={ track ? 'Track' : 'Leave Review' } orderNumber={ linked || undefined }>
      { track && !linked && <div className="osf-field"><Select label="Order or request" value={ chosen } onChange={ setChosen } menuClassName="public-checkout-select"
        options={ [ { value: '', label: 'Choose an order' }, ...orderNumbers.map( number => ( { value: number, label: number } ) ) ] } /></div> }
      <WebsiteNonpaymentJourney key={ [ token, action, linked ].join( ':' ) } service={ action } token={ token } orderNumber={ linked }
        onExpired={ onExpired } onClose={ onClose } preview={ <>
          <SourceSections screens={ screens } />
          <p className="osf-notice" role="status">Website submission is not available yet. No details have been collected.</p>
          <div className="osf-actions"><Button type="button" className="osf-action" variant="secondary" disabled>{ track ? 'Submit request' : 'Submit idea' }</Button>{ close }</div>
        </> } />
    </OrderServiceFrame>;
  }
  const orderRequired = Boolean( target );
  const paid = PAID_PREVIEWS.has( action );
  const title = screens[0].title;
  const heading = screens[0].copy.find( copy => copy.type === 'TextHeading' )?.text || title;
  const iconLabel = action === 'request-pickup' ? 'Pickup Request' : title;
  return <OrderServiceFrame title={ title } heading={ heading } iconLabel={ iconLabel } orderNumber={ orderRequired ? linked : undefined }>
    { orderRequired && !linked && <div className="osf-field">
      <Select label={ target?.fields[0]?.label || 'Order number' } value={ chosen } onChange={ setChosen } menuClassName="public-checkout-select"
        options={ [ { value: '', label: 'Choose an order' }, ...orderNumbers.map( number => ( { value: number, label: number } ) ) ] } />
    </div> }
    <SourceSections screens={ screens } />
    <p className="osf-notice" role="status">{ paid
      ? 'Website submission and payment for this service are not available yet. No payment has been created.'
      : 'Website submission is not available yet. The fields above are a preview; no details have been collected.' }</p>
    <div className="osf-actions">
      <Button type="button" className="osf-action" variant="secondary" disabled>{ paid ? 'Review & Pay' : 'Submit request' }</Button>
      { close }
    </div>
  </OrderServiceFrame>;
}
