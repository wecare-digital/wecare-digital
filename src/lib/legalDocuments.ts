/**
 * Versioned legal documents that customers accept before checkout.
 *
 * Mirror of `LEGAL_DOCUMENTS` in amplify/functions/shared/lambda_utils/legal_acceptance.py.
 * The server is the authority: it refuses a stale version and records the acceptance. A test
 * (tests/python/legal/test_legal_acceptance.py) fails if the two lists drift. Bump both when a
 * published document changes in a way that needs fresh acceptance.
 */
export const LEGAL_DOCUMENTS = {
  terms: { version: '2026-11-26', label: 'Terms', href: '/terms/' },
  privacy: { version: '2026-11-26', label: 'Privacy Policy', href: '/privacy/' },
} as const;

export type LegalDocumentId = keyof typeof LEGAL_DOCUMENTS;

/** The version map the server expects in a recording request. */
export function legalVersions (): Record<LegalDocumentId, string> {
  return { terms: LEGAL_DOCUMENTS.terms.version, privacy: LEGAL_DOCUMENTS.privacy.version };
}

/** Ordered customer journey for a purchase, shown by the acceptance step. */
export const CHECKOUT_LEGAL_STEPS = [
  'Sign in',
  'Complete required customer information',
  'Review Terms and Privacy',
  'Record acceptance',
  'Continue to your service',
] as const;
