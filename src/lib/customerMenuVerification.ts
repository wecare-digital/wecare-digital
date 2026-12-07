import { getSession, restoreSession } from './customerAuth';
import { verifiedMenuReturn } from './customerMenuDestination';
import { safeLocalReturnPath } from './safeReturnPath';
import { profileFrom, readCustomerProfile } from './customerProfile';

/** A menu fast path, not an authorization boundary. Only a fresh successful
 * owned profile read can skip the Auth waypoint. Every failure uses Auth. */
export async function verifiedCustomerMenuHref ( authHref: string, signal: AbortSignal ): Promise<string> {
  try {
    const query = new URL( authHref, window.location.origin ).searchParams;
    const destination = verifiedMenuReturn( query, safeLocalReturnPath( query.get( 'return' ) ) );
    if ( !destination || signal.aborted ) return authHref;
    const session = await restoreSession();
    if ( !session || signal.aborted ) return authHref;
    const [ result, validation ] = await Promise.all( [
      readCustomerProfile( session.accessToken, signal ),
      import( '../components/CheckoutProfile' ),
    ] );
    if ( signal.aborted || getSession()?.accessToken !== session.accessToken || result.kind !== 'ok' ) return authHref;
    const profile = profileFrom( result.reply );
    return profile?.addressComplete && result.reply.profileComplete !== false && validation.checkoutDetailsComplete( profile )
      ? destination : authHref;
  } catch { return authHref; }
}
