/**
 * Contact Message Composer
 * Send WhatsApp contact card messages (vCard format).
 * Per WhatsApp Cloud API: POST /messages with type=contacts
 */
import React, { useState } from 'react';
import * as api from '../api/client';
import Select, { type SelectOption } from './ui/Select';

import Button from './ui/Button';
/* The three phone types, hoisted. Same order, same values, same visible text. */
const PHONE_TYPE_OPTIONS: SelectOption[] = [
  { value: 'CELL', label: 'Cell' },
  { value: 'WORK', label: 'Work' },
  { value: 'HOME', label: 'Home' },
];

/* LAYOUT ONLY - it sits in a flex row beside a flex-1 phone input. */
const PHONE_TYPE_SELECT_STYLE: React.CSSProperties = { flex: '0 0 110px' };

interface ContactMessageComposerProps {
  contactId: string;
  phoneNumberId: string;
  recipientBsuid?: string;
  onClose: () => void;
  onSent: () => void;
  onError: (msg: string) => void;
}

interface ContactCard {
  name: { formatted_name: string; first_name: string; last_name: string };
  phones: { phone: string; type: string }[];
  emails: { email: string; type: string }[];
  org?: { company: string; title: string };
}

const ContactMessageComposer: React.FC<ContactMessageComposerProps> = ({
  contactId, phoneNumberId, recipientBsuid, onClose, onSent, onError,
}) => {
  const [sending, setSending] = useState(false);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [phoneType, setPhoneType] = useState('CELL');
  const [email, setEmail] = useState('');
  const [company, setCompany] = useState('');
  const [title, setTitle] = useState('');

  const handleSend = async () => {
    if (!firstName.trim()) { onError('First name is required'); return; }
    if (!phone.trim()) { onError('Phone number is required'); return; }
    setSending(true);
    try {
      const contact: ContactCard = {
        name: {
          formatted_name: `${firstName} ${lastName}`.trim(),
          first_name: firstName.trim(),
          last_name: lastName.trim(),
        },
        phones: [{ phone: phone.trim(), type: phoneType }],
        emails: email ? [{ email: email.trim(), type: 'WORK' }] : [],
      };
      if (company) contact.org = { company, title };
      const content = JSON.stringify({ _type: 'contacts', contacts: [contact] });
      await api.sendWhatsAppMessage({
        contactId, phoneNumberId, content,
        recipientBsuid: recipientBsuid || undefined,
      });
      onSent();
    } catch (e: any) {
      onError(e?.message || 'Failed to send contact');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="p-4 border rounded-lg bg-white shadow-sm space-y-3">
      <div className="flex justify-between items-center">
        <h3 className="font-medium text-sm">Send Contact Card</h3>
        <Button variant="ghost" iconOnly icon="close" ariaLabel="Close" onClick={onClose} />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <label data-public-integrated-field=""><span>First name *</span>
          <input data-public-ui="" data-public-neutral-placeholder="" placeholder="First name" value={firstName} onChange={e => setFirstName(e.target.value)} />
        </label>
        <label data-public-integrated-field=""><span>Last name</span>
          <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Last name" value={lastName} onChange={e => setLastName(e.target.value)} />
        </label>
      </div>
      <div className="flex gap-2">
        <label data-public-integrated-field="" className="flex-1"><span>Phone number *</span>
          <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Phone number" value={phone} onChange={e => setPhone(e.target.value)} />
        </label>
        <Select label="Phone type" value={phoneType} onChange={v => setPhoneType(v)}
          options={PHONE_TYPE_OPTIONS} style={PHONE_TYPE_SELECT_STYLE} />
      </div>
      <label data-public-integrated-field=""><span>Email (optional)</span>
        <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label data-public-integrated-field=""><span>Company</span>
          <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Company" value={company} onChange={e => setCompany(e.target.value)} />
        </label>
        <label data-public-integrated-field=""><span>Job title</span>
          <input data-public-ui="" data-public-neutral-placeholder="" placeholder="Job title" value={title} onChange={e => setTitle(e.target.value)} />
        </label>
      </div>
      <Button variant="secondary" glyph={ false } onClick={handleSend} disabled={sending}
        className="w-full">
        {sending ? 'Sending...' : 'Send Contact'}
      </Button>
    </div>
  );
};

export default ContactMessageComposer;
