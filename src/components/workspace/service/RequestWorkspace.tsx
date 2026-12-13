import Table from '../../ui/Table';
import Button from '../../ui/Button';
import Checkbox from '../../ui/Checkbox';
import React, { useState } from 'react';
import { API_BASE } from '../../../config/constants';
import { authFetch } from '../../../api/core';

import type { CustomerRequest, ServicePayment } from '../../orders/CustomerOrderRequests';
import type { Field } from '../../orders/RequestApplication';
import WebsiteDropDocsOrders from './WebsiteDropDocsOrders';
import RequestDropDocsIndex from './RequestDropDocsIndex';
import { useUserRole } from '../../../hooks/useUserRole';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { servicePaymentLabel } from '../../orders/CustomerOrderRequests';
import { isOrderNumber } from '../../../lib/paymentVocabulary';

type RecordView = {
  details: { reference: string; number: string; currency: string; total: string }[];
  requests: (CustomerRequest & {
    application?: { reference: string; form: Template; answers: (string | boolean)[] };
  })[];
  invoices: ServicePayment[];
  reference?: string;
  customerReference?: string;
  relatedRequests?: {reference: string; service: string; status: string; createdAt: number | null}[];
  relatedPayments?: {reference: string; order: string; currency: string; total: string; paidAt: number | null; service?: string}[];
  relatedIncomplete?: string[];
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
async function request<T>(body: object): Promise<T> {
  const result = await authFetch(API_BASE + '/ecommerce/checkout', {
    method: 'POST',
    cache: 'no-store',
    body: JSON.stringify({ action: 'staff-request', ...body }),
  });
  if (!result.ok) throw Error();
  return result.json();
}

function Documents({ compact }: { compact: boolean }) {
  const [rows, setRows] = useState<Upload[]>([]);
  const [cursor, setCursor] = useState<string | null>('');
  const [source, setSource] = useState('documents');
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
    <section>
      <h2>Drop Docs</h2>
      <RequestDropDocsIndex requestPath={compact ? '/ws/request' : '/workspace/request'} />
      <p>
        Website and WhatsApp records. Check upload reservations for files still processing. Verification alone
        does not grant access.
      </p>
      <select
        aria-label="Document source"
        disabled={message === 'Loading…'}
        value={source}
        onChange={(e) => {
          setSource(e.target.value);
          setRows([]);
          setCursor('');
          setMessage('');
        }}
      >
        <option value="documents">Drop Docs records</option>
        <option value="reservations">Website upload reservations</option>
      </select>
      <input
        aria-label="Filter loaded uploads"
        placeholder="Filter loaded records"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
      />
      {cursor !== null && (
        <Button disabled={message === 'Loading…'} onClick={load}>
          {cursor ? 'Load next page' : 'Load uploads'}
        </Button>
      )}
      <p role="status">{message}</p>
      <div style={{ overflowX: 'auto' }}>
        <Table<Upload>
          keyField="id"
          ariaLabel="Customer Drop Docs"
          appearance="workspace"
          data={rows.filter((r) => Object.values(r).join(' ').toLowerCase().includes(filter.toLowerCase()))}
          columns={[
            { key: 'source', header: 'Source', render: (r) => r.source || 'Website' },
            { key: 'customer', header: 'Customer' },
            {
              key: 'order',
              header: 'Order / request',
              render: (r) => [r.order, r.request].filter(Boolean).join(' · '),
            },
            { key: 'name', header: 'File' },
            { key: 'size', header: 'Bytes' },
            { key: 'id', header: 'Reference' },
            {
              key: 'created',
              header: 'Created',
              render: (r) => (r.created ? new Date(r.created * 1000).toLocaleString() : '—'),
            },
            { key: 'status', header: 'Status' },
            { key: 'payment', header: 'Payment attempt' },
          ]}
        />
      </div>
      <details>
        <summary>Verified website documents and review</summary>
        <WebsiteDropDocsOrders />
      </details>
    </section>
  );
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
                      <Checkbox
                        disabled={f.type === 'consent'}
                        checked={f.required || f.type === 'consent'}
                        onChange={(e) => change({ required: e.target.checked })}
                      />{' '}
                      Required
                    </label>
                    <Button
                      type="button"
                      onClick={() => edit({ fields: form.fields.filter((_, j) => j !== k) })}
                    >
                      Remove field
                    </Button>
                  </div>
                );
              })}
              <Button
                type="button"
                disabled={form.fields.length >= 20}
                onClick={() =>
                  edit({
                    fields: [...form.fields, { type: 'text', label: '', required: false, options: [] }],
                  })
                }
              >
                Add field
              </Button>
              <Button type="button" onClick={() => setForms(forms.filter((_, j) => j !== i))}>
                Remove form
              </Button>
            </fieldset>
          );
        })}
        <Button
          type="button"
          disabled={forms.length >= 3}
          onClick={() => setForms([...forms, { title: '', fields: [] }])}
        >
          Attach application form
        </Button>
        <Button type="submit" disabled={forms.some((f) => !f.fields.length)}>
          Publish response and freeze forms
        </Button>
        <p role="status">{message}</p>
      </fieldset>
    </form>
  );
}

function AdminRequestWorkspace({ compact }: { compact: boolean }) {
  const router = useRouter();
  const [order, setOrder] = useState('');
  const [record, setRecord] = useState<RecordView>();
  const [status, setStatus] = useState('');
  const [epoch, setEpoch] = useState(0);
  const generation = React.useRef(0);
  const currentOrder = router.query.order;
  React.useEffect(() => {
    if (!router.isReady || typeof currentOrder !== 'string' || !isOrderNumber(currentOrder)) return;
    generation.current++;
    setOrder(currentOrder); setRecord(undefined); setStatus('');
  }, [router.isReady, currentOrder]);
  React.useEffect(() => () => { generation.current++; }, []);
  const load = async () => {
    if (!isOrderNumber(order.trim().toUpperCase())) { setStatus('Enter a valid order number.'); return; }
    const ticket = ++generation.current;
    setRecord(undefined);
    setStatus('Loading…');
    try {
      const number = order.trim().toUpperCase();
      const next = await request<RecordView>({ op: 'read', order: number });
      if (generation.current !== ticket) return;
      setRecord(next);
      setEpoch(n => n + 1);
      setOrder(number);
      setStatus('');
    } catch {
      if (generation.current === ticket) setStatus('Order unavailable. Check the number and administrator access.');
    }
  };
  return (
    <section className="request-workspace" aria-label="Request management">
      <h1>Request</h1>
      <nav aria-label="Request operations"><Link href={compact ? '/ws/commerce' : '/workspace/commerce?view=orders'}>Orders</Link>{' · '}<Link href={compact ? '/ws/collect?view=vault' : '/workspace/vault'}>Vault files and publication</Link>{' · '}<Link href={compact ? '/ws/collect?view=log' : '/workspace/payments?view=ledger'}>Receipt records</Link></nav>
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
              generation.current++;
              setRecord(undefined);
              setOrder(e.target.value.toUpperCase());
            }}
          />
        </label>
        <Button type="submit" disabled={status === 'Loading…'}>
          Open order
        </Button>
      </form>
      <p role="status">{status}</p>
      {record && (
        <section key={epoch}>
          <h2>Receipt references</h2>
          <p>Order · <strong>{order}</strong>{record.customerReference ? ' · Customer ' + record.customerReference : ''}</p>
          <p>Original payment · {record.reference || 'Unavailable'}</p>
          {record.invoices.map((p) => (
            <p key={p.referenceId}>
              {servicePaymentLabel(p.sku, p.application)} · {p.referenceId} · {p.requestReference} · ₹{(p.amountPaise / 100).toFixed(2)}
            </p>
          ))}
          {record.details.map((d) => (
            <p key={d.reference}>
              Receipt {d.number} · {d.reference} · {d.currency} {d.total}
            </p>
          ))}
          {Boolean(record.relatedPayments?.length) && <Table keyField="reference" ariaLabel="Linked payments and receipts" appearance="workspace"
            data={record.relatedPayments!} columns={[
              {key:'service',header:'Service',render:row=>row.service || 'Linked purchase'},
              {key:'order',header:'Linked purchase'},
              {key:'reference',header:'Receipt reference'},
              {key:'total',header:'Amount',render:row => row.currency + ' ' + row.total},
              {key:'paidAt',header:'Paid',render:row => row.paidAt ? new Date(row.paidAt * 1000).toLocaleString('en-IN') : 'Not recorded'}
            ]} />}
          {Boolean(record.relatedRequests?.length) && <Table keyField="reference" ariaLabel="Order-linked review and referral requests" appearance="workspace"
            data={record.relatedRequests!} columns={[
              {key:'service',header:'Request',render:row => row.service === 'referral' ? 'Referral' : 'Leave Review'},
              {key:'reference',header:'Reference'},
              {key:'status',header:'Status'},
              {key:'createdAt',header:'Created',render:row => row.createdAt ? new Date(row.createdAt * 1000).toLocaleString('en-IN') : 'Not recorded'}
            ]} />}
          {Boolean(record.relatedIncomplete?.length) && <p role="status">Some linked records could not be loaded completely. Recent verified results are shown; use the original records in Orders or Collect for further review.</p>}
          <h2>Recent requests</h2>
          {!record.requests.length && <p>No recent requests found.</p>}
          {record.requests.map((r) => (
            <article key={r.reference}>
              <h3>
                {r.reference} · {r.status}
              </h3>
              {r.application && (
                <details>
                  <summary>
                    Paid application · {r.application.form.title} · {r.application.reference}
                  </summary>
                  <dl>
                    {r.application.form.fields.map((field, i) => (
                      <React.Fragment key={i}>
                        <dt>{field.label}</dt>
                        <dd>{String(r.application?.answers[i] ?? '')}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                </details>
              )}
              {r.updates.map((u) => (
                <blockquote key={u.id || u.postedAt}>
                  {u.text}
                  {u.forms?.map((f) => (
                    <p key={f.version}>
                      {f.title} · {f.version}
                    </p>
                  ))}
                  {u.fileId && <p>Vault · {u.fileId}</p>}
                </blockquote>
              ))}
              {r.active && <Reply order={order} reference={r.reference} reload={load} />}
            </article>
          ))}
        </section>
      )}
      <Documents compact={compact} />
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

/** Backend staff-request currently requires Admin + MFA. Do not mount the
 * privileged composer or document requests before the staff role is known. */
export default function RequestWorkspace({ compact = false }: { compact?: boolean }) {
  const { role, loading } = useUserRole();
  return <>{loading ? <p role="status">Checking staff access…</p> : role === 'Admin' ? <AdminRequestWorkspace compact={compact} />
      : <p role="alert">Custom application operations require administrator access.</p>}
  </>;
}
