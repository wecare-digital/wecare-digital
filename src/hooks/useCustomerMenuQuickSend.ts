/**
 * Fast explicit-click path for the non-payment customer WhatsApp menu actions.
 *
 * If a customer already has a live access token, do not navigate to /orders/
 * just to send the invitation. On a missing/expired token, preserve the
 * selected website form and go directly to Auth if needed. This path never retries or sends
 * from a URL, page view, prefetch or background effect.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

import { customerMenuNotice } from '../lib/customerMenuNotices';
import { useOptionalPublicToast } from '../components/public/PublicToastProvider';
import { sendCustomerMenuAction, takeCustomerMenuAction } from '../lib/customerMenuActions';
import { requestHref, requestSignInHref } from '../lib/orderActionRoute';
import type { CustomerMenuAction } from '../lib/customerMenuActions';

// Header and Stay connected can coexist in one tree. A second tap anywhere
// on that tree must not send a second Meta invitation while one is in flight.
let quickSendInFlight = false;

export function useCustomerMenuQuickSend () {
  const publicNotice = useOptionalPublicToast();
  // Confirmed outcome shown by the caller beside the triggering control when
  // no public notice region is mounted (polite status, never role=alert).
  const [ notice, setNotice ] = useState( '' );
  const [ error, setError ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const mounted = useRef( false );

  useEffect( () => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, [] );

  const dismissError = useCallback( () => { setError( '' ); setNotice( '' ); }, [] );

  const start = useCallback( ( action: CustomerMenuAction ): boolean => {
    // Contribute initiates payment and must remain on the exact Orders/Commerce
    // route with its existing amount, consent and reconciliation rules.
    if ( action === 'contribute' || typeof window === 'undefined' ) return false;
    if ( quickSendInFlight ) return true;
    quickSendInFlight = true;
    setBusy( true );
    setError( '' );
    setNotice( '' );

    void ( async () => {
      try {
        // Dynamic import keeps customer Cognito/auth code out of every public
        // page's initial JS. Only this real click can load the helper.
        const { getSession, restoreSession, clearSession } = await import( '../lib/customerAuth' );
        const session = getSession();
        const selection = { action };
        if ( !session ) {
          // A persisted sign-in may be valid even after a full page load. Do
          // not extend the existing direct-send boundary to restored sessions:
          // continue to the selected website form, without an intermediate Orders page.
          const restored = await restoreSession().catch( () => null );
          if ( !mounted.current ) return;
          void takeCustomerMenuAction();
          window.location.assign( restored ? requestHref( selection ) : requestSignInHref( selection ) );
          return;
        }
        // A newer direct click supersedes any previously queued but unsent
        // one-use menu intent from an interrupted navigation in this tab.
        // Otherwise opening Orders later could unexpectedly send the old one.
        void takeCustomerMenuAction();
        const outcome = await sendCustomerMenuAction( action, session.accessToken );
        if ( !mounted.current ) return;
        if ( outcome.kind === 'expired' ) {
          // A 401 is a definitive *authorization refusal*, not Meta acceptance.
          // Clear the unusable token BEFORE the direct Auth handoff. No
          // automatic retry or replay of the failed invitation.
          clearSession();
          void takeCustomerMenuAction();
          window.location.assign( requestSignInHref( selection ) );
          return;
        }
        if ( outcome.kind === 'accepted' ) {
          // Accepted by Meta is not delivered, read, or Flow completed.
          // Keep confirmed outcomes visible through the existing in-flow region.
          if ( publicNotice ) publicNotice.showToast( 'whatsappAccepted' );
          else setNotice( customerMenuNotice( 'accepted' ).message );
          return;
        }
        // Ambiguous and blocked results remain visible until dismissal;
        // WhatsApp failures are never self-clearing success-style notices.
        setError( customerMenuNotice( outcome.kind ).message );
      } catch {
        if ( mounted.current ) {
          setError( customerMenuNotice( 'failed' ).message );
        }
      } finally {
        quickSendInFlight = false;
        if ( mounted.current ) setBusy( false );
      }
    } )();
    return true;
  }, [ publicNotice ] );

  return { start, error, notice, busy, dismissError };
}
