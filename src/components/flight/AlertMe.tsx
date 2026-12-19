import React, { useEffect, useState } from 'react';
import { API_BASE } from '../../config/constants';
import Button from '../ui/Button';
import ConsentField from '../ui/ConsentField';
import { PublicSearchLabel } from '../PublicSearchControls';
import { ALERT_CONSENT_TEXT, buildAlertPayload, issueText, outcomeOf, outcomeText, parseStatus, type AlertSearch } from './alerts';

/**
 * Optional fare alert (email only). Renders nothing until GET /travel/alerts/status answers
 * { enabled: true }, so with the flag off the page is unchanged. The consent box starts unticked.
 */
export default function AlertMe ( { search }: { search: AlertSearch | null } ) {
  const [ enabled, setEnabled ] = useState( false );
  const [ email, setEmail ] = useState( '' );
  const [ threshold, setThreshold ] = useState( '' );
  const [ consent, setConsent ] = useState( false );
  const [ note, setNote ] = useState( '' );
  const [ sending, setSending ] = useState( false );
  const [ done, setDone ] = useState( false );
  useEffect( () => {
    const controller = new AbortController();
    fetch( `${ API_BASE }/travel/alerts/status`, { signal: controller.signal } )
      .then( response => ( response.ok ? response.json() : null ) )
      .then( body => setEnabled( parseStatus( body ) ) )
      .catch( () => setEnabled( false ) );
    return () => controller.abort();
  }, [] );
  if ( !enabled || !search ) return null;
  const submit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    const built = buildAlertPayload( { email, threshold, consent, search } );
    if ( !built.ok ) { setNote( issueText( built.issue ) ); return; }
    setSending( true ); setNote( '' );
    try {
      const response = await fetch( `${ API_BASE }/travel/alerts`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Wecare-Client': 'flight-alert' }, body: JSON.stringify( built.body ),
      } );
      const outcome = outcomeOf( response.status );
      setNote( outcomeText( outcome ) );
      if ( outcome === 'sent' ) { setDone( true ); setEmail( '' ); setThreshold( '' ); setConsent( false ); }
    } catch { setNote( outcomeText( 'unavailable' ) ); } finally { setSending( false ); }
  };
  return (
    <aside className="alert-me" aria-labelledby="alert-me-title" data-wcs="components-flight-alert-me">
      <h3 id="alert-me-title">Alert me when a fare drops</h3>
      <p>Optional. We email you once if a fare for this search goes below an amount you choose. The email has no prices.</p>
      { !done && <form onSubmit={ submit } noValidate data-public-task-frame-exempt="Optional alert signup; sends one confirmation email and stores nothing until the visitor confirms.">
        <div data-public-search-field="standard">
          <PublicSearchLabel>Email</PublicSearchLabel>
          <input aria-label="Email" type="email" autoComplete="email" inputMode="email" maxLength={ 254 } value={ email } onChange={ event => setEmail( event.currentTarget.value ) } />
        </div>
        <div data-public-search-field="standard">
          <PublicSearchLabel>Alert me below ({ search.currency })</PublicSearchLabel>
          <input aria-label={ `Alert me below, in ${ search.currency }` } type="text" inputMode="numeric" autoComplete="off" maxLength={ 12 } value={ threshold } onChange={ event => setThreshold( event.currentTarget.value ) } />
        </div>
        <ConsentField checked={ consent } onChange={ event => setConsent( event.currentTarget.checked ) }>{ ALERT_CONSENT_TEXT }</ConsentField>
        <Button type="submit" variant="secondary" size="md" disabled={ sending }>{ sending ? 'Sending…' : 'Email me the alert' }</Button>
      </form> }
      <p role="status" aria-live="polite">{ note }</p>
      <style jsx>{`
        .alert-me{display:grid;gap:10px;padding:16px;border:1px dashed var(--public-hairline,rgba(26,26,26,.14));border-radius:var(--public-picker-radius,16px)}
        .alert-me h3,.alert-me p{margin:0}
        .alert-me p{font-size:var(--public-meta-size,14px)}
        .alert-me form{display:grid;gap:10px;max-width:420px}
      `}</style>
    </aside>
  );
}
