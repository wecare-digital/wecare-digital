/** Environmental management draft. Selected calculation estimates never enter reviewed corporate totals. */
import * as D from '../greenLedger/decimal.ts';
import {isIsoDate} from '../greenLedger/registry/loader.ts';
import {hashCanonical} from '../greenLedger/sha256.ts';
import {buildEstimate} from './factorEstimate.ts';
import type {EstimateForm,EstimateReport} from './factorEstimate.ts';
import {buildWorkbook} from './workbookExport.ts';

// Compare the parsed host: a substring match also accepts e.g. ember-energy.org.example.com.
function isEmberSource(url:string):boolean{try{const h=new URL(url).hostname.toLowerCase();return h==='ember-energy.org'||h.endsWith('.ember-energy.org');}catch{return false;}}
export const PROGRAMME_SCHEMA='mattercount-environmental-programme/1';
export const MAX_PROGRAMME_ITEMS=100;
export const BASIS=['scope1','scope2_location','scope2_market','scope3','lifecycle'] as const;
export type ProgrammeBasis=typeof BASIS[number];
export const BASIS_NAMES:Record<ProgrammeBasis,string>={scope1:'Scope 1 activity estimates',scope2_location:'Scope 2 location-based estimates',scope2_market:'Scope 2 market-based estimates',scope3:'Scope 3 activity estimates',lifecycle:'Lifecycle or other estimates'};
export const BRSR_TOPICS=[
 ['P1','Integrity, ethics and transparency'],['P2','Sustainable goods and services'],['P3','Employee and worker well-being'],['P4','Stakeholder interests'],['P5','Human rights'],['P6','Environment and restoration'],['P7','Responsible policy advocacy'],['P8','Inclusive growth and equitable development'],['P9','Responsible consumer engagement'],
 ['C1','GHG footprint'],['C2','Water footprint'],['C3','Energy footprint'],['C4','Waste and circularity'],['C5','Employee well-being and safety'],['C6','Gender diversity'],['C7','Inclusive development'],['C8','Fairness towards customers and suppliers'],['C9','Openness of business'],
 ['E1','Scope 1 emissions and factor basis'],['E2','Scope 2 emissions and factor basis'],['E3','Scope 3 emissions and exclusions'],['E4','Energy consumption and intensity'],['E5','Water withdrawal, consumption and discharge'],['E6','Waste by stream and treatment'],['E7','Other air emissions, permits and environmental incidents'],['E8','Environmental impact and mitigation evidence'],
] as const;
export const ACTION_STATES=['planned','in_progress','completed','deferred'] as const;
export const DISCLOSURE_STATES=['unassessed','collecting','evidence_held','not_applicable'] as const;
export type ActionState=typeof ACTION_STATES[number];
export type DisclosureState=typeof DISCLOSURE_STATES[number];
export interface ProgrammeSource{ id:string;facility:string;basis:ProgrammeBasis|'';category:string;mappingNote:string;instrument:string;inputs:EstimateForm;inputsHash:string }
export interface ProgrammeAction{ id:string;title:string;facility:string;owner:string;due:string;status:ActionState;plannedReduction:string;observedReduction:string;measurementPeriod:string;evidence:string;reminder:boolean }
export interface Disclosure{ id:string;status:DisclosureState;owner:string;value:string;unit:string;reference:string;note:string }
export interface ProgrammeForm{organisation:string;start:string;end:string;boundary:string;denominator:string;denominatorUnit:string;denominatorEvidence:string;sources:ProgrammeSource[];actions:ProgrammeAction[];disclosures:Disclosure[]}
export const blankAction=(id:string):ProgrammeAction=>({id,title:'',facility:'',owner:'',due:'',status:'planned',plannedReduction:'',observedReduction:'',measurementPeriod:'',evidence:'',reminder:false});
export const blankProgramme=():ProgrammeForm=>({organisation:'',start:'',end:'',boundary:'',denominator:'',denominatorUnit:'',denominatorEvidence:'',sources:[],actions:[],disclosures:BRSR_TOPICS.map(([id])=>({id,status:'unassessed',owner:'',value:'',unit:'',reference:'',note:''}))});
export function sourceFromEstimate(raw:EstimateReport,id:string):ProgrammeSource{
 const r=buildEstimate(raw.inputs);if(r.inputsHash!==raw.inputsHash||r.inputs.mode!=='activity')throw Error('Choose a single-activity estimate with matching inputs.');
 return {id,facility:'',basis:'',category:'',mappingNote:'',instrument:'',inputs:r.inputs,inputsHash:r.inputsHash};
}
const obj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function shape(v:unknown,keys:readonly string[]){if(!obj(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid programme record.');return v;}
function txt(v:unknown,max=300){if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong text.');return v.trim();}
function choose<T extends string>(v:unknown,o:readonly T[]):T{if(typeof v!=='string'||!o.includes(v as T))throw Error('Invalid choice.');return v as T;}
function day(v:unknown){const s=txt(v,10);if(s&&!isIsoDate(s))throw Error('Use a date in YYYY-MM-DD format.');return s;}
function num(v:unknown,negative=false){const s=txt(v,40);if(!s)return '';if(!D.isDecimalText(s)||(!negative&&D.isNegative(D.parseDecimal(s))))throw Error('Enter a valid plain decimal quantity.');return D.toString(D.parseDecimal(s));}
function flag(v:unknown){if(typeof v!=='boolean')throw Error('Invalid confirmation.');return v;}
function id(v:unknown){const s=txt(v,40);if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Invalid identifier.');return s;}
function unique<T extends {id:string}>(a:T[]){if(new Set(a.map(x=>x.id)).size!==a.length)throw Error('Duplicate row identifiers.');return a;}
function list(v:unknown,limit:number){if(!Array.isArray(v)||v.length>limit)throw Error('Too many records or invalid list.');return v as unknown[];}
function normalise(raw:unknown):ProgrammeForm{
 const v=shape(raw,Object.keys(blankProgramme())),start=day(v.start),end=day(v.end);
 if(start&&end&&start>end)throw Error('Programme period is reversed.');
 const sources=unique(list(v.sources,MAX_PROGRAMME_ITEMS).map(x=>{
  const s=shape(x,['id','facility','basis','category','mappingNote','instrument','inputs','inputsHash']);
  const r=buildEstimate(s.inputs);if(r.inputs.mode!=='activity'||r.inputsHash!==s.inputsHash)throw Error('Source input checksum or calculation type mismatch.');
  const category=txt(s.category,2);if(category&&!/^(?:[1-9]|1[0-5])$/.test(category))throw Error('Scope 3 category must be 1 to 15.');
  return {id:id(s.id),facility:txt(s.facility,120),basis:choose(s.basis,['',...BASIS] as const),category,mappingNote:txt(s.mappingNote,500),instrument:txt(s.instrument,120),inputs:r.inputs,inputsHash:r.inputsHash};
 }));
 const actions=unique(list(v.actions,MAX_PROGRAMME_ITEMS).map(x=>{
  const s=shape(x,Object.keys(blankAction('')));
  return {id:id(s.id),title:txt(s.title,120),facility:txt(s.facility,120),owner:txt(s.owner,120),due:day(s.due),status:choose(s.status,ACTION_STATES),plannedReduction:num(s.plannedReduction),observedReduction:num(s.observedReduction,true),measurementPeriod:txt(s.measurementPeriod,120),evidence:txt(s.evidence,500),reminder:flag(s.reminder)};
 }));
 const disclosures=unique(list(v.disclosures,BRSR_TOPICS.length).map(x=>{
  const s=shape(x,['id','status','owner','value','unit','reference','note']);
  return {id:choose(s.id,BRSR_TOPICS.map(([k])=>k)),status:choose(s.status,DISCLOSURE_STATES),owner:txt(s.owner,120),value:txt(s.value,300),unit:txt(s.unit,80),reference:txt(s.reference,300),note:txt(s.note,500)};
 }));
 if(disclosures.length!==BRSR_TOPICS.length)throw Error('Disclosure topics are incomplete.');
 return {organisation:txt(v.organisation,120),start,end,boundary:txt(v.boundary,500),denominator:num(v.denominator),denominatorUnit:txt(v.denominatorUnit,80),denominatorEvidence:txt(v.denominatorEvidence,300),sources,actions,disclosures};
}
function exact(s:string):D.Decimal{const [w,f='']=s.split('.');return {units:BigInt(w+f),scale:f.length};}
export interface ProgrammeLine {id:string;facility:string;basis:ProgrammeBasis|'';category:string;month:string;value:string|null;unit:'kgCO2'|'kgCO2e'|null;gwp:string;reason:string}
interface Group {group:string;basis:ProgrammeBasis;count:number;value:string|null;gwp:string|null;reason:string;intensity:string|null}
function aggregate(rows:ProgrammeLine[],group:string,basis:ProgrammeBasis,form:ProgrammeForm,overall=false):Group{
 const r=rows.filter(x=>x.basis===basis),out:Group={group,basis,count:r.length,value:null,gwp:null,reason:'No selected activity estimates.',intensity:null};
 if(!r.length)return out;
 if(r.some(x=>x.value===null||x.unit!=='kgCO2e'))return {...out,reason:'Missing or incompatible results, including CO2-only values; no CO2e sum.'};
 const gwps=new Set(r.map(x=>x.gwp));if(gwps.size!==1)return {...out,reason:'Selected factors use different GWP bases.'};
 const v=r.reduce((a,x)=>D.add(a,exact(x.value!)),D.ZERO);
 return {...out,value:D.toString(v),gwp:r[0].gwp,reason:'Sum of selected comparable activity estimates only, not a complete inventory.',intensity:overall&&form.denominator&&form.denominatorUnit&&form.denominatorEvidence&&D.isPositive(D.parseDecimal(form.denominator))?D.toString(D.div(v,D.parseDecimal(form.denominator))):null};
}
export function buildProgramme(raw:unknown){
 const inputs=normalise(raw),issues:string[]=[];
 const context=Boolean(inputs.organisation&&inputs.start&&inputs.end&&inputs.boundary);
 if(!context)issues.push('Complete organisation, reporting period and boundary.');
 const counts=new Map<string,number>(),seen=new Map<string,number>(),instrumentCounts=new Map<string,number>();
 const sig=(s:ProgrammeSource)=>{const l=s.inputs.lines[0];return hashCanonical([s.facility.toLowerCase(),s.inputs.start,s.inputs.end,l.geography,l.activity.toLowerCase(),l.quantity,l.unit,l.evidence.toLowerCase()]);};
 for(const s of inputs.sources){counts.set(s.inputsHash,(counts.get(s.inputsHash)??0)+1);const k=sig(s);seen.set(k,(seen.get(k)??0)+1);if(s.basis==='scope2_market'&&s.instrument){const i=s.instrument.toLowerCase();instrumentCounts.set(i,(instrumentCounts.get(i)??0)+1);}}
 const lines:ProgrammeLine[]=inputs.sources.map(s=>{
  const r=buildEstimate(s.inputs),l=r.inputs.lines[0],month=r.inputs.start&&r.inputs.end&&r.inputs.start.slice(0,7)===r.inputs.end.slice(0,7)?r.inputs.start.slice(0,7):'Multi-month or unspecified';
  const fail=(reason:string):ProgrammeLine=>({id:s.id,facility:s.facility,basis:s.basis,category:s.category,month,value:null,unit:null,gwp:l.gwp,reason});
  if(!context||r.inputs.subject!==inputs.organisation||r.inputs.start<inputs.start||r.inputs.end>inputs.end)return fail('Organisation, period or reporting context does not match.');
  if(!s.facility||!s.basis||!s.mappingNote)return fail('Specify facility, accounting basis and mapping evidence.');
  if(s.basis==='scope3'&&!s.category||s.basis!=='scope3'&&s.category)return fail('Set a category only for Scope 3.');
  if((counts.get(s.inputsHash)??0)>1||(seen.get(sig(s))??0)>1)return fail('Duplicate activity estimate; reconcile before aggregating.');
  if(s.basis!=='lifecycle'&&(isEmberSource(l.sourceUrl)||/electricity generation lifecycle|not a cea grid factor/i.test(l.boundary)))return fail('This lifecycle electricity source cannot be allocated to a corporate scope basis.');
  if(s.basis==='scope2_market'&&(!s.instrument||(instrumentCounts.get(s.instrument.toLowerCase())??0)>1))return fail('Record a unique instrument and its matching coverage evidence; market-based estimates are separate.');
  if(r.totalKg===null||!r.outputUnit)return fail(r.issues.join(' ')||'Unknown activity estimate.');
  return {id:s.id,facility:s.facility,basis:s.basis,category:s.category,month,value:r.totalKg,unit:r.outputUnit,gwp:l.gwp,reason:'Selected activity estimate; factor boundary mapping is a user declaration.'};
 });
 if(lines.some(l=>!l.basis))issues.push('Some source activities have no basis assignment.');
 if(lines.some(l=>l.value===null))issues.push('Some selected activities remain unknown.');
 const groups=BASIS.map(b=>aggregate(lines,'Selected period',b,inputs,true));
 const facilities=[...new Set(lines.filter(l=>l.facility).map(l=>l.facility))].sort().flatMap(f=>BASIS.map(b=>aggregate(lines.filter(l=>l.facility===f),f,b,inputs)).filter(g=>g.count));
 const monthly=[...new Set(lines.map(l=>l.month))].sort().flatMap(m=>BASIS.map(b=>aggregate(lines.filter(l=>l.month===m),m,b,inputs)).filter(g=>g.count));
 const actions=inputs.actions.map(a=>({id:a.id,ready:!!(a.title&&a.facility&&a.owner&&a.due),observed:a.observedReduction&&a.measurementPeriod&&a.evidence?a.observedReduction:null,note:a.observedReduction&&(!a.measurementPeriod||!a.evidence)?'Observed change requires period and comparable measurement evidence.':'User-recorded action; no avoided emissions deducted from inventory.'}));
 const disclosures=inputs.disclosures.map(d=>({id:d.id,ready:(d.status==='evidence_held'&&!!d.owner&&!!d.reference&&!!d.note&&(!d.value||!!d.unit))||(d.status==='not_applicable'&&!!d.note),note:d.status==='evidence_held'?'Evidence readiness only; not assessment or assurance.':d.status==='not_applicable'?'User-declared applicability decision.':'Evidence collection outstanding.'}));
 return {schemaVersion:PROGRAMME_SCHEMA,classification:'SELECTED_ACTIVITY_ESTIMATES' as const,inputs,inputsHash:hashCanonical(inputs),lines,groups,facilities,monthly,issues,actions,disclosures,limits:'Selected activity estimates only, not complete or reviewed corporate totals. Location and market methods are never combined. CO2-only results stay separate. Multi-month amounts are not spread across months. Disclosure tracker is preparation, not a BRSR filing.'};
}
export type ProgrammeReport=ReturnType<typeof buildProgramme>;
export function importProgramme(text:string){if(text.length>1_000_000)throw Error('Programme file exceeds 1 MB.');const v:unknown=JSON.parse(text);if(!obj(v)||v.schemaVersion!==PROGRAMME_SCHEMA)throw Error('Not an environmental programme file.');const r=buildProgramme(v.inputs);if(v.inputsHash!==r.inputsHash)throw Error('Programme input checksum mismatch.');return r;}
export function programmeWorkbook(r:ProgrammeReport){
 const p=r.inputs,head=['Group','Basis','Selected rows','kgCO2e','GWP','Reason','kgCO2e per denominator'];
 const grid=(a:Group[])=>[head,...a.map(g=>[g.group,BASIS_NAMES[g.basis],String(g.count),g.value??'UNKNOWN',g.gwp??'',g.reason,g.intensity??'UNKNOWN'])];
 return buildWorkbook([
 {name:'Context',rows:[['Field','Value'],['Organisation',p.organisation],['Period start',p.start],['Period end',p.end],['Boundary',p.boundary],['Denominator',p.denominator],['Denominator unit',p.denominatorUnit],['Denominator source',p.denominatorEvidence],['Hash',r.inputsHash],['Limits',r.limits],...r.issues.map(x=>['Issue',x])]},
 {name:'CO2 only subtotals',rows:[['Basis','Known selected rows','Partial kgCO2 (not CO2e)'],...selectedCO2Only(r).map(g=>[BASIS_NAMES[g.basis],String(g.count),g.value??'UNKNOWN'])]},{name:'Selected scope estimates',rows:grid(r.groups)},{name:'Facilities',rows:grid(r.facilities)},{name:'Months',rows:grid(r.monthly)},
 {name:'Source estimates',rows:[['ID','Site','Basis','Category','Period start','Period end','Activity','Quantity','Unit','Geography','Evidence','Factor value','Factor unit','Factor output','Source','Source URL','Locator','Factor geography','Valid from','Valid to','GWP','Factor boundary','Rights','Mapping note','Instrument','Result','Output unit','Reason','Input hash'],...p.sources.map((s,i)=>{const l=s.inputs.lines[0],v=r.lines[i];return [s.id,s.facility,s.basis,s.category,s.inputs.start,s.inputs.end,l.activity,l.quantity,l.unit,l.geography,l.evidence,l.factorValue,l.factorUnit,l.output,l.source,l.sourceUrl,l.locator,l.factorGeography,l.validFrom,l.validTo,l.gwp,l.boundary,l.rights,s.mappingNote,s.instrument,v.value??'UNKNOWN',v.unit??'',v.reason,s.inputsHash];})]},
 {name:'Action register',rows:[['Action','Facility','Owner','Due','Status','Planned reduction kgCO2e','Observed change kgCO2e','Measurement period','Evidence','Calendar reminder','Note'],...p.actions.map((a,i)=>[a.title,a.facility,a.owner,a.due,a.status,a.plannedReduction,r.actions[i].observed??'UNKNOWN',a.measurementPeriod,a.evidence,a.reminder?'Yes':'No',r.actions[i].note])]},
 {name:'Disclosure preparation',rows:[['Topic','State','Owner','Stated value','Unit','Evidence','Note','Readiness'],...p.disclosures.map((d,i)=>[d.id+' '+(BRSR_TOPICS.find(([id])=>id===d.id)?.[1]??''),d.status,d.owner,d.value,d.unit,d.reference,d.note,r.disclosures[i].ready?'Evidence recorded':'Open'])]}
 ]);
}
// Calendar export is opt-in; it has no recipients, meetings, network access or scheduled server task.
function icsText(v:string){return v.replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');}
function fold(s:string){const enc=new TextEncoder();let out='',part='';for(const c of s){if(enc.encode(part+c).length>75){out+=part+'\r\n';part=' '+c;}else part+=c;}return out+part;}
export function programmeCalendar(r:ProgrammeReport,stamp:string){
 if(!/^\d{8}T\d{6}Z$/.test(stamp))throw Error('Invalid calendar timestamp.');
 const rows=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//WECARE.DIGITAL//MatterCount//EN','CALSCALE:GREGORIAN'];
 for(const a of r.inputs.actions.filter(a=>a.reminder&&a.due&&a.title&&a.status!=='completed'&&a.status!=='deferred')){
  rows.push('BEGIN:VEVENT','UID:'+hashCanonical([r.inputs.organisation,a.id,a.title,a.facility]).slice(0,40)+'@mattercount.local','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+a.due.replace(/-/g,''),'SUMMARY:'+icsText(a.title),'DESCRIPTION:'+icsText('MatterCount action due date. Facility: '+a.facility),'BEGIN:VALARM','TRIGGER:-P7D','ACTION:DISPLAY','DESCRIPTION:'+icsText('MatterCount action reminder'),'END:VALARM','END:VEVENT');
 }
 rows.push('END:VCALENDAR');return rows.map(fold).join('\r\n')+'\r\n';
}

export function selectedCO2Only(r:Pick<ProgrammeReport,'lines'>){
 return BASIS.map(b=>{
  const rows=r.lines.filter(l=>l.basis===b&&l.unit==='kgCO2'&&l.value!==null);
  return {basis:b,count:rows.length,value:rows.length?D.toString(rows.reduce((a,l)=>D.add(a,exact(l.value!)),D.ZERO)):null};
 }).filter(x=>x.count);
}
export function programmeDueActions(r:ProgrammeReport,asOf:string){
 if(!isIsoDate(asOf))throw Error('Choose a valid as-of date.');
 const cutoff=new Date(asOf+'T00:00:00Z');cutoff.setUTCDate(cutoff.getUTCDate()+30);const until=cutoff.toISOString().slice(0,10);
 return r.inputs.actions.filter(a=>a.title&&a.due&&a.status!=='completed'&&a.status!=='deferred'&&a.due<=until).sort((a,b)=>a.due.localeCompare(b.due)).map(a=>({id:a.id,title:a.title,facility:a.facility,owner:a.owner,due:a.due,status:a.due<asOf?'Overdue':a.due===asOf?'Due today':'Due within 30 days'}));
}
export function reportingReviewCalendar(organisation:string,start:string,cadence:'MONTHLY'|'QUARTERLY'|'ANNUAL',stamp:string){
 const name=organisation.trim();if(!name||name.length>120||/[\u0000-\u001f\u007f]/u.test(name)||!isIsoDate(start)||!/^\d{8}T\d{6}Z$/.test(stamp)||!['MONTHLY','QUARTERLY','ANNUAL'].includes(cadence))throw Error('Provide an organisation, valid first review date and recurrence.');
 // Restrict to day 1-28 so every requested period has a review date, including February.
 if(Number(start.slice(8,10))>28)throw Error('Choose a review date on the 1st to 28th of a month.');
 const rule=cadence==='ANNUAL'?'FREQ=YEARLY':cadence==='QUARTERLY'?'FREQ=MONTHLY;INTERVAL=3':'FREQ=MONTHLY';
 return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//WECARE.DIGITAL//MatterCount//EN','CALSCALE:GREGORIAN','BEGIN:VEVENT','UID:'+hashCanonical([name,start,cadence,'reporting-review']).slice(0,40)+'@mattercount.local','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+start.replace(/-/g,''),'RRULE:'+rule,'SUMMARY:'+icsText(name+' - environmental reporting review'),'DESCRIPTION:Review reporting evidence and compliance dates. Not an automated report or statutory deadline.','BEGIN:VALARM','TRIGGER:-P7D','ACTION:DISPLAY','DESCRIPTION:Environmental reporting review','END:VALARM','END:VEVENT','END:VCALENDAR'].map(fold).join('\r\n')+'\r\n';
}
