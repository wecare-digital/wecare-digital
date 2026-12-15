import React, { useEffect, useRef, useState } from 'react';
import ConsentField from '../ui/ConsentField';
import Button from '../ui/Button';
import LegalAcceptanceStep from '../LegalAcceptanceStep';
import Radio from '../ui/Radio';

type Service = 'leave-review' | 'shipments-track' | 'referral';
type Props = { service: Service; token: string; orderNumber: string; onExpired: () => void; onClose: () => void; preview: React.ReactNode };
const API = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/checkout';
const contracts: Record<Service, string> = { 'leave-review': 'F002-website-v1', 'shipments-track': 'F006-website-v1', referral: 'F008-website-v1' };
const REFERRAL_CONSENT_VERSION = 'F008-website-sharing-consent-v2';
const topics = [
  [ 'feature_request', "A feature I'd love" ], [ 'improvement', 'Something to improve' ],
  [ 'worked_well', 'Something I liked' ], [ 'other', 'Another thought' ],
] as const;

function clickKey (): string {
  return Array.from( crypto.getRandomValues( new Uint8Array( 16 ) ), value => value.toString( 16 ).padStart( 2, '0' ) ).join( '' );
}

export default function WebsiteNonpaymentJourney ( { service, token, orderNumber, onExpired, onClose, preview }: Props ): React.ReactElement {
  const [ available, setAvailable ] = useState( false );
  const [ loading, setLoading ] = useState( true );
  const [ idea, setIdea ] = useState( '' );
  const [ topic, setTopic ] = useState( '' );
  const [ referredName, setReferredName ] = useState( '' );
  const [ referredNumber, setReferredNumber ] = useState( '' );
  const [ permission, setPermission ] = useState( false );
  const [ phase, setPhase ] = useState<'edit' | 'pending' | 'retry' | 'legal' | 'saved'>( 'edit' );
  const [ notice, setNotice ] = useState( '' );
  const [ reference, setReference ] = useState( '' );
  const key = useRef( '' );
  const busy = useRef( false );
  const expired = useRef( onExpired );
  useEffect( () => { expired.current = onExpired; }, [ onExpired ] );
  useEffect( () => {
    const abort = new AbortController();
    const check = async () => {
      try {
        const response = await fetch( API, {
          method: 'POST', cache: 'no-store', signal: abort.signal,
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify( { action: 'website-nonpayment-readiness', service } ),
        } );
        if ( abort.signal.aborted ) return;
        if ( response.status === 401 ) { expired.current(); return; }
        const data = await response.json();
        if ( !abort.signal.aborted ) setAvailable( response.ok && data.contract === contracts[service] && data.available === true );
      } catch { /* A preview must remain disabled on an uncertain readiness read. */ }
      finally { if ( !abort.signal.aborted ) setLoading( false ); }
    };
    void check();
    return () => { abort.abort(); setAvailable( false ); setLoading( true ); };
  }, [ service, token ] );

  const track = service === 'shipments-track';
  const referral = service === 'referral';
  const limit = track || referral ? 300 : 2000;
  const valid = idea.trim().length > 0 && idea.trim().length <= limit && ( !track || !!orderNumber )
    && ( !referral || ( permission && referredName.trim().length > 0 && referredName.trim().length <= 120
      && /^\+?[1-9][0-9]{6,14}$/.test( referredNumber.trim().replace( /[ ()-]/g, '' ) ) ) );
  const submitLabel = track ? 'Submit request' : referral ? 'Submit referral' : 'Submit idea';
  const referencePattern = track ? /^WD-TRK-[0-9A-F]{24}$/ : referral ? /^WD-REF-[0-9A-F]{24}$/ : /^WD-IDEA-[0-9A-F]{24}$/;
  const submit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( !available || !valid || busy.current || phase === 'saved' ) return;
    busy.current = true;
    setNotice( '' ); setPhase( 'pending' );
    try {
      if ( !key.current ) key.current = clickKey();
      const body = { action: 'website-nonpayment-submit', service, clickKey: key.current,
        ...( track ? { orderNumber, note: idea } : referral ? { referred_name: referredName, referred_whatsapp: referredNumber,
          referral_details: idea, permission_confirmed: permission, consentVersion: REFERRAL_CONSENT_VERSION } : { topic, idea } ),
        ...( !track && orderNumber ? { orderNumber } : {} ) };
      const response = await fetch( API, { method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify( body ) } );
      if ( response.status === 401 ) { setPhase( 'retry' ); expired.current(); return; }
      const data = await response.json().catch( () => null );
      if ( response.ok && data?.contract === contracts[service] && data.status === 'SUBMITTED'
        && typeof data.reference === 'string' && referencePattern.test( data.reference ) ) {
        setReference( data.reference ); setPhase( 'saved' ); return;
      }
      // The gate precedes every write, so nothing was recorded. Show the acceptance step and
      // let the customer resubmit the same details afterwards.
      if ( response.status === 409 && data?.error === 'LEGAL_ACCEPTANCE_REQUIRED' ) {
        setPhase( 'legal' ); setNotice( '' ); return;
      }
      // A definite validation refusal precedes every write. Other failures can
      // be ambiguous: retain the click key and immutable input for a safe retry.
      if ( response.status === 400 && data?.error === 'INVALID_FIELDS' ) {
        key.current = ''; setPhase( 'edit' ); setNotice( 'Check your details and try again.' ); return;
      }
      setPhase( 'retry' );
      setNotice( response.status === 429 ? 'Submission limit reached. Try again later with the same details.'
        : 'We could not confirm receipt. Retry this same submission; do not start another.' );
    } catch {
      setPhase( 'retry' ); setNotice( 'We could not confirm receipt. Retry this same submission.' );
    } finally { busy.current = false; }
  };

  if ( loading ) return <p data-public-task-frame="checking" role="status">Checking service availability…</p>;
  if ( !available ) return <>{ preview }</>;
  if ( phase === 'saved' ) return <div className="osf-fields">
    <p role="status">{ track ? 'Your tracking request has been received and linked for review.' : referral ? 'Your referral has been shared privately with our team.' : 'Thank you for sharing your idea with our team.' }</p>
    <div className="osf-linked"><span>Reference</span><strong>{ reference }</strong></div>
    { orderNumber && <div className="osf-linked"><span>Linked to</span><strong>{ orderNumber }</strong></div> }
    <div className="osf-actions"><Button type="button" className="osf-action" variant="secondary" onClick={ onClose }>Done</Button></div>
  </div>;
  if ( phase === 'legal' ) return <div className="osf-fields">
    { notice && <p className="osf-notice" role="status">{ notice }</p> }
    <LegalAcceptanceStep accessToken={ token }
      onAccepted={ () => { setPhase( 'edit' ); setNotice( '' ); } }
      onSessionExpired={ () => { setPhase( 'edit' ); expired.current(); } }
      onCancel={ () => { setPhase( 'edit' ); setNotice( '' ); } } />
  </div>;
  const locked = phase === 'pending' || phase === 'retry';
  return <form className="osf-fields" data-public-task-frame={ phase === 'pending' ? 'checking' : 'idle' } onSubmit={ submit }>
    { track ? <p className="osf-copy">Add any tracking reference or delivery details you have.</p>
      : referral ? <fieldset className="osf-fields" disabled={ locked }>
        <p className="osf-copy">Share details only with the person&apos;s permission. Submitting a referral does not sign anyone up for marketing or automatically send a message.</p>
        <label className="osf-field" data-public-integrated-field=""><span>Their name</span><input data-public-ui="" data-public-neutral-placeholder="" type="text" placeholder=" " autoComplete="off" maxLength={ 120 } required value={ referredName } onChange={ event => setReferredName( event.target.value ) } /></label>
        <label className="osf-field" data-public-integrated-field=""><span>WhatsApp number</span><input data-public-ui="" data-public-neutral-placeholder="" type="tel" placeholder=" " autoComplete="off" maxLength={ 30 } required value={ referredNumber } onChange={ event => setReferredNumber( event.target.value ) } /></label>
      </fieldset> : <>
        <p className="osf-copy">Share a feature you wish existed, a simpler way to do something, or an experience worth building on.</p>
        <p className="osf-copy">Your ideas can help shape what comes next. Shared with our team.</p>
        <fieldset className="osf-fields" disabled={ locked }>
          <legend>What&apos;s on your mind? (optional)</legend>
          { topics.map( ( [ value, label ] ) => <label key={ value }>
            <Radio name="topic" value={ value } checked={ topic === value } onChange={ () => setTopic( value ) } /> { label }
          </label> ) }
        </fieldset>
      </> }
    { referral && <p className="osf-copy">Anything we should know?</p> }
    <label className="osf-field" data-public-integrated-field=""><span>{ track ? 'Note' : referral ? 'Tell us more' : 'Your thought' }</span>
      <textarea data-public-ui="" data-public-neutral-placeholder="" rows={ 4 } placeholder=" " maxLength={ limit } required value={ idea } disabled={ locked || ( track && !orderNumber ) }
        onChange={ event => setIdea( event.target.value ) } />
      <small>{ idea.length } / { limit }</small>
    </label>
    { referral && <ConsentField labelClassName="osf-field" checked={ permission } required disabled={ locked } onChange={ event => setPermission( event.target.checked ) }>
      I confirm this person agreed to share their details with WECARE.DIGITAL for this referral.
    </ConsentField> }
    { !track && !referral && <p className="osf-copy">Tap Submit idea to send it to our team.</p> }
    { notice && <p className="osf-notice" role="alert">{ notice }</p> }
    <div className="osf-actions">
      <Button type="submit" className="osf-action" variant="secondary" disabled={ !valid || phase === 'pending' } loading={ phase === 'pending' }>{ phase === 'pending' ? 'Submitting…' : phase === 'retry' ? 'Retry same submission' : submitLabel }</Button>
      <Button type="button" className="osf-action" variant="secondary" disabled={ locked } onClick={ onClose }>Cancel</Button>
    </div>
  </form>;
}
