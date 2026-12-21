import {printReport} from '../documents/DocumentPrint';
import React from 'react';
import {scope3Draft} from '../../lib/mattercount/estimateHandoff';
import type {EstimateForm} from '../../lib/mattercount/factorEstimate';
import Scope3QuantityHelper from './Scope3QuantityHelper';
import type { RebuiltRecord } from '../../lib/mattercount/recordModel';
import Button from '../ui/Button';
import Select from '../ui/Select';
import GlTable from './GlTable';
import MatterCountStyles from './MatterCountStyles';
import { availableScope3Factors, buildScope3, emptyScope3, emptyScope3Line, exportScope3Csv, exportScope3Json, importScope3, SCOPE3_CATEGORIES, SCOPE3_MAX_IMPORT, SCOPE3_MAX_LINES } from '../../lib/mattercount/scope3';
import { hasMatterCountProfile } from '../../lib/mattercount/workspaceProfile';
import type {MatterCountProfile} from '../../lib/mattercount/workspaceProfile';
import type { Boundary, CategoryState, EvidenceState, Scope3Form, Scope3Line, Scope3Report } from '../../lib/mattercount/scope3';
import { useMatterCountConfirm } from './useMatterCountConfirm';

const categoryOptions=SCOPE3_CATEGORIES.map(c=>({value:String(c.id),label:c.id+'. '+c.name}));
const states=[{value:'unassessed',label:'Not assessed'},{value:'included',label:'Included: relevant sources recorded'},{value:'not_applicable',label:'Not applicable'},{value:'excluded',label:'Excluded: explain why'}];
const boundaries=[{value:'',label:'Choose approach'},{value:'operational_control',label:'Operational control'},{value:'financial_control',label:'Financial control'},{value:'equity_share',label:'Equity share'}];
const evidenceStates=[{value:'',label:'Choose state'},{value:'held',label:'Supporting record held'},{value:'estimated',label:'Estimated, assumptions documented'},{value:'missing',label:'Record missing'}];
const unknown='UNKNOWN';
function Field({id,label,value,onChange,max=120,mode='text'}:{id:string;label:string;value:string;onChange:(v:string)=>void;max?:number;mode?:'text'|'decimal'}) {
  return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field="">
    <label className="gl-label" htmlFor={id}>{label}</label>
    <input id={id} className="gl-input" data-public-form-field="" data-public-neutral-placeholder="" type="text" inputMode={mode} autoComplete="off" maxLength={max} value={value} onChange={e=>onChange(e.target.value)} />
  </div></div>;
}
function Choice({id,label,value,onChange,options}:{id:string;label:string;value:string;onChange:(v:string)=>void;options:{value:string;label:string}[]}) {
  return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field="">
    <label className="gl-label" htmlFor={id}>{label}</label>
    <Select id={id} className="gl-input" menuClassName="public-checkout-select" ariaLabel={label} value={value} onChange={onChange} options={options}/>
  </div></div>;
}
function download(filename:string,type:string,data:string) {
  const url=URL.createObjectURL(new Blob([data],{type:type+';charset=utf-8'}));
  const a=document.createElement('a');a.href=url;a.download=filename;document.body.appendChild(a);a.click();a.remove();
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
interface Props {initialForm?:Scope3Form;onReport?:(report:Scope3Report|null)=>void;profile?:MatterCountProfile;onPrepareRecord?: (record:RebuiltRecord['record'])=>void;onEstimateActivity?:(form:EstimateForm)=>void}
export default function Scope3Inventory({initialForm,onReport,profile,onPrepareRecord,onEstimateActivity}:Props) {
  const [ askConfirm, confirmDialog ] = useMatterCountConfirm();
  const [form,setForm]=React.useState<Scope3Form>(()=>initialForm??emptyScope3());
  const [category,setCategory]=React.useState(1);
  const [report,setReport]=React.useState<Scope3Report|null>(null);
  const [notice,setNotice]=React.useState('');
  const [error,setError]=React.useState(false);
  const [dirty,setDirty]=React.useState(false);
  const revision=React.useRef(0);
  const reportRef=React.useRef<HTMLHeadingElement>(null);
  const noticeRef=React.useRef<HTMLDivElement>(null);
  const nextId=React.useRef(1);
  const factors=availableScope3Factors();
  const current=form.categories[category-1];
  const cat=SCOPE3_CATEGORIES[category-1];
  const rows=form.lines.filter(r=>r.category===category);
  function mutate(fn:(old:Scope3Form)=>Scope3Form) {
    revision.current++;setForm(fn);setReport(null);onReport?.(null);setDirty(true);setNotice('');
  }
  function context<K extends keyof Scope3Form['context']>(key:K,value:Scope3Form['context'][K]) {
    mutate(old=>({...old,context:{...old.context,[key]:value}}));
  }
  function decision(patch:Partial<Scope3Form['categories'][number]>) {
    mutate(old=>({...old,categories:old.categories.map(c=>c.id===category?{...c,...patch}:c)}));
  }
  function line(id:string,patch:Partial<Scope3Line>) {
    mutate(old=>({...old,lines:old.lines.map(r=>r.id===id?{...r,...patch}:r)}));
  }
  function add() {
    if(form.lines.length>=SCOPE3_MAX_LINES)return;
    let id='L'+nextId.current++;
    while(form.lines.some(r=>r.id===id))id='L'+nextId.current++;
    mutate(old=>({...old,lines:[...old.lines,{...emptyScope3Line(id,category,old.context),geography:profile?.geography??''}]}));
  }
  function calculate() {
    try {const built=buildScope3(form);setReport(built);onReport?.(built);setError(built.errors.length>0);setNotice(built.errors.length?built.errors.join(' '):'Inventory rebuilt from your entries.');}
    catch(e){setReport(null);onReport?.(null);setError(true);setNotice(e instanceof Error?e.message:'Inventory could not be built.');}
  }
  React.useEffect(()=>{if(report)reportRef.current?.focus();else if(notice&&error)noticeRef.current?.focus();},[report,notice,error]);
  async function openFile(e:React.ChangeEvent<HTMLInputElement>) {
    const f=e.target.files?.[0];e.target.value='';if(!f)return;
    if(dirty&&!(await askConfirm('Replace the current Scope 3 entries with this local file?')))return;
    const epoch=++revision.current;
    try {
      if(f.size>SCOPE3_MAX_IMPORT*4)throw Error('The file is too large.');
      const text=await f.text();if(epoch!==revision.current)return;
      const built=importScope3(text);setForm(built.inputs);setReport(built);onReport?.(built);setDirty(false);setError(built.errors.length>0);setNotice('File opened. Results were rebuilt using the current reviewed registry. '+built.errors.join(' '));
    }catch(e){if(epoch!==revision.current)return;setError(true);setNotice(e instanceof Error?e.message:'File could not be read.');}
  }
  async function clear() {
    if(dirty&&!(await askConfirm('Clear this Scope 3 inventory from the page?')))return;
    revision.current++;setForm(emptyScope3());setReport(null);onReport?.(null);setCategory(1);setDirty(false);setNotice('Inventory cleared.');setError(false);
  }
  const knownCategories=form.categories.filter(c=>c.state!=='unassessed').length;
  return <div className="gl-wrap" data-gl-tool="scope3">{confirmDialog}
    <MatterCountStyles/>
    <div className="gl-no-print">
      <h2>Scope 3 value chain inventory</h2>
      <p>Review all 15 categories, add activity and supporting records, then calculate where an approved factor applies. This is a draft screening inventory, not a complete or independently reviewed footprint.</p>
      <p className="gl-hint">{factors.length} approved Scope 3 factors available. {factors.length===0?'The registry is awaiting source, licence and review approval; emissions stay UNKNOWN.':''} Your data stays in this tab until you explicitly export a file.</p>
      <div className="gl-import"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-s3-import" className="gl-label">Open Scope 3 inventory (JSON)</label><input id="mc-s3-import" type="file" className="gl-file" data-public-file-field="" accept="application/json,.json" onChange={openFile}/></div></div>
      <fieldset className="gl-fieldset">
        <legend>1. Reporting organisation and boundary</legend>
        {hasMatterCountProfile(profile)&&<div className="gl-actions"><Button variant="secondary" onClick={async()=>{if(form.lines.length&&!(await askConfirm('Apply profile details? Existing activity dates and records will not change.')))return;mutate(f=>({...f,context:{organisation:profile.organisation||f.context.organisation,periodStart:profile.periodStart||f.context.periodStart,periodEnd:profile.periodEnd||f.context.periodEnd,boundary:profile.boundary||f.context.boundary,boundaryNote:profile.boundaryNote||f.context.boundaryNote}}));}}>Use workspace profile</Button></div>}
        <p className="gl-hint">Use the same reporting period and consolidation approach as your Scope 1 and 2 inventory. Dates use YYYY-MM-DD.</p>
        <div className="gl-grid">
          <Field id="mc-s3-org" label="Organisation" value={form.context.organisation} onChange={v=>context('organisation',v)}/>
          <Choice id="mc-s3-boundary" label="Consolidation approach" options={boundaries} value={form.context.boundary} onChange={v=>context('boundary',v as Boundary)}/>
          <Field id="mc-s3-start" label="Reporting period start" value={form.context.periodStart} max={10} onChange={v=>context('periodStart',v)}/>
          <Field id="mc-s3-end" label="Reporting period end" value={form.context.periodEnd} max={10} onChange={v=>context('periodEnd',v)}/>
          <Field id="mc-s3-boundary-note" label="Boundary and included entities" value={form.context.boundaryNote} max={500} onChange={v=>context('boundaryNote',v)}/>
        </div>
      </fieldset>
      <fieldset className="gl-fieldset">
        <legend>2. Review categories ({knownCategories}/15 decisions entered)</legend>
        <p className="gl-hint">An exclusion or unassessed category never becomes zero. Only mark a category included after entering all relevant sources. These are your own decisions.</p>
        <div className="gl-grid">
          <Choice id="mc-s3-category" label="Scope 3 category" options={categoryOptions} value={String(category)} onChange={v=>setCategory(Number(v))}/>
          <Choice id="mc-s3-status" label="Applicability" options={states} value={current.state} onChange={v=>decision({state:v as CategoryState})}/>
          <Field id="mc-s3-note" label="Coverage, assumptions or exclusion reason" max={500} value={current.note} onChange={v=>decision({note:v})}/>
        </div>
        <p><strong>{cat.name}</strong>: {cat.example}. {cat.data}</p>
        <div className="gl-actions">
          <Button variant="secondary" disabled={category===1} onClick={()=>setCategory(c=>c-1)}>Previous category</Button>
          <Button variant="secondary" disabled={category===15} onClick={()=>setCategory(c=>c+1)}>Next category</Button>
        </div>
        <GlTable label="Category decisions" data={form.categories} columns={[
          {header:'Category',rowHeader:true,render:c=>c.id+'. '+SCOPE3_CATEGORIES[c.id-1].name},
          {header:'Decision',render:c=>states.find(s=>s.value===c.state)?.label??unknown},
          {header:'Lines',render:c=>String(form.lines.filter(r=>r.category===c.id).length)},
          {header:'Action',render:c=><Button variant="secondary" size="sm" aria-label={'Edit category '+c.id} onClick={()=>setCategory(c.id)}>Edit</Button>},
        ]}/>
      </fieldset>
      <fieldset className="gl-fieldset">
        <legend>3. Activity records for category {category}</legend>
        <p className="gl-hint">Keep quantities in the factor&apos;s unit. Do not count Scope 1 or 2 emissions or another Scope 3 category again. Provide an evidence reference, not a private file or account number. Use a factor only if its activity and boundary match your record.</p>
        {rows.map((r,index)=>{
          const choices=factors.filter(f=>f.scope3_category===category);
          const selected=choices.find(f=>f.id===r.factorId&&f.version===r.factorVersion);
          const id='mc-s3-'+r.id;
          return <fieldset className="gl-fieldset gl-line" key={r.id}>
            <legend>Activity {index+1}</legend>
            <div className="gl-grid">
              <Field id={id+'-site'} label="Facility or supplier reference" value={r.facility} onChange={v=>line(r.id,{facility:v})}/>
              <Field id={id+'-activity'} label="Activity description" max={200} value={r.activity} onChange={v=>line(r.id,{activity:v})}/>
              <Field id={id+'-start'} label="Activity start (YYYY-MM-DD)" max={10} value={r.periodStart} onChange={v=>line(r.id,{periodStart:v})}/>
              <Field id={id+'-end'} label="Activity end (YYYY-MM-DD)" max={10} value={r.periodEnd} onChange={v=>line(r.id,{periodEnd:v})}/>
              <Field id={id+'-geography'} label="Activity geography (e.g. IN)" max={40} value={r.geography} onChange={v=>line(r.id,{geography:v.toUpperCase()})}/>
              <Field id={id+'-qty'} label="Quantity" mode="decimal" max={40} value={r.quantity} onChange={v=>line(r.id,{quantity:v})}/>
              <Field id={id+'-unit'} label="Quantity unit" max={40} value={r.unit} onChange={v=>line(r.id,{unit:v})}/>
              <Choice id={id+'-factor'} label="Reviewed factor" options={[{value:'',label:'No factor selected'},...choices.map((f,i)=>({value:String(i+1),label:f.name+' ('+f.unit_in+'; '+f.geography+'; '+f.version+')'}))]} value={selected?String(choices.indexOf(selected)+1):''} onChange={v=>{const f=choices[Number(v)-1];line(r.id,{factorId:f?.id??'',factorVersion:f?.version??''});}}/>
              <Field id={id+'-source'} label="Data source and calculation assumptions" max={300} value={r.source} onChange={v=>line(r.id,{source:v})}/>
              <Choice id={id+'-evidence'} label="Supporting record" options={evidenceStates} value={r.evidence} onChange={v=>line(r.id,{evidence:v as EvidenceState})}/>
              <Field id={id+'-ref'} label="Evidence reference or page" max={300} value={r.reference} onChange={v=>line(r.id,{reference:v})}/>
            </div>
            <Scope3QuantityHelper category={category} id={id+'-derived'} onApply={async v=>{
              if(!(await askConfirm('Replace quantity and unit with the derived activity and record its calculation in the source note?')))return;
              // Keep prior source text; refuse rather than truncate supporting evidence.
              const note=[r.source,v.trace].filter(Boolean).join(' ');
              if(note.length>300){setError(true);setNotice('Source note is too long to preserve the derivation. Shorten it first.');return;}
              line(r.id,{quantity:v.value,unit:v.unit,source:note,factorId:'',factorVersion:''});
            }}/>
            {selected&&<p className="gl-hint">Factor: {selected.name}; {selected.factor_value} {selected.unit_out}/{selected.unit_in}. Boundary: {selected.boundary}. Method: {selected.calculation_method} {selected.calculation_method_version}. GWP: {selected.gwp_basis}. Source: {selected.source_document}, {selected.source_locator}.</p>}
            {onEstimateActivity&&<Button variant="secondary" onClick={()=>onEstimateActivity(scope3Draft(form,r))}>Estimate this activity</Button>}
            <Button variant="secondary" onClick={()=>mutate(old=>({...old,lines:old.lines.filter(l=>l.id!==r.id)}))}>Remove activity {index+1}</Button>
          </fieldset>;
        })}
        <div className="gl-actions"><Button variant="secondary" disabled={form.lines.length>=SCOPE3_MAX_LINES} onClick={add}>Add activity line</Button></div>
      </fieldset>
      <div className="gl-actions"><Button variant="primary" onClick={calculate}>Build inventory</Button><Button variant="secondary" onClick={clear}>Clear inventory</Button></div>
      {notice&&<div ref={noticeRef} tabIndex={-1} className={'gl-notice '+(error?'is-error':'is-ok')} role={error?'alert':'status'}>{notice}</div>}
    </div>
    {report&&<article className="gl-report" aria-label="Scope 3 inventory report">
      <h2 tabIndex={-1} ref={reportRef}>Scope 3 inventory results</h2>
      <p>{report.inputs.context.organisation||'Organisation not stated'} | {report.inputs.context.periodStart||unknown} to {report.inputs.context.periodEnd||unknown}</p>
      <p className="gl-headline">Scope 3 total: {report.total===null?unknown:report.total+' tCO2e'}</p>
      <p>{report.totalReason}</p>
      {report.errors.length>0&&<p role="alert">{report.errors.join(' ')}</p>}
      <h3>Category results</h3>
      <GlTable label="Category results" data={report.categories} columns={[
        {header:'Category',rowHeader:true,render:c=>c.id+'. '+SCOPE3_CATEGORIES[c.id-1].name},
        {header:'Calculated lines',render:c=>c.known+' / '+c.lines},
        {header:'tCO2e',render:c=>c.value??(c.state==='not_applicable'&&c.reason==='Not applicable (user-declared).'?'Not applicable':unknown)},
        {header:'Reason',render:c=>c.reason},
      ]}/>
      <h3>Activity results and factor trace</h3>
      <GlTable label="Activity results" data={report.lineResults} columns={[
        {header:'Record',rowHeader:true,render:r=>r.id+' / category '+r.category},
        {header:'tCO2e',render:r=>r.value??unknown},
        {header:'Source and status',render:r=>r.factor?r.factor.name+' '+r.factor.version+'; '+r.factor.source_document+'; '+r.factor.source_locator+'; '+r.factor.gwp_basis:r.reason},
      ]}/>
      <p className="gl-hint">Registry {report.registry.version}; inputs checksum {report.inputsHash}. The checksum detects accidental changes, not authenticity. A calculated result does not establish reporting completeness or independent review.</p>
      <div className="gl-actions gl-no-print">
        {onPrepareRecord&&<Button variant="primary" onClick={()=>onPrepareRecord(report)}>Prepare private save</Button>}
        <Button variant="secondary" onClick={()=>download('mattercount-scope3.json','application/json',exportScope3Json(report))}>Download JSON</Button>
        <Button variant="secondary" onClick={()=>download('mattercount-scope3.csv','text/csv',exportScope3Csv(report))}>Download CSV</Button>
        <Button variant="secondary" onClick={printReport}>Print or save as PDF</Button>
      </div>
    </article>}
  </div>;
}
