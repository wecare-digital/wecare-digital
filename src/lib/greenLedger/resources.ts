// Local water and waste activity register. Quantities are records, not compliance or footprint results.
import * as D from './decimal.ts';
import { isIsoDate } from './registry/loader.ts';
import { hashCanonical } from './sha256.ts';
import { csvCell } from './exports.ts';
export const RESOURCE_SCHEMA='mattercount-resources/1';
export const RESOURCE_MAX_ROWS=200;
export const RESOURCE_KINDS=[
  {value:'water_withdrawal',label:'Water withdrawn',units:['cubic metre','litre']},
  {value:'water_discharge',label:'Water discharged',units:['cubic metre','litre']},
  {value:'water_consumption',label:'Water consumed (measured or estimated separately)',units:['cubic metre','litre']},
  {value:'water_reuse',label:'Water reused',units:['cubic metre','litre']},
  {value:'waste_generated',label:'Waste generated',units:['kg','tonne']},
  {value:'waste_recycled',label:'Waste sent for recycling',units:['kg','tonne']},
  {value:'waste_recovered',label:'Waste sent for other recovery',units:['kg','tonne']},
  {value:'waste_disposed',label:'Waste sent for disposal',units:['kg','tonne']},
] as const;
export interface ResourceRow {id:string;site:string;kind:string;material:string;quantity:string;unit:string;start:string;end:string;source:string;evidence:string}
export interface ResourceForm {organisation:string;start:string;end:string;rows:ResourceRow[]}
export const emptyResourceForm=():ResourceForm=>({organisation:'',start:'',end:'',rows:[]});
export const emptyResourceRow=(id:string,form:ResourceForm):ResourceRow=>({id,site:'',kind:'',material:'',quantity:'',unit:'',start:form.start,end:form.end,source:'',evidence:''});
const obj=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const strict=(v:unknown,keys:string[])=>{if(!obj(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k)))throw Error('Invalid resource record.');return v;};
const text=(v:unknown,max=300)=>{if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f]/u.test(v))throw Error('Invalid or overlong text.');return v.trim();};
const date=(v:unknown)=>{const s=text(v,10);if(s&&!isIsoDate(s))throw Error('Use a valid date in YYYY-MM-DD format.');return s;};
const quantity=(v:unknown)=>{const s=text(v,40);if(!s)return '';if(!D.isDecimalText(s)||D.isNegative(D.parseDecimal(s)))throw Error('Quantity must be a non-negative decimal.');return D.toString(D.parseDecimal(s));};
export function buildResourceRegister(raw:unknown) {
  const root=strict(raw,['organisation','start','end','rows']);
  const start=date(root.start),end=date(root.end);
  if(start&&end&&start>end)throw Error('Reporting dates are reversed.');
  if(!Array.isArray(root.rows)||root.rows.length>RESOURCE_MAX_ROWS)throw Error('Too many resource records.');
  const ids=new Set<string>();
  const rows:ResourceRow[]=root.rows.map(v=>{
    const r=strict(v,['id','site','kind','material','quantity','unit','start','end','source','evidence']);
    const id=text(r.id,40);if(!/^[A-Za-z0-9_-]+$/.test(id)||ids.has(id))throw Error('Duplicate or invalid record ID.');ids.add(id);
    const row={id,site:text(r.site,120),kind:text(r.kind,40),material:text(r.material,200),quantity:quantity(r.quantity),unit:text(r.unit,40),start:date(r.start),end:date(r.end),source:text(r.source),evidence:text(r.evidence,40)};
    const kind=RESOURCE_KINDS.find(k=>k.value===row.kind);
    if(row.kind&&!kind)throw Error('Unknown resource category.');
    if(row.unit&&(!kind||!(kind.units as readonly string[]).includes(row.unit)))throw Error('Unit does not match the resource category.');
    if(row.start&&row.end&&row.start>row.end)throw Error('Activity dates are reversed.');
    if(!['','held','estimated','missing'].includes(row.evidence))throw Error('Invalid record state.');
    return row;
  });
  const inputs:ResourceForm={organisation:text(root.organisation,120),start,end,rows};
  const missing=rows.map(r=>({id:r.id,items:['site','kind','material','quantity','unit','start','end','source','evidence'].filter(k=>!r[k as keyof ResourceRow]||(k==='evidence'&&r.evidence==='missing'))}));
  const signatures=new Map<string,string[]>();
  for(const r of rows){const {id,...activity}=r;const hash=hashCanonical(activity);signatures.set(hash,[...(signatures.get(hash)??[]),id]);}
  const duplicateIds=[...signatures.values()].filter(ids=>ids.length>1).flat();
  const outsidePeriod=rows.filter(r=>start&&end&&r.start&&r.end&&(r.start<start||r.end>end)).map(r=>r.id);
  return {schemaVersion:RESOURCE_SCHEMA,inputs,inputsHash:hashCanonical(inputs),missing,duplicateIds,outsidePeriod,limits:'Activity register only. Withdrawal, consumption, discharge and reuse are distinct. Waste generated and treatment quantities are not added. No emissions factors or compliance calculations.'};
}
export type ResourceReport=ReturnType<typeof buildResourceRegister>;
export function importResources(s:string):ResourceReport {
  if(s.length>1_000_000)throw Error('Resource file is too large.');
  const raw:unknown=JSON.parse(s);
  if(!obj(raw)||raw.schemaVersion!==RESOURCE_SCHEMA)throw Error('Not a MatterCount resource file.');
  const report=buildResourceRegister(raw.inputs);
  if(report.inputsHash!==raw.inputsHash)throw Error('Input checksum mismatch.');
  return report;
}
export function resourcesCsv(report:ResourceReport):string {
  const rows=[['record','site','category','material_or_source_type','quantity','unit','activity_start','activity_end','data_source','evidence','missing','outside_period','possible_duplicate'],...report.inputs.rows.map(r=>[r.id,r.site,r.kind,r.material,r.quantity||'UNKNOWN',r.unit,r.start,r.end,r.source,r.evidence,report.missing.find(x=>x.id===r.id)!.items.join('; '),report.outsidePeriod.includes(r.id)?'YES':'NO',report.duplicateIds.includes(r.id)?'YES':'NO'])];
  return rows.map(r=>r.map(v=>csvCell(v,true)).join(',')).join('\r\n')+'\r\n';
}
