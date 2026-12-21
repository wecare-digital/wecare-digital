import React, { useEffect, useState } from 'react';
import { API_BASE, WHATSAPP_PHONES } from '../../config/constants';
import Button from '../ui/Button';
import ConsentField from '../ui/ConsentField';
import { PublicSearchLabel } from '../PublicSearchControls';
import { ALERT_CONSENT_TEXT, buildAlertPayload, issueText, outcomeOf, outcomeText, parseStatus, type AlertSearch } from './alerts';

export default function AlertMe ( { search }: { search: AlertSearch | null } ) {
  const [ enabled, setEnabled ] = useState( false );
  const [ activation, setActivation ] = useState( '' );
  const [ threshold, setThreshold ] = useState( '' );
  const [ consent, setConsent ] = useState( false );
  const [ note, setNote ] = useState( '' );
  const [ sending, setSending ] = useState( false );

  useEffect( () => {
    const controller = new AbortController();
    fetch( `${ API_BASE }/travel/alerts/status`, { signal: controller.signal } )
      .then( response => ( response.ok ? response.json() : null ) )
      .then( body => setEnabled( parseStatus( body ) ) )
      .catch( () => setEnabled( false ) );
    return () => controller.abort();
  }, [] );
  useEffect( () => {
    if ( !activation ) return;
    const timer = window.setTimeout( () => {
      setActivation( '' );
      setNote( 'If you haven’t sent the message, request a new code below.' );
    }, 600000 );
    return () => window.clearTimeout( timer );
  }, [ activation ] );
  if ( !enabled || !search ) return null;
  const submit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    const built = buildAlertPayload( { threshold, consent, search } );
    if ( !built.ok ) { setNote( issueText( built.issue ) ); return; }
    setSending( true ); setNote( '' );
    try {
      const response = await fetch( `${ API_BASE }/travel/alerts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Wecare-Client': 'flight-alert' }, body: JSON.stringify( built.body ),
      } );
      const outcome = outcomeOf( response.status );
      if ( outcome !== 'sent' ) { setNote( outcomeText( outcome ) ); return; }
      const { code } = await response.json();
      if ( typeof code !== 'string' || !/^[a-f0-9]{32}$/.test( code ) ) { setNote( outcomeText( 'unavailable' ) ); return; }
      setActivation( code );
      setNote( outcomeText( 'sent' ) );
    } catch { setNote( outcomeText( 'unavailable' ) ); } finally { setSending( false ); }
  };
  return (
    <aside className="alert-me" aria-labelledby="alert-me-title" data-wcs="components-flight-alert-me">
      <h3 id="alert-me-title">WhatsApp fare alert</h3>
      <p>We check the total fare daily at 9 AM IST. Your alert ends after one notification, at departure or after 30 days, whichever comes first.</p>
      { !activation && <form onSubmit={ submit } noValidate data-public-task-frame-exempt="Prepare a fare alert. Activation requires a message from the customer.">
        <div data-public-search-field="standard">
          <PublicSearchLabel>Alert me below ({ search.currency })</PublicSearchLabel>
          <input aria-label={ `Alert me below, in ${ search.currency }` } type="text" inputMode="numeric" autoComplete="off" maxLength={ 12 } value={ threshold } onChange={ event => setThreshold( event.currentTarget.value ) } />
        </div>
        <p>Activating this alert replaces your previous WhatsApp fare alert.</p>
        <ConsentField checked={ consent } onChange={ event => setConsent( event.currentTarget.checked ) }>{ ALERT_CONSENT_TEXT }</ConsentField>
        <Button type="submit" variant="secondary" size="md" disabled={ sending }>{ sending ? 'Preparing…' : 'Prepare WhatsApp message' }</Button>
      </form> }
      <p role="status" aria-live="polite">{ note }</p>
      { activation && <div className="activation">
        <p>Target fare below <strong>{ search.currency } { threshold }</strong></p>
        <a referrerPolicy="no-referrer" href={ `https://wa.me/${ WHATSAPP_PHONES.primary.display.replace( /\D/g, '' ) }?text=FARE%20ALERT%20${ activation }` }>Continue in WhatsApp</a>
        <Button variant="secondary" size="md" type="button" onClick={ () => { setActivation( '' ); setNote( '' ); setConsent( false ); } }>Change target</Button>
      </div> }
      <style jsx>{`
        .alert-me{display:grid;gap:10px;padding:16px;border:1px dashed var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px)}
        .alert-me h3,.alert-me p{margin:0}
        .alert-me p{font-size:var(--public-meta-size,14px)}
        .activation{display:grid;gap:12px;justify-items:start;overflow-wrap:anywhere}
        .activation a{padding:12px 16px;border-radius:12px;background:#eaf8dd;color:#316947;font:inherit}
        .alert-me form{display:grid;gap:10px;max-width:420px}
      `}</style>
    </aside>
  );
}
