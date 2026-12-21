import {printReport} from '../documents/DocumentPrint';
import React from 'react';
import Button from '../ui/Button';
import Checkbox from '../ui/Checkbox';
import Select from '../ui/Select';
import GlTable from './GlTable';
import MatterCountStyles from './MatterCountStyles';
import {useMatterCountConfirm} from './useMatterCountConfirm';
import {estimateWorkbook} from '../../lib/mattercount/workbookExport';
import {downloadWorkbook} from './downloadWorkbook';
import {blankEstimate,blankLine,buildEstimate,importEstimate,reviewDossier,relevantStages,PREVIEW_FACTORS,compatiblePreviewFactors,proposeExactFactor,STAGE_LABELS,UNITS,OUTPUTS,ESTIMATE_LIMIT} from '../../lib/mattercount/factorEstimate';
import type {EstimateForm,EstimateLine,EstimateReport,Mode,Stage} from '../../lib/mattercount/factorEstimate';
const choices=(v:readonly string[])=>[{value:'',label:'Choose'},...v.map(x=>({value:x,label:x}))];
function Field({id,label,value,onChange,max=300,decimal=false}:{id:string;label:string;value:string;onChange:(v:string)=>void;max?:number;decimal?:boolean}){
 return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor={id} className="gl-label">{label}</label><input id={id} type="text" inputMode={decimal?'decimal':'text'} className="gl-input" data-public-form-field="" maxLength={max} value={value} onChange={e=>onChange(e.target.value)}/></div></div>;
}
function Choice({id,label,value,options,onChange}:{id:string;label:string;value:string;options:{value:string;label:string}[];onChange:(s:string)=>void}){
 return <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor={id} className="gl-label">{label}</label><Select id={id} ariaLabel={label} value={value} options={options} onChange={onChange} className="gl-input" menuClassName="public-checkout-select"/></div></div>;
}
function download(name:string,raw:unknown){const u=URL.createObjectURL(new Blob([JSON.stringify(raw,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=u;a.download=name;document.body.appendChild(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(u),1000);}
export default function FactorEstimate({initialForm,pendingForm,onClearPending,onPrepareRecord,onUseInProgramme}:{initialForm?:EstimateForm;pendingForm?:EstimateForm|null;onClearPending?:()=>void;onPrepareRecord?:(r:EstimateReport)=>void;onUseInProgramme?:(r:EstimateReport)=>void}={}){
 const [form,setForm]=React.useState<EstimateForm>(()=>initialForm??blankEstimate()),[report,setReport]=React.useState<EstimateReport|null>(null),[notice,setNotice]=React.useState('');
 const [confirm,dialog]=useMatterCountConfirm(),rev=React.useRef(0),next=React.useRef(2);
 const edit=(fn:(f:EstimateForm)=>EstimateForm)=>{rev.current++;setForm(fn);setReport(null);setNotice('');};
 const field=(key:keyof EstimateForm,v:string)=>edit(f=>({...f,[key]:v,coverageConfirmed:false}));
 const row=(id:string,patch:Partial<EstimateLine>)=>edit(f=>({...f,lines:f.lines.map(l=>l.id===id?{...l,...patch}:l),coverageConfirmed:false,rightsConfirmed:false}));
 const example=async(id:string)=>{
  const selected=PREVIEW_FACTORS.find(c=>c.id===id);if(!selected)return;const candidate=selected.fields;
  const version=rev.current;if(!(await confirm('Replace this estimate with a worked example using '+selected.label+' and an illustrative 1,000 units of activity?'))||version!==rev.current)return;
  const f=blankEstimate();
  edit(()=>({...f,subject:'Worked example: '+selected.label,start:candidate.validFrom,end:candidate.validTo,boundary:candidate.boundary,rightsConfirmed:false,lines:[{...blankLine('L1'),...candidate,quantity:'1000',unit:candidate.factorUnit,geography:candidate.factorGeography==='GLOBAL'?'IN':candidate.factorGeography,evidence:'Illustrative activity quantity, not a measured record'}]}));
 };
 const applyFactor=async(id:string,choice:string)=>{
  const c=PREVIEW_FACTORS.find(x=>x.id===choice);if(!c)return;const version=rev.current;
  if(!(await confirm('Replace the activity description and factor source details? Your quantity, geography and activity evidence will remain unchanged.'))||version!==rev.current)return;
  row(id,c.fields);
 };
 const match=async(l:EstimateLine)=>{const matches=compatiblePreviewFactors(l,form.start,form.end);if(matches.length!==1){setNotice(matches.length?'Multiple compatible sources; choose explicitly.':'No exact published match for activity, unit, geography and period. Enter an applicable source manually.');return;}await applyFactor(l.id,matches[0].id);};
 const matchAll=async()=>{const t=rev.current,lines=form.lines.map(l=>proposeExactFactor(l,form.start,form.end)),count=lines.filter((l,i)=>l!==form.lines[i]).length;if(!count){setNotice('No new exact matches. Existing sources are preserved; select a compatible source manually.');return;}if(await confirm('Fill '+count+' exact source match(es)? Confirm applicability and rights before calculation.')&&t===rev.current)edit(f=>({...f,lines,rightsConfirmed:false,coverageConfirmed:false}));};
 const read=async(e:React.ChangeEvent<HTMLInputElement>)=>{const file=e.target.files?.[0];e.target.value='';if(!file)return;const version=++rev.current;try{
  if(file.size>1_000_000)throw Error('Choose JSON up to 1 MB.');const r=importEstimate(await file.text());if(version!==rev.current)return;
  if(!(await confirm('Replace this estimate with the selected file?'))||version!==rev.current)return;setForm(r.inputs);setReport(r);setNotice('');
 }catch(err){if(version===rev.current)setNotice(err instanceof Error?err.message:'Import failed.');}};
 const add=()=>{let id='L'+next.current++;while(form.lines.some(l=>l.id===id))id='L'+next.current++;edit(f=>({...f,lines:[...f.lines,blankLine(id)],coverageConfirmed:false}));};
 const product=form.mode!=='activity';
 const fields=[['activity','Activity description',120],['quantity','Activity quantity',40],['geography','Activity geography (e.g. IN, GB)',40],['evidence','Quantity evidence / reference',300],['factorValue','Emission factor value',40],['factorGeography','Factor geography',40],['validFrom','Factor valid from (YYYY-MM-DD)',10],['validTo','Factor valid to (YYYY-MM-DD)',10],['source','Publisher, dataset and version',300],['sourceUrl','Source HTTPS URL',500],['locator','Source table / row / locator',300],['gwp','GWP basis (or CO2 only)',120],['boundary','Factor boundary',500],['rights','Reuse terms / authority reference',300],['allocation','Allocation (%)',40],['allocationNote','Allocation explanation',300]] as const;
 return <div className="gl-wrap" data-gl-tool="factor-estimate"><MatterCountStyles/>{dialog}
 <h2>Emission estimates and product footprints</h2><p>Calculate from published or customer-entered factors. Results remain separate from reviewed inventories.</p>
 <div className="gl-no-print">
 {pendingForm&&<fieldset className="gl-fieldset"><legend>Activity ready to calculate</legend><p>Use the copied activity quantity and evidence. Choose a compatible source and complete the missing details before calculating.</p><div className="gl-actions"><Button variant="primary" onClick={async()=>{const v=rev.current;if(await confirm('Replace the current estimate with this activity?')&&v===rev.current){edit(()=>pendingForm);onClearPending?.();}}}>Use selected activity</Button><Button variant="secondary" onClick={onClearPending}>Dismiss</Button></div></fieldset>}
 <div className="gl-actions"><Button variant="secondary" onClick={()=>void matchAll()}>Match all empty factor fields</Button><Button variant="secondary" onClick={()=>void example('in-lifecycle-2025')}>Load India example</Button><Button variant="secondary" onClick={()=>void example('gb-gas-2026')}>Load UK fuel example</Button><Button variant="secondary" onClick={()=>void example('global-ncv-diesel-2026')}>Load net-CV diesel example</Button><Button variant="secondary" onClick={async()=>{const v=rev.current;if(await confirm('Clear all estimate entries?')&&v===rev.current)edit(()=>blankEstimate());}}>Clear estimate</Button></div>
 <div className="gl-field"><div className="public-outlined-field" data-public-integrated-field=""><label htmlFor="mc-est-file" className="gl-label">Open estimate (JSON)</label><input id="mc-est-file" className="gl-file" type="file" accept=".json,application/json" data-public-file-field="" onChange={e=>void read(e)}/></div></div>
 <fieldset className="gl-fieldset"><legend>Calculation boundary</legend>
 <div className="gl-grid"><Choice id="mc-est-mode" label="Calculation type" value={form.mode} options={[{value:'activity',label:'Single activity calculation'},{value:'cradle_to_gate',label:'Product screening: cradle to gate'},{value:'cradle_to_grave',label:'Product screening: cradle to grave'}]} onChange={async v=>{if(v===form.mode)return;const ticket=rev.current;if(await confirm('Change calculation type and clear current activities?')&&ticket===rev.current)edit(()=>blankEstimate(v as Mode));}}/>
 {([{key:'subject',label:'Organisation, activity or product',max:120},{key:'start',label:'Period start (YYYY-MM-DD)',max:10},{key:'end',label:'Period end (YYYY-MM-DD)',max:10},{key:'boundary',label:'Calculation boundary and exclusions',max:500},...(product?[{key:'referenceQuantity',label:'Reference output quantity',max:40},{key:'referenceUnit',label:'Reference unit or function',max:120}]:[])] as const).map(s=><Field key={s.key} id={'mc-est-'+s.key} label={s.label} max={s.max} decimal={s.key==='referenceQuantity'} value={form[s.key as 'subject'|'start'|'end'|'boundary'|'referenceQuantity'|'referenceUnit']} onChange={v=>field(s.key as keyof EstimateForm,v)}/>)}</div>
 {product&&<><p>Record the activities, allocation and coverage for every selected lifecycle stage.</p>{relevantStages(form.mode).map(stage=><fieldset key={stage} className="gl-fieldset"><legend>{STAGE_LABELS[stage]}</legend><div className="gl-grid"><Choice id={'mc-est-stage-'+stage} label="Stage coverage" value={form.decisions[stage].state} options={[{value:'unassessed',label:'Not assessed'},{value:'included',label:'Included'},{value:'not_applicable',label:'Not applicable'}]} onChange={v=>edit(f=>({...f,coverageConfirmed:false,decisions:{...f.decisions,[stage]:{...f.decisions[stage],state:v as EstimateForm['decisions'][Stage]['state']}}}))}/><Field id={'mc-est-stage-note-'+stage} label="Coverage explanation" max={500} value={form.decisions[stage].note} onChange={v=>edit(f=>({...f,coverageConfirmed:false,decisions:{...f.decisions,[stage]:{...f.decisions[stage],note:v}}}))}/></div></fieldset>)}</>}
 </fieldset>
 {form.lines.map((l,i)=><fieldset key={l.id} className="gl-fieldset"><legend>Activity {i+1}</legend>
 <div className="gl-grid">{product&&<Choice id={'mc-est-'+l.id+'-stage'} label="Lifecycle stage" value={l.stage} options={relevantStages(form.mode).map(s=>({value:s,label:STAGE_LABELS[s]}))} onChange={v=>row(l.id,{stage:v as Stage})}/>}
 <Choice id={'mc-est-'+l.id+'-candidate'} label="Published source (optional)" value="" options={[{value:'',label:'Enter your own source'},...PREVIEW_FACTORS.map(c=>({value:c.id,label:c.label}))]} onChange={v=>void applyFactor(l.id,v)}/><div className="gl-field"><Button variant="secondary" onClick={()=>void match(l)}>Find matching factor</Button><p className="gl-hint">Matches exact activity, period, units and geography. Review the proposed factor before use.</p></div>
 <Choice id={'mc-est-'+l.id+'-unit'} label="Activity unit" value={l.unit} options={choices(UNITS)} onChange={v=>row(l.id,{unit:v as EstimateLine['unit']})}/>
 <Choice id={'mc-est-'+l.id+'-factor-unit'} label="Factor input unit" value={l.factorUnit} options={choices(UNITS)} onChange={v=>row(l.id,{factorUnit:v as EstimateLine['factorUnit']})}/>
 <Choice id={'mc-est-'+l.id+'-output'} label="Factor output unit" value={l.output} options={choices(OUTPUTS)} onChange={v=>row(l.id,{output:v as EstimateLine['output']})}/>
 {fields.filter(([k])=>product||!['allocation','allocationNote'].includes(k)).map(([key,label,max])=><Field key={key} id={'mc-est-'+l.id+'-'+key} label={label} max={max} decimal={['quantity','factorValue','allocation'].includes(key)} value={l[key]} onChange={v=>row(l.id,{[key]:v})}/>)}</div>
 {product&&<Button variant="secondary" onClick={()=>edit(f=>({...f,lines:f.lines.filter(x=>x.id!==l.id),coverageConfirmed:false}))}>Remove activity {i+1}</Button>}
 </fieldset>)}
 {product&&<Button variant="secondary" disabled={form.lines.length>=ESTIMATE_LIMIT} onClick={add}>Add activity</Button>}
 <p className="gl-hint"><a href="https://cea.nic.in/cdm-co2-baseline-view?mappingId=234&amp;lang=en" target="_blank" rel="noopener noreferrer">CEA grid database</a> for India: enter the applicable factor from a source you are authorised to use. Do not apply UK factors to India. Published sources: <a href="https://ember-energy.org/latest-insights/global-electricity-review-2026/major-countries-and-regions/" target="_blank" rel="noopener noreferrer">Ember, India lifecycle data 2025</a> (CC BY 4.0), <a href="https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026" target="_blank" rel="noopener noreferrer">DESNZ 2026</a>, <a href="https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/" target="_blank" rel="noopener noreferrer">OGL v3.0</a>.</p>
 <p><label><Checkbox checked={form.rightsConfirmed} onChange={e=>edit(f=>({...f,rightsConfirmed:e.target.checked}))}/> I have the authority to use the source data and have checked the stated activity and factor details.</label></p>
 {product&&<p><label><Checkbox checked={form.coverageConfirmed} onChange={e=>edit(f=>({...f,coverageConfirmed:e.target.checked}))}/> I have checked all selected stages, allocations and possible double counting.</label></p>}
 <Button variant="primary" onClick={()=>{try{setReport(buildEstimate(form));setNotice('');}catch(e){setReport(null);setNotice(e instanceof Error?e.message:'Could not calculate.');}}}>Calculate estimate</Button>
 {notice&&<p role="alert">{notice}</p>}</div>
 {report&&<article className="gl-report" aria-label="Calculation estimate"><h2>Calculation results</h2><p>{report.inputs.subject} / {report.inputs.start} to {report.inputs.end}</p>
 <p className="gl-headline">{report.totalKg===null?'UNKNOWN':report.totalKg+' '+report.outputUnit}</p>{product&&<p>Per {report.inputs.referenceUnit||'reference unit'}: {report.perReference===null?'UNKNOWN':report.perReference+' kgCO2e'}</p>}
 {report.issues.length>0&&<ul className="gl-list">{report.issues.map(s=><li key={s}>{s}</li>)}</ul>}
 <GlTable label="Activity calculations" data={report.inputs.lines.map((l,i)=>({l,r:report.lines[i]}))} columns={[{header:'Activity',rowHeader:true,render:x=>x.l.activity||'UNKNOWN'},{header:'Factor',render:x=>x.l.factorValue+' '+x.l.output+'/'+x.l.factorUnit},{header:'Result',render:x=>x.r.valueKg===null?'UNKNOWN':x.r.valueKg+' '+x.r.unit},{header:'Source / calculation note',render:x=>x.l.source+'; '+x.l.locator+'; '+x.r.reason}]}/>
 <p>{report.note}</p><p className="gl-hint">Input checksum: {report.inputsHash}</p>
 <div className="gl-actions gl-no-print">{onPrepareRecord&&<Button variant="primary" onClick={()=>onPrepareRecord(report)}>Prepare private save</Button>}{onUseInProgramme&&report.inputs.mode==='activity'&&<Button variant="secondary" onClick={()=>onUseInProgramme(report)}>Use in environmental dashboard</Button>}<Button variant="secondary" onClick={()=>download('mattercount-estimate.json',report)}>Download JSON</Button><Button variant="secondary" onClick={()=>{try{downloadWorkbook('mattercount-estimate.xlsx',estimateWorkbook(report));}catch(e){setNotice(e instanceof Error?e.message:'Workbook export failed.');}}}>Download Excel</Button><Button variant="secondary" onClick={()=>download('mattercount-factor-review-request.json',reviewDossier(report))}>Prepare factor review file</Button><Button variant="secondary" onClick={printReport}>Print or save as PDF</Button></div></article>}
 </div>;
}
