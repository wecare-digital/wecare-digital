import * as D from '../greenLedger/decimal.ts';
import {buildWorkbook} from './workbookExport.ts';
import {buildIndustrial} from './industrialWorkspace.ts';
import {buildCorporateReport} from './corporateReport.ts';
import {BRSR_TOPICS} from './environmentalProgramme.ts';
import type {IndustrialReport} from './industrialWorkspace.ts';
export type Scope2Basis='scope2_location'|'scope2_market';
export const BRSR_REFERENCE='https://www.sebi.gov.in/legal/circulars/dec-2024/industry-standards-on-reporting-of-brsr-core_90091.html';
const open='UNKNOWN - collect evidence';
export function brsrEvidenceWorkbook(raw:IndustrialReport,basis:Scope2Basis){
 if(!['scope2_location','scope2_market'].includes(basis))throw Error('Choose exactly one Scope 2 basis.');
 const r=buildIndustrial(raw.inputs);if(r.inputsHash!==raw.inputsHash)throw Error('Industrial record hash does not match.');
 const p=r.inputs,profile=p.profile;
 const value=(key:string)=>r.metrics.find(m=>m.key===key)?.value??null;
 const metric=(key:string)=>r.metrics.find(m=>m.key===key);
 const a=value('scope1'),b=value(basis),corporate=p.corporate?buildCorporateReport(p.corporate.inputs):null;
 const g1=corporate?.totals.find(x=>x.basis==='scope1')?.gwpBasis,g2=corporate?.totals.find(x=>x.basis===basis)?.gwpBasis;
 const combined=a!==null&&b!==null&&g1&&g1===g2?D.toString(D.add(D.parseDecimal(a),D.parseDecimal(b))):null;
 const energy=value('energy'),gj=energy===null?null:D.toString(D.mul(D.parseDecimal(energy),D.parseDecimal('3.6')));
 // The industrial builder emits estimate groups only when the programme context and facilities match.
 const proof=r.estimates.length?(p.programme?.inputs.disclosures??[]):[];
 const rows=[['Indicator / evidence prompt','Current period','Unit','Basis or next evidence step','Prior period (complete manually)','Source / owner']];
 const add=(n:string,v:string|null,u:string,note:string,source='')=>rows.push([n,v??open,u,note,'',source]);
 add('Scope 1',a,'tCO2e',metric('scope1')?.reason??'',p.corporate?.inputsHash);
 add('Scope 2 - selected method',b,'tCO2e',basis+'; '+(metric(basis)?.reason??''),p.corporate?.inputsHash);
 add('Scope 1 plus selected Scope 2',combined,'tCO2e','Requires same GWP and matching declared corporate boundary; never combine both Scope 2 methods.',p.corporate?.inputsHash);
 add('Scope 3 (separate)',value('scope3'),'tCO2e',metric('scope3')?.reason??'',p.corporate?.inputsHash);
 add('Energy consumption',gj,'GJ','MWh × 3.6; confirm BRSR total energy boundary and renewable/non-renewable split.',r.inputsHash);
 add('Water consumed',value('water'),'kL','1 m3 = 1 kL; confirm required reporting boundary.',p.resources?.inputsHash);
 add('Water withdrawn',value('water_withdrawal'),'kL','Collect withdrawal by source.',p.resources?.inputsHash);
 add('Waste generated',value('waste'),'tonne','Collect required waste categories and treatment route.',p.resources?.inputsHash);
 for(const [name,unit,note] of [['Renewable energy','GJ','Collect electricity, fuel and other energy split.'],['Non-renewable energy','GJ','Collect electricity, fuel and other energy split.'],['Water discharged and treatment','kL','Collect destination and treatment.'],['Water recycled or reused','kL','Collect source and avoid double counting.'],['Waste recovered by category','tonne','Collect recycling, reuse and other recovery.'],['Waste disposed by category','tonne','Collect incineration, landfill and other disposal.'],['PPP adjusted turnover','INR','Determine applicable PPP basis under current SEBI industry standards.'],['GHG / PPP adjusted turnover','Required reporting unit','Do not substitute nominal INR turnover.'],['Energy / PPP adjusted turnover','Required reporting unit','Calculate with applicable verified denominator.'],['Water / PPP adjusted turnover','Required reporting unit','Calculate with applicable verified denominator.'],['Waste / PPP adjusted turnover','Required reporting unit','Calculate with applicable verified denominator.']])add(name,null,unit,note);
 return buildWorkbook([
 {name:'Read me',rows:[['MatterCount BRSR evidence preparation','Not a complete statutory template, assessment or assurance.'],['Entity',profile.organisation],['Period',profile.periodStart+' to '+profile.periodEnd],['Scope 2 method',basis],['Source hash',r.inputsHash],['Current industry standards',BRSR_REFERENCE],['Original BRSR circular','https://www.sebi.gov.in/legal/circulars/may-2021/business-responsibility-and-sustainability-reporting-by-listed-entities_50096.html'],['Instructions','Complete the applicable current legal annex, units, prior-year data and denominators; confirm each source. Unknown does not mean zero.']]},
 {name:'Section A and B',rows:[['Evidence area','Current response','Prior response','Owner','Source reference'],...['Entity identity and listing details','Reporting boundary and subsidiaries','Products and services','Locations and markets','Employee and worker details','Holding and associate entities','CSR applicability and expenditure','Stakeholder grievances','Material sustainability topics','Policy coverage for nine principles','Governance and oversight','Targets and performance','Review and independent assessment'].map(n=>[n,'','','',''])]},
 {name:'Section C principles',rows:[['Principle','Topic','Response / value','Unit','Owner','Evidence','Notes'],...BRSR_TOPICS.filter(([id])=>id.startsWith('P')).map(([id,n])=>{const d=proof.find(x=>x.id===id);return [id,n,d?.value??'',d?.unit??'',d?.owner??'',d?.reference??'',d?.note??''];})]},
 {name:'Core attributes',rows:[['Attribute','Topic','Response / value','Unit','Owner','Evidence','Notes'],...BRSR_TOPICS.filter(([id])=>id.startsWith('C')).map(([id,n])=>{const d=proof.find(x=>x.id===id);return [id,n,d?.value??'',d?.unit??'',d?.owner??'',d?.reference??'',d?.note??''];})]},
 {name:'Environmental indicators',rows},
 {name:'People and governance evidence',rows:[['Metric prompt','Current','Prior','Unit','Evidence','Owner'],...['Employee and worker well-being expenditure','Safety incidents and lost-time injury frequency','Fatalities','Gender wage and diversity metrics','Inclusive development and sourcing','Job creation in smaller towns','Supplier and customer payment and grievance metrics','Business concentration and related-party transactions'].map(n=>[n,'','','','',''])]}
 ]);
}
