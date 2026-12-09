import React, { useId, useState } from 'react';
import { CHECKOUT_LEGAL_STEPS, LEGAL_DOCUMENTS } from '../lib/legalDocuments';
import { recordLegalAcceptance } from '../lib/legalAcceptance';
import Button from './ui/Button';
import Checkbox from './ui/Checkbox';
import ContextualFeedback from './ui/ContextualFeedback';

/** Short notice shown before profile data is collected. Links stay public and unchanged. */
export function PrivacyNotice ( { purpose = 'order' }: { purpose?: 'order' | 'account' | 'request' } = {} ): React.ReactElement {
  return (
    <p data-legal-privacy-notice="" style={ { margin: '0 0 12px', fontSize: 'var(--public-meta-size)', color: 'var(--public-muted)' } }>
      { purpose === 'account' ? 'We use these details to verify your identity, manage your account and provide services.'
        : purpose === 'request' ? 'We use these details only to handle this request and contact you about it.'
          : 'We use these details to process your order and support you.' } Read our{ ' ' }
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
  const [ termsAccepted, setTermsAccepted ] = useState( false );
  const [ privacyAcknowledged, setPrivacyAcknowledged ] = useState( false );
  const checked = termsAccepted && privacyAcknowledged;
  const [ busy, setBusy ] = useState( false );
  const [ error, setError ] = useState( '' );

  const submit = async () => {
    if ( !checked || busy ) return;
    setBusy( true );
    setError( '' );
    const result = await recordLegalAcceptance( accessToken );
    setBusy( false );
    if ( result.kind === 'ok' && result.accepted ) { onAccepted(); return; }
    if ( result.kind === 'expired' ) {
      if ( onSessionExpired ) onSessionExpired();
      else setError( 'Your session has expired. Sign in again to continue.' );
      return;
    }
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
      <label htmlFor={ `${checkId}-terms` } style={ { display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 } }>
        <Checkbox id={ `${checkId}-terms` } checked={ termsAccepted } disabled={ busy } onChange={ event => setTermsAccepted( event.target.checked ) } />
        <span>I agree to the Terms.</span>
      </label>
      <label htmlFor={ `${checkId}-privacy` } style={ { display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 } }>
        <Checkbox id={ `${checkId}-privacy` } checked={ privacyAcknowledged } disabled={ busy } onChange={ event => setPrivacyAcknowledged( event.target.checked ) } />
        <span>I acknowledge the Privacy Policy.</span>
      </label>
      <small>Agreeing to the Terms is your consent to the contract. Acknowledging the Privacy Policy confirms you have read the notice; it is not consent to optional processing.</small>
      { error && <ContextualFeedback kind="retry" type="error" title={ error } /> }
      <div style={ { display: 'flex', gap: 8, flexWrap: 'wrap' } }>
        <Button variant="primary" loading={ busy } disabled={ !checked || busy } onClick={ submit }>Accept and continue</Button>
        { onCancel && <Button variant="ghost" icon="close" onClick={ onCancel } disabled={ busy }>Not now</Button> }
      </div>
    </section>
  );
}
