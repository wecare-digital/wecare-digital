import React, { useEffect, useRef, useState } from 'react';
import Radio from './ui/Radio';
import Button from './ui/Button';
import Modal from './ui/Modal';
import PublicNotice from './public/PublicNotice';
import ReferenceId from './flight/ReferenceId';
import { API_BASE } from '../config/constants';
import { restoreSession } from '../lib/customerAuth';
import { withBrowserDeadline } from '../lib/browserDeadline';
import { searchReference } from '../lib/searchReference';
import type { Activity } from '../lib/activityContent';
/** Must match ACTIVITY_PREFERENCES in the shared travel ledger; the server rejects anything else. */
export const ACTIVITY_PREFERENCES = [ 'Arrange this activity for me', 'Suggest similar activities' ] as const;
/** Signed-in request for help with one activity from an owned search. Nothing is booked or paid here. */
export default function ActivityRequest( { activity, searchId, close }: { activity: Activity; searchId: string; close: () => void } ) {
  const reference = searchReference( searchId );
  const [ preference, setPreference ] = useState<string>( ACTIVITY_PREFERENCES[ 0 ] );
  const [ requestId, setRequestId ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const [ error, setError ] = useState( '' );
  const confirmation = useRef<HTMLParagraphElement>( null );
  useEffect( () => { if ( requestId ) confirmation.current?.focus( { preventScroll: true } ); }, [ requestId ] );
  const submit = async ( event: React.FormEvent ) => {
    event.preventDefault();
    if ( busy || !reference ) return;
    setBusy( true ); setError( '' );
    try {
      const session = await withBrowserDeadline( () => restoreSession(), 15000 );
      if ( !session ) { setError( 'Sign in again to send this request.' ); return; }
      const reply = await withBrowserDeadline( async signal => {
        const response = await fetch( `${ API_BASE }/travel/activities/request`, { method: 'POST', cache: 'no-store', signal,
          headers: { 'Content-Type': 'application/json', 'X-Wecare-Client': 'activities', Authorization: `Bearer ${ session.accessToken }` },
          body: JSON.stringify( { activitySearchId: reference, productId: activity.productId, preference } ) } );
        if ( !response.ok ) throw new Error( 'request' );
        return response.json();
      }, 15000 );
      const id = searchReference( reply.requestId );
      if ( !id || reply.activitySearchId !== reference ) throw new Error( 'confirmation' );
      setRequestId( id );
    } catch { setError( 'Could not confirm your request. Try again; the same choice will not create a duplicate.' ); }
    finally { setBusy( false ); }
  };
  return (
    <Modal isOpen onClose={ close } appearance="public" title="Ask us to arrange an activity">
      <form data-public-task-frame="idle" data-public-task-frame-inset="inside" onSubmit={ submit }>
        <p className="summary">{ activity.title || 'Activity' }</p>
        <ReferenceId label="Activity search ID" value={ reference } />
        <fieldset disabled={ busy || Boolean( requestId ) }>
          <legend>What would you like?</legend>
          { ACTIVITY_PREFERENCES.map( choice =>
            <label key={ choice }><Radio name="preference" value={ choice } checked={ preference === choice }
              onChange={ () => setPreference( choice ) } /> { choice }</label> ) }
        </fieldset>
        <p>Prices and availability are confirmed with the provider. No booking is made and no payment is taken here.</p>
        { error && <PublicNotice mode="inline" tone="error" message={ error } /> }
        { requestId
          ? <div role="status"><ReferenceId label="Request ID" value={ requestId } focusRef={ confirmation } /></div>
          : <Button type="submit" disabled={ busy || !reference } loading={ busy }>Send request</Button> }
      </form>
      <style jsx>{`
        form{padding:16px}form,fieldset{display:grid;gap:12px;min-width:0}form{max-width:100%;overflow-wrap:anywhere}
        p,fieldset{margin:0}fieldset{border:0;padding:0;gap:0}
        label{display:flex;align-items:center;gap:8px;min-height:44px}
        .summary{font-weight:600;overflow-wrap:anywhere}
      `}</style>
    </Modal>
  );
}
