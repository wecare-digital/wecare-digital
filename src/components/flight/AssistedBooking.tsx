import React, { useEffect, useRef, useState } from 'react';
import Radio from '../ui/Radio';
import { API_BASE, WHATSAPP_PHONES } from '../../config/constants';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import PublicNotice from '../public/PublicNotice';
import { restoreSession } from '../../lib/customerAuth';
import { withBrowserDeadline } from '../../lib/browserDeadline';
import { searchReference } from '../../lib/searchReference';
import ProductBuyBox from '../ProductBuyBox';
import ReferenceId from './ReferenceId';
import { assistanceSummary } from './assistance';
import type { Offer } from './types';
import type { ShareSearch } from './share';

export default function AssistedBooking( { offer, search, reference: rawReference, offerIndex, fare, close }: {
  offer: Offer; search: ShareSearch; reference?: string; offerIndex: number; fare: string; close: () => void;
} ) {
  const reference = searchReference( rawReference );
  const [ preference, setPreference ] = useState( 'This itinerary' );
  const [ requestId, setRequestId ] = useState( '' );
  const [ busy, setBusy ] = useState( false );
  const [ error, setError ] = useState( '' );
  const confirmation = useRef<HTMLParagraphElement>( null );
  // The submit button unmounts on success; move focus to the confirmation so keyboard and screen reader users keep their place.
  useEffect( () => { if ( requestId ) confirmation.current?.focus( { preventScroll: true } ); }, [ requestId ] );
  const summary = assistanceSummary( offer, search );
  const submit = async ( e: React.FormEvent ) => {
    e.preventDefault();
    if ( busy || !reference || offerIndex < 0 ) return;
    setBusy( true ); setError( '' );
    try {
      const session = await withBrowserDeadline( () => restoreSession(), 15000 );
      if ( !session ) { setError( 'Sign in again to request booking assistance.' ); return; }
      const reply = await withBrowserDeadline( async signal => {
        const response = await fetch( `${ API_BASE }/travel/booking-request`, { method: 'POST', cache: 'no-store', signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ session.accessToken }` },
          body: JSON.stringify( { flightSearchId: reference, offerIndex, preference } ) } );
        if ( !response.ok ) throw new Error( 'request' );
        return response.json();
      }, 15000 );
      const id = searchReference( reply.requestId );
      if ( !id || reply.flightSearchId !== reference ) throw new Error( 'confirmation' );
      setRequestId( id );
    } catch { setError( 'Could not confirm your request. Try again; the same selection will not create a duplicate.' ); }
    finally { setBusy( false ); }
  };
  const continueWhatsApp = () => {
    const phone = WHATSAPP_PHONES.primary.display.replace( /\D/g, '' );
    const message = [ 'Please help me book this trip.', summary, 'Displayed fare ' + fare,
      'Flight search ID: ' + reference, 'Booking request ID: ' + requestId,
      'Preference — ' + preference, 'Assistance fee ₹899, excluding fares.' ].join( '\n' );
    window.location.assign( 'https://api.whatsapp.com/send?phone=' + phone + '&text=' + encodeURIComponent( message ) );
  };
  return (
    <Modal isOpen onClose={ close } appearance="public" title="Request booking assistance">
      <form data-public-task-frame="idle" data-public-task-frame-inset="inside" onSubmit={ submit }>
        <p className="summary">{ summary }</p>
        <ReferenceId label="Flight search ID" value={ reference } />
        <p>Displayed fare <strong>{ fare }</strong>. Fares and availability can change.</p>
        <fieldset disabled={ busy || Boolean( requestId ) }>
          <legend>Flight preference</legend>
          { [ 'This itinerary', 'Similar flights on the same dates' ].map( choice =>
            <label key={ choice }><Radio name="preference" value={ choice } checked={ preference === choice }
              onChange={ () => setPreference( choice ) } /> { choice }</label> ) }
        </fieldset>
        <p><strong>Assistance fee ₹899</strong> excluding fares.</p>
        <p>No ticket is reserved and no payment is taken here.</p>
        { error && <PublicNotice mode="inline" tone="error" message={ error } /> }
        { requestId ? <><div role="status"><ReferenceId label="Booking request ID" value={ requestId } focusRef={ confirmation } /></div>
          <Button type="button" onClick={ continueWhatsApp }>Continue to WhatsApp</Button>
          { /* Existing catalogue checkout for the assistance fee; the server stays the price authority. */ }
          <ProductBuyBox slug="elsewhere-flight" offerNote="Assistance fee, excluding fares" /></>
          : <Button type="submit" disabled={ busy || !reference || offerIndex < 0 } loading={ busy }>Submit booking request</Button> }
      </form>
      <style jsx>{`
        form{padding:16px}form,fieldset{display:grid;gap:12px;min-width:0}form{max-width:100%;overflow-wrap:anywhere}
        p,fieldset{margin:0}fieldset{border:0;padding:0;gap:0}
        label{display:flex;align-items:center;gap:8px;min-height:44px}
        .summary{white-space:pre-line;overflow-wrap:anywhere;padding:16px;border-radius:16px;background:#f3fae9}
      `}</style>
    </Modal>
  );
}
