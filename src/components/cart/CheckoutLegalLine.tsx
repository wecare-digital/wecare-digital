import React from 'react';
import { LEGAL_DOCUMENTS } from '../../lib/legalDocuments';
/**
 * The Terms and Privacy notice beside a pay action. Paying is the explicit action that records
 * acceptance (server-enforced, versioned); nothing is pre-selected and nothing is recorded on load.
 */
export default function CheckoutLegalLine ( { className = 'cart-legal-line' }: { className?: string } ): React.ReactElement {
  return <p className={ className } data-checkout-legal-line="">By paying, you agree to the <a href={ LEGAL_DOCUMENTS.terms.href }>{ LEGAL_DOCUMENTS.terms.label }</a> and <a href={ LEGAL_DOCUMENTS.privacy.href }>{ LEGAL_DOCUMENTS.privacy.label }</a>.</p>;
}
