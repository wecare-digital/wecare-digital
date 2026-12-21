import {printReport} from '../documents/DocumentPrint';
import React from 'react';
import type { RebuiltRecord } from '../../lib/mattercount/recordModel';
import Button from '../ui/Button';
import Select from '../ui/Select';
import MatterCountStyles from './MatterCountStyles';
import GlTable from './GlTable';
import {buildResourceRegister,emptyResourceForm,emptyResourceRow,importResources,resourcesCsv,RESOURCE_KINDS,RESOURCE_MAX_ROWS} from '../../lib/mattercount/resources';
import { hasMatterCountProfile } from '../../lib/mattercount/workspaceProfile';
import type {MatterCountProfile} from '../../lib/mattercount/workspaceProfile';
import type {ResourceForm,ResourceRow,ResourceReport} from '../../lib/mattercount/resources';
import { useMatterCountConfirm } from './useMatterCountConfirm';

function Field({id,label,value,onChange,max=120,decimal=false}:{id:string;label:string;value:string;onChange:(v:string)=>void;max?:number;decimal?:boolean}) {
  return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor={id} className="gl-label">{label}</label><input id={id} type="text" className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" autoComplete="off" maxLength={max} inputMode={decimal?'decimal':'text'} value={value} onChange={e=>onChange(e.target.value)}/></div></div>;
}
function Choice({id,label,value,onChange,options}:{id:string;label:string;value:string;onChange:(v:string)=>void;options:{value:string;label:string}[]}) {
  return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor={id} className="gl-label">{label}</label><Select id={id} ariaLabel={label} className="gl-input" menuClassName="public-checkout-select" value={value} onChange={onChange} options={options}/></div></div>;
}
const options=[{value:'',label:'Choose resource activity'},...RESOURCE_KINDS.map(r=>({value:r.value,label:r.label}))];
function download(name:string,type:string,value:string) {
  const url=URL.createObjectURL(new Blob([value],{type:type+';charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export default function ResourceLedger({profile,initialForm,onPrepareRecord,onUseIndustrial}:{profile?:MatterCountProfile;initialForm?:ResourceForm;onPrepareRecord?: (record:RebuiltRecord['record'])=>void;onUseIndustrial?:(r:ReturnType<typeof buildResourceRegister>)=>void}){
  const [ askConfirm, confirmDialog ] = useMatterCountConfirm();
  const [form,setForm]=React.useState<ResourceForm>(()=>initialForm??emptyResourceForm());
  const [report,setReport]=React.useState<ResourceReport|null>(null);
  const [notice,setNotice]=React.useState('');
  const [error,setError]=React.useState(false);
  const [dirty,setDirty]=React.useState(false);
  const revision=React.useRef(0),nextId=React.useRef(1);
  const heading=React.useRef<HTMLHeadingElement>(null);
  const feedback=React.useRef<HTMLDivElement>(null);
  const mutate=(fn:(f:ResourceForm)=>ResourceForm)=>{revision.current++;setForm(fn);setReport(null);setNotice('');setDirty(true);};
  const patch=(id:string,values:Partial<ResourceRow>)=>mutate(f=>({...f,rows:f.rows.map(r=>r.id===id?{...r,...values}:r)}));
  const add=()=>{if(form.rows.length>=RESOURCE_MAX_ROWS)return;let id='R'+nextId.current++;while(form.rows.some(r=>r.id===id))id='R'+nextId.current++;mutate(f=>({...f,rows:[...f.rows,emptyResourceRow(id,f)]}));};
  const build=()=>{try{setReport(buildResourceRegister(form));setNotice('Register rebuilt from your records.');setError(false);}catch(e){setReport(null);setError(true);setNotice(e instanceof Error?e.message:'Invalid record.');}};
  const open=async(e:React.ChangeEvent<HTMLInputElement>)=>{
    const f=e.target.files?.[0];e.target.value='';if(!f)return;
    if(dirty&&!(await askConfirm('Replace current water and waste records?')))return;const epoch=++revision.current;
    try{if(f.size>4_000_000)throw Error('File is too large.');const t=await f.text();if(epoch!==revision.current)return;const r=importResources(t);setForm(r.inputs);setReport(r);setDirty(false);setNotice('Register opened and rebuilt.');setError(false);}
    catch(e){if(epoch!==revision.current)return;setError(true);setNotice(e instanceof Error?e.message:'File could not be opened.');}
  };
  const clear=async()=>{if(dirty&&!(await askConfirm('Clear current water and waste records?')))return;revision.current++;setForm(emptyResourceForm());setReport(null);setNotice('Register cleared.');setError(false);setDirty(false);};
  React.useEffect(()=>{if(report)heading.current?.focus();else if(error&&notice)feedback.current?.focus();},[report,error,notice]);
  return <div className="gl-wrap" data-gl-tool="resources">{confirmDialog}<MatterCountStyles/>
    <div className="gl-no-print">
      <h2>Water and waste activity register</h2>
      <p>Keep a separate record of water withdrawal, discharge, consumption and reuse, or waste generated and treatment routes. No emission factors, water balance or regulatory conclusions are assumed. Data stays in this tab until you export it.</p>
      <div className="gl-import"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor="mc-res-import">Open saved resource register (JSON)</label><input id="mc-res-import" type="file" className="gl-file" data-public-file-field="" accept=".json,application/json" onChange={open}/></div></div>
      <fieldset className="gl-fieldset"><legend>Organisation and period</legend>
      {hasMatterCountProfile(profile)&&<div className="gl-actions"><Button variant="secondary" onClick={async()=>{if(form.rows.length&&!(await askConfirm('Apply profile details? Existing activity dates and records will not change.')))return;mutate(f=>({...f,organisation:profile.organisation||f.organisation,start:profile.periodStart||f.start,end:profile.periodEnd||f.end}));}}>Use workspace profile</Button></div>}
      <div className="gl-grid">
        <Field id="mc-res-org" label="Organisation" value={form.organisation} onChange={v=>mutate(f=>({...f,organisation:v}))}/>
        <Field id="mc-res-start" label="Period start (YYYY-MM-DD)" max={10} value={form.start} onChange={v=>mutate(f=>({...f,start:v}))}/>
        <Field id="mc-res-end" label="Period end (YYYY-MM-DD)" max={10} value={form.end} onChange={v=>mutate(f=>({...f,end:v}))}/>
      </div></fieldset>
      <p className="gl-hint">One record per site, activity, source and period. A blank quantity is UNKNOWN. Enter zero only when the record states zero. Do not add generated waste to its treatment quantities.</p>
      {form.rows.map((r,i)=>{
        const id='mc-res-'+r.id;const k=RESOURCE_KINDS.find(k=>k.value===r.kind);
        return <fieldset className="gl-fieldset gl-line" key={r.id}><legend>Record {i+1}</legend><div className="gl-grid">
          <Field id={id+'-site'} label="Facility" value={r.site} onChange={v=>patch(r.id,{site:v})}/>
          <Choice id={id+'-kind'} label="Activity" value={r.kind} options={options} onChange={v=>patch(r.id,{kind:v,unit:''})}/>
          <Field id={id+'-material'} label="Water source or waste material / treatment" max={200} value={r.material} onChange={v=>patch(r.id,{material:v})}/>
          <Field id={id+'-qty'} label="Quantity" max={40} decimal value={r.quantity} onChange={v=>patch(r.id,{quantity:v})}/>
          <Choice id={id+'-unit'} label="Unit" value={r.unit} options={[{value:'',label:'Choose unit'},...(k?.units??[]).map(u=>({value:u,label:u}))]} onChange={v=>patch(r.id,{unit:v})}/>
          <Field id={id+'-start'} label="Activity start (YYYY-MM-DD)" max={10} value={r.start} onChange={v=>patch(r.id,{start:v})}/>
          <Field id={id+'-end'} label="Activity end (YYYY-MM-DD)" max={10} value={r.end} onChange={v=>patch(r.id,{end:v})}/>
          <Field id={id+'-source'} label="Meter, invoice or evidence reference" max={300} value={r.source} onChange={v=>patch(r.id,{source:v})}/>
          <Choice id={id+'-evidence'} label="Record state" value={r.evidence} options={[{value:'',label:'Not stated'},{value:'held',label:'Record held'},{value:'estimated',label:'Estimated'},{value:'missing',label:'Missing'}]} onChange={v=>patch(r.id,{evidence:v})}/>
        </div><Button variant="secondary" onClick={()=>mutate(f=>({...f,rows:f.rows.filter(x=>x.id!==r.id)}))}>Remove record {i+1}</Button></fieldset>;
      })}
      <div className="gl-actions"><Button variant="secondary" disabled={form.rows.length>=RESOURCE_MAX_ROWS} onClick={add}>Add resource record</Button><Button variant="primary" onClick={build}>Build register</Button><Button variant="secondary" onClick={clear}>Clear register</Button></div>
      {notice&&<div ref={feedback} tabIndex={-1} className={'gl-notice '+(error?'is-error':'is-ok')} role={error?'alert':'status'}>{notice}</div>}
    </div>
    {report&&<article className="gl-report" aria-label="Water and waste register report"><h2 ref={heading} tabIndex={-1}>Water and waste records</h2><p>{report.inputs.organisation||'Organisation not stated'} | {report.inputs.start||'UNKNOWN'} to {report.inputs.end||'UNKNOWN'}</p>
      <p className="gl-headline">{report.inputs.rows.length} recorded activities</p>
      <p>{report.missing.filter(r=>r.items.length>0).length} incomplete records; {report.duplicateIds.length} possible duplicate records; {report.outsidePeriod.length} records outside reporting period.</p>
      <GlTable label="Resource activity records" data={report.inputs.rows} columns={[
        {header:'Record',rowHeader:true,render:r=>r.id+' / '+(r.site||'UNKNOWN')},
        {header:'Activity',render:r=>(RESOURCE_KINDS.find(k=>k.value===r.kind)?.label??'UNKNOWN')+' / '+(r.material||'UNKNOWN')},
        {header:'Quantity',render:r=>r.quantity?r.quantity+' '+(r.unit||'UNKNOWN'):'UNKNOWN'},
        {header:'Period',render:r=>(r.start||'UNKNOWN')+' to '+(r.end||'UNKNOWN')},
        {header:'Gaps',render:r=>[...(report.missing.find(x=>x.id===r.id)?.items??[]),...(report.duplicateIds.includes(r.id)?['Possible duplicate']:[]),...(report.outsidePeriod.includes(r.id)?['Outside period']:[])].join('; ')||'No missing fields detected'},
      ]}/>
      <p>{report.limits}</p><p className="gl-hint">Inputs checksum: {report.inputsHash}</p>
      <div className="gl-actions gl-no-print">{onPrepareRecord&&<Button variant="primary" onClick={()=>onPrepareRecord(report)}>Prepare private save</Button>}{onUseIndustrial&&<Button variant="secondary" onClick={()=>onUseIndustrial(report)}>Use in industrial dashboard</Button>}<Button variant="secondary" onClick={()=>download('mattercount-resources.json','application/json',JSON.stringify(report,null,2))}>Download JSON</Button><Button variant="secondary" onClick={()=>download('mattercount-resources.csv','text/csv',resourcesCsv(report))}>Download CSV</Button><Button variant="secondary" onClick={printReport}>Print or save as PDF</Button></div>
    </article>}
  </div>;
}
