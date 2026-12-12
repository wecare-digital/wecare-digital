import React, { useState } from 'react';
import { API_BASE } from '../../../config/constants';
import { authFetch } from '../../../api/core';

import type { CustomerRequest, ServicePayment } from '../../orders/CustomerOrderRequests';
import type { Field } from '../../orders/RequestApplication';
import { isOrderNumber } from '../../../lib/paymentVocabulary';

type RecordView = {
  details: { reference: string; number: string; currency: string; total: string }[];
  requests: CustomerRequest[];
  invoices: ServicePayment[];
  reference?: string;
};
type Upload = {
  order: string;
  name: string;
  id: string;
  created?: number;
  status: string;
  payment: string;
  source?: string;
  customer?: string;
  request?: string;
  size?: number;
};
type Template = { title: string; fields: Field[] };
type ApplicationState = { assignmentId: string; state: 'assigned' | 'draft' | 'quote_ready'; revision: number; quote?: { totalPaise: number; expiresAt: number; quoteId: string } | null; paymentEnabled: false };
async function request<T>(body: object): Promise<T> {
  const result = await authFetch(API_BASE + '/ecommerce/checkout', {
    method: 'POST',
    cache: 'no-store',
    body: JSON.stringify({ action: 'staff-request', ...body }),
  });
  if (!result.ok) throw Error();
  return result.json();
}

export function UploadReservations() {
  const [rows, setRows] = useState<Upload[]>([]);
  const [cursor, setCursor] = useState<string | null>('');
  const source = 'reservations';
  const [filter, setFilter] = useState('');
  const [message, setMessage] = useState('');
  const load = async () => {
    setMessage('Loading…');
    try {
      const page = await request<{ rows: Upload[]; cursor: string | null }>({
        op: 'uploads',
        cursor,
        source,
      });
      setRows((old) => Array.from(new Map([...page.rows, ...old].map((r) => [r.id, r])).values()));
      setCursor(page.cursor);
      setMessage(page.cursor ? 'More records available.' : 'End of records.');
    } catch {
      setMessage('Unable to load uploads. Check administrator access.');
    }
  };
  return (
    <section className="request-workspace" aria-label="Website upload reservations">
      <h2>Website upload reservations</h2>
      <p>
        Metadata from upload reservations, including files awaiting security verification and expired reservations. Verification alone does not grant access. These are not proof of payment or file availability.
      </p>
      <input
        aria-label="Filter loaded uploads"
        placeholder="Filter loaded records"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {cursor !== null && (
        <button disabled={message === 'Loading…'} onClick={load}>
          {cursor ? 'Load next page' : 'Load uploads'}
        </button>
      )}
      <p role="status">{message}</p>
      <div style={{ overflowX: 'auto' }}>
        <table>
          <thead>
            <tr>
              {[
                'Source',
                'Customer',
                'Order / request',
                'File',
                'Bytes',
                'Reference',
                'Created',
                'Status',
                'Payment attempt',
              ].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => Object.values(r).join(' ').toLowerCase().includes(filter.toLowerCase()))
              .map((r) => (
                <tr key={r.id}>
                  <td>{r.source || 'Website'}</td>
                  <td>{r.customer}</td>
                  <td>
                    {r.order} {r.request}
                  </td>
                  <td>{r.name}</td>
                  <td>{r.size}</td>
                  <td>{r.id}</td>
                  <td>{r.created ? new Date(r.created * 1000).toLocaleString() : '—'}</td>
                  <td>{r.status}</td>
                  <td>{r.payment || '—'}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function ApplicationStatus({order, reference, response, version}: {order: string; reference: string; response: string; version: string}) {
  const [state, setState] = useState<ApplicationState>();
  const [message, setMessage] = useState('');
  const inspect = async () => {
    setMessage('Checking…'); setState(undefined);
    try { const result = await request<ApplicationState>({op:'application-state', order, reference, response, version});
      if (result.paymentEnabled !== false) throw Error('Unexpected payment contract');
      setState(result); setMessage('');
    } catch { setMessage('Application state unavailable.'); }
  };
  return <div><button type="button" disabled={message === 'Checking…'} onClick={inspect}>Check application status</button>
    {state && <p>{state.state === 'quote_ready' ? 'Quote ready' : state.state === 'draft' ? 'Draft saved' : 'Assigned'} · Revision {state.revision}{state.quote && ' · ₹' + (state.quote.totalPaise / 100).toFixed(2)} · Payment disabled</p>}
    <p role="status">{message}</p></div>;
}

function Reply({ order, reference, reload }: { order: string; reference: string; reload: () => void }) {
  const [forms, setForms] = useState<Template[]>([]);
  const [message, setMessage] = useState('');
  const id = React.useRef('');
  const publish = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    id.current ||= crypto.randomUUID();
    setMessage('Publishing…');
    try {
      await request({
        op: 'publish',
        order,
        reference,
        response: id.current,
        text: data.get('reply'),
        fileId: data.get('vault'),
        forms,
      });
      setMessage('Published');
      reload();
    } catch {
      setMessage(
        'Publication unconfirmed. Check the order and Vault file, then retry unchanged or reload to verify.',
      );
    }
  };
  return (
    <form onSubmit={publish}>
      <fieldset disabled={message === 'Publishing…' || message === 'Published'}>
        <legend>Publish a response</legend>
        <label>
          Customer-visible response
          <textarea name="reply" maxLength={500} required />
        </label>
        <label>
          Existing customer Vault file ID (optional)
          <input name="vault" />
        </label>
        <p>
          Existing Vault access terms apply.{' '}
          <a href="/workspace/payments?view=vault" target="_blank" rel="noreferrer">
            Manage Vault files
          </a>
        </p>
        {forms.map((form, i) => {
          const edit = (patch: Partial<Template>) =>
            setForms(forms.map((v, j) => (i === j ? { ...v, ...patch } : v)));
          return (
            <fieldset key={i}>
              <legend>Application {i + 1}</legend>
              <input
                required
                placeholder="Form title"
                aria-label="Form title"
                value={form.title}
                onChange={(e) => edit({ title: e.target.value })}
              />
              {form.fields.map((f, k) => {
                const change = (patch: Partial<Field>) =>
                  edit({ fields: form.fields.map((v, j) => (k === j ? { ...v, ...patch } : v)) });
                return (
                  <div key={k}>
                    <input
                      required
                      placeholder="Question"
                      aria-label="Question"
                      value={f.label}
                      onChange={(e) => change({ label: e.target.value })}
                    />
                    <select
                      aria-label="Field type"
                      value={f.type}
                      onChange={(e) => change({ type: e.target.value })}
                    >
                      {[
                        'text',
                        'textarea',
                        'date',
                        'number',
                        'select',
                        'radio',
                        'document',
                        'checkbox',
                        'consent',
                      ].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                    {['select', 'radio'].includes(f.type) && (
                      <input
                        required
                        aria-label="Comma-separated choices"
                        placeholder="Separate choices with commas"
                        value={f.options.join(',')}
                        onChange={(e) => change({ options: e.target.value.split(',') })}
                      />
                    )}
                    <label>
                      <input
                        type="checkbox"
                        disabled={f.type === 'consent'}
                        checked={f.required || f.type === 'consent'}
                        onChange={(e) => change({ required: e.target.checked })}
                      />{' '}
                      Required
                    </label>
                    <button
                      type="button"
                      onClick={() => edit({ fields: form.fields.filter((_, j) => j !== k) })}
                    >
                      Remove field
                    </button>
                  </div>
                );
              })}
              <button
                type="button"
                disabled={form.fields.length >= 20}
                onClick={() =>
                  edit({
                    fields: [...form.fields, { type: 'text', label: '', required: false, options: [] }],
                  })
                }
              >
                Add field
              </button>
              <button type="button" onClick={() => setForms(forms.filter((_, j) => j !== i))}>
                Remove form
              </button>
            </fieldset>
          );
        })}
        <button
          type="button"
          disabled={forms.length >= 3}
          onClick={() => setForms([...forms, { title: '', fields: [] }])}
        >
          Attach application form
        </button>
        <button disabled={forms.some((f) => !f.fields.length)}>Publish response and freeze forms</button>
        <p role="status">{message}</p>
      </fieldset>
    </form>
  );
}

export default function RequestApplicationWorkbench() {
  const [order, setOrder] = useState('');
  const [record, setRecord] = useState<RecordView>();
  const [status, setStatus] = useState('');
  const load = async () => {
    if (!isOrderNumber(order.trim().toUpperCase())) { setStatus('Enter a valid order number.'); return; }
    setRecord(undefined);
    setStatus('Loading…');
    try {
      const number = order.trim().toUpperCase();
      const result = await request<RecordView>({ op: 'read', order: number });
      setOrder(number);
      setRecord(result);
      setStatus('');
    } catch {
      setStatus('Order unavailable. Check the number and administrator access.');
    }
  };
  return (
    <section className="request-workspace" aria-label="Order response and application workbench">
      <h2>Order responses & custom applications</h2>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void load();
        }}
      >
        <label>
          Order number{' '}
          <input
            required
            placeholder="WD-ORD-…"
            value={order}
            disabled={status === 'Loading…'}
            onChange={(e) => {
              setRecord(undefined);
              setOrder(e.target.value.toUpperCase());
            }}
          />
        </label>
        <button disabled={status === 'Loading…'}>Open order</button>
      </form>
      <p role="status">{status}</p>
      {record && (
        <section>
          <h2>Invoice references</h2>
          <p>Order · {record.reference || 'Unavailable'}</p>
          {record.invoices.map((p) => (
            <p key={p.referenceId}>
              {p.referenceId} · {p.requestReference} · ₹{(p.amountPaise / 100).toFixed(2)}
            </p>
          ))}
          {record.details.map((d) => (
            <p key={d.reference}>
              Invoice {d.number} · {d.reference} · {d.currency} {d.total}
            </p>
          ))}
          <h2>Recent requests</h2>
          {!record.requests.length && <p>No recent requests found.</p>}
          {record.requests.map((r) => (
            <article key={r.reference}>
              <h3>
                {r.reference} · {r.status}
              </h3>
              {r.updates.map((u) => (
                <blockquote key={u.id || u.postedAt}>
                  {u.text}
                  {u.forms?.map((f) => (
                    <div key={f.version}><p>{f.title} · {f.version.slice(0, 8)}</p>
                      {u.id && <ApplicationStatus order={order} reference={r.reference} response={u.id} version={f.version} />}
                    </div>
                  ))}
                  {u.fileId && <p>Vault · {u.fileId}</p>}
                </blockquote>
              ))}
              {r.active && <Reply order={order} reference={r.reference} reload={load} />}
            </article>
          ))}
        </section>
      )}
      <style jsx global>{`
        .request-workspace {
          max-width: 1080px;
          margin: auto;
          padding: 24px;
          overflow-wrap: anywhere;
        }
        .request-workspace :is(section, article, fieldset) {
          margin: 20px 0;
          padding: 16px;
          border: 1px solid #bdcfc5;
          border-radius: 12px;
          min-width: 0;
        }
        .request-workspace :is(input, textarea, select, button) {
          padding: 10px;
          margin: 5px;
          max-width: 95%;
          border: 1px solid #80958b;
          border-radius: 8px;
          font: inherit;
        }
        .request-workspace textarea {
          display: block;
          width: 95%;
          min-height: 90px;
        }
        .request-workspace button {
          background: #164535;
          color: white;
          cursor: pointer;
        }
        .request-workspace button:disabled {
          opacity: 0.5;
        }
        .request-workspace :is(th, td) {
          padding: 10px;
          text-align: left;
          border-bottom: 1px solid #bdcfc5;
          min-width: 125px;
        }
      `}</style>
    </section>
  );
}
