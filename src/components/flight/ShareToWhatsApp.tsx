import React, { useEffect, useId, useState } from 'react';
import { API_BASE } from '../../config/constants';
import Button from '../ui/Button';
import { withBrowserDeadline } from '../../lib/browserDeadline';
import ConsentField from '../ui/ConsentField';
import { getSession, nextSessionFrom, normaliseMobile, requestOtp, submitOtp, type OtpChallenge } from '../../lib/customerAuth';
import {
  SHARE_CRM_CONSENT_TEXT, SHARE_WA_CONSENT_TEXT, buildShareBody, parseShareStatus, shareErrorText,
  type ShareSearch, type ShareStatus,
} from './share';

type Phase = 'phone' | 'code' | 'ready' | 'sending' | 'sent';

/**
 * "Send these results to WhatsApp" (docs/design/travel-whatsapp-share.md).
 *
 * Renders nothing unless GET /travel/share/status reports enabled: true, so with the server flag off
 * (the default) the page is unchanged. The message goes to the WhatsApp number on the visitor's own
 * signed-in customer account, proved by the existing WhatsApp one-time code. No number is typed as a
 * destination, and no price is sent.
 */
export default function ShareToWhatsApp ( { search, searchKey }: { search: ShareSearch | null; searchKey: string } ) {
  const [ status, setStatus ] = useState<ShareStatus>( { enabled: false, crm: false } );
  useEffect( () => {
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
    let live = true;
    void withBrowserDeadline( async signal => {
      const response = await fetch( `${ API_BASE }/travel/share/status`, { signal: controller?.signal ?? signal, headers: { 'X-Wecare-Client': 'flight-search' } } );
      return response.ok ? response.json() : null;
    }, 15000 ).then( body => { if ( live ) setStatus( parseShareStatus( body ) ); } )
      .catch( () => { if ( live ) setStatus( { enabled: false, crm: false } ); } );
    return () => { live = false; controller?.abort(); };
  }, [] );
  if ( !status.enabled || !search ) return null;
  // A new search is a new message: the keyed form starts with consent unticked and nothing sent.
  return <ShareForm key={ searchKey } search={ search } crm={ status.crm } />;
}
function ShareForm ( { search, crm }: { search: ShareSearch; crm: boolean } ) {
  const initialToken = getSession()?.accessToken || '';
  const [ phase, setPhase ] = useState<Phase>( initialToken ? 'ready' : 'phone' );
  const [ mobile, setMobile ] = useState( '' );
  const [ code, setCode ] = useState( '' );
  const [ challenge, setChallenge ] = useState<OtpChallenge | null>( null );
  const [ token, setToken ] = useState( initialToken );
  const [ consent, setConsent ] = useState( false );
  const [ crmConsent, setCrmConsent ] = useState( false );
  const [ message, setMessage ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const titleId = useId();

  const sendCode = async ( event: React.FormEvent ) => {
    event.preventDefault();
    setBusy( true ); setMessage( '' );
    try {
      const result = await requestOtp( mobile );
      if ( !result.registered ) { setMessage( 'This number is not registered with WECARE.DIGITAL, so we cannot verify it here.' ); return; }
      setChallenge( result ); setPhase( 'code' );
    } catch ( error ) {
      setMessage( ( error as Error ).message === 'Enter a valid mobile number' ? 'Enter a valid mobile number.' : 'We could not send a code. Try again shortly.' );
    } finally { setBusy( false ); }
  };
  const verify = async ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( !challenge ) return;
    setBusy( true ); setMessage( '' );
    try {
      // Not remembered on this device: this page only needs a short-lived proof of the number.
      const session = await submitOtp( normaliseMobile( mobile ), code, challenge.session, false );
      if ( !session ) { setMessage( 'That code did not work. Check it and try again.' ); return; }
      setToken( session.accessToken ); setPhase( 'ready' ); setCode( '' );
    } catch ( error ) {
      const next = nextSessionFrom( error );
      if ( next && challenge ) setChallenge( { ...challenge, session: next } );
      setMessage( 'That code did not work. Check it and try again.' );
    } finally { setBusy( false ); }
  };
  const send = async ( event: React.FormEvent ) => {
    event.preventDefault();
    const body = buildShareBody( search, crm && crmConsent );
    if ( !body || !consent ) { setMessage( 'Tick the box to confirm before sending.' ); return; }
    setPhase( 'sending' ); setMessage( '' );
    try {
      const response = await fetch( `${ API_BASE }/travel/share`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ token }`, 'X-Wecare-Client': 'flight-search' },
        body: JSON.stringify( body ),
      } );
      const reply = await response.json().catch( () => ( {} ) );
      if ( !response.ok ) {
        if ( response.status === 401 ) { setToken( '' ); setPhase( 'phone' ); } else setPhase( 'ready' );
        setMessage( shareErrorText( response.status, reply.error ) );
        return;
      }
      setPhase( 'sent' );
      setMessage( reply.status === 'already_sent' ? 'This summary was already sent today.' : 'Sent. Check your WhatsApp.' );
    } catch {
      setPhase( 'ready' ); setMessage( shareErrorText( 0, null ) );
    }
  };

  return (
    <details className="share-card" data-wcs="components-flight-share">
      <summary id={ titleId }>Send these results to WhatsApp</summary>
      <section data-public-task-frame={ busy || phase === 'sending' ? 'checking' : 'idle' } aria-labelledby={ titleId }>
        <p className="share-note">We send the route, dates, travellers and cabin, with a link back to this search. Prices are not sent. Fares change.</p>
        { phase === 'phone' && <form onSubmit={ sendCode }>
          <p className="share-note">First verify your WhatsApp number. We send a one-time code to it.</p>
          <label className="share-field"><span>WhatsApp number</span>
            <input type="tel" inputMode="tel" autoComplete="tel" maxLength={ 30 } required value={ mobile } onChange={ event => setMobile( event.currentTarget.value ) } />
          </label>
          <Button type="submit" variant="secondary" size="md" disabled={ busy || !mobile.trim() }>{ busy ? 'Sending code…' : 'Send code' }</Button>
        </form> }
        { phase === 'code' && <form onSubmit={ verify }>
          <p className="share-note">Enter the code sent to { challenge?.destination || 'your number' }.</p>
          <label className="share-field"><span>Code</span>
            <input type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={ 8 } required value={ code } onChange={ event => setCode( event.currentTarget.value ) } />
          </label>
          <Button type="submit" variant="secondary" size="md" disabled={ busy || code.trim().length < 4 }>{ busy ? 'Checking…' : 'Verify' }</Button>
        </form> }
        { ( phase === 'ready' || phase === 'sending' || phase === 'sent' ) && <form onSubmit={ send }>
          <ConsentField checked={ consent } onChange={ event => setConsent( event.currentTarget.checked ) } disabled={ phase !== 'ready' }>{ SHARE_WA_CONSENT_TEXT }</ConsentField>
          { crm && <ConsentField checked={ crmConsent } onChange={ event => setCrmConsent( event.currentTarget.checked ) } disabled={ phase !== 'ready' }>{ SHARE_CRM_CONSENT_TEXT }</ConsentField> }
          <Button type="submit" variant="primary" size="md" disabled={ phase !== 'ready' || !consent }>{ phase === 'sending' ? 'Sending…' : 'Send to WhatsApp' }</Button>
        </form> }
        <p role="status" aria-live="polite" className="share-status">{ message }</p>
      </section>
      <style jsx>{`
        .share-card{padding:16px;border:1px solid var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px)}
        .share-card summary{min-height:44px;display:flex;align-items:center;font-weight:600;cursor:pointer}
        .share-card section,.share-card form{display:grid;gap:12px;margin-top:8px}
        .share-note,.share-status{margin:0;font-size:var(--public-meta-size,14px)}
        .share-field{display:grid;gap:4px}
        .share-field input{min-height:44px;padding:0 12px;border:1px solid var(--public-hairline,rgba(26,26,26,.14));border-radius:12px;font:inherit}
      `}</style>
    </details>
  );
}
