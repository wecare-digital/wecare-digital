import {printReport} from '../documents/DocumentPrint';
import React from 'react';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import Select from '../ui/Select';
import GlTable from './GlTable';
import MatterCountStyles from './MatterCountStyles';
import {buildScope12ExportRecord} from '../../lib/mattercount/scope12';
import type {Scope12Inventory} from '../../lib/mattercount/scope12';
import type {Scope3Report,Boundary} from '../../lib/mattercount/scope3';
import type {MatterCountProfile} from '../../lib/mattercount/workspaceProfile';
import {buildCorporateReport,corporateSource12,corporateSource3,importCorporateReport,corporateCsv,emptyCorporateForm,emptyFacility,MAX_CORPORATE_SOURCES,CORPORATE_BASES} from '../../lib/mattercount/corporateReport';
import type {CorporateForm,CorporateReport,CorporateBasis,Facility,SiteDecision} from '../../lib/mattercount/corporateReport';
import { useMatterCountConfirm } from './useMatterCountConfirm';
import {corporateWorkbook} from '../../lib/mattercount/workbookExport';
import {downloadWorkbook} from './downloadWorkbook';

const bases:Record<CorporateBasis,string>={scope1:'Scope 1',scope2_location:'Scope 2 location-based',scope2_market:'Scope 2 market-based',scope3:'Scope 3'};
const choices=[{value:'unassessed',label:'Not assessed'},{value:'recorded',label:'All relevant activities recorded'},{value:'not_applicable',label:'Not applicable (explain)'}];
const boundaryChoices=[{value:'',label:'Choose approach'},{value:'operational_control',label:'Operational control'},{value:'financial_control',label:'Financial control'},{value:'equity_share',label:'Equity share'}];
function Field({id,label,value,onChange,max=120,decimal=false}:{id:string;label:string;value:string;onChange:(s:string)=>void;max?:number;decimal?:boolean}){
 return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor={id}>{label}</label><input id={id} type="text" inputMode={decimal?'decimal':'text'} data-public-form-field="" className="gl-input" maxLength={max} value={value} onChange={e=>onChange(e.target.value)}/></div></div>;
}
function Choice({id,label,value,options,onChange}:{id:string;label:string;value:string;options:{value:string;label:string}[];onChange:(s:string)=>void}){
 return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor={id}>{label}</label><Select id={id} ariaLabel={label} className="gl-input" menuClassName="public-checkout-select" value={value} options={options} onChange={onChange}/></div></div>;
}
function download(name:string,type:string,value:string){const u=URL.createObjectURL(new Blob([value],{type:type+';charset=utf-8'})),a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1000);}
export default function ReportingWorkspace({profile,scope12,scope3,initialForm,onPrepareRecord,onUseIndustrial}:{profile:MatterCountProfile;scope12:Scope12Inventory|null;scope3:Scope3Report|null;initialForm?:CorporateForm;onPrepareRecord?:(report:CorporateReport)=>void;onUseIndustrial?:(r:CorporateReport,prior:boolean)=>void}){
  const [ askConfirm, confirmDialog ] = useMatterCountConfirm();
 const [form,setForm]=React.useState<CorporateForm>(()=>initialForm??emptyCorporateForm());
 const [report,setReport]=React.useState<CorporateReport|null>(null);
 const [notice,setNotice]=React.useState(''),[error,setError]=React.useState(false);
 const rev=React.useRef(0),nextId=React.useRef(1);
 const heading=React.useRef<HTMLHeadingElement>(null);
 const change=(fn:(f:CorporateForm)=>CorporateForm)=>{rev.current++;setForm(fn);setReport(null);setNotice('');};
 const patchProfile=(key:keyof MatterCountProfile,value:string)=>change(f=>({...f,profile:{...f.profile,[key]:value},coverageDeclared:false}));
 const patchSite=(id:string,p:Partial<Facility>)=>change(f=>({...f,facilities:f.facilities.map(s=>s.id===id?{...s,...p}:s),coverageDeclared:false}));
 const patchDen=(key:keyof CorporateForm['denominator'],value:string)=>change(f=>({...f,denominator:{...f.denominator,[key]:value}}));
 const patchPlan=(key:keyof CorporateForm['plan'],value:string)=>change(f=>({...f,plan:{...f.plan,[key]:value}}));
 const failure=(e:unknown)=>{setError(true);setNotice(e instanceof Error?e.message:'Unable to process the record.');};
 const addSite=()=>{if(form.facilities.length>=50)return;let id='F'+nextId.current++;while(form.facilities.some(f=>f.id===id))id='F'+nextId.current++;change(f=>({...f,facilities:[...f.facilities,emptyFacility(id,f.profile.geography)],coverageDeclared:false}));};
 const add12=(raw:unknown)=>{try{const source=corporateSource12(raw);if(form.source12.length>=MAX_CORPORATE_SOURCES)throw Error('At most 20 source inventories.');if(form.source12.some(s=>s.inputsHash===source.inputsHash))throw Error('Source inventory already added.');change(f=>({...f,source12:[...f.source12,source],coverageDeclared:false}));}catch(e){failure(e);}};
 const add3=async(raw:unknown)=>{try{const source=corporateSource3(raw);if(form.source3&&!(await askConfirm('Replace the current organisation-wide Scope 3 source?')))return;change(f=>({...f,source3:source,coverageDeclared:false}));}catch(e){failure(e);}};
 const read=async(e:React.ChangeEvent<HTMLInputElement>,kind:'scope12'|'scope3'|'corporate')=>{
  const file=e.target.files?.[0];e.target.value='';if(!file)return;const version=++rev.current;
  try{if(file.size>1_000_000)throw Error('Choose a JSON report up to 1 MB.');const text=await file.text();if(version!==rev.current)return;
   if(kind==='scope12')add12(JSON.parse(text));else if(kind==='scope3')add3(JSON.parse(text));else{
    if(!(await askConfirm('Replace this consolidation draft with the imported report?')))return;
    const r=importCorporateReport(text);setForm(r.inputs);setReport(r);setError(false);setNotice('Report opened and rebuilt from selected source inputs.');
   }
  }catch(err){if(version===rev.current)failure(err);}
 };
 const build=()=>{try{const r=buildCorporateReport(form);setReport(r);setError(false);setNotice('Consolidation rebuilt. Review all UNKNOWN results and coverage notes.');}catch(e){setReport(null);failure(e);}};
 React.useEffect(()=>{if(report)heading.current?.focus();},[report]);
 const input=(id:string,label:string,kind:'scope12'|'scope3'|'corporate')=><div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label className="gl-label" htmlFor={id}>{label}</label><input id={id} type="file" accept=".json,application/json" className="gl-file" data-public-file-field="" onChange={e=>void read(e,kind)}/></div></div>;
 return <div className="gl-wrap" data-gl-tool="corporate">{confirmDialog}<MatterCountStyles/>
 <div className="gl-no-print"><h2>Organisation, facilities and reporting</h2><p>Build a consolidated evidence-backed draft from explicit source inventories. Scope 1, Scope 2 location and market, and Scope 3 are kept separate. The tool never turns unknown or non-applicable sources into zero.</p>
 {input('mc-corp-file','Open a saved consolidated report (JSON)','corporate')}
 <fieldset className="gl-fieldset"><legend>1. Reporting boundary</legend>
 <Button variant="secondary" onClick={async()=>{if(await askConfirm('Copy current workspace profile into this report? Existing source records remain unchanged.'))change(f=>({...f,profile:{...profile},coverageDeclared:false}));}}>Use workspace profile</Button>
 <div className="gl-grid">{([{key:'organisation',label:'Organisation'},{key:'periodStart',label:'Reporting start (YYYY-MM-DD)',max:10},{key:'periodEnd',label:'Reporting end (YYYY-MM-DD)',max:10},{key:'geography',label:'Default geography'},{key:'boundaryNote',label:'Included entities, allocation approach and exclusions',max:500}] as const).map(f=><Field key={f.key} id={'mc-corp-'+f.key} label={f.label} value={form.profile[f.key]} max={'max' in f?f.max:120} onChange={v=>patchProfile(f.key,v)}/>)}
 <Choice id="mc-corp-boundary" label="Consolidation approach" options={boundaryChoices} value={form.profile.boundary} onChange={v=>patchProfile('boundary',v as Boundary)}/></div></fieldset>
 <fieldset className="gl-fieldset"><legend>2. Facility directory</legend><p className="gl-hint">Enter exact facility names and geographies used in the source inventories. One source inventory per included facility; one inventory may contain multiple sites. Record exclusions and allocation assumptions.</p>
 {form.facilities.map((site,i)=><fieldset className="gl-fieldset gl-line" key={site.id}><legend>Facility {i+1}</legend><div className="gl-grid">
 <Field id={'mc-corp-'+site.id+'-name'} label="Facility name" value={site.name} onChange={v=>patchSite(site.id,{name:v})}/>
 <Field id={'mc-corp-'+site.id+'-geo'} label="Geography code" value={site.geography} onChange={v=>patchSite(site.id,{geography:v})}/>
 <Choice id={'mc-corp-'+site.id+'-include'} label="Boundary inclusion" value={site.included?'yes':'no'} options={[{value:'yes',label:'Included'},{value:'no',label:'Excluded (explain)'}]} onChange={v=>patchSite(site.id,{included:v==='yes'})}/>
 <Choice id={'mc-corp-'+site.id+'-scope1'} label="Scope 1 coverage" value={site.scope1} options={choices} onChange={v=>patchSite(site.id,{scope1:v as SiteDecision})}/>
 <Choice id={'mc-corp-'+site.id+'-scope2'} label="Scope 2 coverage" value={site.scope2} options={choices} onChange={v=>patchSite(site.id,{scope2:v as SiteDecision})}/>
 <Field id={'mc-corp-'+site.id+'-note'} label="Coverage, allocation or exclusion explanation" max={500} value={site.note} onChange={v=>patchSite(site.id,{note:v})}/>
 </div><Button variant="secondary" onClick={()=>change(f=>({...f,facilities:f.facilities.filter(s=>s.id!==site.id),coverageDeclared:false}))}>Remove facility {i+1}</Button></fieldset>)}
 <Button variant="secondary" disabled={form.facilities.length>=50} onClick={addSite}>Add facility</Button></fieldset>
 <fieldset className="gl-fieldset"><legend>3. Select source inventories</legend><p className="gl-hint">Inputs are rebuilt using the current registry. Imported totals are ignored. No records leave this page unless you choose a private save.</p>
 <div className="gl-grid">{input('mc-corp-s12','Add Scope 1 and 2 export (JSON)','scope12')}{input('mc-corp-s3','Set organisation-wide Scope 3 export (JSON)','scope3')}</div>
 <div className="gl-actions"><Button variant="secondary" disabled={!scope12||form.source12.length>=MAX_CORPORATE_SOURCES} onClick={()=>{if(scope12)add12(buildScope12ExportRecord(scope12));}}>Add current Scope 1 and 2 report</Button><Button variant="secondary" disabled={!scope3} onClick={()=>{if(scope3)add3(scope3);}}>Use current Scope 3 report</Button></div>
 <GlTable label="Selected Scope 1 and 2 sources" data={form.source12} columns={[
 {header:'Organisation and period',rowHeader:true,render:s=>(s.inputs.context.organisation||'UNKNOWN')+' / '+s.inputs.context.period_start+' to '+s.inputs.context.period_end},
 {header:'Geography / lines',render:s=>s.inputs.context.geography+' / '+s.inputs.lines.length},
 {header:'Source checksum',render:s=>s.inputsHash.slice(0,12)},
 {header:'Action',render:s=><Button variant="secondary" size="sm" onClick={()=>change(f=>({...f,source12:f.source12.filter(x=>x.inputsHash!==s.inputsHash),coverageDeclared:false}))}>Remove</Button>},
 ]}/>
 {form.source3&&<div className="gl-actions"><span>Scope 3 source: {form.source3.inputs.context.organisation||'UNKNOWN'} ({form.source3.inputs.lines.length} lines)</span><Button variant="secondary" onClick={()=>change(f=>({...f,source3:null,coverageDeclared:false}))}>Remove Scope 3 source</Button></div>}
 <label className="gl-label"><Checkbox checked={form.coverageDeclared} onChange={e=>change(f=>({...f,coverageDeclared:e.target.checked}))}/> I have listed all included facilities and relevant sources, applied the stated boundary and allocation approach, and reviewed potential inter-site and cross-scope duplication.</label>
 </fieldset>
 <fieldset className="gl-fieldset"><legend>4. Intensity and reduction scenario (optional)</legend><p className="gl-hint">Use a denominator covering the same organisation and reporting period. Targets are user-declared scenarios, not validated climate commitments.</p>
 <div className="gl-grid"><Field id="mc-corp-den-value" label="Period denominator quantity" decimal max={40} value={form.denominator.value} onChange={v=>patchDen('value',v)}/><Field id="mc-corp-den-unit" label="Denominator unit (e.g. tonne output, INR revenue)" max={80} value={form.denominator.unit} onChange={v=>patchDen('unit',v)}/><Field id="mc-corp-den-source" label="Denominator source and coverage" max={300} value={form.denominator.source} onChange={v=>patchDen('source',v)}/></div>
 <details><summary>Reduction target scenario</summary><div className="gl-grid">
 <Choice id="mc-corp-target-basis" label="Emission basis" value={form.plan.basis} options={[{value:'',label:'Choose basis'},...CORPORATE_BASES.map(b=>({value:b,label:bases[b]}))]} onChange={v=>patchPlan('basis',v)}/>
 {([{key:'baseline',label:'Baseline emissions (tCO2e)',decimal:true,max:40},{key:'baselineStart',label:'Baseline period start (YYYY-MM-DD)',max:10},{key:'baselineEnd',label:'Baseline period end (YYYY-MM-DD)',max:10},{key:'gwpBasis',label:'Baseline GWP basis',max:120},{key:'reductionPct',label:'Target reduction (%)',decimal:true,max:40},{key:'targetYear',label:'Target year',max:4},{key:'note',label:'Baseline source and boundary comparability',max:500}] as const).map(s=><Field key={s.key} id={'mc-corp-plan-'+s.key} label={s.label} max={s.max} decimal={'decimal' in s&&s.decimal} value={form.plan[s.key]} onChange={v=>patchPlan(s.key,v)}/>)}
 </div></details></fieldset>
 <fieldset className="gl-fieldset"><legend>5. Environmental disclosure evidence preparation</legend><p className="gl-hint">Record supporting source references for GHG and environmental reporting, including BRSR preparation. This is not a complete BRSR form or a determination of applicability. <a href="https://www.sebi.gov.in/legal/circulars/dec-2024/industry-standards-on-reporting-of-brsr-core_90091.html" target="_blank" rel="noopener noreferrer">SEBI source reference</a>.</p><div className="gl-grid">
 {([{key:'energy',label:'Energy consumption records'},{key:'water',label:'Water withdrawal, consumption and discharge'},{key:'waste',label:'Waste generated and treatment records'},{key:'methods',label:'Reporting methods, exclusions and review notes'}] as const).map(s=><Field key={s.key} id={'mc-corp-note-'+s.key} label={s.label} value={form.reportingNotes[s.key]} max={500} onChange={v=>change(f=>({...f,reportingNotes:{...f.reportingNotes,[s.key]:v}}))}/>)}
 </div></fieldset>
 <div className="gl-actions"><Button variant="primary" onClick={build}>Build consolidated report</Button><Button variant="secondary" onClick={async()=>{if(await askConfirm('Clear all report entries and selected source inventories?'))change(()=>emptyCorporateForm());}}>Clear report</Button></div>
 {notice&&<p role={error?'alert':'status'} className={'gl-notice '+(error?'is-error':'is-ok')}>{notice}</p>}</div>
 {report&&<article className="gl-report" aria-label="Consolidated environmental draft report"><h2 tabIndex={-1} ref={heading}>Consolidated environmental report</h2><p>{report.inputs.profile.organisation||'UNKNOWN'} / {report.inputs.profile.periodStart||'UNKNOWN'} to {report.inputs.profile.periodEnd||'UNKNOWN'}</p>
 {report.issues.length>0&&<><h3>Coverage issues</h3><ul>{report.issues.map(s=><li key={s}>{s}</li>)}</ul></>}
 <GlTable label="Consolidated scope results" data={report.totals} columns={[
 {header:'Basis',rowHeader:true,render:m=>bases[m.basis]},{header:'tCO2e',render:m=>m.value??m.status},{header:'GWP basis',render:m=>m.gwpBasis??'UNKNOWN'},{header:'Reason',render:m=>m.reason},{header:'Intensity',render:m=>{const i=report.intensity.find(i=>i.basis===m.basis);return i?.value===null||!i?'UNKNOWN':i.value+' '+i.unit;}},
 ]}/>
 <h3>Facility results</h3><GlTable label="Facility results" data={report.facilities.flatMap(f=>f.metrics.map(m=>({name:f.name,geography:f.geography,m})))} columns={[
 {header:'Facility',rowHeader:true,render:f=>f.name+' / '+f.geography},{header:'Basis',render:f=>bases[f.m.basis]},{header:'tCO2e',render:f=>f.m.value??f.m.status},{header:'Reason',render:f=>f.m.reason},
 ]}/>
 <h3>Reduction scenario</h3><p>Target: {report.target.value===null?'UNKNOWN':report.target.value+' tCO2e'}; current reduction: {report.target.actualReductionPct===null?'UNKNOWN':report.target.actualReductionPct+'%'}. {report.target.reason}</p>
 <h3>Environmental evidence references</h3><GlTable label="Evidence readiness" data={Object.entries(report.inputs.reportingNotes).map(([key,note])=>({key,note}))} columns={[{header:'Topic',rowHeader:true,render:s=>s.key},{header:'User-provided reference',render:s=>s.note||'UNKNOWN'}]}/>
 <p>{report.limits}</p><p className="gl-hint">Registry: {report.registry.version}; inputs checksum: {report.inputsHash}</p>
 <div className="gl-actions gl-no-print">{onPrepareRecord&&<Button variant="primary" onClick={()=>onPrepareRecord(report)}>Prepare private save</Button>}{onUseIndustrial&&<><Button variant="secondary" onClick={()=>onUseIndustrial(report,false)}>Use in industrial dashboard</Button><Button variant="secondary" onClick={()=>onUseIndustrial(report,true)}>Use as prior-period source</Button></>}<Button variant="secondary" onClick={()=>download('mattercount-corporate.json','application/json',JSON.stringify(report,null,2))}>Download JSON</Button><Button variant="secondary" onClick={()=>download('mattercount-corporate.csv','text/csv',corporateCsv(report))}>Download spreadsheet CSV</Button><Button variant="secondary" onClick={()=>{try{downloadWorkbook('mattercount-corporate.xlsx',corporateWorkbook(report));}catch(e){failure(e);}}}>Download Excel</Button><Button variant="secondary" onClick={printReport}>Print or save as PDF</Button></div></article>}
 </div>;
}
