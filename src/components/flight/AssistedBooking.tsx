import React, { useState } from 'react';
import Radio from '../ui/Radio';
import { WHATSAPP_PHONES } from '../../config/constants';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { assistanceSummary } from './assistance';
import type { Offer } from './types';
import type { ShareSearch } from './share';

export default function AssistedBooking( { offer, search, reference, fare, close }: {
  offer: Offer; search: ShareSearch; reference?: string; fare: string; close: () => void;
} ) {
  const [ preference, setPreference ] = useState( 'This itinerary' );
  const summary = assistanceSummary( offer, search );
  return (
    <Modal isOpen onClose={ close } appearance="public" title="Request booking assistance">
      <form data-public-task-frame="idle" data-public-task-frame-inset="inside" onSubmit={ e => {
        e.preventDefault();
        const phone = WHATSAPP_PHONES.primary.display.replace( /\D/g, '' );
        const message = [ 'Please help me book this trip.', summary, 'Displayed fare ' + fare,
          ...( reference ? [ 'Flight search ID: ' + reference ] : [] ),
          'Preference — ' + preference, 'Assistance fee ₹899, excluding fares.' ].join( '\n' );
        window.location.assign( 'https://api.whatsapp.com/send?phone=' + phone + '&text=' + encodeURIComponent( message ) );
      } }>
        <p className="summary">{ summary }</p>
        { reference && <p className="reference"><strong>Flight search ID:</strong> { reference }</p> }
        <p>Displayed fare <strong>{ fare }</strong>. Fares and availability can change.</p>
        <fieldset>
          <legend>Flight preference</legend>
          { [ 'This itinerary', 'Similar flights on the same dates' ].map( choice =>
            <label key={ choice }><Radio name="preference" value={ choice } checked={ preference === choice }
              onChange={ () => setPreference( choice ) } /> { choice }</label> ) }
        </fieldset>
        <p><strong>Assistance fee ₹899</strong> excluding fares.</p>
        <p>Review and send your request in WhatsApp. No ticket is reserved and no payment is taken here.</p>
        <Button type="submit">Continue to WhatsApp</Button>
      </form>
      <style jsx>{`
        form{padding:16px}form,fieldset{display:grid;gap:12px;min-width:0}.reference{overflow-wrap:anywhere}
        p,fieldset{margin:0}fieldset{border:0;padding:0;gap:0}
        label{display:flex;align-items:center;gap:8px;min-height:44px}
        .summary{white-space:pre-line;overflow-wrap:anywhere;padding:16px;border-radius:16px;background:#f3fae9}
      `}</style>
    </Modal>
  );
}
