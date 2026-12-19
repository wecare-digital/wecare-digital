import { legalVersions } from './legalDocuments';

const PROFILE_URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/customer/profile';

export type LegalAcceptanceResult =
  | { kind: 'ok'; accepted: boolean }
  | { kind: 'expired' }
  | { kind: 'profile-required' }
  | { kind: 'stale' }
  | { kind: 'failed' };

async function post ( accessToken: string, body: Record<string, unknown> ): Promise<LegalAcceptanceResult> {
  try {
    const response = await fetch( PROFILE_URL, {
      method: 'POST', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ accessToken }` },
      body: JSON.stringify( body ),
    } );
    if ( response.status === 401 ) return { kind: 'expired' };
    const data = await response.json().catch( () => ( {} ) ) as { error?: string; legalAccepted?: boolean };
    if ( response.status === 409 && data.error === 'PROFILE_REQUIRED' ) return { kind: 'profile-required' };
    if ( response.status === 409 && data.error === 'LEGAL_VERSION_STALE' ) return { kind: 'stale' };
    if ( !response.ok ) return { kind: 'failed' };
    return { kind: 'ok', accepted: data.legalAccepted === true };
  } catch { return { kind: 'failed' }; }
}

/** Idempotent read of the current acceptance state. Identity comes from the bearer token. */
export const readLegalAcceptance = ( accessToken: string ) =>
  post( accessToken, { action: 'legalAcceptanceStatus' } );

/**
 * Whether to send `acceptanceMethod`. The customer-profile validator that is live today
 * (`_legal_acceptance`) refuses any body key outside action/documents/confirmations with a 400,
 * so this stays OFF until the backend that accepts the field is deployed. Flip to true then.
 */
export const SEND_ACCEPTANCE_METHOD = true; // backend validator live since #3619 (wecare-customer-profile v126)
export type AcceptanceMethod = 'pay-click' | 'checkbox';
/** Record acceptance of the current versions. The server derives identity from the token. */
export const recordLegalAcceptance = ( accessToken: string, acceptanceMethod?: AcceptanceMethod ) =>
  post( accessToken, { action: 'recordLegalAcceptance', documents: legalVersions(),
    confirmations: { termsAgreed: true, privacyAcknowledged: true },
    ...( SEND_ACCEPTANCE_METHOD && acceptanceMethod ? { acceptanceMethod } : {} ) } );
