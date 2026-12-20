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
  const linked = router.pathname === '/ws/operations/collect' || router.pathname === '/ws/operations/vault'
    ? paymentCustomerId(router.query) : undefined;
  const [browse, setBrowse] = React.useState(false);
  const exact = !browse && linked !== undefined;
  const [query,setQuery]=React.useState('');
  const [rows,setRows]=React.useState<api.Contact[]>([]);
  const [loading,setLoading]=React.useState(true);
  const [error,setError]=React.useState('');
  const [editing,setEditing]=React.useState<'new'|'edit'|null>(null);
  const [revision,setRevision]=React.useState(0);
  React.useEffect(()=>{let active=true;setLoading(true);setError('');
    if (exact) {
      setRows([]);
      if (!linked) {
        setError('Invalid customer link. Search manually to continue.');
        setLoading(false);
      } else {
        void api.getContactResult(linked).then(result => {
          if (!active) return;
          const row = result.ok ? result.data : null;
          if (row?.id && row.phone && !row.deletedAt && !row.archivedAt) setRows([row]);
          else setError('Linked customer unavailable. Check the record before continuing.');
        }).catch(() => {
          if (active) setError('Could not verify the linked customer.');
        }).finally(() => { if (active) setLoading(false); });
      }
      return () => { active = false; };
    }
    const timer=setTimeout(()=>{void(query.trim()?api.searchContactsResult(query,40):api.listContactsResult()).then(result=>{
      if(!active)return;if(!result.ok){setError(result.failure.message||'Customer lookup failed.');setRows([]);return;}
      // A retention lock protects identity/history from edits and deletion. It
      // does not hide an existing paying customer from a read-only selector.
      setRows(result.data.filter(row=>!!row.id&&!!row.phone&&!row.deletedAt&&!row.archivedAt));
    }).catch(()=>{if(active){setError('Customers could not be loaded. Retry the search.');setRows([]);}}).finally(()=>{if(active)setLoading(false);});},query.trim()?250:0);
    return()=>{active=false;clearTimeout(timer);};
  },[query,revision,exact,linked]);
  return <section className="customer-picker" aria-labelledby={titleId}>
    <header><div><small>1 · CUSTOMER</small><h2 id={titleId}>Who is this payment for?</h2></div><Button variant="secondary" size="sm" type="button" onClick={()=>setEditing('new')}>New customer</Button></header>
    {editing?<PaymentCustomerEditor requireAddress={requireAddress} customer={editing==='edit'?customer||undefined:undefined} onCancel={()=>setEditing(null)} onSaved={saved=>{onSelect(saved);setEditing(null);setRevision(n=>n+1);}}/>:<>
      {exact && !customer && <div className="search">
        <p role="status">Verify the linked customer before selecting them.</p>
        <Button variant="secondary" type="button" onClick={()=>{setRows([]);setBrowse(true);}}>Search all customers</Button>
      </div>}
      {!exact&&!customer&&<div className="search"><WorkspaceSearchField id={searchId} label="Search by name, WhatsApp number or email" value={query} onChange={setQuery} style={{flex:'1 1 240px'}}/><Button variant="secondary" size="sm" type="button" onClick={()=>setRevision(n=>n+1)} disabled={loading}>Reload</Button></div>}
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
