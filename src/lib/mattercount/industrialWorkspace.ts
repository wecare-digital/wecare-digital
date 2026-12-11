/** Owner-scoped industrial reporting workspace; input records are rebuilt, never trusted totals. */
import * as D from '../greenLedger/decimal.ts';
import {hashCanonical} from '../greenLedger/sha256.ts';
import {isIsoDate} from '../greenLedger/registry/loader.ts';
import {BOUNDARIES} from '../greenLedger/scope3.ts';
import {buildResourceRegister} from '../greenLedger/resources.ts';
import type {ResourceForm,ResourceReport} from '../greenLedger/resources.ts';
import {buildCorporateReport} from './corporateReport.ts';
import type {CorporateForm,CorporateReport} from './corporateReport.ts';
import {buildProgramme,BASIS_NAMES} from './environmentalProgramme.ts';
import type {ProgrammeForm,ProgrammeReport} from './environmentalProgramme.ts';
import {blankEstimate,blankLine,UNITS,OUTPUTS} from './factorEstimate.ts';
import type {EstimateForm,EstimateLine} from './factorEstimate.ts';
import {emptyMatterCountProfile} from './workspaceProfile.ts';
import type {MatterCountProfile} from './workspaceProfile.ts';
import {buildWorkbook} from './workbookExport.ts';

export const INDUSTRIAL_SCHEMA='mattercount-industrial/1';
export const MAX_SITES=50,MAX_ROWS=200,MAX_SUPPLIERS=100;
const COVERAGE=['unassessed','recorded','not_applicable'] as const;
export type Coverage=typeof COVERAGE[number];
export interface IndustrialSite{id:string;name:string;geography:string;included:boolean;note:string;energy:Coverage;water:Coverage;waste:Coverage}
export const blankSite=(id:string,geo=''):IndustrialSite=>({id,name:'',geography:geo,included:true,note:'',energy:'unassessed',water:'unassessed',waste:'unassessed'});
export const ENERGY_UNITS=['kWh','MWh','MJ','GJ'] as const;
export interface EnergyActivity{id:string;site:string;activity:string;quantity:string;unit:typeof ENERGY_UNITS[number]|'';start:string;end:string;reference:string}
export const blankEnergy=(id:string):EnergyActivity=>({id,site:'',activity:'',quantity:'',unit:'',start:'',end:'',reference:''});
export const SUPPLIER_STATES=['requested','received','clarification','reviewed_internally'] as const;
export interface SupplierMaterial{id:string;supplier:string;material:string;site:string;geography:string;quantity:string;unit:EstimateLine['unit'];start:string;end:string;state:typeof SUPPLIER_STATES[number];declaration:string;sourceUrl:string;locator:string;factor:string;factorUnit:EstimateLine['unit'];output:EstimateLine['output'];gwp:string;boundary:string;validFrom:string;validTo:string;rights:string}
export const blankSupplier=(id:string):SupplierMaterial=>({id,supplier:'',material:'',site:'',geography:'',quantity:'',unit:'',start:'',end:'',state:'requested',declaration:'',sourceUrl:'',locator:'',factor:'',factorUnit:'',output:'',gwp:'',boundary:'',validFrom:'',validTo:'',rights:''});
type Source<T>={inputs:T;inputsHash:string};
export type IndustrialSourceKind='corporate'|'prior'|'resources'|'programme';
export type IndustrialSourceReport=CorporateReport|ResourceReport|ProgrammeReport;
export interface IndustrialForm{
 profile:MatterCountProfile;sites:IndustrialSite[];coverageConfirmed:boolean;
 corporate:Source<CorporateForm>|null;prior:Source<CorporateForm>|null;resources:Source<ResourceForm>|null;programme:Source<ProgrammeForm>|null;
 energy:EnergyActivity[];suppliers:SupplierMaterial[];
 turnover:string;turnoverEvidence:string;output:string;outputUnit:string;outputEvidence:string;
}
export const blankIndustrial=():IndustrialForm=>({profile:emptyMatterCountProfile(),sites:[],coverageConfirmed:false,corporate:null,prior:null,resources:null,programme:null,energy:[],suppliers:[],turnover:'',turnoverEvidence:'',output:'',outputUnit:'',outputEvidence:''});
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function shape(v:unknown,keys:readonly string[]){if(!object(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid industrial record structure.');return v;}
function text(v:unknown,max=300){if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong field.');return v.trim();}
function date(v:unknown){const s=text(v,10);if(s&&!isIsoDate(s))throw Error('Use valid YYYY-MM-DD dates.');return s;}
function num(v:unknown){const s=text(v,40);if(!s)return '';if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Enter a non-negative decimal quantity.');return D.toString(D.parseDecimal(s));}
function choose<T extends string>(v:unknown,opts:readonly T[]):T{if(typeof v!=='string'||!opts.includes(v as T))throw Error('Invalid option.');return v as T;}
function flag(v:unknown){if(typeof v!=='boolean')throw Error('Invalid confirmation.');return v;}
function id(v:unknown){const s=text(v,40);if(!/^[A-Za-z0-9_-]+$/.test(s))throw Error('Invalid row ID.');return s;}
function unique<T extends {id:string}>(a:T[]){if(new Set(a.map(r=>r.id)).size!==a.length)throw Error('Duplicate row IDs.');return a;}
function list(v:unknown,max:number){if(!Array.isArray(v)||v.length>max)throw Error('Too many records.');return v as unknown[];}
function source<R extends {inputs:unknown;inputsHash:string}>(raw:unknown,build:(x:unknown)=>R):Source<R['inputs']>|null{
 if(raw===null)return null;const s=shape(raw,['inputs','inputsHash']),r=build(s.inputs);
 if(s.inputsHash!==r.inputsHash)throw Error('Selected source input checksum mismatch.');
 return {inputs:r.inputs,inputsHash:r.inputsHash};
}
export function industrialSource(kind:'corporate'|'prior',raw:unknown):Source<CorporateForm>;
export function industrialSource(kind:'resources',raw:unknown):Source<ResourceForm>;
export function industrialSource(kind:'programme',raw:unknown):Source<ProgrammeForm>;
export function industrialSource(kind:IndustrialSourceKind,raw:unknown){
 if(!object(raw))throw Error('Choose a source report.');
 const schema=kind==='corporate'||kind==='prior'?'mattercount-corporate/1':kind==='resources'?'mattercount-resources/1':'mattercount-environmental-programme/1';
 if(raw.schemaVersion!==schema)throw Error('This source report is not the selected type.');
 const s={inputs:raw.inputs,inputsHash:raw.inputsHash};
 if(kind==='corporate'||kind==='prior')return source(s,buildCorporateReport)!;
 if(kind==='resources')return source(s,buildResourceRegister)!;
 return source(s,buildProgramme)!;
}
function normalise(raw:unknown):IndustrialForm{
 const v=shape(raw,Object.keys(blankIndustrial())),p=shape(v.profile,Object.keys(emptyMatterCountProfile()));
 const profile:MatterCountProfile={organisation:text(p.organisation,120),periodStart:date(p.periodStart),periodEnd:date(p.periodEnd),geography:text(p.geography,40),boundary:choose(p.boundary,BOUNDARIES),boundaryNote:text(p.boundaryNote,500)};
 if(profile.periodStart&&profile.periodEnd&&profile.periodStart>profile.periodEnd)throw Error('Reporting period is reversed.');
 const sites=unique(list(v.sites,MAX_SITES).map(x=>{const s=shape(x,Object.keys(blankSite('')));return {id:id(s.id),name:text(s.name,120),geography:text(s.geography,40),included:flag(s.included),note:text(s.note,500),energy:choose(s.energy,COVERAGE),water:choose(s.water,COVERAGE),waste:choose(s.waste,COVERAGE)};}));
 const energy=unique(list(v.energy,MAX_ROWS).map(x=>{const s=shape(x,Object.keys(blankEnergy(''))),start=date(s.start),end=date(s.end);if(start&&end&&start>end)throw Error('Energy activity dates are reversed.');return {id:id(s.id),site:text(s.site,120),activity:text(s.activity,120),quantity:num(s.quantity),unit:choose(s.unit,['',...ENERGY_UNITS] as const),start,end,reference:text(s.reference,300)};}));
 const suppliers=unique(list(v.suppliers,MAX_SUPPLIERS).map(x=>{const s=shape(x,Object.keys(blankSupplier(''))),start=date(s.start),end=date(s.end),validFrom=date(s.validFrom),validTo=date(s.validTo),sourceUrl=text(s.sourceUrl,500);
 if(start&&end&&start>end||validFrom&&validTo&&validFrom>validTo)throw Error('Supplier dates are reversed.');
 if(sourceUrl){let u:URL;try{u=new URL(sourceUrl);}catch{throw Error('Invalid supplier source URL.');}if(u.protocol!=='https:'||u.username||u.password)throw Error('Use a secure source URL without credentials.');}
 return {id:id(s.id),supplier:text(s.supplier,120),material:text(s.material,120),site:text(s.site,120),geography:text(s.geography,40),quantity:num(s.quantity),unit:choose(s.unit,['',...UNITS] as const),start,end,state:choose(s.state,SUPPLIER_STATES),declaration:text(s.declaration,300),sourceUrl,locator:text(s.locator,300),factor:num(s.factor),factorUnit:choose(s.factorUnit,['',...UNITS] as const),output:choose(s.output,['',...OUTPUTS] as const),gwp:text(s.gwp,120),boundary:text(s.boundary,500),validFrom,validTo,rights:text(s.rights,300)};}));
 return {profile,sites,coverageConfirmed:flag(v.coverageConfirmed),corporate:source(v.corporate,buildCorporateReport),prior:source(v.prior,buildCorporateReport),resources:source(v.resources,buildResourceRegister),programme:source(v.programme,buildProgramme),energy,suppliers,turnover:num(v.turnover),turnoverEvidence:text(v.turnoverEvidence,300),output:num(v.output),outputUnit:text(v.outputUnit,80),outputEvidence:text(v.outputEvidence,300)};
}
function exact(s:string):D.Decimal{const [w,f='']=s.split('.');return {units:BigInt(w+f),scale:f.length};}
const siteKeys=(sites:{name:string;geography:string;included:boolean}[])=>sites.filter(s=>s.included).map(s=>s.name+'\u001f'+s.geography).sort();
function sameSites(a:{name:string;geography:string;included:boolean}[],b:{name:string;geography:string;included:boolean}[]){return JSON.stringify(siteKeys(a))===JSON.stringify(siteKeys(b));}
const inPeriod=(a:string,b:string,p:MatterCountProfile)=>!!(a&&b&&p.periodStart&&p.periodEnd&&a>=p.periodStart&&b<=p.periodEnd&&a<=b);
type Metric={key:string;label:string;value:string|null;unit:string;reason:string};
function metric(key:string,label:string,unit:string,value:string|null,reason:string):Metric{return {key,label,value,unit,reason};}
function duplicates<T>(rows:T[],signature:(r:T)=>unknown){const s=rows.map(r=>hashCanonical(signature(r)));return new Set(s).size!==s.length;}
function byCoverage(sites:IndustrialSite[],key:'energy'|'water'|'waste',rows:{site:string}[]){
 return sites.every(s=>s[key]==='recorded'&&rows.some(r=>r.site===s.name)||s[key]==='not_applicable'&&!rows.some(r=>r.site===s.name));
}
export function supplierDraft(f:IndustrialForm,s:SupplierMaterial):EstimateForm{
 if(!s.supplier||!s.material||!s.declaration)throw Error('Record the supplier, material and declaration reference first.');
 return {...blankEstimate(),subject:f.profile.organisation,start:s.start,end:s.end,boundary:('Supplier '+s.supplier+' / '+s.material+' / '+s.site+'. Verify purchased quantity, product boundary and allocation.').slice(0,500),lines:[{...blankLine('L1'),activity:s.material,quantity:s.quantity,unit:s.unit,geography:s.geography,evidence:s.declaration,factorValue:s.factor,factorUnit:s.factorUnit,output:s.output,factorGeography:s.geography,validFrom:s.validFrom,validTo:s.validTo,source:s.supplier+' / '+s.material,sourceUrl:s.sourceUrl,locator:s.locator,gwp:s.gwp,boundary:s.boundary,rights:s.rights}]};
}
export function buildIndustrial(raw:unknown){
 const inputs=normalise(raw),p=inputs.profile,sites=inputs.sites.filter(s=>s.included),names=new Set(sites.map(s=>s.name)),issues:string[]=[];
 const context=!!(p.organisation&&p.periodStart&&p.periodEnd&&p.boundary&&p.boundaryNote&&sites.length&&inputs.coverageConfirmed&&inputs.sites.every(s=>s.name&&s.geography&&s.note)&&new Set(inputs.sites.map(s=>s.name.toLowerCase())).size===inputs.sites.length);
 if(!context)issues.push('Complete the organisation, period, facility directory, site decisions and coverage confirmation.');
 const current=inputs.corporate?buildCorporateReport(inputs.corporate.inputs):null;
 const prior=inputs.prior?buildCorporateReport(inputs.prior.inputs):null;
 const profileMatches=(q:MatterCountProfile)=>q.organisation===p.organisation&&q.periodStart===p.periodStart&&q.periodEnd===p.periodEnd&&q.boundary===p.boundary&&q.boundaryNote===p.boundaryNote;
 const cMatch=!!(context&&current&&profileMatches(current.inputs.profile)&&sameSites(sites,current.inputs.facilities)&&current.issues.length===0);
 if(inputs.corporate&&!cMatch)issues.push('Selected corporate report has incomplete coverage or does not match the organisation, period, boundary and facilities.');
 const scopeLabels:Record<string,string>={scope1:'Scope 1',scope2_location:'Scope 2 location-based',scope2_market:'Scope 2 market-based',scope3:'Scope 3'};
 const metrics:Metric[]=['scope1','scope2_location','scope2_market','scope3'].map(k=>{const m=cMatch?current!.totals.find(t=>t.basis===k):null;return metric(k,scopeLabels[k],'tCO2e',m?.value??null,m?.reason??'Select a matching consolidated inventory.');});
 const e=inputs.energy;
 const energyGood=context&&e.length>0&&byCoverage(sites,'energy',e)&&e.every(r=>names.has(r.site)&&!!(r.activity&&r.quantity&&r.unit&&r.reference)&&inPeriod(r.start,r.end,p))&&!duplicates(e,r=>[r.site,r.activity.toLowerCase(),r.start,r.end,r.quantity,r.unit,r.reference.toLowerCase()]);
 const energyValue=energyGood?D.toString(e.reduce((a,r)=>{const q=D.parseDecimal(r.quantity);return D.add(a,r.unit==='MWh'?q:r.unit==='kWh'?D.mul(q,D.parseDecimal('0.001')):D.div(q,D.parseDecimal(r.unit==='GJ'?'3.6':'3600')));},D.ZERO)):null;
 metrics.push(metric('energy','Energy consumed','MWh',energyValue,energyValue!==null?'Declared net consumption records; do not count converted electricity and its fuel twice.':'Complete site energy coverage and valid, distinct consumption records.'));
 const rr=inputs.resources?buildResourceRegister(inputs.resources.inputs):null;
 const rMatch=!!(context&&rr&&rr.inputs.organisation===p.organisation&&rr.inputs.start===p.periodStart&&rr.inputs.end===p.periodEnd);
 for(const [key,kind,label,unit,coverage] of [['water','water_consumption','Water consumed','m3','water'],['water_withdrawal','water_withdrawal','Water withdrawn','m3','water'],['waste','waste_generated','Waste generated','tonne','waste']] as const){
  const rows=rr?.inputs.rows.filter(r=>r.kind===kind)??[];
  const ready=rMatch&&rows.length>0&&byCoverage(sites,coverage,rows)&&rows.every(r=>names.has(r.site)&&!rr!.outsidePeriod.includes(r.id)&&!rr!.duplicateIds.includes(r.id)&&rr!.missing.find(x=>x.id===r.id)?.items.length===0)&&!duplicates(rows,r=>[r.site,r.kind,r.material.toLowerCase(),r.start,r.end,r.quantity,r.unit,r.source.toLowerCase()]);
  const value=ready?D.toString(rows.reduce((a,r)=>D.add(a,D.mul(D.parseDecimal(r.quantity),r.unit==='litre'||r.unit==='kg'?D.parseDecimal('0.001'):D.ONE)),D.ZERO)):null;
  metrics.push(metric(key,label,unit,value,value!==null?'Selected recorded quantities with declared facility coverage.':'Select matching resource records with coverage and evidence.'));
 }
 const selected=inputs.programme?buildProgramme(inputs.programme.inputs):null;
 const programmeMatch=!!(context&&selected&&selected.inputs.organisation===p.organisation&&selected.inputs.start===p.periodStart&&selected.inputs.end===p.periodEnd&&selected.inputs.boundary===p.boundaryNote&&selected.inputs.sources.every(s=>names.has(s.facility)));
 const estimates=programmeMatch?selected!.groups.map(g=>({basis:BASIS_NAMES[g.basis],value:g.value,unit:'kgCO2e',reason:g.reason})):[];
 if(inputs.programme&&!programmeMatch)issues.push('Selected management programme does not match the organisation, period, boundary or facilities.');
 const previous=prior?.inputs.profile;
 const comparable=!!(cMatch&&prior&&previous&&previous.organisation===p.organisation&&previous.boundary===p.boundary&&previous.boundaryNote===p.boundaryNote&&previous.periodEnd<p.periodStart&&sameSites(sites,prior.inputs.facilities)&&prior.issues.length===0);
 const history=metrics.slice(0,4).map(m=>{const now=cMatch?current!.totals.find(t=>t.basis===m.key):null,old=comparable?prior!.totals.find(t=>t.basis===m.key):null;
 const days=(a:string,b:string)=>(Date.parse(b)-Date.parse(a))/86400000+1;
 const sameDuration=!!(previous&&Math.abs(days(previous.periodStart,previous.periodEnd)-days(p.periodStart,p.periodEnd))<=1);
 const ok=!!(now?.value!==null&&now?.value!==undefined&&old?.value!==null&&old?.value!==undefined&&now.gwpBasis===old.gwpBasis&&sameDuration&&D.isPositive(exact(old.value)));
 return {basis:m.label,current:now?.value??null,previous:ok?old!.value:null,changePct:ok?D.toString(D.mul(D.div(D.sub(exact(now!.value!),exact(old!.value!)),exact(old!.value!)),D.fromInteger(100))):null,reason:ok?'Comparable declared periods and GWP basis. Positive is an increase.':'Matching prior period, facilities, boundary, positive baseline and GWP required.'};
 });
 const suppliers=inputs.suppliers.map(s=>({id:s.id,ready:!!(s.supplier&&s.material&&s.site&&names.has(s.site)&&s.geography&&s.quantity&&s.unit&&inPeriod(s.start,s.end,p)&&s.declaration&&s.state!=='requested'),factorReady:!!(s.factor&&s.factorUnit&&s.factorUnit===s.unit&&s.output&&s.gwp&&s.boundary&&s.sourceUrl&&s.locator&&s.validFrom&&s.validTo&&s.start&&s.end&&s.start>=s.validFrom&&s.end<=s.validTo&&s.rights)}));
 const intensities=metrics.map(m=>({metric:m.label,unit:m.unit,perINR:m.value!==null&&inputs.turnover&&inputs.turnoverEvidence&&D.isPositive(D.parseDecimal(inputs.turnover))?D.toString(D.div(exact(m.value),D.parseDecimal(inputs.turnover))):null,perOutput:m.value!==null&&inputs.output&&inputs.outputUnit&&inputs.outputEvidence&&D.isPositive(D.parseDecimal(inputs.output))?D.toString(D.div(exact(m.value),D.parseDecimal(inputs.output))):null}));
 return {schemaVersion:INDUSTRIAL_SCHEMA,inputs,inputsHash:hashCanonical(inputs),issues,metrics,estimates,history,suppliers,intensities,target:cMatch?current!.target:null,limits:'Owner-scoped industrial preparation record. No shared-user permissions, complete BRSR filing or independent review. Corporate scope totals, selected estimates, water consumption/withdrawal and waste generation remain separate. Energy, coverage and source mapping are user declarations.'};
}
export type IndustrialReport=ReturnType<typeof buildIndustrial>;
export type IndustrialReviewAction={section:string;label:string;reason:string};
/** Report-only guidance: never turn unavailable evidence into a zero or an assurance claim. */
export function industrialReviewSummary(report:IndustrialReport){
 const available=report.metrics.filter(m=>m.value!==null).length;
 const pendingSuppliers=report.suppliers.filter(s=>!s.ready).length;
 const actions:IndustrialReviewAction[]=[];
 const add=(section:string,label:string,reason:string)=>actions.push({section,label,reason});
 if(report.issues.some(s=>s.startsWith('Complete the organisation')))add('mc-industrial-profile','Review organisation and facilities','Complete the profile, site coverage decisions and confirmation before relying on totals.');
 if(report.issues.some(s=>s.startsWith('Selected corporate'))||report.metrics.some(m=>m.key.startsWith('scope')&&m.value===null))add('mc-industrial-sources','Review consolidated inventory','Select a matching verified corporate source; absent scope totals remain UNKNOWN.');
 if(report.metrics.some(m=>m.key==='energy'&&m.value===null))add('mc-industrial-energy','Review consumed energy','Check each included facility, unit, period, source and duplicate record.');
 if(report.metrics.some(m=>['water','water_withdrawal','waste'].includes(m.key)&&m.value===null))add('mc-industrial-sources','Review water and waste records','Import matching resource evidence; unavailable indicators remain UNKNOWN, including not-applicable activities.');
 if(report.issues.some(s=>s.startsWith('Selected management')))add('mc-industrial-sources','Review management programme','Use a programme with matching organisation, period, boundary and facilities.');
 if(pendingSuppliers)add('mc-industrial-suppliers','Review supplier declarations',pendingSuppliers+' supplier declaration(s) lack the required evidence or period.');
 if(!report.intensities.some(m=>m.perINR!==null||m.perOutput!==null))add('mc-industrial-intensity','Review intensity denominators','Add supported turnover or physical-output evidence to calculate an available intensity.');
 return {availableIndicators:available,unknownIndicators:report.metrics.length-available,readySuppliers:report.suppliers.length-pendingSuppliers,totalSuppliers:report.suppliers.length,actions};
}
export function importIndustrial(text:string){if(text.length>1_000_000)throw Error('Industrial file exceeds 1 MB.');const v:unknown=JSON.parse(text);if(!object(v)||v.schemaVersion!==INDUSTRIAL_SCHEMA)throw Error('Choose an industrial workspace JSON.');const r=buildIndustrial(v.inputs);if(v.inputsHash!==r.inputsHash)throw Error('Industrial input checksum mismatch.');return r;}
export function industrialWorkbook(r:IndustrialReport){
 const p=r.inputs.profile;
 return buildWorkbook([
 {name:'Organisation',rows:[['Field','Value'],...Object.entries(p),['Hash',r.inputsHash],['Limits',r.limits],...r.issues.map(x=>['Issue',x])]},
 {name:'Environmental indicators',rows:[['Metric','Value','Unit','Reason','Per INR turnover','Per physical output'],...r.metrics.map((m,i)=>[m.label,m.value??'UNKNOWN',m.unit,m.reason,r.intensities[i].perINR??'UNKNOWN',r.intensities[i].perOutput??'UNKNOWN']),['Turnover INR',r.inputs.turnover,'INR',r.inputs.turnoverEvidence],['Physical output',r.inputs.output,r.inputs.outputUnit,r.inputs.outputEvidence]]},
 {name:'Selected estimates',rows:[['Basis','Value','Unit','Reason'],...r.estimates.map(m=>[m.basis,m.value??'UNKNOWN',m.unit,m.reason])]},
 {name:'Historical comparison',rows:[['Basis','Current tCO2e','Prior tCO2e','Change percent','Reason'],...r.history.map(m=>[m.basis,m.current??'UNKNOWN',m.previous??'UNKNOWN',m.changePct??'UNKNOWN',m.reason])]},
 {name:'Facilities',rows:[['Name','Geography','In boundary','Coverage note','Energy','Water','Waste'],...r.inputs.sites.map(s=>[s.name,s.geography,s.included?'Yes':'No',s.note,s.energy,s.water,s.waste])]},
 {name:'Energy records',rows:[['Site','Activity','Quantity','Unit','Start','End','Evidence'],...r.inputs.energy.map(s=>[s.site,s.activity,s.quantity,s.unit,s.start,s.end,s.reference])]},
 {name:'Supplier declarations',rows:[Object.keys(blankSupplier('')), ...r.inputs.suppliers.map(s=>Object.values(s))]},
 {name:'Selected sources',rows:[['Source','Inputs hash'],...(['corporate','prior','resources','programme'] as const).map(k=>[k,r.inputs[k]?.inputsHash??''])]}
 ]);
}
