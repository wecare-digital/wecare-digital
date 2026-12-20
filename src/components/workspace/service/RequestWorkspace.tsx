import Table from '../../ui/Table';
import Button from '../../ui/Button';
import Select from '../../ui/Select';
import Checkbox from '../../ui/Checkbox';
import WorkspaceSearchField from '../../ui/WorkspaceSearchField';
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
import { servicePaymentLabel, vaultAttachmentIds } from '../../orders/CustomerOrderRequests';
import { isOrderNumber } from '../../../lib/paymentVocabulary';

type RecordView = {
  details: { reference: string; number: string; currency: string; total: string }[];
  requests: (CustomerRequest & {
    application?: { reference: string; form: Template; answers: (string | boolean)[] };
    audit?: {response:string;postedAt:number;actor:string;forms:string[];files:string[]}[];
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
type Template = { title: string; fields: Field[]; version?: string };
type TemplateEntry = {form:Template;createdAt:number;createdBy:string};
type DirectoryCursor = {index:number;submissionId:string};
type DirectoryRow = {reference:string;service:string;canRespond:boolean;order:string;customer:string;status:string;createdAt:number|null};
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
    <section aria-busy={message === 'Loading…'}>
      <h2>Drop Docs</h2>
      <RequestDropDocsIndex requestPath={compact ? '/ws/request' : '/ws/operations/request'} />
      <p>
        Website and WhatsApp records. Check upload reservations for files still processing. Verification alone
        does not grant access.
      </p>
      <Select
        ariaLabel="Document source"
        disabled={message === 'Loading…'}
        value={source}
        onChange={(v) => {
          setSource(v);
          setRows([]);
          setCursor('');
          setMessage('');
        }}
        options={[
          { value: 'documents', label: 'Drop Docs records' },
          { value: 'reservations', label: 'Website upload reservations' },
        ]}
      />
      <WorkspaceSearchField label="Filter loaded uploads" placeholder="Filter loaded records" value={filter} onChange={setFilter} />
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

function RequestDirectory({open}: {open:(row:DirectoryRow)=>void}) {
  const [rows,setRows]=useState<DirectoryRow[]>([]);
  const [cursor,setCursor]=useState<DirectoryCursor | null | ''>('');
  const [busy,setBusy]=useState(false);
  const [status,setStatus]=useState('');
  const [filter,setFilter]=useState('');
  const flight=React.useRef(false);
  const load=async()=>{
    if(flight.current || cursor===null)return;
    flight.current=true;setBusy(true);setStatus('');
    try {
      const page=await request<{rows:DirectoryRow[];cursor:DirectoryCursor|null;flow:string}>({op:'directory',cursor});
      setRows(old=>[...new Map([...old,...page.rows].map(row=>[row.reference,row])).values()]);
      setCursor(page.cursor);setStatus(page.cursor?'More history available.':'End of request history.');
    }catch{setStatus('Request history unavailable. Try again.');}
    finally{flight.current=false;setBusy(false);}
  };
  return <section aria-busy={busy}><h2>All Requests</h2>
    <p>Order-linked website request history, including completed cases. Drop Docs and linked receipt records are available in their existing sections.</p>
    <WorkspaceSearchField label="Filter loaded requests" value={filter} onChange={setFilter} placeholder="Filter loaded requests" />
    <Button type="button" disabled={busy||cursor===null} onClick={()=>void load()}>{busy?'Loading…':cursor===''?'Load request history':'Load next page'}</Button>
    <p role="status">{status}</p>
    <Table<DirectoryRow> keyField="reference" ariaLabel="All order-linked requests" appearance="workspace"
      data={rows.filter(row=>[row.reference,row.order,row.customer,row.service,row.status].join(' ').toLowerCase().includes(filter.toLowerCase()))}
      columns={[{key:'reference',header:'Request reference'},{key:'service',header:'Service'},
        {key:'order',header:'Order'},{key:'customer',header:'Customer'},{key:'status',header:'Status'},
        {key:'createdAt',header:'Created',render:row=>row.createdAt?new Date(row.createdAt*1000).toLocaleString('en-IN'):'Not recorded'},
        {key:'open',header:'Action',render:row=><Button type="button" variant="secondary" onClick={()=>open(row)}>Open</Button>}]}/>
  </section>;
}

function Reply({ order, reference, reload, compact }: { order: string; reference: string; reload: () => void; compact: boolean }) {
  const [forms, setForms] = useState<Template[]>([]);
  const [library,setLibrary]=useState<TemplateEntry[]>([]);
  const [libraryMessage,setLibraryMessage]=useState('');
  const [libraryPending,setLibraryPending]=useState(0);
  async function runLibrary(operation:()=>Promise<void>){
    setLibraryPending(n=>n+1);
    try{await operation();}finally{setLibraryPending(n=>Math.max(0,n-1));}
  }
  const [template,setTemplate]=useState('');
  const [vaultIds,setVaultIds]=useState<string[]>(['']);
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
        fileIds: vaultIds.map(value=>value.trim()).filter(Boolean),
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
    <form data-public-task-frame={message === 'Publishing…' || libraryPending>0?'checking':'idle'} data-public-task-frame-spacing="roomy" onSubmit={publish}>
      <fieldset disabled={message === 'Publishing…' || message === 'Published'}>
        <legend>Publish a response</legend>
        <label data-public-integrated-field="">
          <span>Customer-visible response</span>
          <textarea data-public-ui="" name="reply" maxLength={500} required />
        </label>
        <fieldset><legend>Existing customer Vault files (optional)</legend>
          {vaultIds.map((value,index)=><div key={index}>
            <label data-public-integrated-field=""><span>{'Vault file ID '+(index+1)}</span>
              <input data-public-ui="" aria-label={'Vault file ID '+(index+1)} value={value} maxLength={100}
                onChange={e=>setVaultIds(old=>old.map((item,i)=>i===index?e.target.value:item))}/>
            </label>
            <Button type="button" variant="secondary" onClick={()=>setVaultIds(old=>old.filter((_,i)=>i!==index))}>Remove file</Button>
          </div>)}
          <Button type="button" disabled={vaultIds.length>=10} onClick={()=>setVaultIds(old=>[...old,''])}>Attach another Vault file</Button>
        </fieldset>
        <p>
          Existing Vault access terms apply.{' '}
          <a href={compact ? "/ws/collect?view=vault" : "/ws/operations/payments?view=vault"} target="_blank" rel="noreferrer">
            Manage Vault files
          </a>
        </p>
        <fieldset><legend>Reusable custom forms</legend>
          <Button type="button" variant="secondary" onClick={()=>void runLibrary(()=>request<{forms:TemplateEntry[]}>({op:'form-library'}).then(result=>{setLibrary(result.forms);setLibraryMessage(result.forms.length?'Choose a saved form version.':'No saved templates.');}).catch(()=>setLibraryMessage('Form library unavailable.')))}>Load form library</Button>
          <Select ariaLabel="Saved form version" value={template} onChange={setTemplate} placeholder="Choose a saved form"
            options={[{value:'',label:'Choose a saved form'},...library.map(item=>({value:item.form.version??"",label:`${item.form.title} · ${item.form.version?.slice(0,12)}`}))]} />
          <Button type="button" disabled={forms.length>=3||!library.some(item=>item.form.version===template)} onClick={()=>{
            const item=library.find(value=>value.form.version===template);
            if(item)setForms(old=>[...old,{title:item.form.title,fields:item.form.fields.map(field=>({...field,options:[...field.options]}))}]);
          }}>Use saved form</Button>
          <p role="status">{libraryMessage}</p>
          {library.find(item=>item.form.version===template) && <p>Saved by {library.find(item=>item.form.version===template)?.createdBy}</p>}
        </fieldset>
        {forms.map((form, i) => {
          const edit = (patch: Partial<Template>) =>
            setForms(forms.map((v, j) => (i === j ? { ...v, ...patch } : v)));
          return (
            <fieldset key={i}>
              <legend>Application {i + 1}</legend>
              <label data-public-integrated-field=""><span>Form title</span>
              <input data-public-ui="" data-public-neutral-placeholder=""
                required
                placeholder="Form title"
                value={form.title}
                onChange={(e) => edit({ title: e.target.value })}
              />
              </label>
              {form.fields.map((f, k) => {
                const change = (patch: Partial<Field>) =>
                  edit({ fields: form.fields.map((v, j) => (k === j ? { ...v, ...patch } : v)) });
                return (
                  <div key={k}>
                    <label data-public-integrated-field=""><span>Question</span>
                    <input data-public-ui="" data-public-neutral-placeholder=""
                      required
                      placeholder="Question"
                      value={f.label}
                      onChange={(e) => change({ label: e.target.value })}
                    />
                    </label>
                    <Select
                      ariaLabel="Field type"
                      value={f.type}
                      onChange={(v) => change({ type: v })}
                      options={['text','textarea','date','number','select','radio','document','checkbox','consent'].map((t) => ({ value: t, label: t }))}
                    />
                    {['select', 'radio'].includes(f.type) && (
                      <label data-public-integrated-field=""><span>Comma-separated choices</span>
                      <input data-public-ui="" data-public-neutral-placeholder=""
                        required
                        placeholder="Separate choices with commas"
                        value={f.options.join(',')}
                        onChange={(e) => change({ options: e.target.value.split(',') })}
                      />
                      </label>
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
              <Button type="button" variant="secondary" disabled={!form.title.trim()||!form.fields.length} onClick={()=>void runLibrary(()=>request<{forms:TemplateEntry[]}>({op:'save-form-template',form}).then(result=>{setLibrary(result.forms);setLibraryMessage('Immutable template version saved.');}).catch(()=>setLibraryMessage('Could not save the template. Check fields or reload the library.')))}>Save reusable version</Button>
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
  const [selectedReference,setSelectedReference]=useState('');
  const [status, setStatus] = useState('');
  const [epoch, setEpoch] = useState(0);
  const generation = React.useRef(0);
  const currentOrder = router.query.order;
  const linkedOrder = router.isReady && typeof currentOrder === 'string' && isOrderNumber(currentOrder) ? currentOrder : '';
  const [appliedOrder, setAppliedOrder] = useState('');
  if (linkedOrder && linkedOrder !== appliedOrder) {
    // Adjust state while rendering; the effect below invalidates any in-flight load.
    setAppliedOrder(linkedOrder);
    setOrder(linkedOrder); setRecord(undefined); setSelectedReference(''); setStatus('');
  }
  if (!linkedOrder && appliedOrder) setAppliedOrder('');
  React.useEffect(() => { if (linkedOrder) generation.current++; }, [linkedOrder]);
  React.useEffect(() => () => { generation.current++; }, []);
  const load = async (targetOrder=order, targetReference=selectedReference) => {
    if (!isOrderNumber(targetOrder.trim().toUpperCase())) { setStatus('Enter a valid order number.'); return; }
    const ticket = ++generation.current;
    setRecord(undefined);
    setStatus('Loading…');
    try {
      const number = targetOrder.trim().toUpperCase();
      const next = await request<RecordView>({ op: 'read', order: number, ...(targetReference?{reference:targetReference}:{}) });
      if (generation.current !== ticket) return;
      setRecord(next);
      setEpoch(n => n + 1);
      setOrder(number);
      setSelectedReference(targetReference);
      setStatus('');
    } catch {
      if (generation.current === ticket) setStatus('Order unavailable. Check the number and administrator access.');
    }
  };
  return (
    <section className="request-workspace" aria-label="Request management">
      <h1>Request</h1>
      <nav aria-label="Request operations"><Link href={compact ? '/ws/commerce' : '/ws/operations/commerce?view=orders'}>Orders</Link>{' · '}<Link href={compact ? '/ws/collect?view=vault' : '/ws/operations/vault'}>Vault files and publication</Link>{' · '}<Link href={compact ? '/ws/collect?view=log' : '/ws/operations/payments?view=ledger'}>Receipt records</Link></nav>
      <RequestDirectory open={row=>{setOrder(row.order);setSelectedReference(row.canRespond?row.reference:'');void load(row.order,row.canRespond?row.reference:'');}} />
      <form data-public-task-frame={status === 'Loading…'?'checking':'idle'} data-public-task-frame-spacing="roomy"
        onSubmit={(e) => {
          e.preventDefault();
          setSelectedReference('');
          void load(order,'');
        }}
      >
        <label data-public-integrated-field="">
          <span>Order number</span>
          <input
            data-public-ui=""
            data-public-neutral-placeholder=""
            required
            placeholder="WD-ORD-…"
            value={order}
            disabled={status === 'Loading…'}
            onChange={(e) => {
              generation.current++;
              setRecord(undefined);
              setSelectedReference('');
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
          <h2>{selectedReference?'Selected historical request':'Recent requests'}</h2>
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
                  {vaultAttachmentIds(u).map(fileId=><p key={fileId}>Vault · {fileId}</p>)}
                </blockquote>
              ))}
              {r.audit && <details><summary>Response audit history</summary><Table keyField="response" ariaLabel="Response audit history" appearance="workspace" data={r.audit} columns={[{key:'response',header:'Response'},{key:'actor',header:'Published by'},{key:'postedAt',header:'Published',render:row=>new Date(row.postedAt*1000).toLocaleString('en-IN')},{key:'forms',header:'Form versions',render:row=>row.forms.join(', ')},{key:'files',header:'Vault files',render:row=>row.files.join(', ')}]}/></details>}
              {r.active && <Reply compact={compact} order={order} reference={r.reference} reload={()=>void load(order,selectedReference)} />}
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
        .request-workspace :is(section, article, fieldset, form) {
          min-width:0;
          box-sizing:border-box;
        }
        .request-workspace > :is(section,form) {margin-block:var(--space-6)}
        .request-workspace :is(article,fieldset) {
          margin-block:var(--space-4);
          padding:var(--space-4);
          border:1px solid var(--border);
          border-radius:var(--public-card-radius);
        }
        .request-workspace form {display:grid;gap:var(--space-4)}
        .request-workspace fieldset {display:grid;gap:var(--space-3)}
        .request-workspace form > fieldset {border:0;padding:0;margin:0}
        .request-workspace fieldset fieldset {border:0;border-block-start:1px solid var(--border);border-radius:0;padding:var(--space-4) 0 0;margin:var(--space-2) 0}
        .request-workspace fieldset > div {display:grid;gap:var(--space-3);min-width:0}
        .request-workspace :is(input,textarea,select) {min-width:0;max-width:100%;box-sizing:border-box}
        .request-workspace textarea {width:100%;min-height:var(--public-form-textarea-height)}
        /* Shared fields, buttons and tables retain their own semantic tokens. */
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
