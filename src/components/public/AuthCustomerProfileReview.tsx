import React, { useEffect, useState } from 'react';
import CheckoutProfile, { checkoutDetailsComplete, type CheckoutProfileValue } from '../CheckoutProfile';
import { clearSession, getSession, restoreSession, restoreRejectedSession } from '../../lib/customerAuth';
import { profileFrom, readCustomerProfile } from '../../lib/customerProfile';
import PublicNotice from './PublicNotice';
import DataLoading from '../ui/DataLoading';
import { isOrderHistoryDestination } from '../../lib/customerMenuDestination';
import Button from '../ui/Button';
import { withBrowserDeadline } from '../../lib/browserDeadline';

type Props = { destination: string; skipComplete: boolean };
type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'expired' } | { kind: 'ready'; token: string; profile: CheckoutProfileValue | null };

/** Review only the current authenticated customer's details; no new auth,
 * browser-persisted profile, payment, request submission or recipient selection. */
export default function AuthCustomerProfileReview ( { destination, skipComplete }: Props ): React.ReactElement {
  const [ state, setState ] = useState<State>( { kind: 'loading' } );
  const [ revision, setRevision ] = useState( 0 );
  const [ notice, setNotice ] = useState( '' );
  useEffect( () => {
    const controller = typeof AbortController === 'function' ? new AbortController() : undefined;
    let cancelled = false;
    const live = () => !cancelled && !controller?.signal.aborted;
    const accountChanged = ( event: StorageEvent ) => {
      if ( event.key === 'wecare.customer.sessionHint' || event.key === null ) {
        cancelled = true; controller?.abort();
        setState( { kind: 'expired' } );
      }
    };
    window.addEventListener( 'storage', accountChanged );
    const load = async () => {
      try {
        let session = await restoreSession();
        if ( !live() ) return;
        if ( !session ) { setState( { kind: 'expired' } ); return; }
        // Read-only history does not need delivery details. Orders independently
        // verifies the session and authorizes every history request server-side.
        if ( isOrderHistoryDestination( destination ) && getSession()?.accessToken === session.accessToken ) {
          window.location.replace( destination );
          return;
        }
        let result = await withBrowserDeadline( signal => readCustomerProfile( session!.accessToken, signal ), 15000, controller?.signal );
        if ( !live() ) return;
        if ( result.kind === 'expired' ) {
          session = await restoreRejectedSession( session.accessToken );
          if ( !live() ) return;
          if ( !session ) { setState( { kind: 'expired' } ); return; }
          result = await withBrowserDeadline( signal => readCustomerProfile( session!.accessToken, signal ), 15000, controller?.signal );
        }
        if ( !live() ) return;
        if ( result.kind !== 'ok' ) { setState( { kind: result.kind } ); return; }
        if ( getSession()?.accessToken !== session.accessToken ) { setState( { kind: 'expired' } ); return; }
        const profile = profileFrom( result.reply );
        // A complete profile is never shown as a form again; it changes only through Subscribe.
        if ( profile?.addressComplete && result.reply.profileComplete !== false && checkoutDetailsComplete( profile ) ) {
          window.location.replace( destination );
          return;
        }
        setState( { kind: 'ready', token: session.accessToken, profile } );
      } catch { if ( live() ) setState( { kind: 'failed' } ); }
    };
    void load();
    return () => { cancelled = true; controller?.abort(); window.removeEventListener( 'storage', accountChanged ); };
  }, [ destination, revision, skipComplete ] );
  if ( state.kind === 'loading' ) return <div data-public-task-frame="checking"><DataLoading label="Loading customer details…" /></div>;
  if ( state.kind === 'expired' ) return <>
    <PublicNotice mode="inline" tone="error" message="Your sign-in has expired. Sign in again to continue." />
    <div className="auth-actions"><Button variant="primary" className="auth-action auth-primary" onClick={ () => { clearSession(); window.location.reload(); } }>Sign in again</Button></div>
  </>;
  if ( state.kind === 'failed' ) return <>
    <PublicNotice mode="inline" tone="error" message="We could not load your customer details. Try again." />
    <div className="auth-actions"><Button variant="primary" className="auth-action auth-primary" onClick={ () => { setNotice( '' ); setState( { kind: 'loading' } ); setRevision( n => n + 1 ); } }>Try again</Button></div>
  </>;
  return <>
    <CheckoutProfile key={ revision } accessToken={ state.token } initial={ state.profile ?? undefined } mode="create"
      requireAllDetails patchOptionalDetails regionLabel="Customer details" saveLabel="Save & continue"
      onSessionExpired={ () => setState( { kind: 'expired' } ) }
      onReady={ next => {
        if ( getSession()?.accessToken !== state.token ) { setState( { kind: 'expired' } ); return; }
        if ( !next.addressComplete || !checkoutDetailsComplete( next ) ) {
          setNotice( 'Check and complete your customer details before continuing.' ); return;
        }
        window.location.replace( destination );
      } } />
    { notice && <PublicNotice mode="inline" tone="error" message={ notice } /> }
  </>;
}
