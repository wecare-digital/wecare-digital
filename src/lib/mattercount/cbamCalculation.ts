/** Mass-based CBAM engineering worksheet. No automatic legal applicability, default factors, or certificate calculation. */
import * as D from '../greenLedger/decimal.ts';
import {isIsoDate} from '../greenLedger/registry/loader.ts';
import {hashCanonical} from '../greenLedger/sha256.ts';
import {buildWorkbook} from './workbookExport.ts';
export const CBAM_CALC_SCHEMA='mattercount-cbam-calculation/1';
export const CBAM_RULE_URL='https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32025R2547';
export const MAX_PRECURSORS=50;
export interface Precursor{ id:string;name:string;cn:string;installation:string;country:string;productionPeriod:string;mass:string;basis:''|'actual'|'default';directIntensity:string;indirectIntensity:string;source:string;allocation:string;indirect:''|'included'|'not_applicable';indirectNote:string }
export interface CbamCalculationForm{installation:string;country:string;product:string;cn:string;start:string;end:string;productionTonnes:string;kind:''|'simple'|'complex';methodReference:string;boundary:string;attribution:string;direct:string;directSource:string;indirect:''|'included'|'not_applicable';indirectValue:string;indirectSource:string;precursors:Precursor[];confirmed:boolean}
export const blankPrecursor=(id:string):Precursor=>({id,name:'',cn:'',installation:'',country:'',productionPeriod:'',mass:'',basis:'',directIntensity:'',indirectIntensity:'',source:'',allocation:'',indirect:'',indirectNote:''});
export const blankCbamCalculation=():CbamCalculationForm=>({installation:'',country:'',product:'',cn:'',start:'',end:'',productionTonnes:'',kind:'',methodReference:'',boundary:'',attribution:'',direct:'',directSource:'',indirect:'',indirectValue:'',indirectSource:'',precursors:[],confirmed:false});
const obj=(x:unknown):x is Record<string,unknown>=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function shape(v:unknown,keys:readonly string[]){if(!obj(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid CBAM calculation fields.');return v;}
function str(v:unknown,max=300){if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong entry.');return v.trim();}
function pick<T extends string>(v:unknown,options:readonly T[]):T{if(typeof v!=='string'||!options.includes(v as T))throw Error('Invalid option.');return v as T;}
function num(v:unknown){const s=str(v,40);if(!s)return '';if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Use non-negative plain decimal quantities.');return D.toString(D.parseDecimal(s));}
function date(v:unknown){const s=str(v,10);if(s&&!isIsoDate(s))throw Error('Use valid YYYY-MM-DD dates.');return s;}
function cn(v:unknown){const s=str(v,8);if(s&&!/^\d{8}$/.test(s))throw Error('Enter an eight-digit CN code (no spaces).');return s;}
function country(v:unknown){const s=str(v,2);if(s&&!/^[A-Z]{2}$/.test(s))throw Error('Use an uppercase two-letter country code.');return s;}
const applicability=['','included','not_applicable'] as const;
function normalise(raw:unknown):CbamCalculationForm{
 const f=shape(raw,Object.keys(blankCbamCalculation())),start=date(f.start),end=date(f.end);
 if(start&&end&&start>end)throw Error('Production period is reversed.');
 if(!Array.isArray(f.precursors)||f.precursors.length>MAX_PRECURSORS)throw Error('At most 50 precursor records.');
 const ids=new Set<string>();
 const precursors:Precursor[]=f.precursors.map(raw=>{
  const p=shape(raw,Object.keys(blankPrecursor(''))),id=str(p.id,40);
  if(!/^[A-Za-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Invalid or duplicate precursor ID.');ids.add(id);
  return {id,name:str(p.name,120),cn:cn(p.cn),installation:str(p.installation,120),country:country(p.country),productionPeriod:str(p.productionPeriod,120),mass:num(p.mass),basis:pick(p.basis,['','actual','default'] as const),directIntensity:num(p.directIntensity),indirectIntensity:num(p.indirectIntensity),source:str(p.source,500),allocation:str(p.allocation,500),indirect:pick(p.indirect,applicability),indirectNote:str(p.indirectNote,500)};
 });
 if(typeof f.confirmed!=='boolean')throw Error('Invalid confirmation.');
 return {installation:str(f.installation,120),country:country(f.country),product:str(f.product,120),cn:cn(f.cn),start,end,productionTonnes:num(f.productionTonnes),kind:pick(f.kind,['','simple','complex'] as const),methodReference:str(f.methodReference,500),boundary:str(f.boundary,500),attribution:str(f.attribution,500),direct:num(f.direct),directSource:str(f.directSource,500),indirect:pick(f.indirect,applicability),indirectValue:num(f.indirectValue),indirectSource:str(f.indirectSource,500),precursors,confirmed:f.confirmed};
}
function exact(s:string):D.Decimal{const [w,f='']=s.split('.');return {units:BigInt(w+f),scale:f.length};}
export function buildCbamCalculation(raw:unknown){
 const inputs=normalise(raw),f=inputs,issues:string[]=[];
 if(!f.installation||!f.country||!f.product||!f.cn||!f.start||!f.end||!f.productionTonnes||!D.isPositive(D.parseDecimal(f.productionTonnes))||!f.kind||!f.methodReference||!f.boundary||!f.attribution)issues.push('Complete installation, goods, CN code, period, positive produced tonnes, system boundary and legal-method reference.');
 if(!f.confirmed)issues.push('Confirm relevant precursor coverage, gas basis, legal eligibility, actual/default evidence and attribution without double counting.');
 if(f.kind==='simple'&&f.precursors.length||f.kind==='complex'&&!f.precursors.length)issues.push('Simple/complex goods declaration conflicts with selected precursors.');
 if(!f.direct||!f.directSource)issues.push('Enter attributed direct emissions and their source (enter zero only if documented).');
 if(!f.indirect||!f.indirectSource||f.indirect==='included'&&!f.indirectValue||f.indirect==='not_applicable'&&f.indirectValue)issues.push('Document indirect-emissions applicability and evidence; do not enter a value when not applicable.');
 const signatures=new Map<string,number>();
 for(const p of f.precursors){const k=hashCanonical([p.cn,p.installation.toLowerCase(),p.productionPeriod,p.mass,p.source.toLowerCase()]);signatures.set(k,(signatures.get(k)??0)+1);}
 const rows=f.precursors.map(p=>{
  const key=hashCanonical([p.cn,p.installation.toLowerCase(),p.productionPeriod,p.mass,p.source.toLowerCase()]);
  const reasons:string[]=[];
  if(!p.name||!p.cn||!p.installation||!p.country||!p.productionPeriod||!p.mass||!D.isPositive(D.parseDecimal(p.mass))||!p.basis||!p.directIntensity||!p.source||!p.allocation)reasons.push('Complete precursor identity, mass, intensity, production period, actual/default basis and source/attribution.');
  if((signatures.get(key)??0)>1)reasons.push('Duplicate precursor activity.');
  if(!p.indirect||!p.indirectNote||p.indirect==='included'&&!p.indirectIntensity||p.indirect==='not_applicable'&&p.indirectIntensity)reasons.push('Document precursor indirect applicability and intensity.');
  if(f.indirect==='not_applicable'&&p.indirect==='included')reasons.push('Precursor indirect mapping conflicts with the selected good boundary.');
  const valid=reasons.length===0;
  return {id:p.id,direct:valid?D.toString(D.mul(D.parseDecimal(p.mass),D.parseDecimal(p.directIntensity))):null,indirect:valid&&p.indirect==='included'?D.toString(D.mul(D.parseDecimal(p.mass),D.parseDecimal(p.indirectIntensity))):null,indirectState:p.indirect,reason:valid?'Mass multiplied by stated specific embedded emissions.':reasons.join(' ')};
 });
 if(rows.some(r=>r.direct===null))issues.push('One or more precursor records are incomplete or incompatible.');
 let directTotal:string|null=null,indirectTotal:string|null=null,specificDirect:string|null=null,specificIndirect:string|null=null,combined:string|null=null;
 if(!issues.length){
  const amount=D.parseDecimal(f.productionTonnes);
  const d=rows.reduce((a,r)=>D.add(a,exact(r.direct!)),D.parseDecimal(f.direct));directTotal=D.toString(d);specificDirect=D.toString(D.div(d,amount));
  if(f.indirect==='included'){
   const n=rows.reduce((a,r)=>r.indirect===null?a:D.add(a,exact(r.indirect)),D.parseDecimal(f.indirectValue));indirectTotal=D.toString(n);specificIndirect=D.toString(D.div(n,amount));combined=D.toString(D.div(D.add(d,n),amount));
  }
 }
 return {schemaVersion:CBAM_CALC_SCHEMA,classification:'EMBEDDED_EMISSIONS_ESTIMATE' as const,inputs,inputsHash:hashCanonical(inputs),issues,rows,directTotal,indirectTotal,specificDirect,specificIndirect,combined,unit:'tCO2e per tonne',limits:'Mass-based engineering worksheet, not a verified CBAM declaration. Direct/indirect and actual/default applicability, production process attribution, precursor identity and legal methodology must be checked for the particular good. No default factor, CBAM benchmark, certificate or liability calculation is supplied.'};
}
export type CbamCalculationReport=ReturnType<typeof buildCbamCalculation>;
export function importCbamCalculation(text:string){if(text.length>1_000_000)throw Error('Calculation exceeds 1 MB.');const raw:unknown=JSON.parse(text);if(!obj(raw)||raw.schemaVersion!==CBAM_CALC_SCHEMA)throw Error('Choose a CBAM calculation file.');const r=buildCbamCalculation(raw.inputs);if(raw.inputsHash!==r.inputsHash)throw Error('CBAM calculation input checksum mismatch.');return r;}
export function cbamCalculationWorkbook(r:CbamCalculationReport){
 const {precursors,...context}=r.inputs;
 return buildWorkbook([
 {name:'Context and result',rows:[['Field','Value'],...Object.entries(context).map(([k,v])=>[k,String(v)]),['Classification',r.classification],['Direct total tCO2e',r.directTotal??'UNKNOWN'],['Indirect total tCO2e',r.indirectTotal??'UNKNOWN'],['Specific direct tCO2e per tonne',r.specificDirect??'UNKNOWN'],['Specific indirect tCO2e per tonne',r.specificIndirect??'UNKNOWN'],['Combined when applicable',r.combined??'UNKNOWN'],['Rule source',CBAM_RULE_URL],['Input hash',r.inputsHash],['Limits',r.limits],...r.issues.map(x=>['Issue',x])]},
 {name:'Precursor calculations',rows:[['Name','CN code','Installation','Country','Production period','Consumed tonnes','Actual/default basis','Direct intensity','Indirect intensity','Indirect applicability','Source','Attribution','Indirect note','Direct tCO2e','Indirect tCO2e','Result note'],...precursors.map((p,i)=>[p.name,p.cn,p.installation,p.country,p.productionPeriod,p.mass,p.basis,p.directIntensity,p.indirectIntensity,p.indirect,p.source,p.allocation,p.indirectNote,r.rows[i].direct??'UNKNOWN',r.rows[i].indirect??'UNKNOWN',r.rows[i].reason])]}
 ]);
}
