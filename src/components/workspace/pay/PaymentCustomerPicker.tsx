import React from 'react';
import { useRouter } from 'next/router';
import { paymentCustomerId } from '../../../lib/wsContactRoute';
import * as api from '../../../api/client';
import PaymentCustomerEditor from './PaymentCustomerEditor';
import Button from '../../ui/Button';
import WorkspaceSearchField from '../../ui/WorkspaceSearchField';

export default function PaymentCustomerPicker({customer,onSelect,requireAddress=false}:{customer:api.Contact|null;onSelect:(customer:api.Contact|null)=>void;requireAddress?:boolean}) {
  const identity=React.useId(),searchId='payment-customer-search-'+identity,titleId='payment-customer-title-'+identity;
  const router = useRouter();
  const linked = router.pathname === '/ws/operations/collect' || router.pathname === '/ws/operations/vault' || router.pathname === '/ws/operations/payments'
    ? paymentCustomerId(router.query) : undefined;
  const [browse, setBrowse] = React.useState(false);
  const exact = !browse && linked !== undefined;
  const [query,setQuery]=React.useState('');
  const [editing,setEditing]=React.useState<'new'|'edit'|null>(null);
  const [revision,setRevision]=React.useState(0);
  const lookup = JSON.stringify([exact, linked, query, revision]);
  const [result, setResult] = React.useState<{key:string; rows:api.Contact[]; error:string} | null>(null);
  const invalid = exact && !linked;
  const current = result?.key === lookup ? result : null;
  const rows = current?.rows ?? [];
  const loading = !invalid && !current;
  const error = invalid ? 'Invalid customer link. Search manually to continue.' : current?.error;

  React.useEffect(() => {
    let active = true;
    const finish = (rows:api.Contact[], error = '') => {
      if (active) setResult({key:lookup, rows, error});
    };
    if (exact) {
      if (!linked) return;
      void api.getContactResult(linked).then(response => {
        const row = response.ok ? response.data : null;
        if (row?.id && row.phone && !row.deletedAt && !row.archivedAt) finish([row]);
        else finish([], 'Linked customer unavailable. Check the record before continuing.');
      }).catch(() => finish([], 'Could not verify the linked customer.'));
      return () => { active = false; };
    }
    const timer = setTimeout(() => {
      void (query.trim() ? api.searchContactsResult(query,40) : api.listContactsResult()).then(response => {
        if (!response.ok) return finish([], response.failure.message || 'Customer lookup failed.');
        // Retention locks prevent edits, not payment selection.
        finish(response.data.filter(row => !!row.id && !!row.phone && !row.deletedAt && !row.archivedAt));
      }).catch(() => finish([], 'Customers could not be loaded. Retry the search.'));
    }, query.trim() ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [query, exact, linked, lookup]);
  return <section className="customer-picker" aria-labelledby={titleId}>
    <header><div><small>1 · CUSTOMER</small><h2 id={titleId}>Who is this payment for?</h2></div><Button variant="secondary" size="sm" type="button" onClick={()=>setEditing('new')}>New customer</Button></header>
    {editing?<PaymentCustomerEditor requireAddress={requireAddress} customer={editing==='edit'?customer||undefined:undefined} onCancel={()=>setEditing(null)} onSaved={saved=>{onSelect(saved);setEditing(null);setRevision(n=>n+1);}}/>:<>
      {exact && !customer && <div className="search">
        {!error && <p role="status">Verify the linked customer before selecting them.</p>}
        <Button variant="secondary" type="button" onClick={()=>setBrowse(true)}>Search all customers</Button>
      </div>}
      {!exact&&!customer&&<div className="search"><WorkspaceSearchField id={searchId} label="Search by name, WhatsApp number or email" value={query} onChange={value=>{setResult(null);setQuery(value);}} style={{flex:'1 1 240px'}}/><Button variant="secondary" size="sm" type="button" onClick={()=>setRevision(n=>n+1)} disabled={loading}>Reload</Button></div>}
      {error&&<p role="alert">{error}</p>}
      {customer&&<div className="selected"><div><small>Selected customer</small><strong>{customer.name||'Customer'}</strong><span>{customer.phone}</span>{customer.locked&&<small>Identity protected for record retention · available for payment</small>}</div><div><Button variant="secondary" size="sm" type="button" onClick={()=>setEditing('edit')}>Edit customer</Button><Button variant="ghost" size="sm" type="button" onClick={()=>onSelect(null)}>Change customer</Button></div></div>}
      {!customer&&<div className="results" aria-busy={loading}>{loading?<p role="status">Searching customers…</p>:rows.map(row=><Button data-wcs="components-workspace-pay-paymentcustomerpicker" variant="bare" key={row.id} onClick={()=>onSelect(row)}><strong>{row.name||'Unnamed customer'}</strong><span>{row.phone}</span>{row.locked&&<small>Protected identity</small>}</Button>)}</div>}
      {!loading&&!error&&!customer&&!rows.length&&<p role="status">No saved customer matches this search. Try their full WhatsApp number or add a customer.</p>}
    </>}
    <style jsx>{`
      .customer-picker{display:grid;gap:12px;padding:20px;border:1px solid var(--border);border-radius:14px;min-width:0}header{display:flex;align-items:center;justify-content:space-between;gap:14px}h2{font-size:19px;margin:5px 0 0}small,label{font-size:12px;color:var(--text-muted)}button{font:inherit;color:var(--text-primary);min-height:44px;padding:10px 13px;border:1px solid var(--border);border-radius:9px;background:var(--surface)} :global(button[data-wcs="components-workspace-pay-paymentcustomerpicker"]){font:inherit;color:var(--text-primary);min-height:44px;padding:10px 13px;border:1px solid var(--border);border-radius:9px;background:var(--surface)}button{font-size:13px;cursor:pointer} :global(button[data-wcs="components-workspace-pay-paymentcustomerpicker"]){font-size:13px;cursor:pointer}.search{display:flex;align-items:end;flex-wrap:wrap;gap:10px}.results{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:9px;max-height:240px;overflow-y:auto}.results button{text-align:left;display:grid;gap:5px} .results :global(button[data-wcs="components-workspace-pay-paymentcustomerpicker"]){text-align:left;display:grid;gap:5px}.results span,.selected span{display:block;font-size:12px;color:var(--text-muted)}.selected{display:flex;justify-content:space-between;gap:16px;padding:14px;border-radius:10px;background:var(--bg-secondary)}.selected>div:first-child>small{display:block;margin-bottom:4px}.selected>div:last-child{display:flex;flex-wrap:wrap;gap:8px}p{font-size:13px;line-height:1.6}button:focus-visible{outline:3px solid var(--accent);outline-offset:2px} :global(button[data-wcs="components-workspace-pay-paymentcustomerpicker"]:focus-visible){outline:3px solid var(--accent);outline-offset:2px}@media(max-width:700px){.results{grid-template-columns:1fr}.selected{flex-direction:column}header{align-items:start}h2{font-size:17px}}
    `}</style>
  </section>;
}
