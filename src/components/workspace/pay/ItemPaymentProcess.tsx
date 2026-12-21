import { scheduleRequest } from '../../../lib/scheduleRequest';
import React from 'react';
import * as api from '../../../api/client';
import ALL_TEMPLATES from '../../../content/paymentProcessTemplates.json';
import { approvedFlowAsset } from '../../../lib/whatsappFlowAssets';
const TEMPLATE_LIBRARY = ALL_TEMPLATES.filter(row => row.flows.length > 0 && row.flows.every(flow => approvedFlowAsset(String(flow.id))?.status === 'PUBLISHED'));
import ProcessTemplatePreview from './ProcessTemplatePreview';
import Select from '../../ui/Select';
import Checkbox from '../../ui/Checkbox';
import Button from '../../ui/Button';

interface Draft {schemaVersion:1;itemId:string;processId:string;trigger:'payment.captured';enabled:false;processDescription:string;templateName:string;templateId:string;flowId:string;startScreen:string;}
const initial=(itemId:string):Draft=>({schemaVersion:1,itemId,processId:`payment-item-${itemId}`,trigger:'payment.captured',enabled:false,processDescription:'',templateName:'',templateId:'',flowId:'',startScreen:''});
export default function ItemPaymentProcess({itemId,itemName}:{itemId:string;itemName:string}) {
  const [draft,setDraft]=React.useState<Draft>(()=>initial(itemId));
  const [custom,setCustom]=React.useState(false);
  const [loading,setLoading]=React.useState(true),[saving,setSaving]=React.useState(false),[notice,setNotice]=React.useState(''),[error,setError]=React.useState('');
  const key=`payment_item_process_${itemId.replaceAll('-','_')}`;
  React.useEffect(()=>scheduleRequest( () => {let active=true;setLoading(true);setNotice('');setError('');setDraft(initial(itemId));void api.getSystemConfigResult(key).then(result=>{if(!active)return;if(!result.ok){setError(result.failure.message||'Process setup could not be loaded.');return;}const config=result.data.config;if(config?.itemId===itemId){const allowed=!!approvedFlowAsset(String(config.flowId||''));setDraft({...initial(itemId),...config,...(!allowed?{templateName:'',templateId:'',flowId:'',startScreen:''}:{}),enabled:false});setCustom(allowed&&!!config.templateId&&!TEMPLATE_LIBRARY.some(row=>row.id===config.templateId));}}).catch(()=>{if(active)setError('Process setup could not be loaded.');}).finally(()=>{if(active)setLoading(false);});return()=>{active=false;};} ),[itemId,key]);
  const save=async()=>{if(draft.flowId&&!approvedFlowAsset(draft.flowId)){setNotice('Use a current Flow ID.');return;}setSaving(true);setNotice('');try{const ok=await api.updateSystemConfig(key,draft);setNotice(ok?'Process draft saved and read back from the backend.':'Save could not be confirmed. Reload before editing again.');}catch{setNotice('Process draft could not be saved.');}finally{setSaving(false);}};
  return <section className="item-process" aria-labelledby="item-process-title"><div className="process-title"><div><small>3 · AFTER VERIFIED PAYMENT</small><h2 id="item-process-title">{itemName} process</h2></div><span>Flow setup pending</span></div>
    <ol><li>Verify captured payment</li><li>Deliver paid invoice</li><li>Send this item&apos;s configured approved template</li><li>Customer taps its button to open the Flow</li></ol>
    <p>Each of the 29 items has its own saved process. No old Flow-button template is available for assignment. Add the approved template and Flow details later. Draft settings do not send messages or activate a Flow.</p>
    <details><summary>Configure this item&apos;s process</summary>{loading?<p role="status">Loading process…</p>:error?<p role="alert">{error}</p>:<div className="process-fields"><label data-public-integrated-field=""><span>Process steps</span><textarea data-public-ui="" data-public-neutral-placeholder="" value={draft.processDescription} maxLength={3000} onChange={e=>setDraft({...draft,processDescription:e.target.value})} placeholder="Describe what should happen for this item after payment"/></label>
      <Select label="Approved WhatsApp template" value={draft.templateId} onChange={value=>{const template=TEMPLATE_LIBRARY.find(row=>row.id===value);setDraft({...draft,templateName:template?.name||'',templateId:template?.id||'',flowId:template?.flows[0]?.id||''});}}
        options={[{value:'',label:'Not assigned · add later'},...TEMPLATE_LIBRARY.filter(row=>row.flows.length>0).map(row=>({value:row.id,label:row.name}))]}/>
      <label>New template / Flow reference<Checkbox checked={custom} onChange={event=>setCustom(event.target.checked)}/></label>
      {custom&&<label data-public-integrated-field=""><span>Template name</span><input data-public-ui="" data-public-neutral-placeholder="" value={draft.templateName} onChange={event=>setDraft({...draft,templateName:event.target.value})} placeholder="Approved name to add later"/></label>}
      <label data-public-integrated-field=""><span>Meta template ID</span><input data-public-ui="" data-public-neutral-placeholder="" value={draft.templateId} readOnly={!custom} onChange={event=>setDraft({...draft,templateId:event.target.value})} placeholder="Template ID · separate from Flow ID"/></label>
      <label data-public-integrated-field=""><span>Meta Flow ID</span><input data-public-ui="" data-public-neutral-placeholder="" value={draft.flowId} readOnly={!custom} onChange={event=>setDraft({...draft,flowId:event.target.value})} placeholder="Flow ID · separate from template ID"/></label>
      <label data-public-integrated-field=""><span>Starting screen</span><input data-public-ui="" data-public-neutral-placeholder="" value={draft.startScreen} maxLength={100} onChange={e=>setDraft({...draft,startScreen:e.target.value})} placeholder="Add with the Flow"/></label>
      {draft.templateId&&<div className="template-preview"><ProcessTemplatePreview templateId={draft.templateId}/></div>}
      <Button variant="primary" size="sm" type="button" onClick={()=>void save()} disabled={saving}>{saving?'Saving…':'Save process draft'}</Button></div>}{notice&&<p role="status">{notice}</p>}</details>
    <style jsx>{`
      .item-process{min-width:0;margin-top:24px;padding:20px;border:1px solid var(--border);border-radius:14px}.process-title{display:flex;align-items:center;justify-content:space-between;gap:16px}.process-title h2{font-size:19px;margin:5px 0}.process-title span{font-size:12px;color:var(--text-muted);padding:8px 10px;border-radius:8px;background:var(--bg-secondary)}small{font-size:11px;color:var(--text-muted)}ol{display:flex;flex-wrap:wrap;gap:16px 28px;padding-left:18px;font-size:13px;line-height:1.7}p{font-size:13px;line-height:1.65;color:var(--text-muted)}summary{min-height:44px;align-content:center;cursor:pointer;font-size:13px;font-weight:650}.process-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;padding-top:14px}.process-fields label{display:grid;gap:6px;font-size:12px}.process-fields label:first-child{grid-column:1/-1}input,textarea,select,button{font:inherit;padding:10px 12px;min-height:44px;min-width:0;border:1px solid var(--border);border-radius:8px;background:var(--surface);color:var(--text-primary)}textarea{min-height:90px}.template-preview{grid-column:1/-1}button{justify-self:start;cursor:pointer}button:disabled{opacity:.5}input:focus-visible,textarea:focus-visible,select:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}@media(max-width:650px){.process-fields{grid-template-columns:1fr}.process-title{align-items:start;flex-direction:column;gap:8px}}
    `}</style>
  </section>;
}
