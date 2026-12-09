import React, { useId, useState } from 'react';
import { CHECKOUT_LEGAL_STEPS, LEGAL_DOCUMENTS } from '../lib/legalDocuments';
import { recordLegalAcceptance } from '../lib/legalAcceptance';

/** Short notice shown before profile data is collected. Links stay public and unchanged. */
export function PrivacyNotice (): React.ReactElement {
  return (
    <p data-legal-privacy-notice="" style={ { margin: '0 0 12px', fontSize: 'var(--public-meta-size)', color: 'var(--public-muted)' } }>
      We use these details only to process your order and support you. Read our{ ' ' }
      <a href={ LEGAL_DOCUMENTS.privacy.href } target="_blank" rel="noopener noreferrer">{ LEGAL_DOCUMENTS.privacy.label }</a>.
    </p>
  );
}

interface Props {
  accessToken: string;
  /** Called once the server has recorded acceptance of the current versions. */
  onAccepted: () => void;
  onSessionExpired?: () => void;
  onCancel?: () => void;
}

/**
 * Sign in, required customer information, review Terms and Privacy, record acceptance, then
 * continue. Sign in and customer information are already complete when this opens; the step
 * only records acceptance, and the server identifies the customer from the access token.
 */
export default function LegalAcceptanceStep ( { accessToken, onAccepted, onSessionExpired, onCancel }: Props ): React.ReactElement {
  const checkId = useId();
  const [ checked, setChecked ] = useState( false );
  const [ busy, setBusy ] = useState( false );
  const [ error, setError ] = useState( '' );

  const submit = async () => {
    if ( !checked || busy ) return;
    setBusy( true );
    setError( '' );
    const result = await recordLegalAcceptance( accessToken );
    setBusy( false );
    if ( result.kind === 'ok' && result.accepted ) { onAccepted(); return; }
    if ( result.kind === 'expired' ) { onSessionExpired?.(); return; }
    setError( result.kind === 'stale'
      ? 'The Terms or Privacy Policy changed. Reload this page and review them again.'
      : result.kind === 'profile-required'
        ? 'Complete your customer details first.'
        : 'We could not record this. Nothing has been charged. Try again.' );
  };

  return (
    <section data-legal-acceptance="" aria-labelledby={ `${ checkId }-title` }
      style={ { display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: '1px solid var(--public-hairline)', borderRadius: 'var(--public-card-radius)' } }>
      <h2 id={ `${ checkId }-title` } style={ { margin: 0, fontSize: 'var(--public-card-size)' } }>Review Terms and Privacy</h2>
      <ol data-legal-steps="" style={ { margin: 0, paddingInlineStart: 20, fontSize: 'var(--public-meta-size)' } }>
        { CHECKOUT_LEGAL_STEPS.map( ( label, index ) => (
          <li key={ label } aria-current={ index === 2 ? 'step' : undefined }>{ label }</li>
        ) ) }
      </ol>
      <p style={ { margin: 0 } }>
        Read the <a href={ LEGAL_DOCUMENTS.terms.href } target="_blank" rel="noopener noreferrer">{ LEGAL_DOCUMENTS.terms.label }</a>{ ' ' }
        and <a href={ LEGAL_DOCUMENTS.privacy.href } target="_blank" rel="noopener noreferrer">{ LEGAL_DOCUMENTS.privacy.label }</a>, then confirm to continue.
      </p>
      <label htmlFor={ checkId } style={ { display: 'flex', gap: 8, alignItems: 'flex-start', minHeight: 44 } }>
        <input id={ checkId } type="checkbox" className="wc-check" checked={ checked } onChange={ event => setChecked( event.target.checked ) } />
        <span>I have read and accept the Terms and Privacy Policy.</span>
      </label>
      { error && <p role="alert" style={ { margin: 0 } }>{ error }</p> }
      <div style={ { display: 'flex', gap: 8, flexWrap: 'wrap' } }>
        <button type="button" data-wc-action="primary" data-wc-action-arrow="" aria-busy={ busy || undefined }
          disabled={ !checked || busy } onClick={ submit }>Accept and continue</button>
        { onCancel && <button type="button" data-wc-action="quiet" onClick={ onCancel } disabled={ busy }>Not now</button> }
      </div>
    </section>
  );
}
