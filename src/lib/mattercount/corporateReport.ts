/** Consolidate explicitly selected facility inventories. No implicit cross-scope sum or unreviewed factor. */
import * as D from '../greenLedger/decimal.ts';
import {hashCanonical} from '../greenLedger/sha256.ts';
import {csvCell} from '../greenLedger/exports.ts';
import {isIsoDate} from '../greenLedger/registry/loader.ts';
import {PRODUCTION_BUNDLE} from '../greenLedger/registry/productionBundle.ts';
import type {RegistryBundle} from '../greenLedger/registry/types.ts';
import {buildScope12Inventory,parseScope12Import,SCOPE12_SCHEMA_VERSION} from '../greenLedger/scope12.ts';
import type {Scope12Form,Scope12Inventory,Basis} from '../greenLedger/scope12.ts';
import {buildScope3,normaliseScope3,BOUNDARIES} from '../greenLedger/scope3.ts';
import type {Scope3Form,Scope3Report,Boundary} from '../greenLedger/scope3.ts';
import type {MatterCountProfile} from './workspaceProfile.ts';

export const CORPORATE_SCHEMA='mattercount-corporate/1';
export const MAX_CORPORATE_SOURCES=20;
export const MAX_CORPORATE_LINES=1000;
export const CORPORATE_BASES=['scope1','scope2_location','scope2_market','scope3'] as const;
export type CorporateBasis=typeof CORPORATE_BASES[number];
const DECISIONS=['unassessed','recorded','not_applicable'] as const;
export type SiteDecision=typeof DECISIONS[number];
export interface Facility {id:string;name:string;geography:string;included:boolean;scope1:SiteDecision;scope2:SiteDecision;note:string}
export interface Source12 {inputs:Scope12Form;inputsHash:string;generatedAt:string}
export interface Source3 {inputs:Scope3Form;inputsHash:string}
export interface CorporateForm {
 profile:MatterCountProfile;facilities:Facility[];coverageDeclared:boolean;source12:Source12[];source3:Source3|null;
 denominator:{value:string;unit:string;source:string};
 plan:{basis:CorporateBasis|'';baseline:string;baselineStart:string;baselineEnd:string;gwpBasis:string;reductionPct:string;targetYear:string;note:string};
 reportingNotes:{energy:string;water:string;waste:string;methods:string};
}
export interface CorporateMetric {basis:CorporateBasis;status:'KNOWN'|'UNKNOWN'|'NOT_APPLICABLE';value:string|null;unit:'tCO2e';gwpBasis:string|null;reason:string}
export interface FacilityResult {id:string;name:string;geography:string;metrics:CorporateMetric[]}
export const emptyCorporateForm=(profile?:MatterCountProfile):CorporateForm=>({profile:profile??{organisation:'',periodStart:'',periodEnd:'',geography:'',boundary:'',boundaryNote:''},facilities:[],coverageDeclared:false,source12:[],source3:null,denominator:{value:'',unit:'',source:''},plan:{basis:'',baseline:'',baselineStart:'',baselineEnd:'',gwpBasis:'',reductionPct:'',targetYear:'',note:''},reportingNotes:{energy:'',water:'',waste:'',methods:''}});
export const emptyFacility=(id:string,geography=''):Facility=>({id,name:'',geography,included:true,scope1:'unassessed',scope2:'unassessed',note:''});
const obj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function record(v:unknown,keys:string[]):Record<string,unknown>{
 if(!obj(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid corporate record structure.');
 return v;
}
function str(v:unknown,max=300):string{if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong text.');return v.trim();}
function flag(v:unknown):boolean{if(typeof v!=='boolean')throw Error('Invalid decision.');return v;}
function choose<T extends string>(v:unknown,options:readonly T[]):T{if(typeof v!=='string'||!options.includes(v as T))throw Error('Invalid option.');return v as T;}
function date(v:unknown):string{const s=str(v,10);if(s&&!isIsoDate(s))throw Error('Dates must use YYYY-MM-DD.');return s;}
function number(v:unknown):string{const s=str(v,40);if(!s)return '';if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Enter a non-negative plain decimal.');return D.toString(D.parseDecimal(s));}
function source12FromRaw(v:unknown):Source12{
 if(!obj(v))throw Error('Invalid Scope 1 and 2 source.');
 const raw={schemaVersion:SCOPE12_SCHEMA_VERSION,inputs:v.inputs,inputsHash:v.inputsHash};
 const out=parseScope12Import(JSON.stringify(raw));if(!out.ok)throw Error(out.message);
 const generatedAt=str(v.generatedAt,30);
 if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(generatedAt)||!Number.isFinite(Date.parse(generatedAt)))throw Error('Invalid inventory timestamp.');
 return {inputs:out.form,inputsHash:hashCanonical(out.form),generatedAt};
}
export function corporateSource12(v:unknown):Source12{
 if(!obj(v)||v.schemaVersion!==SCOPE12_SCHEMA_VERSION)throw Error('Choose a Scope 1 and 2 inventory export.');
 return source12FromRaw(v);
}
export function corporateSource3(v:unknown):Source3{
 if(!obj(v)||v.schemaVersion!=='mattercount-scope3/1')throw Error('Choose a Scope 3 inventory export.');
 const inputs=normaliseScope3(v.inputs),inputsHash=hashCanonical(inputs);
 if(v.inputsHash!==inputsHash)throw Error('Scope 3 input checksum mismatch.');
 return {inputs,inputsHash};
}
function normalise(raw:unknown):CorporateForm{
 const r=record(raw,['profile','facilities','coverageDeclared','source12','source3','denominator','plan','reportingNotes']);
 const p=record(r.profile,['organisation','periodStart','periodEnd','geography','boundary','boundaryNote']);
 const profile:MatterCountProfile={organisation:str(p.organisation,120),periodStart:date(p.periodStart),periodEnd:date(p.periodEnd),geography:str(p.geography,120),boundary:choose<Boundary>(p.boundary,BOUNDARIES),boundaryNote:str(p.boundaryNote,500)};
 if(profile.periodStart&&profile.periodEnd&&profile.periodStart>profile.periodEnd)throw Error('Reporting period is reversed.');
 if(!Array.isArray(r.facilities)||r.facilities.length>50)throw Error('At most 50 facilities.');
 const ids=new Set<string>();
 const facilities:Facility[]=r.facilities.map(v=>{
  const s=record(v,['id','name','geography','included','scope1','scope2','note']),id=str(s.id,40);
  if(!/^[A-Za-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Duplicate or invalid facility ID.');ids.add(id);
  return {id,name:str(s.name,120),geography:str(s.geography,120),included:flag(s.included),scope1:choose(s.scope1,DECISIONS),scope2:choose(s.scope2,DECISIONS),note:str(s.note,500)};
 });
 if(!Array.isArray(r.source12)||r.source12.length>MAX_CORPORATE_SOURCES)throw Error('Too many Scope 1 and 2 sources.');
 let count=0;const source12=r.source12.map(v=>{
  const item=record(v,['inputs','inputsHash','generatedAt']);
  if(!obj(item.inputs)||!Array.isArray(item.inputs.lines))throw Error('Invalid source lines.');
  count+=item.inputs.lines.length;if(count>MAX_CORPORATE_LINES)throw Error('At most 1000 activity lines across source inventories.');
  return source12FromRaw(item);
 });
 const source3=r.source3===null?null:corporateSource3({...record(r.source3,['inputs','inputsHash']),schemaVersion:'mattercount-scope3/1'});
 const n=record(r.denominator,['value','unit','source']),denominator={value:number(n.value),unit:str(n.unit,80),source:str(n.source,300)};
 const q=record(r.plan,['basis','baseline','baselineStart','baselineEnd','gwpBasis','reductionPct','targetYear','note']);
 const plan={basis:choose(q.basis,['',...CORPORATE_BASES] as const),baseline:number(q.baseline),baselineStart:date(q.baselineStart),baselineEnd:date(q.baselineEnd),gwpBasis:str(q.gwpBasis,120),reductionPct:number(q.reductionPct),targetYear:str(q.targetYear,4),note:str(q.note,500)};
 if(plan.reductionPct&&D.compare(D.parseDecimal(plan.reductionPct),D.fromInteger(100))>0)throw Error('Target reduction cannot exceed 100%.');
 if(plan.targetYear&&!/^(19|20|21)\d{2}$/.test(plan.targetYear))throw Error('Enter a four-digit target year.');
 if(plan.baselineStart&&plan.baselineEnd&&plan.baselineStart>plan.baselineEnd)throw Error('Baseline dates are reversed.');
 const m=record(r.reportingNotes,['energy','water','waste','methods']);
 return {profile,facilities,coverageDeclared:flag(r.coverageDeclared),source12,source3,denominator,plan,reportingNotes:{energy:str(m.energy,500),water:str(m.water,500),waste:str(m.waste,500),methods:str(m.methods,500)}};
}
function exactResult(v:string):D.Decimal{
 if(!/^\d+(?:\.\d+)?$/.test(v)||v.length>160)throw Error('Invalid engine result.');
 const [w,f='']=v.split('.');return {units:BigInt(w+f),scale:f.length};
}
function unknown(basis:CorporateBasis,reason:string):CorporateMetric{return {basis,status:'UNKNOWN',value:null,unit:'tCO2e',gwpBasis:null,reason};}
function na(basis:CorporateBasis,reason:string):CorporateMetric{return {...unknown(basis,reason),status:'NOT_APPLICABLE'};}
function known(basis:CorporateBasis,value:D.Decimal,gwpBasis:string,reason:string):CorporateMetric{return {basis,status:'KNOWN',value:D.toString(value),unit:'tCO2e',gwpBasis,reason};}
function siteMetric(site:Facility,basis:Basis,reports:Scope12Inventory[]):CorporateMetric{
 const decision=basis==='scope1'?site.scope1:site.scope2;
 const rows=reports.flatMap(r=>r.lines.filter(l=>l.row.facility===site.name&&l.scope===(basis==='scope1'?'1':'2')).map(l=>({line:l,report:r})));
 if(decision==='not_applicable')return !rows.length&&site.note?na(basis,'Not applicable, user-declared.'):unknown(basis,'Not-applicable decision needs explanation and no matching activity.');
 if(decision!=='recorded'||!site.note)return unknown(basis,'Confirm recorded sources and coverage explanation.');
 if(!rows.length)return unknown(basis,'No recorded activities for this scope.');
 for(const {line,report} of rows){
  if(line.missing.length||report.completeness.gaps.some(g=>g.facility===site.name&&g.category===line.row.category)||report.completeness.notes.some(n=>n.facility===site.name&&n.line_ids.includes(line.row.id)))return unknown(basis,'Incomplete evidence, period coverage or possible overlapping activities.');
 }
 const values=rows.map(({line})=>line.results.find(r=>r.basis===basis));
 if(values.some(v=>!v||v.status!=='KNOWN'||v.value===null||!v.factor||!['kgCO2e','tCO2e'].includes(v.unit_out??'')))return unknown(basis,'One or more activity results are unknown or are not CO2e. CO2-only values are not relabelled.');
 const knownValues=values.filter((v):v is NonNullable<typeof v>=>!!v);
 const gwps=new Set(knownValues.map(v=>v.factor!.gwp_basis));
 if(gwps.size!==1)return unknown(basis,'Incompatible greenhouse gas bases.');
 const sum=knownValues.reduce((a,v)=>D.add(a,D.mul(exactResult(v.value!),v.unit_out==='kgCO2e'?D.parseDecimal('0.001'):D.ONE)),D.ZERO);
 return known(basis,sum,knownValues[0].factor!.gwp_basis,'Recorded sources within user-declared facility boundary.');
}
function merge(basis:Basis,sites:FacilityResult[],issues:string[]):CorporateMetric{
 if(issues.length)return unknown(basis,'Resolve organisation and source coverage issues first.');
 const all=sites.map(s=>s.metrics.find(m=>m.basis===basis)!);
 if(!all.length||all.some(m=>m.status==='UNKNOWN'))return unknown(basis,'One or more included facilities are incomplete.');
 const values=all.filter(m=>m.status==='KNOWN');
 if(!values.length)return na(basis,'All included sites declared not applicable; no numeric zero inferred.');
 if(new Set(values.map(m=>m.gwpBasis)).size!==1)return unknown(basis,'Facilities use incompatible greenhouse gas bases.');
 return known(basis,values.reduce((a,m)=>D.add(a,exactResult(m.value!)),D.ZERO),values[0].gwpBasis!,'Consolidated declared facility records; not independently reviewed.');
}
export function buildCorporateReport(raw:unknown,registry:RegistryBundle=PRODUCTION_BUNDLE,allowSynthetic=false){
 const inputs=normalise(raw),p=inputs.profile;
 const issues:string[]=[];
 if(!p.organisation||!p.periodStart||!p.periodEnd||!p.boundary||!p.boundaryNote)issues.push('Complete organisation, reporting period and consolidation boundary.');
 if(!inputs.coverageDeclared)issues.push('Confirm that all included sites and relevant sources are listed, allocations match the boundary, and inter-site or cross-scope duplication has been reviewed.');
 const names=new Set<string>();
 for(const f of inputs.facilities){const k=f.name.toLowerCase();if(!f.name||!f.geography||!f.note)issues.push('Facility '+f.id+' needs a name, geography and coverage or exclusion note.');if(names.has(k))issues.push('Facility names must be unique.');names.add(k);}
 const included=inputs.facilities.filter(f=>f.included);
 if(!included.length)issues.push('No included facilities declared.');
 const seenSites=new Map<string,number>();
 const seenSources=new Set<string>();
 const reports=inputs.source12.map((s,i)=>{
  if(seenSources.has(s.inputsHash))issues.push('Duplicate source inventory.');seenSources.add(s.inputsHash);
  const report=buildScope12Inventory(s.inputs,s.generatedAt,registry,{allowSynthetic});
  if(report.errors.length)issues.push('Invalid source inventory '+(i+1)+'.');
  const c=report.inputs.context;
  if(c.organisation!==p.organisation||c.period_start!==p.periodStart||c.period_end!==p.periodEnd)issues.push('Source inventory '+(i+1)+' has a different organisation or period.');
  const used=new Set<string>();
  for(const l of report.lines){const f=included.find(s=>s.name===l.row.facility);if(!f||f.geography!==c.geography||!l.scope)issues.push('Source '+(i+1)+' contains an unmatched facility, geography or category.');if(l.row.facility)used.add(l.row.facility);}
  for(const name of used){if(seenSites.has(name))issues.push('Facility '+name+' appears in multiple source inventories; combine and check overlaps first.');seenSites.set(name,i);}
  return report;
 });
 const instrumentCounts=new Map<string,number>();
 for(const report of reports)for(const line of report.lines){const k=line.row.instrument_id.trim().toLowerCase();if(line.scope==='2'&&k)instrumentCounts.set(k,(instrumentCounts.get(k)??0)+1);}
 const repeatedInstruments=[...instrumentCounts.values()].some(n=>n>1);
 const uniqueIssues=[...new Set(issues)];
 const facilities:FacilityResult[]=included.map(f=>({id:f.id,name:f.name,geography:f.geography,metrics:(['scope1','scope2_location','scope2_market'] as const).map(b=>b==='scope2_market'&&repeatedInstruments?unknown(b,'A market instrument is repeated across selected activities; review allocation before consolidation.'):siteMetric(f,b,reports))}));
 const totals:CorporateMetric[]=(['scope1','scope2_location','scope2_market'] as const).map(b=>merge(b,facilities,uniqueIssues));
 let scope3=unknown('scope3','Add a single organisation-wide Scope 3 inventory.');
 if(inputs.source3){
  const r=buildScope3(inputs.source3.inputs,registry,allowSynthetic),c=r.inputs.context;
  if(uniqueIssues.length||c.organisation!==p.organisation||c.periodStart!==p.periodStart||c.periodEnd!==p.periodEnd||c.boundary!==p.boundary||c.boundaryNote!==p.boundaryNote)scope3=unknown('scope3','Scope 3 organisation, period or boundary does not match the declared consolidation context.');
  else if(r.total!==null){const gwp=r.lineResults.find(v=>v.factor&&r.inputs.categories[v.category-1].state==='included')?.factor?.gwp_basis;scope3=gwp?known('scope3',exactResult(r.total),gwp,'Single organisation-wide declared Scope 3 report.'):unknown('scope3','No compatible GWP basis.');}
  else scope3=unknown('scope3',r.totalReason);
 }
 totals.push(scope3);
 const den=inputs.denominator;
 const intensity=totals.map(m=>({basis:m.basis,value:m.value!==null&&den.value&&den.unit&&den.source&&D.isPositive(D.parseDecimal(den.value))?D.toString(D.div(exactResult(m.value),D.parseDecimal(den.value))):null,unit:den.unit?'tCO2e / '+den.unit:null,source:den.source}));
 const q=inputs.plan,metric=totals.find(m=>m.basis===q.basis);
 let target:{value:string|null;actualReductionPct:string|null;reason:string}={value:null,actualReductionPct:null,reason:'Enter a documented positive baseline, prior period, target percentage and target year.'};
 if(q.basis&&q.baseline&&D.isPositive(D.parseDecimal(q.baseline))&&q.baselineStart&&q.baselineEnd&&p.periodStart&&q.baselineEnd<p.periodStart&&p.periodEnd&&q.targetYear&&q.targetYear>=p.periodEnd.slice(0,4)&&q.reductionPct&&q.gwpBasis&&q.note){
  const baseline=D.parseDecimal(q.baseline);
  const value=D.mul(baseline,D.sub(D.ONE,D.mul(D.parseDecimal(q.reductionPct),D.parseDecimal('0.01'))));
  const comparable=metric?.value!==null&&metric?.value!==undefined&&metric.gwpBasis===q.gwpBasis&&inputs.coverageDeclared;
  target={value:D.toString(value),actualReductionPct:comparable?D.toString(D.mul(D.div(D.sub(baseline,exactResult(metric.value!)),baseline),D.fromInteger(100))):null,reason:comparable?'Scenario using your stated comparable baseline, not a validated target or independently reviewed progress.':'Scenario target only. A comparable current calculated total is unavailable.'};
 }
 return {schemaVersion:CORPORATE_SCHEMA,inputs,inputsHash:hashCanonical(inputs),registry:{version:registry.bundleVersion,hash:registry.bundleHash},issues:uniqueIssues,facilities,totals,intensity,target,limits:'Separate scope results only; location and market methods are not added together. Report uses declared boundaries and selected sources; not independently reviewed or a completed regulatory filing.'};
}
export type CorporateReport=ReturnType<typeof buildCorporateReport>;
export function importCorporateReport(text:string):CorporateReport{
 if(text.length>1_000_000)throw Error('Corporate report exceeds the file limit.');
 const v:unknown=JSON.parse(text);if(!obj(v)||v.schemaVersion!==CORPORATE_SCHEMA)throw Error('Not a corporate report.');
 const r=buildCorporateReport(v.inputs);if(v.inputsHash!==r.inputsHash)throw Error('Corporate input checksum mismatch.');return r;
}
export function corporateCsv(r:CorporateReport):string{
 const rows=[['organisation','period_start','period_end','basis','status','value_tCO2e','gwp_basis','reason','intensity','intensity_unit','denominator_source'],...r.totals.map((m,i)=>[r.inputs.profile.organisation,r.inputs.profile.periodStart,r.inputs.profile.periodEnd,m.basis,m.status,m.value??'UNKNOWN',m.gwpBasis??'',m.reason,r.intensity[i].value??'UNKNOWN',r.intensity[i].unit??'',r.inputs.denominator.source])];
 return rows.map(row=>row.map(v=>csvCell(v,true)).join(',')).join('\r\n')+'\r\n';
}
