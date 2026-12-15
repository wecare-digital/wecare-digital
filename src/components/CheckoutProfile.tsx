import React, { useEffect, useId, useRef, useState } from 'react';
import Button from './ui/Button';
import { createPortal } from 'react-dom';
import PublicNotice from './public/PublicNotice';
import FieldFeedbackFrame from './ui/FieldFeedback';
import { publicActionText } from '../lib/publicActionNotices';

import AddressFields, {
  AddressDraft, EMPTY_ADDRESS_DRAFT, StoredAddress,
  addressDraftValid, addressPayload, draftFromStored,
} from './AddressFields';

const PROFILE_URL = `${process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api'}/customer/profile`;

export type CheckoutProfileMode = 'create' | 'address' | 'profile' | 'name' | 'email';

export interface CheckoutProfileValue {
  contactId: string;
  name: string;
  username: string;
  companyName: string;
  designation: string;
  phone: string;
  addressComplete: boolean;
  address: StoredAddress | null;
  /** Legacy response members kept for callers outside /cart/ while they migrate to F001. */
  firstName: string;
  lastName: string;
  email: string;
  emailVerified?: boolean;
}

interface Props {
  accessToken: string;
  mode?: CheckoutProfileMode;
  /** Non-shipping checkout may use the existing verified-phone bootstrap. */
  allowIdentityBootstrap?: boolean;
  initial?: {
    name?: string;
    contactId?: string;
    phone?: string;
    username?: string;
    firstName?: string;
    lastName?: string;
    companyName: string;
    designation: string;
    email?: string;
    address: StoredAddress | null;
  };
  onReady: ( profile: CheckoutProfileValue ) => void;
  /** Checkout alone can place this editor's action below the order total. */
  actionsTarget?: HTMLElement | null;
  /** Prevent checkout while the displayed price or payment state is changing. */
  actionDisabled?: boolean;
  onSaveStart?: ( startedAt: number ) => void;
  onSaveFailure?: () => void;
  onSessionExpired?: () => void;
  onCancel?: () => void;
  saveLabel?: string;
  regionLabel?: string;
  subscribeCopy?: boolean;
  /** Checkout asks only for necessary fields; profile/Subscribe retain optional metadata. */
  essentialOnly?: boolean;
  optionalAddress?: boolean;
  patchOptionalDetails?: boolean;
  /** Strict ordinary website checkout; other account editors retain their existing contract. */
  requireAllDetails?: boolean;
}

/** Prefer saved name parts only when they still match the canonical name.
 * Older WhatsApp profiles store only the full name; prefill without inventing
 * a surname. The customer can correct the proposed split.
 */
function checkoutNameParts ( initial: Props['initial'] ) {
  const first = initial?.firstName?.trim() || '';
  const last = initial?.lastName?.trim() || '';
  const canonical = initial?.name?.trim() || '';
  const joined = [first, last].filter( Boolean ).join( ' ' );
  const normalize = ( name: string ) => name.replace( /\s+/g, ' ' ).trim();
  if ( !canonical || normalize( canonical ) === normalize( joined ) ) {
    return { firstName: first, lastName: last };
  }
  const match = canonical.match( /^(\S+)(?:\s+([\s\S]+))?$/ );
  return { firstName: match?.[1] || canonical, lastName: match?.[2] || '' };
}

/**
 * Website checkout uses the same customer-declared profile fields as F001 Subscribe.
 * The authenticated WhatsApp session owns the phone identity, so the number is never editable
 * here. Email is deliberately not part of this checkout profile surface.
 */
export function checkoutDetailsComplete ( profile: Pick<CheckoutProfileValue, 'firstName' | 'lastName' | 'companyName' | 'designation' | 'address'> | null ): boolean {
  return Boolean( profile && [profile.firstName, profile.lastName, profile.companyName, profile.designation].every( value => value.trim() )
    && profile.address && addressDraftValid( draftFromStored( profile.address ), true ) );
}

const CheckoutProfile: React.FC<Props> = ( {
  accessToken, mode = 'create', allowIdentityBootstrap = false, initial, onReady, onSessionExpired, onCancel, saveLabel, regionLabel = 'Checkout details', subscribeCopy = false, essentialOnly = false, optionalAddress = false, patchOptionalDetails = false, requireAllDetails = false, actionsTarget, actionDisabled = false, onSaveStart, onSaveFailure,
} ) => {
  const [ fullName, setFullName ] = useState(
    initial?.name || [ initial?.firstName, initial?.lastName ].filter( Boolean ).join( ' ' )
  );
  const [ nameParts, setNameParts ] = useState( () => checkoutNameParts( initial ) );
  const firstName = nameParts.firstName.trim();
  const lastName = nameParts.lastName.trim();
  const profileName = subscribeCopy ? fullName.trim() : [firstName, lastName].filter( Boolean ).join( ' ' );
  const [ username, setUsername ] = useState( initial?.username || '' );
  const [ companyName, setCompanyName ] = useState( initial?.companyName || '' );
  const [ designation, setDesignation ] = useState( initial?.designation || '' );
  const [ email, setEmail ] = useState( initial?.email || '' );
  const [ address, setAddress ] = useState<AddressDraft>(
    () => initial?.address ? draftFromStored( initial.address ) : { ...EMPTY_ADDRESS_DRAFT }
  );
  const [ addressEdited, setAddressEdited ] = useState( false );
  const [ saving, setSaving ] = useState( false );
  const saveInFlight = useRef( false );
  const [ message, setMessage ] = useState( '' );
  const [ addressField, setAddressField ] = useState( '' );
  const noticeId = useId();
  const sectionRef = useRef<HTMLElement>( null );
  const [ nameRejected, setNameRejected ] = useState( false );
  useEffect( () => {
    if ( saving || !message ) return;
    const field = ( addressField || nameRejected ) ? sectionRef.current?.querySelector<HTMLElement>( '[aria-invalid="true"]' ) : null;
    const notice = document.getElementById( noticeId );
    if ( !field && notice ) notice.setAttribute( 'tabindex', '-1' );
    ( field || notice )?.focus();
  }, [ saving, message, addressField, nameRejected, noticeId ] );

  const showProfile = requireAllDetails || mode === 'create' || mode === 'profile' || mode === 'name';
  const requireAddress = requireAllDetails || mode === 'create' || mode === 'address';
  const showAddress = requireAddress || ( optionalAddress && mode === 'name' );
  const includeAddress = requireAddress || ( showAddress && addressEdited && [ address.addressLine1, address.addressLine2, address.locality, address.city, address.state, address.postalCode ].some( value => value.trim() ) );
  const showEmail = mode === 'email';
  const profileValid = !showProfile || ( profileName.length > 0 && profileName.length <= 200 &&
    ( subscribeCopy || ( firstName.length > 0 && firstName.length <= 100 && lastName.length <= 100 ) ) );
  const emailValid = !showEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test( email.trim() );
  const allDetailsValid = !requireAllDetails || Boolean( firstName && lastName && companyName.trim() && designation.trim() );
  const mappedAddressError = showAddress && ['addressLine1','addressLine2','locality','city','state','postalCode','country','countryCode'].includes( addressField );
  const mappedFieldError = ( showProfile && nameRejected ) || mappedAddressError;
  const canSave = profileValid && emailValid && allDetailsValid && ( !includeAddress || addressDraftValid( address, requireAllDetails ) );

  const saveProfile = async (): Promise<void> => {
    if ( !canSave || saveInFlight.current || actionDisabled ) return;
    saveInFlight.current = true;
    const startedAt = Date.now();
    setSaving( true );
    setMessage( '' );
    setAddressField( '' );
    setNameRejected( false );

    const body = {
      ...( showProfile ? {
        fullName: profileName,
        // Existing API accepts both split fields with fullName. Keep mononyms
        // valid through the canonical name contract; never invent a surname.
        ...( !subscribeCopy && firstName && lastName ? { firstName, lastName } : {} ),
        // The authenticated API treats omitted keys as unchanged.
        ...( !essentialOnly || subscribeCopy ? {
          ...( !patchOptionalDetails || username.trim() !== ( initial?.username || '' ).trim() ? { username: username.trim() } : {} ),
          ...( !patchOptionalDetails || companyName.trim() !== ( initial?.companyName || '' ).trim() ? { companyName: companyName.trim() } : {} ),
          ...( !patchOptionalDetails || designation.trim() !== ( initial?.designation || '' ).trim() ? { designation: designation.trim() } : {} ),
        } : {} ),
      } : {} ),
      ...( showEmail ? { email: email.trim() } : {} ),
      ...( includeAddress ? { address: addressPayload( address ) } : {} ),
    };

    try {
      onSaveStart?.( startedAt );
      const save = ( payload: object ) => fetch( PROFILE_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${ accessToken }`,
        },
        body: JSON.stringify( payload ),
      } );
      let response = await save( body );
      let reply = await response.json().catch( () => ( {} ) );
      // The server's existing authenticated phone-only bootstrap can establish
      // a first contact without inventing a shipping address. Retry only after
      // a definitive missing-address refusal, never an ambiguous save.
      if ( allowIdentityBootstrap && mode === 'name' && !includeAddress
        && response.status === 400 && reply.error === 'INVALID_ADDRESS' && reply.code === 'ADDRESS_REQUIRED' ) {
        const bootstrap = await save( {} );
        const result = await bootstrap.json().catch( () => ( {} ) );
        if ( bootstrap.status === 401 ) {
          response = bootstrap;
          reply = result;
        } else if ( bootstrap.ok && result.status === 'PROFILE_READY' ) {
          response = await save( body );
          reply = await response.json().catch( () => ( {} ) );
        }
      }
      if ( !response.ok || reply.status !== 'PROFILE_READY' ) {
        onSaveFailure?.();
        if ( reply.error === 'CONTACT_IDENTITY_CONFLICT' ) {
          setMessage( publicActionText( 'blocked' ) );
        } else if ( response.status === 401 ) {
          if ( onSessionExpired ) onSessionExpired();
          else setMessage( 'Your sign-in has expired. Return to checkout and sign in again.' );
        } else if ( reply.error === 'INVALID_ADDRESS' ) {
          setAddressField( String( reply.field || '' ) );
          setMessage( 'Check your address details and try again.' );
        } else if ( reply.error === 'NAME_REQUIRED' ) {
          setNameRejected( true );
          setMessage( 'Check your name and try again.' );
        } else {
          setMessage( publicActionText( 'failure' ) );
        }
        return;
      }

      // The backend owns identity. A profile edit must never silently switch
      // to a different contact or verified phone in the current session.
      if ((initial?.contactId && reply.contactId !== initial.contactId)
        || (initial?.phone && String(reply.phone || '').replace(/[^0-9]/g,'') !== initial.phone.replace(/[^0-9]/g,''))) {
        onSaveFailure?.();
        setMessage('Your verified customer identity could not be confirmed. Sign in again to continue.');
        return;
      }
      onReady( {
        contactId: String( reply.contactId || '' ),
        name: String( reply.name || '' ),
        username: String( reply.username || '' ),
        companyName: String( reply.companyName || '' ),
        designation: String( reply.designation || '' ),
        phone: String( reply.phone || '' ),
        addressComplete: Boolean( reply.addressComplete ),
        address: reply.address && typeof reply.address === 'object'
          ? reply.address as StoredAddress
          : null,
        // Older API replies can contain pre-save legacy parts even though
        // the full name and supplied split were persisted. Use the submitted
        // split only when the authenticated server confirms the same name.
        firstName: !subscribeCopy && showProfile && reply.name === profileName
          ? firstName : String( reply.firstName || '' ),
        lastName: !subscribeCopy && showProfile && reply.name === profileName
          ? lastName : String( reply.lastName || '' ),
        email: String( reply.email || '' ),
        emailVerified: reply.emailVerified === true,
      } );
      setMessage( '' );
    } catch {
      onSaveFailure?.();
      setMessage( publicActionText( 'failure' ) );
    } finally {
      saveInFlight.current = false;
      setSaving( false );
    }
  };

  const actions = (
    <div className="checkout-profile-actions">
        { actionsTarget && message && !mappedFieldError && <PublicNotice id={ noticeId } mode="inline" tone="error" message={ message } /> }
        <Button
          className="checkout-profile-action checkout-profile-primary" variant="primary"
          type="button"
          onClick={ () => { void saveProfile(); } }
          disabled={ saving || !canSave || actionDisabled }
          loading={ saving }
        >
          { saving && actionsTarget === undefined ? 'Saving…' : saveLabel || ( mode === 'create' || mode === 'name' ? 'Save & continue' : 'Save changes' ) }
        </Button>
        { onCancel && <Button className="checkout-profile-action" data-public-action-kind="quiet" variant="ghost" type="button" disabled={ saving } onClick={ onCancel }>Cancel</Button> }
      </div>
  );
  return (
    <section ref={ sectionRef } className="checkout-profile" data-public-task-frame={ saving ? 'checking' : 'idle' } data-public-task-frame-spacing="roomy" data-checkout-required={ requireAllDetails ? '' : undefined } aria-label={ regionLabel } aria-busy={ saving }>

      { showProfile && (
        <div className="checkout-profile-grid">
          { subscribeCopy ? (
            <FieldFeedbackFrame wide state={ nameRejected ? 'invalid' : undefined } message={ nameRejected ? message : undefined } id={ noticeId }>
<label className="span-2" data-public-integrated-field="">
              <span>Full name</span>
              <input
                placeholder="Full name" data-public-neutral-placeholder=""
                value={ fullName }
                disabled={ saving }
                onChange={ event => { setFullName( event.target.value ); if ( nameRejected ) { setNameRejected( false ); setMessage( '' ); } } }
                autoComplete="name"
                aria-invalid={ nameRejected || undefined }
                aria-describedby={ nameRejected ? noticeId : undefined }
                maxLength={ 200 }
                aria-required="true"
              />
            </label>
</FieldFeedbackFrame>
          ) : <>
            <FieldFeedbackFrame state={ nameRejected ? 'invalid' : undefined } message={ nameRejected ? message : undefined } id={ noticeId }>
<label data-public-integrated-field="">
              <span>First name</span>
              <input
                placeholder="First name" data-public-neutral-placeholder=""
                value={ nameParts.firstName }
                disabled={ saving }
                onChange={ event => { setNameParts( previous => ( { ...previous, firstName: event.target.value } ) ); if ( nameRejected ) { setNameRejected( false ); setMessage( '' ); } } }
                autoComplete="given-name"
                aria-invalid={ nameRejected || undefined }
                aria-describedby={ nameRejected ? noticeId : undefined }
                required
                maxLength={ 100 }
                aria-required="true"
              />
            </label>
</FieldFeedbackFrame>
            <label data-public-integrated-field="">
              <span>Last name</span>
              <input
                placeholder="Last name" data-public-neutral-placeholder=""
                value={ nameParts.lastName }
                disabled={ saving }
                onChange={ event => setNameParts( previous => ( { ...previous, lastName: event.target.value } ) ) }
                autoComplete="family-name"
                required={ requireAllDetails }
                aria-required={ requireAllDetails || undefined }
                maxLength={ 100 }
              />
            </label>
          </> }

          { ( !essentialOnly || subscribeCopy ) && <>
          <label className={ subscribeCopy ? undefined : 'span-2' } data-public-integrated-field="">
            <span>WhatsApp username</span>
            <input
              placeholder="WhatsApp username" data-public-neutral-placeholder=""
              value={ username }
              disabled={ saving }
              onChange={ event => setUsername( event.target.value ) }
              autoComplete="off"
              maxLength={ 50 }
            />
            { subscribeCopy && <small>Optional — for your WECARE.DIGITAL profile</small> }
          </label>

          <label data-public-integrated-field="">
            <span>Organization</span>
            <input
              placeholder="Organization" data-public-neutral-placeholder=""
              value={ companyName }
              disabled={ saving }
              onChange={ event => setCompanyName( event.target.value ) }
              autoComplete="organization"
              required={ requireAllDetails }
              aria-required={ requireAllDetails || undefined }
              maxLength={ 200 }
            />
            { subscribeCopy && <small>Optional</small> }
          </label>

          <label data-public-integrated-field="">
            <span>Job title</span>
            <input
              placeholder="Job title" data-public-neutral-placeholder=""
              value={ designation }
              disabled={ saving }
              onChange={ event => setDesignation( event.target.value ) }
              autoComplete="organization-title"
              required={ requireAllDetails }
              aria-required={ requireAllDetails || undefined }
              maxLength={ 200 }
            />
            { subscribeCopy && <small>Optional</small> }
          </label>
          </> }
        </div>
      ) }

      { showEmail && (
        <div className="checkout-profile-grid">
          <FieldFeedbackFrame wide state={ email.trim() && emailValid ? 'valid' : undefined } label="Email format valid">
<label className="span-2" data-public-integrated-field="">
            <span>Email</span>
            <input
              placeholder="Email" data-public-neutral-placeholder=""
              type="email"
              value={ email }
              disabled={ saving }
              onChange={ event => setEmail( event.target.value ) }
              autoComplete="email"
              maxLength={ 254 }
              aria-required="true"
            />
          </label>
</FieldFeedbackFrame>
        </div>
      ) }

      { showAddress && subscribeCopy && <div><h3>Your address</h3><p>Used for service, delivery, and account details.</p></div> }
      { showAddress && (
        <AddressFields
          value={ address }
          onChange={ next => { setAddress( next ); setAddressEdited( true ); if ( addressField ) { setAddressField( '' ); setMessage( '' ); } } }
          required={ includeAddress }
          requireEveryField={ requireAllDetails }
          disabled={ saving }
          invalidField={ addressField }
          errorDescriptionId={ message ? noticeId : undefined }
          fieldErrorMessage={ mappedAddressError ? message : undefined }
        />
      ) }

      { message && !mappedFieldError && actionsTarget === undefined && (
        <PublicNotice id={ noticeId } mode="inline" tone="error" message={ message } />
      ) }

      { actionsTarget === undefined ? actions : actionsTarget ? createPortal( actions, actionsTarget ) : null }

      <style>{`
        .checkout-profile{
          margin:24px 0 0;padding:0;border:0;border-radius:0;
          background:transparent;color:var(--public-text);font-family:var(--font-sans);
        }
        .checkout-profile-grid{
          display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 24px;margin:0 0 24px;
        }
        .checkout-profile-grid .span-2{grid-column:1/-1}
        .checkout-profile-grid label{
          display:flex;flex-direction:column;gap:7px;min-width:0;color:var(--public-text);
          font-size:var(--public-supporting-size);font-weight:600;
        }
        .checkout-profile-grid label>span{min-width:0;overflow-wrap:anywhere}
        .checkout-profile-grid input{
          min-width:0;width:100%;min-height:54px;padding:0 2px;box-sizing:border-box;
          border:0;border-bottom:1px solid var(--public-hairline);border-radius:0;
          background:transparent;color:var(--public-text);
          font:var(--public-body-weight) var(--public-body-size)/1.2 var(--font-sans);
          box-shadow:none;outline:0;-webkit-appearance:none;appearance:none;
          transition:border-color .2s,box-shadow .2s;
        }
        .checkout-profile-grid input::placeholder{color:var(--public-muted)}
        .checkout-profile-grid input:focus{
          border-bottom-color:var(--public-control-focus);
          box-shadow:0 1px 0 0 var(--public-brand-lime);
        }
        .checkout-profile-grid input:focus-visible{outline:var(--public-form-focus-width) solid var(--public-form-focus-color);outline-offset:var(--public-form-focus-offset)}
        .checkout-profile-actions{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin-top:22px}
        @media(max-width:767px){
          .checkout-profile-grid{grid-template-columns:1fr;gap:18px}
          .checkout-profile-grid .span-2{grid-column:auto}
          .checkout-profile-grid input{min-height:52px;font-size:16px}
          .checkout-profile-actions{display:grid;grid-template-columns:1fr;width:100%}
          :global(.checkout-profile-action){width:100%}
        }
      `}</style>
    </section>
  );
};

export default CheckoutProfile;
