/** Local factor arithmetic. No dependency on the reviewed registry and no corporate import. */
import * as D from '../greenLedger/decimal.ts';
import {hashCanonical} from '../greenLedger/sha256.ts';
import {isIsoDate} from '../greenLedger/registry/loader.ts';

export const ESTIMATE_SCHEMA='mattercount-factor-estimate/1';
export const ESTIMATE_LIMIT=100;
export const STAGES=['materials','production','distribution','use','end_of_life'] as const;
export type Stage=typeof STAGES[number];
export const STAGE_LABELS:Record<Stage,string>={materials:'Materials and preprocessing',production:'Production',distribution:'Distribution and storage',use:'Use',end_of_life:'End of life'};
export const MODES=['activity','cradle_to_gate','cradle_to_grave'] as const;
export type Mode=typeof MODES[number];
export const UNITS=['kWh','MWh','kWh (gross CV)','MWh (gross CV)','kWh (net CV)','MWh (net CV)','GJ','GJ (gross CV)','GJ (net CV)','litre','kg','tonne','cubic metre','tonne-km','passenger-km','km','unit','INR','GBP','USD'] as const;
export const OUTPUTS=['kgCO2','tCO2','kgCO2e','tCO2e'] as const;
type Unit=typeof UNITS[number]|'';
type Output=typeof OUTPUTS[number]|'';
export interface EstimateLine{
 id:string;stage:Stage;activity:string;quantity:string;unit:Unit;geography:string;evidence:string;
 factorValue:string;factorUnit:Unit;output:Output;factorGeography:string;validFrom:string;validTo:string;
 source:string;sourceUrl:string;locator:string;gwp:string;boundary:string;rights:string;allocation:string;allocationNote:string;
}
export interface EstimateForm{
 mode:Mode;subject:string;start:string;end:string;boundary:string;referenceQuantity:string;referenceUnit:string;
 rightsConfirmed:boolean;coverageConfirmed:boolean;decisions:Record<Stage,{state:'unassessed'|'included'|'not_applicable';note:string}>;lines:EstimateLine[];
}
export const blankLine=(id:string,stage:Stage='production'):EstimateLine=>({id,stage,activity:'',quantity:'',unit:'',geography:'',evidence:'',factorValue:'',factorUnit:'',output:'',factorGeography:'',validFrom:'',validTo:'',source:'',sourceUrl:'',locator:'',gwp:'',boundary:'',rights:'',allocation:'100',allocationNote:''});
export const blankEstimate=(mode:Mode='activity'):EstimateForm=>({mode,subject:'',start:'',end:'',boundary:'',referenceQuantity:'',referenceUnit:'',rightsConfirmed:false,coverageConfirmed:false,decisions:Object.fromEntries(STAGES.map(s=>[s,{state:'unassessed',note:''}])) as EstimateForm['decisions'],lines:[blankLine('L1')]});
const object=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function shape(v:unknown,keys:readonly string[]){if(!object(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid estimate file structure.');return v;}
function str(v:unknown,max=300){if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong input.');return v.trim();}
function choice<T extends string>(v:unknown,options:readonly T[]):T{if(typeof v!=='string'||!options.includes(v as T))throw Error('Invalid selected option.');return v as T;}
function flag(v:unknown){if(typeof v!=='boolean')throw Error('Invalid confirmation.');return v;}
function dec(v:unknown){const s=str(v,40);if(!s)return '';if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Use non-negative plain decimal numbers.');return D.toString(D.parseDecimal(s));}
function date(v:unknown){const s=str(v,10);if(s&&!isIsoDate(s))throw Error('Dates must use YYYY-MM-DD.');return s;}
function url(v:unknown){const s=str(v,500);if(s){try{const u=new URL(s);if(u.protocol!=='https:'||u.username||u.password)throw Error();}catch{throw Error('Use an HTTPS source URL without credentials.');}}return s;}
function normaliseLine(v:unknown):EstimateLine{
 const r=shape(v,Object.keys(blankLine(''))),id=str(r.id,40);
 if(!/^[A-Za-z0-9_-]+$/.test(id))throw Error('Invalid row identifier.');
 const allocation=dec(r.allocation);if(allocation&&D.compare(D.parseDecimal(allocation),D.fromInteger(100))>0)throw Error('Allocation must be between 0 and 100 percent.');
 return {id,stage:choice(r.stage,STAGES),activity:str(r.activity,120),quantity:dec(r.quantity),unit:choice(r.unit,['',...UNITS] as const),geography:str(r.geography,40),evidence:str(r.evidence,300),factorValue:dec(r.factorValue),factorUnit:choice(r.factorUnit,['',...UNITS] as const),output:choice(r.output,['',...OUTPUTS] as const),factorGeography:str(r.factorGeography,40),validFrom:date(r.validFrom),validTo:date(r.validTo),source:str(r.source,300),sourceUrl:url(r.sourceUrl),locator:str(r.locator,300),gwp:str(r.gwp,120),boundary:str(r.boundary,500),rights:str(r.rights,300),allocation,allocationNote:str(r.allocationNote,300)};
}
function normalise(v:unknown):EstimateForm{
 const r=shape(v,Object.keys(blankEstimate())),mode=choice(r.mode,MODES),start=date(r.start),end=date(r.end);
 if(start&&end&&start>end)throw Error('Activity period is reversed.');
 if(!Array.isArray(r.lines)||r.lines.length>ESTIMATE_LIMIT||(mode==='activity'&&r.lines.length!==1))throw Error('Invalid number of activity rows.');
 const lines=r.lines.map(normaliseLine);if(new Set(lines.map(l=>l.id)).size!==lines.length)throw Error('Duplicate row identifiers.');
 const raw=shape(r.decisions,STAGES);
 const decisions=Object.fromEntries(STAGES.map(s=>{const v=shape(raw[s],['state','note']);return [s,{state:choice(v.state,['unassessed','included','not_applicable'] as const),note:str(v.note,500)}];})) as EstimateForm['decisions'];
 return {mode,subject:str(r.subject,120),start,end,boundary:str(r.boundary,500),referenceQuantity:dec(r.referenceQuantity),referenceUnit:str(r.referenceUnit,120),rightsConfirmed:flag(r.rightsConfirmed),coverageConfirmed:flag(r.coverageConfirmed),decisions,lines};
}
export const relevantStages=(mode:Mode):readonly Stage[]=>mode==='cradle_to_gate'?STAGES.slice(0,2):STAGES;
type LineResult={id:string;status:'ESTIMATE'|'UNKNOWN';valueKg:string|null;unit:'kgCO2'|'kgCO2e'|null;reason:string};
function exact(v:string):D.Decimal{const [w,f='']=v.split('.');return {units:BigInt(w+f),scale:f.length};}
function calculateLine(l:EstimateLine,f:EstimateForm):LineResult{
 const fail=(reason:string):LineResult=>({id:l.id,status:'UNKNOWN',valueKg:null,unit:null,reason});
 if(!f.rightsConfirmed)return fail('Confirm your authority to use the source data.');
 if(!f.subject||!f.start||!f.end||!f.boundary)return fail('Complete the subject, period and calculation boundary.');
 if(!l.activity||!l.evidence||!l.geography||!l.quantity||!l.unit||!l.factorValue||!l.factorUnit||!l.output||!l.factorGeography||!l.validFrom||!l.validTo||!l.source||!l.sourceUrl||!l.locator||!l.gwp||!l.boundary||!l.rights)return fail('Complete the activity, source, validity, gas basis, boundary and rights details.');
 if(l.unit!==l.factorUnit)return fail('Activity and factor units, including calorific basis, must match exactly.');
 if(l.geography!==l.factorGeography&&!matchesGlobalSource(l))return fail('Activity and factor geography must match, except an exact published pure-gas or energy-based fuel default.');
 if(l.factorGeography==='GLOBAL'&&!matchesGlobalSource(l))return fail('A global geography is supported only for exact published source conversions.');
 if(l.validFrom>l.validTo||f.start<l.validFrom||f.end>l.validTo)return fail('The factor does not cover the full activity period.');
 if(l.output.endsWith('CO2')&&l.gwp!=='CO2 only')return fail('For CO2-only results enter CO2 only as the gas basis.');
 if(l.output.endsWith('CO2e')&&/^(CO2 only|unknown|unspecified|n\/a)$/i.test(l.gwp))return fail('Specify the actual GWP basis.');
 if(f.mode!=='activity'&&(!l.output.endsWith('CO2e')||!l.allocation||!l.allocationNote))return fail('Product estimates require CO2e, allocation percentage and allocation explanation.');
 const a=f.mode==='activity'?D.ONE:D.mul(D.parseDecimal(l.allocation),D.parseDecimal('0.01'));
 const v=D.mul(D.mul(D.mul(D.parseDecimal(l.quantity),D.parseDecimal(l.factorValue)),a),l.output.startsWith('t')?D.fromInteger(1000):D.ONE);
 return {id:l.id,status:'ESTIMATE',valueKg:D.toString(v),unit:l.output.endsWith('CO2e')?'kgCO2e':'kgCO2',reason:'Calculated from the stated quantity and factor.'};
}
export const ESTIMATE_NOTE='Calculation estimate; source suitability and independent review are not established. These results do not enter reviewed inventory totals or regulatory filings.';
export function buildEstimate(raw:unknown){
 const inputs=normalise(raw),lines=inputs.lines.map(l=>calculateLine(l,inputs)),issues:string[]=[];
 if(inputs.mode!=='activity'){
  const stages=relevantStages(inputs.mode);
  if(!inputs.coverageConfirmed)issues.push('Confirm selected lifecycle boundary coverage and review double counting.');
  if(!inputs.referenceQuantity||!D.isPositive(D.parseDecimal(inputs.referenceQuantity))||!inputs.referenceUnit)issues.push('Enter positive reference output and its unit or function.');
  for(const stage of stages){
   const d=inputs.decisions[stage],rows=inputs.lines.filter(l=>l.stage===stage);
   if(d.state==='unassessed'||!d.note)issues.push(STAGE_LABELS[stage]+': document stage coverage.');
   if(d.state==='included'&&!rows.length)issues.push(STAGE_LABELS[stage]+': no activity rows.');
   if(d.state==='not_applicable'&&rows.length)issues.push(STAGE_LABELS[stage]+': activity contradicts the not-applicable decision.');
  }
  if(inputs.lines.some(l=>!stages.includes(l.stage)))issues.push('An activity lies outside the selected lifecycle boundary.');
  if(!inputs.lines.length)issues.push('No activity rows.');
  if(new Set(inputs.lines.map(l=>l.gwp)).size!==1)issues.push('Product factors must state the same GWP basis.');
  const seen=new Set<string>();for(const l of inputs.lines){const {id,stage,...rest}=l;const k=hashCanonical(rest);if(seen.has(k))issues.push('Duplicate activity row; review double counting.');seen.add(k);}
 }
 if(lines.some(r=>r.status==='UNKNOWN'))issues.push('At least one activity estimate is unknown.');
 const total=issues.length===0&&lines.length>0?lines.reduce((s,r)=>D.add(s,exact(r.valueKg!)),D.ZERO):null;
 return {schemaVersion:ESTIMATE_SCHEMA,classification:'CALCULATION_ESTIMATE' as const,inputs,inputsHash:hashCanonical(inputs),lines,issues:[...new Set(issues)],totalKg:total===null?null:D.toString(total),outputUnit:total===null?null:inputs.mode==='activity'?lines[0].unit:'kgCO2e',perReference:total!==null&&inputs.mode!=='activity'?D.toString(D.div(total,D.parseDecimal(inputs.referenceQuantity))):null,note:ESTIMATE_NOTE};
}
export type EstimateReport=ReturnType<typeof buildEstimate>;
export function importEstimate(text:string):EstimateReport{
 if(text.length>1_000_000)throw Error('Estimate file exceeds the size limit.');
 const raw:unknown=JSON.parse(text);if(!object(raw)||raw.schemaVersion!==ESTIMATE_SCHEMA)throw Error('Choose a MatterCount estimate file.');
 const report=buildEstimate(raw.inputs);if(raw.inputsHash!==report.inputsHash)throw Error('Input checksum mismatch.');return report;
}
// Candidate values from published DESNZ data, not production registry entries.
const source='UK Department for Energy Security and Net Zero, Greenhouse gas reporting conversion factors 2026';
const sourceUrl='https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026';
const rights='Open Government Licence v3.0, except where otherwise specified. Confirm applicability to your use.';
const common={factorGeography:'GB',validFrom:'2026-01-01',validTo:'2026-12-31',source,sourceUrl,rights,output:'kgCO2e' as const,gwp:'IPCC AR5 100-year (DESNZ 2026)'};
const dukeSource='UK DESNZ, Digest of UK Energy Statistics 2026, Annex A, page 11';
const dukeUrl='https://assets.publishing.service.gov.uk/media/6a6a3b710c36759b5ccaa1e5/DUKES_2026_Annexes_A-J.pdf';
const duke={factorGeography:'GB',validFrom:'2026-01-01',validTo:'2026-12-31',source:dukeSource,sourceUrl:dukeUrl,rights:'OGL v3.0 except identified third-party material; confirm source applicability and attribution.',output:'kgCO2' as const,gwp:'CO2 only',boundary:'UK fossil fuel combustion CO2 only, not full CO2e; gross calorific basis; excludes upstream emissions. 2026 release year used as screening period.'};
const gasSource='Regulation (EU) 2024/573, Annex I, original Official Journal of 20 February 2024';
const gasUrl='https://eur-lex.europa.eu/eli/reg/2024/573/oj';
const gasCommon={factorUnit:'kg' as const,output:'kgCO2e' as const,factorGeography:'GLOBAL',validFrom:'2026-01-01',validTo:'2026-12-31',source:gasSource,sourceUrl:gasUrl,gwp:'EU 2024/573 Annex I, 100-year GWP',boundary:'Mass of identified pure HFC actually emitted, not equipment charge or refrigerant purchased. Physical GWP conversion; no upstream emissions. Screening year only, not an Indian regulatory method.',rights:'EU legal text reuse per EUR-Lex legal notice; retain source attribution and note unit conversion. https://eur-lex.europa.eu/content/legal-notice/legal-notice.html?locale=en'};
const gasRows=[['32','675'],['125','3500'],['134a','1430'],['143a','4470'],['152a','124']] as const;
const gasFactors=gasRows.map(([gas,value])=>({id:'global-hfc-'+gas+'-2026',label:'HFC-'+gas+' released (100-year GWP)',fields:{...gasCommon,activity:'HFC-'+gas+' released',factorValue:value,locator:'Annex I, Section 1, HFC-'+gas+', GWP column (not 20-year column)'}}));
const normalized=(s:string)=>s.toLowerCase().trim().replace(/[^a-z0-9]/g,'');
function gasIdentity(activity:string,gas:string){return [gas,'r'+gas,'hfc'+gas,'hfc'+gas+'released','r'+gas+'released','hfc'+gas+'leakage','r'+gas+'leakage'].includes(normalized(activity));}
function matchesGlobalGas(l:EstimateLine){
 if(l.geography==='GLOBAL'||!l.geography)return false;
 return gasFactors.some((p,i)=>gasIdentity(l.activity,gasRows[i][0])&&Object.entries(p.fields).every(([k,v])=>k==='activity'||l[k as keyof EstimateLine]===v));
}
// Numerical legal-table facts, not country-specific fuel measurements or Indian regulatory factors.
const ncvSource='EU 2018/2066, Annex VI Table 1, IPCC 2006 default CO2 factors';
const ncvUrl='https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX%3A32018R2066';
const ncvCommon={factorUnit:'GJ (net CV)' as const,output:'kgCO2' as const,factorGeography:'GLOBAL',validFrom:'2026-01-01',validTo:'2026-12-31',source:ncvSource,sourceUrl:ncvUrl,gwp:'CO2 only',boundary:'Fossil fuel combustion CO2 only; energy measured on net calorific basis. No density or calorific conversion, biofuel fraction, CH4, N2O or upstream emissions. Generic default, not country-specific; 2026 screening window.',rights:'EUR-Lex legal-document reuse notice; numerical facts from Annex VI, 1 tCO2/TJ = 1 kgCO2/GJ. Confirm source applicability. https://eur-lex.europa.eu/content/legal-notice/legal-notice.html?locale=en'};
const fuelRows=[
 ['diesel','Diesel combustion','Gas/Diesel oil','74.1',['diesel','diesel oil','gas oil','gas/diesel oil']],
 ['petrol','Petrol combustion','Motor gasoline','69.3',['petrol','gasoline','motor gasoline']],
 ['lpg','LPG combustion','Liquefied petroleum gases','63.1',['lpg','liquefied petroleum gases','liquefied petroleum gas']],
 ['natural-gas','Natural gas combustion','Natural gas','56.1',['natural gas']],
 ['anthracite','Anthracite combustion','Anthracite','98.3',['anthracite']],
 ['coking-coal','Coking coal combustion','Coking coal','94.6',['coking coal']],
 ['bituminous-coal','Other bituminous coal combustion','Other bituminous coal','94.6',['other bituminous coal']],
 ['sub-bituminous-coal','Sub-bituminous coal combustion','Sub-bituminous coal','96.1',['sub-bituminous coal']],
 ['lignite','Lignite combustion','Lignite','101',['lignite']],
 ['residual-oil','Residual fuel oil combustion','Residual fuel oil','77.4',['residual fuel oil']],
 ['petroleum-coke','Petroleum coke combustion','Petroleum coke','97.5',['petroleum coke','petcoke']],
 ['kerosene','Non-jet kerosene combustion','Kerosene (other than jet kerosene)','71.9',['non-jet kerosene','kerosene (other than jet kerosene)']],
] as const;
const ncvFactors=fuelRows.map(([id,activity,locator,value])=>({id:'global-ncv-'+id+'-2026',label:activity+' (net CV, CO2)',fields:{...ncvCommon,activity,factorValue:value,locator:'Annex VI, Table 1, '+locator+', tCO2/TJ (converted to kgCO2/GJ)'}}));
function fuelIdentity(activity:string,i:number){return [fuelRows[i][1],...fuelRows[i][4]].map(normalized).includes(normalized(activity));}
function matchesGlobalSource(l:EstimateLine){
 return matchesGlobalGas(l)||!!(l.geography&&l.geography!=='GLOBAL'&&ncvFactors.some((p,i)=>fuelIdentity(l.activity,i)&&Object.entries(p.fields).every(([k,v])=>k==='activity'||l[k as keyof EstimateLine]===v)));
}
export const PREVIEW_FACTORS=[
 {id:'gb-gas-2026',label:'Natural gas, gross CV (UK, 2026)',fields:{...common,activity:'Natural gas stationary combustion',factorValue:'0.18231',factorUnit:'kWh (gross CV)' as const,locator:'Revised flat workbook, Factors by Category J83, 1_100_1004_6_1',boundary:'Direct stationary combustion only; excludes upstream emissions.'}},
 {id:'in-lifecycle-2025',label:'Electricity generation lifecycle (India, 2025)',fields:{activity:'India electricity generation lifecycle',factorValue:'0.670',factorUnit:'kWh' as const,output:'kgCO2e' as const,factorGeography:'IN',validFrom:'2025-01-01',validTo:'2025-12-31',source:'Ember, Global Electricity Review 2026, India (rounded 2025 figure)',sourceUrl:'https://ember-energy.org/latest-insights/global-electricity-review-2026/major-countries-and-regions/',locator:'India: power sector status in 2025, 670 gCO2e/kWh; divided by 1,000',gwp:'Ember lifecycle CO2e, 100-year, mixed source methods',boundary:'National electricity generation lifecycle intensity, including upstream and manufacturing. Not a CEA grid factor, end-user Scope 2 generation-only factor or consumption mix.',rights:'Ember electricity data CC BY 4.0: https://creativecommons.org/licenses/by/4.0/ ; retain attribution.'}},
 {id:'gb-grid-2026',label:'Grid electricity, location-based (UK, 2026)',fields:{...common,activity:'Purchased UK grid electricity',factorValue:'0.13096',factorUnit:'kWh' as const,locator:'2026 methodology report, Table 9, 2025 underlying data, electricity generated including imports, total CO2e',boundary:'Generation including imports; excludes transmission/distribution losses and upstream fuel emissions.'}},
 {id:'gb-diesel-co2-2026',label:'Diesel (UK, CO2 only)',fields:{...duke,activity:'Diesel (UK, CO2 only)',factorValue:'2.628',factorUnit:'litre' as const,locator:'Annex A, Fuel conversion factors for converting fossil fuels to carbon dioxide, Diesel, kg CO2/litre'}},
 {id:'gb-petrol-co2-2026',label:'Petrol (UK, CO2 only)',fields:{...duke,activity:'Petrol (UK, CO2 only)',factorValue:'2.340',factorUnit:'litre' as const,locator:'Annex A, Fuel conversion factors for converting fossil fuels to carbon dioxide, Petrol, kg CO2/litre'}},
 {id:'gb-lpg-co2-2026',label:'LPG (UK, CO2 only)',fields:{...duke,activity:'LPG (UK, CO2 only)',factorValue:'1.555',factorUnit:'litre' as const,locator:'Annex A, Fuel conversion factors for converting fossil fuels to carbon dioxide, LPG, kg CO2/litre'}},
 {id:'gb-industrial-coal-co2-2026',label:'Industrial coal (UK, CO2 only)',fields:{...duke,activity:'Industrial coal (UK, CO2 only)',factorValue:'2390',factorUnit:'tonne' as const,locator:'Annex A, Fuel conversion factors for converting fossil fuels to carbon dioxide, Industrial coal, kg CO2/tonne'}},
 ...gasFactors,
 ...ncvFactors,
] as const;
export function compatiblePreviewFactors(l:EstimateLine,start:string,end:string){
 if(!l.activity||!l.unit||!l.geography||!isIsoDate(start)||!isIsoDate(end)||start>end)return [];
 return PREVIEW_FACTORS.filter(p=>{
  const f=p.fields;if(l.unit!==f.factorUnit||start<f.validFrom||end>f.validTo)return false;
  if(f.factorGeography==='GLOBAL'){const i=gasFactors.findIndex(g=>g.id===p.id),j=ncvFactors.findIndex(g=>g.id===p.id);return l.geography!=='GLOBAL'&&(i>=0&&gasIdentity(l.activity,gasRows[i][0])||j>=0&&fuelIdentity(l.activity,j));}
  // Exact activity identity only; do not infer grid, lifecycle, fuel quality or boundary from units alone.
  return l.geography===f.factorGeography&&normalized(l.activity)===normalized(f.activity);
 });
}
/** Only fill a completely empty factor selection. Never overwrite a supplied source or infer a calorific basis. */
export function proposeExactFactor(l:EstimateLine,start:string,end:string):EstimateLine{
 if(l.factorValue||l.factorUnit||l.source||l.sourceUrl||l.factorGeography||l.output||l.validFrom||l.validTo||l.locator||l.gwp||l.boundary||l.rights)return l;
 const matches=compatiblePreviewFactors(l,start,end);
 return matches.length===1?{...l,...matches[0].fields}:l;
}
export function reviewDossier(r:EstimateReport){
 return {schemaVersion:'mattercount-factor-review-request/1',status:'PENDING_INDEPENDENT_REVIEW',inputsHash:r.inputsHash,proposals:r.inputs.lines.map(l=>({source:l.source,sourceUrl:l.sourceUrl,locator:l.locator,value:l.factorValue,unit:l.factorUnit,output:l.output,geography:l.factorGeography,validFrom:l.validFrom,validTo:l.validTo,gwp:l.gwp,boundary:l.boundary,rights:l.rights,reviewer:null,sourceSha256:null,checks:{sourceValue:false,unit:false,geography:false,boundary:false,gwp:false,method:false,validity:false,rights:false}}))};
}
