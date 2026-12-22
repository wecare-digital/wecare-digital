import { getSession, restoreRejectedSession, restoreSession } from './customerAuth';
import { profileFrom, readCustomerProfile } from './customerProfile';
import { checkoutDetailsComplete } from '../components/CheckoutProfile';
import { withBrowserDeadline } from './browserDeadline';

export type CustomerSearchAccess = { kind: 'ready'; accessToken: string } | { kind: 'auth' } | { kind: 'failed' };

/** The same profile completeness rule used by the public auth review. No profile data is stored. */
export async function customerSearchAccess(): Promise<CustomerSearchAccess> {
  try {
    let session = await withBrowserDeadline( () => restoreSession(), 15000 );
    if ( !session ) return { kind: 'auth' };
    let result = await readCustomerProfile( session.accessToken );
    if ( result.kind === 'expired' ) {
      session = await withBrowserDeadline( () => restoreRejectedSession( session!.accessToken ), 15000 );
      if ( !session ) return { kind: 'auth' };
      result = await readCustomerProfile( session.accessToken );
    }
    if ( result.kind === 'expired' || getSession()?.accessToken !== session.accessToken ) return { kind: 'auth' };
    if ( result.kind !== 'ok' ) return { kind: 'failed' };
    const profile = profileFrom( result.reply );
    if ( !profile?.addressComplete || result.reply.profileComplete === false || !checkoutDetailsComplete( profile ) ) return { kind: 'auth' };
    return { kind: 'ready', accessToken: session.accessToken };
  } catch { return { kind: 'failed' }; }
}
