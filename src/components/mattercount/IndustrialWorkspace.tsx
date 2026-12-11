import React from 'react';
import Button from '../ui/Button';
import Select from '../ui/Select';
import Checkbox from '../ui/Checkbox';
import GlTable from '../greenLedger/GlTable';
import GreenLedgerStyles from '../greenLedger/GreenLedgerStyles';
import {useMatterCountConfirm} from './useMatterCountConfirm';
import {downloadWorkbook} from './downloadWorkbook';
import {brsrEvidenceWorkbook} from '../../lib/mattercount/brsrEvidence';
import type {Scope2Basis} from '../../lib/mattercount/brsrEvidence';
import {blankIndustrial,blankSite,blankEnergy,blankSupplier,industrialSource,buildIndustrial,importIndustrial,industrialWorkbook,supplierDraft,ENERGY_UNITS,SUPPLIER_STATES,MAX_SITES,MAX_ROWS,MAX_SUPPLIERS} from '../../lib/mattercount/industrialWorkspace';
import type {IndustrialForm,IndustrialReport,IndustrialSite,EnergyActivity,SupplierMaterial,IndustrialSourceKind,IndustrialSourceReport} from '../../lib/mattercount/industrialWorkspace';
import {UNITS,OUTPUTS} from '../../lib/mattercount/factorEstimate';
import type {EstimateForm} from '../../lib/mattercount/factorEstimate';
import type {MatterCountProfile} from '../../lib/mattercount/workspaceProfile';
type Pending={kind:IndustrialSourceKind;report:IndustrialSourceReport};
const labels:Record<IndustrialSourceKind,string>={corporate:'Current consolidated inventory',prior:'Prior comparable consolidated inventory',resources:'Water and waste register',programme:'Selected activity estimates and management programme'};
const types=['corporate','prior','resources','programme'] as const;
const opts=(a:readonly string[])=>[{value:'',label:'Choose'},...a.map(x=>({value:x,label:x.replace(/_/g,' ')}))];
const coverage=[{value:'unassessed',label:'Not assessed'},{value:'recorded',label:'Relevant records complete'},{value:'not_applicable',label:'Not applicable (explain)'}];
function Field({id,label,value,onChange,max=120,decimal=false}:{id:string;label:string;value:string;onChange:(v:string)=>void;max?:number;decimal?:boolean}){
 return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor={id}>{label}</label><input id={id} type="text" inputMode={decimal?'decimal':'text'} className="gl-input" data-public-form-field="" maxLength={max} value={value} onChange={e=>onChange(e.target.value)}/></div></div>;
}
function Choice({id,label,value,options,onChange}:{id:string;label:string;value:string;options:{value:string;label:string}[];onChange:(v:string)=>void}){
 return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor={id}>{label}</label><Select id={id} ariaLabel={label} value={value} options={options} onChange={onChange} className="gl-input" menuClassName="public-checkout-select"/></div></div>;
}
function download(raw:unknown){const u=URL.createObjectURL(new Blob([JSON.stringify(raw,null,2)],{type:'application/json'})),a=document.createElement('a');a.href=u;a.download='mattercount-industrial.json';document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1000);}
export default function IndustrialWorkspace({profile,initialForm,pending,onClearPending,onUseProfile,onPrepareRecord,onEstimateActivity,onSupplierBatch}:{profile:MatterCountProfile;initialForm?:IndustrialForm;pending?:Pending|null;onClearPending?:()=>void;onUseProfile?:(p:MatterCountProfile)=>void;onPrepareRecord?:(r:IndustrialReport)=>void;onEstimateActivity?:(f:EstimateForm)=>void;onSupplierBatch?:(f:IndustrialForm)=>void}){
 const [form,setForm]=React.useState(()=>initialForm??blankIndustrial()),[report,setReport]=React.useState<IndustrialReport|null>(null),[notice,setNotice]=React.useState(''),[brsrBasis,setBrsrBasis]=React.useState<Scope2Basis>('scope2_location');
 const [confirm,dialog]=useMatterCountConfirm(),rev=React.useRef(0),counter=React.useRef(1);
 const edit=(fn:(f:IndustrialForm)=>IndustrialForm)=>{rev.current++;setForm(fn);setReport(null);setNotice('');};
 const fail=(e:unknown)=>setNotice(e instanceof Error?e.message:'Unable to process industrial record.');
 const fresh=(prefix:string)=>{let id=prefix+counter.current++;while([...form.sites,...form.energy,...form.suppliers].some(s=>s.id===id))id=prefix+counter.current++;return id;};
 const patchProfile=(k:keyof MatterCountProfile,v:string)=>edit(f=>({...f,profile:{...f.profile,[k]:v},coverageConfirmed:false}));
 const patchSite=(id:string,p:Partial<IndustrialSite>)=>edit(f=>({...f,sites:f.sites.map(s=>s.id===id?{...s,...p}:s),coverageConfirmed:false}));
 const patchEnergy=(id:string,p:Partial<EnergyActivity>)=>edit(f=>({...f,energy:f.energy.map(s=>s.id===id?{...s,...p}:s),coverageConfirmed:false}));
 const patchSupplier=(id:string,p:Partial<SupplierMaterial>)=>edit(f=>({...f,suppliers:f.suppliers.map(s=>s.id===id?{...s,...p}:s)}));
 const addSource=async(kind:IndustrialSourceKind,raw:unknown)=>{
  const ticket=rev.current;
  try{
   const patch=kind==='corporate'?{corporate:industrialSource('corporate',raw)}:kind==='prior'?{prior:industrialSource('prior',raw)}:kind==='resources'?{resources:industrialSource('resources',raw)}:{programme:industrialSource('programme',raw)};
   if(form[kind]&&!(await confirm('Replace the selected '+labels[kind]+'?')))return false;
   if(ticket!==rev.current)return false;edit(f=>({...f,...patch,coverageConfirmed:false}));return true;
  }catch(e){if(ticket===rev.current)fail(e);return false;}
 };
 const read=async(e:React.ChangeEvent<HTMLInputElement>,kind:IndustrialSourceKind|'workspace')=>{
  const f=e.target.files?.[0];e.target.value='';if(!f)return;const ticket=++rev.current;
  try{if(f.size>1_000_000)throw Error('Choose a JSON file up to 1 MB.');const s=await f.text();if(ticket!==rev.current)return;
   if(kind==='workspace'){const r=importIndustrial(s);if(await confirm('Replace the current industrial workspace?')&&ticket===rev.current){setForm(r.inputs);setReport(r);setNotice('');}}else await addSource(kind,JSON.parse(s));
  }catch(e){if(ticket===rev.current)fail(e);}
 };
 const file=(kind:IndustrialSourceKind|'workspace',label:string)=><div className="gl-field"><label htmlFor={'mc-industrial-file-'+kind} className="gl-label">{label}</label><input id={'mc-industrial-file-'+kind} type="file" accept=".json,application/json" className="gl-file" data-public-file-field="" onChange={e=>void read(e,kind)}/></div>;
 const siteOptions=[{value:'',label:'Choose included facility'},...form.sites.filter(s=>s.included&&s.name).map(s=>({value:s.name,label:s.name}))];
 return <div className="gl-wrap" data-gl-tool="industrial"><GreenLedgerStyles/>{dialog}<h2>Industrial workspace</h2><p>Maintain organisation and facility records, combine selected environmental reports and prepare supplier declarations. Save and reopen owner-private snapshots in Cases; sharing with other users is not enabled.</p>
 <div className="gl-no-print">{file('workspace','Open industrial workspace JSON')}
 <fieldset className="gl-fieldset"><legend>Organisation and reporting year</legend>
 <div className="gl-actions"><Button variant="secondary" onClick={async()=>{const v=rev.current;if(await confirm('Copy the current workspace profile?')&&v===rev.current)edit(f=>({...f,profile:{...profile},coverageConfirmed:false}));}}>Use workspace profile</Button>{onUseProfile&&<Button variant="secondary" onClick={async()=>{const v=rev.current;if(await confirm('Use this organisation profile in the other MatterCount tools? Existing inventories remain unchanged.')&&v===rev.current)onUseProfile({...form.profile});}}>Use in other tools</Button>}</div>
 <div className="gl-grid">{([{k:'organisation',l:'Organisation',m:120},{k:'periodStart',l:'Reporting start (YYYY-MM-DD)',m:10},{k:'periodEnd',l:'Reporting end (YYYY-MM-DD)',m:10},{k:'geography',l:'Default geography',m:40},{k:'boundaryNote',l:'Boundary, included entities and exclusions',m:500}] as const).map(x=><Field key={x.k} id={'mc-industrial-'+x.k} label={x.l} max={x.m} value={form.profile[x.k]} onChange={v=>patchProfile(x.k,v)}/>)}
 <Choice id="mc-industrial-boundary" label="Consolidation approach" value={form.profile.boundary} options={opts(['operational_control','financial_control','equity_share'])} onChange={v=>patchProfile('boundary',v)}/></div>
 </fieldset>
 <fieldset className="gl-fieldset"><legend>Facility directory</legend><p>Use exact facility names and geography codes in source records. Site-level notes document coverage and exclusions.</p>
 {form.sites.map((s,i)=><fieldset className="gl-fieldset gl-line" key={s.id}><legend>Facility {i+1}</legend><div className="gl-grid">
 <Field id={'mc-industrial-'+s.id+'-name'} label="Facility name" value={s.name} onChange={v=>patchSite(s.id,{name:v})}/><Field id={'mc-industrial-'+s.id+'-geo'} label="Geography" max={40} value={s.geography} onChange={v=>patchSite(s.id,{geography:v})}/>
 <Choice id={'mc-industrial-'+s.id+'-inc'} label="Boundary" value={s.included?'yes':'no'} options={[{value:'yes',label:'Included'},{value:'no',label:'Excluded'}]} onChange={v=>patchSite(s.id,{included:v==='yes'})}/>
 {(['energy','water','waste'] as const).map(k=><Choice key={k} id={'mc-industrial-'+s.id+'-'+k} label={k+' coverage'} value={s[k]} options={coverage} onChange={v=>patchSite(s.id,{[k]:v})}/>)}
 <Field id={'mc-industrial-'+s.id+'-note'} label="Coverage and exclusion explanation" max={500} value={s.note} onChange={v=>patchSite(s.id,{note:v})}/></div>
 <Button variant="secondary" onClick={()=>edit(f=>({...f,sites:f.sites.filter(x=>x.id!==s.id),coverageConfirmed:false}))}>Remove facility</Button></fieldset>)}
 <Button variant="secondary" disabled={form.sites.length>=MAX_SITES} onClick={()=>edit(f=>({...f,sites:[...f.sites,blankSite(fresh('F'),f.profile.geography)],coverageConfirmed:false}))}>Add facility</Button></fieldset>
 <fieldset className="gl-fieldset"><legend>Source reports</legend><p>Selected reports are rebuilt, not trusted imported totals. A prior inventory is used only for a comparable historical calculation. Use the action in Reports, Resources or Management to select current records directly.</p>
 {pending&&<div className="gl-actions"><Button variant="primary" onClick={async()=>{if(await addSource(pending.kind,pending.report))onClearPending?.();}}>Use current {labels[pending.kind].toLowerCase()}</Button><Button variant="secondary" onClick={onClearPending}>Dismiss</Button></div>}
 <div className="gl-grid">{types.map(k=><div key={k}>{file(k,labels[k])}{form[k]&&<div className="gl-actions"><span className="gl-hint">Source {form[k]!.inputsHash.slice(0,12)}</span><Button variant="secondary" onClick={()=>edit(f=>({...f,[k]:null,coverageConfirmed:false}))}>Remove source</Button></div>}</div>)}</div>
 </fieldset>
 <fieldset className="gl-fieldset"><legend>Energy consumed</legend><p>Record consumed energy, not avoided energy or cost savings. Use one net consumption boundary; do not count both on-site generation fuel and generated electricity as additional consumption.</p>
 {form.energy.map((s,i)=><fieldset className="gl-fieldset gl-line" key={s.id}><legend>Energy record {i+1}</legend><div className="gl-grid">
 <Choice id={'mc-industrial-'+s.id+'-site'} label="Facility" value={s.site} options={siteOptions} onChange={v=>patchEnergy(s.id,{site:v})}/>
 <Choice id={'mc-industrial-'+s.id+'-unit'} label="Unit" value={s.unit} options={opts(ENERGY_UNITS)} onChange={v=>patchEnergy(s.id,{unit:v as EnergyActivity['unit']})}/>
 {([{k:'activity',l:'Energy source / consumed activity',m:120},{k:'quantity',l:'Quantity',m:40},{k:'start',l:'Activity start (YYYY-MM-DD)',m:10},{k:'end',l:'Activity end (YYYY-MM-DD)',m:10},{k:'reference',l:'Consumption source reference',m:300}] as const).map(x=><Field key={x.k} id={'mc-industrial-'+s.id+'-'+x.k} label={x.l} max={x.m} decimal={x.k==='quantity'} value={s[x.k]} onChange={v=>patchEnergy(s.id,{[x.k]:v})}/>)}</div><Button variant="secondary" onClick={()=>edit(f=>({...f,energy:f.energy.filter(x=>x.id!==s.id),coverageConfirmed:false}))}>Remove energy record</Button></fieldset>)}
 <Button variant="secondary" disabled={form.energy.length>=MAX_ROWS} onClick={()=>edit(f=>({...f,energy:[...f.energy,{...blankEnergy(fresh('E')),start:f.profile.periodStart,end:f.profile.periodEnd}],coverageConfirmed:false}))}>Add energy record</Button>
 </fieldset>
 <fieldset className="gl-fieldset"><legend>Supplier and material declarations</legend><p>Keep supplier-specific quantities, declaration references and factor details. Use the private evidence workflow for PDFs. Supplier factors are not automatically activated in the reviewed registry.</p>
 {form.suppliers.map((s,i)=><fieldset className="gl-fieldset gl-line" key={s.id}><legend>Supplier material {i+1}</legend><div className="gl-grid">
 <Choice id={'mc-industrial-'+s.id+'-site'} label="Receiving facility" value={s.site} options={siteOptions} onChange={v=>patchSupplier(s.id,{site:v})}/>
 <Choice id={'mc-industrial-'+s.id+'-state'} label="Collection status" value={s.state} options={SUPPLIER_STATES.map(v=>({value:v,label:v.replace(/_/g,' ')}))} onChange={v=>patchSupplier(s.id,{state:v as SupplierMaterial['state']})}/>
 {([{k:'supplier',l:'Supplier',m:120},{k:'material',l:'Material or product',m:120},{k:'geography',l:'Production geography',m:40},{k:'quantity',l:'Purchased quantity',m:40},{k:'start',l:'Purchase period start (YYYY-MM-DD)',m:10},{k:'end',l:'Purchase period end (YYYY-MM-DD)',m:10},{k:'declaration',l:'Supplier declaration / evidence reference',m:300}] as const).map(x=><Field key={x.k} id={'mc-industrial-'+s.id+'-'+x.k} label={x.l} max={x.m} decimal={x.k==='quantity'} value={s[x.k]} onChange={v=>patchSupplier(s.id,{[x.k]:v})}/>)}
 <Choice id={'mc-industrial-'+s.id+'-unit'} label="Quantity unit" value={s.unit} options={opts(UNITS)} onChange={v=>patchSupplier(s.id,{unit:v as SupplierMaterial['unit']})}/></div>
 <details className="gl-fieldset"><summary>Supplier-specific factor details</summary><div className="gl-grid">
 {([{k:'factor',l:'Factor value',m:40},{k:'sourceUrl',l:'Source HTTPS URL',m:500},{k:'locator',l:'Source document version and row',m:300},{k:'gwp',l:'Gas/GWP basis',m:120},{k:'boundary',l:'Lifecycle boundary and allocation',m:500},{k:'validFrom',l:'Factor valid from (YYYY-MM-DD)',m:10},{k:'validTo',l:'Factor valid to (YYYY-MM-DD)',m:10},{k:'rights',l:'Permission / rights evidence',m:300}] as const).map(x=><Field key={x.k} id={'mc-industrial-'+s.id+'-'+x.k} label={x.l} max={x.m} decimal={x.k==='factor'} value={s[x.k]} onChange={v=>patchSupplier(s.id,{[x.k]:v})}/>)}
 <Choice id={'mc-industrial-'+s.id+'-factorunit'} label="Factor input unit" value={s.factorUnit} options={opts(UNITS)} onChange={v=>patchSupplier(s.id,{factorUnit:v as SupplierMaterial['factorUnit']})}/><Choice id={'mc-industrial-'+s.id+'-out'} label="Factor output" value={s.output} options={opts(OUTPUTS)} onChange={v=>patchSupplier(s.id,{output:v as SupplierMaterial['output']})}/></div></details>
 <div className="gl-actions">{onEstimateActivity&&<Button variant="secondary" onClick={()=>{try{onEstimateActivity(supplierDraft(form,s));}catch(e){fail(e);}}}>Estimate purchased material</Button>}<Button variant="secondary" onClick={()=>edit(f=>({...f,suppliers:f.suppliers.filter(x=>x.id!==s.id)}))}>Remove supplier record</Button></div></fieldset>)}
 <Button variant="secondary" disabled={form.suppliers.length>=MAX_SUPPLIERS} onClick={()=>edit(f=>({...f,suppliers:[...f.suppliers,{...blankSupplier(fresh('S')),start:f.profile.periodStart,end:f.profile.periodEnd}]}))}>Add supplier material</Button>{onSupplierBatch&&<Button variant="secondary" disabled={!form.suppliers.length} onClick={()=>{try{const r=buildIndustrial(form);if(r.suppliers.some(s=>!s.ready))throw Error('Complete the supplier declarations, quantities, reporting dates and receiving facilities first.');onSupplierBatch(r.inputs);}catch(e){fail(e);}}}>Prepare supplier accounting batch</Button>}</fieldset>
 <fieldset className="gl-fieldset"><legend>Intensity and coverage</legend><p>Use turnover in INR and production output for the same period and boundary. These are raw INR intensities, not PPP-adjusted BRSR metrics.</p><div className="gl-grid">
 {([{k:'turnover',l:'Turnover (INR)',m:40},{k:'turnoverEvidence',l:'Turnover evidence',m:300},{k:'output',l:'Physical output',m:40},{k:'outputUnit',l:'Output unit',m:80},{k:'outputEvidence',l:'Output source and coverage',m:300}] as const).map(x=><Field key={x.k} id={'mc-industrial-'+x.k} label={x.l} max={x.m} decimal={x.k==='turnover'||x.k==='output'} value={form[x.k]} onChange={v=>edit(f=>({...f,[x.k]:v}))}/>)}</div><label><Checkbox checked={form.coverageConfirmed} onChange={e=>edit(f=>({...f,coverageConfirmed:e.target.checked}))}/> Confirm the declared facilities, relevant activity coverage and avoidance of duplicated energy or resource records.</label></fieldset>
 <div className="gl-actions"><Button variant="primary" onClick={()=>{try{setReport(buildIndustrial(form));setNotice('');}catch(e){setReport(null);fail(e);}}}>Build industrial dashboard</Button><Button variant="secondary" onClick={async()=>{const v=rev.current;if(await confirm('Clear all industrial workspace entries?')&&v===rev.current)edit(()=>blankIndustrial());}}>Clear workspace</Button></div>{notice&&<p role="alert">{notice}</p>}</div>
 {report&&<article className="gl-report"><h2>Industrial environmental dashboard</h2><p>{report.inputs.profile.organisation||'UNKNOWN'} / {report.inputs.profile.periodStart||'UNKNOWN'} to {report.inputs.profile.periodEnd||'UNKNOWN'}</p>{report.issues.length>0&&<ul className="gl-list">{report.issues.map(x=><li key={x}>{x}</li>)}</ul>}
 <div className="mc-industrial-grid">{report.metrics.map(m=><section key={m.key} className="mc-industrial-card"><h3>{m.label}</h3><strong>{m.value??'UNKNOWN'}</strong><p>{m.unit}</p><p className="gl-hint">{m.reason}</p></section>)}</div>
 <h3>Separate selected activity estimates</h3><GlTable label="Selected estimates" data={report.estimates} columns={[{header:'Basis',rowHeader:true,render:m=>m.basis},{header:'Value',render:m=>m.value===null?'UNKNOWN':m.value+' '+m.unit},{header:'Note',render:m=>m.reason}]}/>
 <h3>Prior-period comparison</h3><GlTable label="Prior comparable period" data={report.history} columns={[{header:'Basis',rowHeader:true,render:m=>m.basis},{header:'Current tCO2e',render:m=>m.current??'UNKNOWN'},{header:'Prior tCO2e',render:m=>m.previous??'UNKNOWN'},{header:'Change',render:m=>m.changePct===null?'UNKNOWN':m.changePct+'%'},{header:'Comparability',render:m=>m.reason}]}/>{report.target&&<p>Reduction scenario target: {report.target.value===null?'UNKNOWN':report.target.value+' tCO2e'}; actual reduction against comparable baseline: {report.target.actualReductionPct===null?'UNKNOWN':report.target.actualReductionPct+'%'}; {report.target.reason}</p>}
 <h3>Environmental disclosure indicators</h3><p>Preparation for GHG and BRSR environmental evidence. Confirm the exact current SEBI requirements, PPP adjustments and applicable reporting units separately.</p><GlTable label="Environmental indicators" data={report.intensities} columns={[{header:'Metric',rowHeader:true,render:m=>m.metric},{header:'Per INR',render:m=>m.perINR===null?'UNKNOWN':m.perINR+' '+m.unit+'/INR'},{header:'Per output',render:m=>m.perOutput===null?'UNKNOWN':m.perOutput+' '+m.unit+'/'+report.inputs.outputUnit}]}/>
 <h3>Supplier declaration readiness</h3><GlTable label="Supplier declarations" data={report.inputs.suppliers.map((s,i)=>({s,r:report.suppliers[i]}))} columns={[{header:'Supplier / material',rowHeader:true,render:x=>x.s.supplier+' / '+x.s.material},{header:'Quantity',render:x=>x.s.quantity?x.s.quantity+' '+x.s.unit:'UNKNOWN'},{header:'Collection',render:x=>x.s.state.replace(/_/g,' ')},{header:'Evidence',render:x=>x.r.ready?'Recorded':'Outstanding'},{header:'Factor fields',render:x=>x.r.factorReady?'Entered':'Incomplete'}]}/>
 <p>{report.limits}</p><p className="gl-hint">Inputs checksum: {report.inputsHash}</p>
 <div className="gl-no-print"><h3>BRSR evidence workbook</h3><p>Prepare Sections A, B and C, Core evidence and environmental indicator rows. Complete the current statutory annex, applicable units, PPP denominators and assurance separately.</p><Choice id="mc-industrial-brsr-basis" label="Scope 2 basis for combined GHG evidence" value={brsrBasis} options={[{value:'scope2_location',label:'Location-based'},{value:'scope2_market',label:'Market-based'}]} onChange={v=>setBrsrBasis(v as Scope2Basis)}/><Button variant="secondary" onClick={()=>{try{downloadWorkbook('mattercount-brsr-evidence.xlsx',brsrEvidenceWorkbook(report,brsrBasis));}catch(e){fail(e);}}}>Download BRSR evidence workbook</Button></div>
 <div className="gl-actions gl-no-print">{onPrepareRecord&&<Button variant="primary" onClick={()=>onPrepareRecord(report)}>Prepare private save</Button>}<Button variant="secondary" onClick={()=>download(report)}>Download JSON</Button><Button variant="secondary" onClick={()=>{try{downloadWorkbook('mattercount-industrial.xlsx',industrialWorkbook(report));}catch(e){fail(e);}}}>Download Excel</Button><Button variant="secondary" onClick={()=>window.print()}>Print or save as PDF</Button></div></article>}
 <style jsx>{`
 .mc-industrial-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:var(--space-3);margin:var(--space-3) 0}
 .mc-industrial-card{border:1px solid var(--public-card-hairline);border-radius:var(--public-card-radius);padding:var(--public-card-padding);overflow-wrap:anywhere}
 .mc-industrial-card h3,.mc-industrial-card p{margin:0 0 var(--space-2)}.mc-industrial-card strong{font-size:var(--public-card-size)}
 @media(max-width:640px){.mc-industrial-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
 `}</style></div>;
}
