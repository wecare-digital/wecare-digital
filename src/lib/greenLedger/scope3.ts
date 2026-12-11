// Scope 3 screening inventory. No built-in or customer-supplied factor is silently trusted.
import * as D from './decimal.ts';
import { convert } from './units.ts';
import { checkEntry, isIsoDate, validateEntry } from './registry/loader.ts';
import type { RegistryBundle, RegistryEntry } from './registry/types.ts';
import { PRODUCTION_BUNDLE } from './registry/productionBundle.ts';
import { hashCanonical } from './sha256.ts';
import { csvCell } from './exports.ts';

export const SCOPE3_SCHEMA = 'mattercount-scope3/1';
export const SCOPE3_MAX_LINES = 200;
export const SCOPE3_MAX_IMPORT = 1_000_000;
export const SCOPE3_CATEGORIES = [
  {id:1, name:'Purchased goods and services', example:'Raw materials, packaging, outsourced services', data:'Purchased mass, units, spend or supplier-specific activity data.'},
  {id:2, name:'Capital goods', example:'Machinery, buildings and equipment', data:'Assets acquired during the reporting period and their cradle-to-gate data.'},
  {id:3, name:'Fuel and energy-related activities', example:'Upstream fuel production and electricity losses', data:'Fuel and purchased energy quantities, excluding emissions already in Scope 1 or 2.'},
  {id:4, name:'Upstream transportation and distribution', example:'Inbound freight and purchased logistics', data:'Freight mass-distance, fuel or carrier data for relevant transport and storage.'},
  {id:5, name:'Waste generated in operations', example:'Third-party landfill, recycling and treatment', data:'Waste mass by material and treatment route.'},
  {id:6, name:'Business travel', example:'Flights, rail and hired vehicles', data:'Passenger distance, travel class, mode or provider data.'},
  {id:7, name:'Employee commuting', example:'Trips between home and workplace', data:'Distance, mode, frequency and occupancy or survey data.'},
  {id:8, name:'Upstream leased assets', example:'Leased premises or equipment outside Scope 1 and 2', data:'Energy or other activity for assets leased by the reporting organisation.'},
  {id:9, name:'Downstream transportation and distribution', example:'Distribution after sale not purchased by the reporting organisation', data:'Relevant outbound freight, storage and distribution activity.'},
  {id:10, name:'Processing of sold products', example:'Customers processing sold intermediate goods', data:'Sold quantities and downstream processing activity.'},
  {id:11, name:'Use of sold products', example:'Lifetime use of goods sold in the reporting year', data:'Units sold, lifetime use assumptions and applicable energy or direct emissions activity.'},
  {id:12, name:'End-of-life treatment of sold products', example:'Disposal or recycling of products sold', data:'Product material mass and expected treatment routes.'},
  {id:13, name:'Downstream leased assets', example:'Assets leased to others outside Scope 1 and 2', data:'Relevant activity for assets owned and leased to others.'},
  {id:14, name:'Franchises', example:'Franchise operations outside Scope 1 and 2', data:'Activity or attributable emissions data for franchise operations.'},
  {id:15, name:'Investments', example:'Relevant financed activities', data:'Investment classification, attributable activity and documented allocation basis.'},
] as const;

export const CATEGORY_STATES = ['unassessed','included','not_applicable','excluded'] as const;
export type CategoryState = typeof CATEGORY_STATES[number];
export const BOUNDARIES = ['','operational_control','financial_control','equity_share'] as const;
export type Boundary = typeof BOUNDARIES[number];
export const EVIDENCE_STATES = ['','held','estimated','missing'] as const;
export type EvidenceState = typeof EVIDENCE_STATES[number];
export interface Scope3Context {
  organisation:string; periodStart:string; periodEnd:string; boundary:Boundary; boundaryNote:string;
}
export interface Scope3Category {id:number; state:CategoryState; note:string}
export interface Scope3Line {
  id:string; category:number; facility:string; activity:string; periodStart:string; periodEnd:string;
  geography:string; quantity:string; unit:string; factorId:string; factorVersion:string;
  source:string; evidence:EvidenceState; reference:string;
}
export interface Scope3Form {context:Scope3Context; categories:Scope3Category[]; lines:Scope3Line[]}
export type Scope3Factor = Pick<RegistryEntry,'id'|'version'|'name'|'source_url'|'source_document'|'source_locator'|'unit_in'|'unit_out'|'factor_value'|'gwp_basis'|'calculation_method'|'calculation_method_version'|'boundary'|'geography'|'licence'|'valid_from'|'valid_to'>;
export interface Scope3LineResult {id:string; category:number; value:string|null; unit:'tCO2e'; status:'KNOWN'|'UNKNOWN'; reason:string; factor:Scope3Factor|null}
export interface Scope3CategoryResult {id:number; state:CategoryState; lines:number; known:number; value:string|null; reason:string}
export interface Scope3Report {
  schemaVersion:typeof SCOPE3_SCHEMA; inputs:Scope3Form; inputsHash:string;
  registry:{version:string;hash:string}; lineResults:Scope3LineResult[]; categories:Scope3CategoryResult[];
  total:string|null; unit:'tCO2e'; totalReason:string; errors:string[];
}

export function emptyScope3():Scope3Form {
  return {context:{organisation:'',periodStart:'',periodEnd:'',boundary:'',boundaryNote:''},
    categories:SCOPE3_CATEGORIES.map(c=>({id:c.id,state:'unassessed',note:''})),lines:[]};
}
export function emptyScope3Line(id:string,category:number,ctx:Scope3Context):Scope3Line {
  return {id,category,facility:'',activity:'',periodStart:ctx.periodStart,periodEnd:ctx.periodEnd,geography:'',
    quantity:'',unit:'',factorId:'',factorVersion:'',source:'',evidence:'',reference:''};
}
const isObject=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const record=(v:unknown,keys:string[],name:string):Record<string,unknown>=>{
  if(!isObject(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid '+name+' fields.');
  return v;
};
const str=(v:unknown,max=300):string=>{
  if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong text.');
  return v.trim();
};
const choice=<T extends string>(v:unknown,choices:readonly T[]):T=>{
  if(typeof v!=='string'||!choices.includes(v as T))throw Error('Invalid option.');
  return v as T;
};
const categoryId=(v:unknown):number=>{
  if(typeof v!=='number'||!Number.isInteger(v)||v<1||v>15)throw Error('Invalid Scope 3 category.');
  return v;
};
const day=(v:unknown):string=>{
  const s=str(v,10);if(s&&!isIsoDate(s))throw Error('Use a valid date in YYYY-MM-DD format.');return s;
};
const qty=(v:unknown):string=>{
  const s=str(v,40);if(!s)return '';
  if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Enter non-negative plain decimal quantities.');
  return D.toString(D.parseDecimal(s));
};
export function normaliseScope3(raw:unknown):Scope3Form {
  const r=record(raw,['context','categories','lines'],'inventory');
  const c=record(r.context,['organisation','periodStart','periodEnd','boundary','boundaryNote'],'context');
  const context:Scope3Context={organisation:str(c.organisation,120),periodStart:day(c.periodStart),periodEnd:day(c.periodEnd),boundary:choice(c.boundary,BOUNDARIES),boundaryNote:str(c.boundaryNote,500)};
  if(context.periodStart&&context.periodEnd&&context.periodEnd<context.periodStart)throw Error('Reporting period ends before it starts.');
  if(!Array.isArray(r.categories)||r.categories.length!==15)throw Error('All 15 category decisions are required.');
  const categories=r.categories.map(v=>{const x=record(v,['id','state','note'],'category');return {id:categoryId(x.id),state:choice(x.state,CATEGORY_STATES),note:str(x.note,500)};}).sort((a,b)=>a.id-b.id);
  if(!categories.every((x,i)=>x.id===i+1))throw Error('Each category must occur once.');
  if(!Array.isArray(r.lines)||r.lines.length>SCOPE3_MAX_LINES)throw Error('Too many activity lines.');
  const ids=new Set<string>();
  const lines=r.lines.map(v=>{
    const x=record(v,['id','category','facility','activity','periodStart','periodEnd','geography','quantity','unit','factorId','factorVersion','source','evidence','reference'],'activity');
    const id=str(x.id,40);if(!/^[A-Za-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Duplicate or invalid activity ID.');ids.add(id);
    const row:Scope3Line={id,category:categoryId(x.category),facility:str(x.facility,120),activity:str(x.activity,200),
      periodStart:day(x.periodStart),periodEnd:day(x.periodEnd),geography:str(x.geography,40),quantity:qty(x.quantity),unit:str(x.unit,40),
      factorId:str(x.factorId,120),factorVersion:str(x.factorVersion,80),source:str(x.source,300),evidence:choice(x.evidence,EVIDENCE_STATES),reference:str(x.reference,300)};
    if(row.periodStart&&row.periodEnd&&row.periodEnd<row.periodStart)throw Error('Activity '+id+' ends before it starts.');
    return row;
  });
  return {context,categories,lines};
}
export function availableScope3Factors(bundle:RegistryBundle=PRODUCTION_BUNDLE, category?:number, allowSynthetic=false):RegistryEntry[] {
  return bundle.entries.filter(e=>e.scope==='3'&&e.scope3_category!==null&&e.scope3_category>=1&&e.scope3_category<=15&&
    (category===undefined||e.scope3_category===category)&&e.activity_type.startsWith('scope3/'+e.scope3_category+'/')&&e.status==='ACTIVE'&&(allowSynthetic||(!e.synthetic&&!e.id.startsWith('SYN-')))&&
    e.commercial_use_allowed==='yes'&&e.derivative_use_allowed==='yes'&&e.redistribution_allowed==='yes'&&
    ['kgCO2e','tCO2e'].includes(e.unit_out)&&validateEntry(e).length===0&&D.isDecimalText(e.factor_value)&&!D.isNegative(D.parseDecimal(e.factor_value)));
}
function factorTrace(e:RegistryEntry):Scope3Factor {
  const {id,version,name,source_url,source_document,source_locator,unit_in,unit_out,factor_value,gwp_basis,calculation_method,calculation_method_version,boundary,geography,licence,valid_from,valid_to}=e;
  return {id,version,name,source_url,source_document,source_locator,unit_in,unit_out,factor_value,gwp_basis,calculation_method,calculation_method_version,boundary,geography,licence,valid_from,valid_to};
}
function lineResult(row:Scope3Line,ctx:Scope3Context,bundle:RegistryBundle,allowSynthetic:boolean):Scope3LineResult {
  const unknown=(reason:string):Scope3LineResult=>({id:row.id,category:row.category,value:null,unit:'tCO2e',status:'UNKNOWN',reason,factor:null});
  if(!ctx.periodStart||!ctx.periodEnd||!ctx.organisation||!ctx.boundary||!ctx.boundaryNote)return unknown('Complete organisation, period and boundary first.');
  if(!row.facility||!row.activity||!row.periodStart||!row.periodEnd||!row.geography||!row.quantity||!row.unit||!row.source||!row.evidence||row.evidence==='missing'||!row.reference)return unknown('Activity, period, quantity, geography or supporting information is missing.');
  if(row.periodStart<ctx.periodStart||row.periodEnd>ctx.periodEnd)return unknown('Activity is outside the reporting period.');
  const candidates=availableScope3Factors(bundle,row.category,allowSynthetic).filter(e=>e.id===row.factorId&&e.version===row.factorVersion);
  if(candidates.length!==1)return unknown(candidates.length?'Factor selection is ambiguous.':'No selected approved factor for this category.');
  const e=candidates[0];
  const check=checkEntry(e,{activity_type:e.activity_type,activity_unit:row.unit,period_start:row.periodStart,period_end:row.periodEnd,
    geography:row.geography,method_id:e.calculation_method,method_version:e.calculation_method_version,gwp_basis:e.gwp_basis},{allowSynthetic});
  if(check.rejection)return unknown(check.rejection.message);
  const quantity=row.unit===e.unit_in?{ok:true as const,value:D.parseDecimal(row.quantity)}:convert(D.parseDecimal(row.quantity),row.unit,e.unit_in);
  if(!quantity.ok)return unknown(quantity.message);
  const amount=D.mul(quantity.value,D.parseDecimal(e.factor_value));
  const value=D.toString(e.unit_out==='kgCO2e'?D.mul(amount,D.parseDecimal('0.001')):amount);
  return {id:row.id,category:row.category,value,unit:'tCO2e',status:'KNOWN',reason:'Calculated with the selected reviewed factor; activity data and applicability are user-declared.',factor:factorTrace(e)};
}
// Decimal result strings can be longer than 40 digits. Summation uses exact decimal parts without re-parsing through the input limit.
function resultDecimal(value:string):D.Decimal {
  const [whole,fraction='']=value.split('.');
  return {units:BigInt(whole+fraction),scale:fraction.length};
}
function sum(lines:Scope3LineResult[]):string {
  return D.toString(lines.reduce((a,r)=>D.add(a,resultDecimal(r.value!)),D.ZERO));
}
// The final argument is only for isolated synthetic acceptance tests, never set by browser or import.
export function buildScope3(raw:unknown,bundle:RegistryBundle=PRODUCTION_BUNDLE,allowSynthetic=false):Scope3Report {
  const inputs=normaliseScope3(raw);
  const errors:string[]=[];
  const results=inputs.lines.map(r=>lineResult(r,inputs.context,bundle,allowSynthetic));
  // An exact duplicate activity is ambiguous even if a different row ID is assigned. Never count it twice silently.
  const signatures=new Map<string,Scope3Line[]>();
  for(const row of inputs.lines){
    const key=hashCanonical([row.facility.toLowerCase(),row.activity.toLowerCase(),row.periodStart,row.periodEnd,row.geography.toLowerCase(),row.quantity,row.unit.toLowerCase(),row.source.toLowerCase(),row.reference.toLowerCase()]);
    signatures.set(key,[...(signatures.get(key)??[]),row]);
  }
  const duplicates=new Set([...signatures.values()].filter(rows=>rows.length>1).flatMap(rows=>rows.map(r=>r.id)));
  if(duplicates.size)errors.push('Possible duplicate activity records: '+[...duplicates].join(', ')+'. Review before using totals.');
  const lineResults=results.map(r=>duplicates.has(r.id)?{...r,status:'UNKNOWN' as const,value:null,reason:'Possible duplicate activity.',factor:null}:r);
  const categories:Scope3CategoryResult[]=inputs.categories.map(c=>{
    const own=lineResults.filter(r=>r.category===c.id);
    const known=own.filter(r=>r.status==='KNOWN');
    const out=(value:string|null,reason:string):Scope3CategoryResult=>({id:c.id,state:c.state,lines:own.length,known:known.length,value,reason});
    if(c.state==='not_applicable'){
      if(own.length||!c.note){errors.push('Category '+c.id+': a not-applicable decision needs a reason and no activity lines.');return out(null,'Decision needs correction.');}
      return out(null,'Not applicable (user-declared).');
    }
    if(c.state==='excluded'){
      if(!c.note)errors.push('Category '+c.id+': explain the exclusion.');
      return out(null,'Excluded; full inventory total unavailable.');
    }
    if(c.state!=='included')return out(null,'Applicability not confirmed.');
    if(!c.note)return out(null,'Describe the coverage and assumptions before confirming all relevant sources are recorded.');
    if(!own.length)return out(null,'No activity recorded.');
    if(known.length!==own.length)return out(null,'One or more lines are UNKNOWN.');
    if(new Set(known.map(r=>r.factor!.gwp_basis)).size!==1)return out(null,'GWP bases differ; totals not combined.');
    return out(sum(known),'Recorded sources only; completeness is user-declared.');
  });
  const applicable=categories.filter(c=>c.state==='included');
  const complete=errors.length===0&&applicable.length>0&&applicable.every(c=>c.value!==null)&&categories.every(c=>c.state==='included'||c.state==='not_applicable')&&
    Boolean(inputs.context.organisation&&inputs.context.boundary&&inputs.context.boundaryNote&&inputs.context.periodStart&&inputs.context.periodEnd);
  const included= lineResults.filter(r=>inputs.categories[r.category-1].state==='included');
  const consistent=new Set(included.map(r=>r.factor?.gwp_basis)).size===1;
  return {schemaVersion:SCOPE3_SCHEMA,inputs,inputsHash:hashCanonical(inputs),registry:{version:bundle.bundleVersion,hash:bundle.bundleHash},lineResults,categories,total:complete&&consistent?sum(included):null,unit:'tCO2e',
    totalReason:complete&&consistent?'Recorded, user-declared inventory only. Not independently reviewed.':complete?'Inconsistent GWP basis.':'Complete all applicability decisions and included activity calculations; excluded or unknown sources prevent a full total.',errors};
}
export function exportScope3Json(report:Scope3Report):string{return JSON.stringify(report,null,2)+'\n';}
export function importScope3(text:string):Scope3Report {
  if(text.length>SCOPE3_MAX_IMPORT)throw Error('Scope 3 file is too large.');
  const raw:unknown=JSON.parse(text);
  if(!isObject(raw)||raw.schemaVersion!==SCOPE3_SCHEMA||typeof raw.inputsHash!=='string')throw Error('Not a Scope 3 inventory file.');
  const report=buildScope3(raw.inputs);
  if(report.inputsHash!==raw.inputsHash)throw Error('Input checksum mismatch. The file was not opened.');
  return report; // Ignore imported calculated results, factor claims and totals.
}
export function exportScope3Csv(report:Scope3Report):string {
  const records:string[][]=[['category','decision','category_total_tCO2e','coverage_note','line_id','facility','activity','period_start','period_end','geography','quantity','unit','source','evidence','reference','line_tCO2e','factor_id','factor_version','factor_value','factor_input_unit','factor_output_unit','factor_source','factor_locator','method','gwp_basis','reason']];
  for(const c of report.categories){
    const rows=report.inputs.lines.filter(r=>r.category===c.id);
    const common=[String(c.id),c.state,c.value??'UNKNOWN',report.inputs.categories[c.id-1].note];
    if(!rows.length)records.push([...common,...Array(21).fill(''),c.reason]);
    for(const r of rows){const v=report.lineResults.find(x=>x.id===r.id)!;const f=v.factor;
      records.push([...common,r.id,r.facility,r.activity,r.periodStart,r.periodEnd,r.geography,r.quantity||'UNKNOWN',r.unit,r.source,r.evidence,r.reference,v.value??'UNKNOWN',
        f?.id??'',f?.version??'',f?.factor_value??'',f?.unit_in??'',f?.unit_out??'',f?.source_url??'',f?.source_locator??'',f?f.calculation_method+' '+f.calculation_method_version:'',f?.gwp_basis??'',v.reason]);}
  }
  return records.map(row=>row.map(v=>csvCell(v,true)).join(',')).join('\r\n')+'\r\n';
}
