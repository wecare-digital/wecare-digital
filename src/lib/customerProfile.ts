import type { CheckoutProfileValue } from '../components/CheckoutProfile';
import type { StoredAddress } from '../components/AddressFields';

const PROFILE_READ_URL = ( process.env.NEXT_PUBLIC_API_BASE || 'https://wecare.digital/api' ) + '/ecommerce/prepare-checkout';

export type ProfileReply = {
  status?: string;
  contactId?: string;
  name?: string;
  username?: string;
  firstName?: string;
  lastName?: string;
  email?: string;
  emailVerified?: boolean;
  companyName?: string;
  designation?: string;
  phone?: string;
  profileComplete?: boolean;
  addressComplete?: boolean;
  address?: StoredAddress | null;
};

/** Only an owned server-returned PROFILE_READY record may prefill an editor. */
export function profileFrom ( reply: ProfileReply ): CheckoutProfileValue | null {
  if ( String( reply.status || '' ) !== 'PROFILE_READY' ) return null;
  return {
    contactId: String( reply.contactId || '' ),
    name: String( reply.name || '' ),
    username: String( reply.username || '' ),
    firstName: String( reply.firstName || '' ),
    lastName: String( reply.lastName || '' ),
    email: String( reply.email || '' ),
    emailVerified: reply.emailVerified === true,
    companyName: String( reply.companyName || '' ),
    designation: String( reply.designation || '' ),
    phone: String( reply.phone || '' ),
    addressComplete: Boolean( reply.addressComplete ),
    address: reply.address || null,
  };
}

export type ProfileRead = { kind: 'ok'; reply: ProfileReply } | { kind: 'expired' } | { kind: 'failed' };

/** Read only: the authenticated server resolves the owner; no phone/id from the browser. */
export async function readCustomerProfile ( accessToken: string, signal?: AbortSignal ): Promise<ProfileRead> {
  try {
    const response = await fetch( PROFILE_READ_URL, {
      method: 'POST', cache: 'no-store', signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ accessToken }` },
      body: JSON.stringify( { action: 'profile' } ),
    } );
    if ( response.status === 401 ) return { kind: 'expired' };
    if ( !response.ok ) return { kind: 'failed' };
    const reply = await response.json() as ProfileReply | null;
    if ( !reply || ![ 'PROFILE_READY', 'PROFILE_REQUIRED' ].includes( String( reply.status ) ) ) return { kind: 'failed' };
    return { kind: 'ok', reply };
  } catch { return { kind: 'failed' }; }
}

/** Cart callers retain the existing nonthrowing readiness contract. */
export async function loadProfileStatus ( accessToken: string ): Promise<ProfileReply | null> {
  const result = await readCustomerProfile( accessToken );
  return result.kind === 'ok' ? result.reply : null;
}
