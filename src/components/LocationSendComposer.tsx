/**
 * Location Send Composer
 * Send WhatsApp location messages with lat/lng, name, and address.
 * Per WhatsApp Cloud API: POST /messages with type=location
 */
import React, { useState } from 'react';
import * as api from '../api/client';

import Button from './ui/Button';
interface LocationSendComposerProps {
  contactId: string;
  phoneNumberId: string;
  recipientBsuid?: string;
  onClose: () => void;
  onSent: () => void;
  onError: (msg: string) => void;
}

const LocationSendComposer: React.FC<LocationSendComposerProps> = ({
  contactId, phoneNumberId, recipientBsuid, onClose, onSent, onError,
}) => {
  const [sending, setSending] = useState(false);
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');

  const handleSend = async () => {
    const lat = parseFloat(latitude);
    const lng = parseFloat(longitude);
    if (isNaN(lat) || isNaN(lng)) { onError('Valid latitude and longitude are required'); return; }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) { onError('Coordinates out of range'); return; }
    setSending(true);
    try {
      const content = JSON.stringify({ _type: 'location', latitude: lat, longitude: lng, name, address });
      await api.sendWhatsAppMessage({
        contactId, phoneNumberId, content,
        recipientBsuid: recipientBsuid || undefined,
      });
      onSent();
    } catch (e: any) {
      onError(e?.message || 'Failed to send location');
    } finally {
      setSending(false);
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) { onError('Geolocation not supported'); return; }
    navigator.geolocation.getCurrentPosition(
      pos => { setLatitude(String(pos.coords.latitude)); setLongitude(String(pos.coords.longitude)); },
      () => onError('Could not get your location'),
    );
  };

  return (
    <div className="p-4 border rounded-lg bg-white shadow-sm space-y-3">
      <div className="flex justify-between items-center">
        <h3 className="font-medium text-sm">Send Location</h3>
        <Button variant="ghost" iconOnly icon="close" ariaLabel="Close" onClick={onClose} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label data-public-integrated-field=""><span>Latitude *</span>
          <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Latitude" value={latitude} onChange={e => setLatitude(e.target.value)} type="number" step="any" />
        </label>
        <label data-public-integrated-field=""><span>Longitude *</span>
          <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Longitude" value={longitude} onChange={e => setLongitude(e.target.value)} type="number" step="any" />
        </label>
      </div>
      <Button variant="ghost" size="sm" onClick={handleUseMyLocation}>📍 Use my location</Button>
      <label data-public-integrated-field=""><span>Location name (optional)</span>
        <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Location name" value={name} onChange={e => setName(e.target.value)} />
      </label>
      <label data-public-integrated-field=""><span>Address (optional)</span>
        <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Address" value={address} onChange={e => setAddress(e.target.value)} />
      </label>
      <Button variant="primary" onClick={handleSend} disabled={sending}>
        {sending ? 'Sending...' : 'Send Location'}
      </Button>
    </div>
  );
};

export default LocationSendComposer;
