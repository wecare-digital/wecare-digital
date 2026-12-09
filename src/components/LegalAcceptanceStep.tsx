import React, { useId, useState } from 'react';
import { LEGAL_DOCUMENTS } from '../lib/legalDocuments';
import { recordLegalAcceptance } from '../lib/legalAcceptance';
import Button from './ui/Button';
import ConsentField from './ui/ConsentField';
import ContextualFeedback from './ui/ContextualFeedback';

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
      else setError( 'Try again' );
      return;
    }
    setError( 'Try again' );
  };

  return (
    <section data-legal-acceptance="" aria-label={ LEGAL_DOCUMENTS.terms.label }
      style={ { display: 'flex', flexDirection: 'column', gap: 12, padding: 16, border: '1px solid var(--public-hairline)', borderRadius: 'var(--public-card-radius)' } }>
      <ConsentField id={ `${checkId}-terms` } checked={ termsAccepted } disabled={ busy } onChange={ event => setTermsAccepted( event.target.checked ) }>
        I agree to the <a href={ LEGAL_DOCUMENTS.terms.href } target="_blank" rel="noopener noreferrer">{ LEGAL_DOCUMENTS.terms.label }</a>
      </ConsentField>
      <ConsentField id={ `${checkId}-privacy` } checked={ privacyAcknowledged } disabled={ busy } onChange={ event => setPrivacyAcknowledged( event.target.checked ) }>
        I acknowledge the <a href={ LEGAL_DOCUMENTS.privacy.href } target="_blank" rel="noopener noreferrer">{ LEGAL_DOCUMENTS.privacy.label }</a>
      </ConsentField>
      { error && <ContextualFeedback kind="retry" type="error" title={ error } /> }
      <div style={ { display: 'flex', gap: 8, flexWrap: 'wrap' } }>
        <Button variant="primary" loading={ busy } disabled={ !checked || busy } onClick={ submit }>Accept and continue</Button>
        { onCancel && <Button variant="ghost" icon="close" onClick={ onCancel } disabled={ busy }>Cancel</Button> }
      </div>
    </section>
  );
}
