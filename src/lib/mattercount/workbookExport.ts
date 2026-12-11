/** Bounded dependency-free OOXML exports. Exact decimals are strings and no cell can execute a formula. */
import type {CorporateReport} from './corporateReport.ts';
import type {EstimateReport} from './factorEstimate.ts';
export type WorkbookSheet={name:string;rows:readonly (readonly string[])[]};
const utf8=new TextEncoder();
const XML='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main='http://schemas.openxmlformats.org/spreadsheetml/2006/main',rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships',pkg='http://schemas.openxmlformats.org/package/2006/relationships';
function xml(s:string){return s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu,' ').replace(/_x[0-9a-f]{4}_/gi,m=>'_x005F_'+m.slice(1)).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');}
function column(i:number){let s='';for(let n=i+1;n>0;n=Math.floor((n-1)/26))s=String.fromCharCode(65+(n-1)%26)+s;return s;}
const CRC_TABLE=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=(n&1)?(0xedb88320^(n>>>1)):(n>>>1);return n>>>0;});
function crc(b:Uint8Array){let c=0xffffffff;for(const x of b)c=CRC_TABLE[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function zip(files:{name:string;body:string}[]){
 const chunks:Uint8Array[]=[];const central:Uint8Array[]=[];let offset=0,centralSize=0;
 for(const f of files){
  const name=utf8.encode(f.name),data=utf8.encode(f.body),sum=crc(data);
  const h=new Uint8Array(30+name.length),v=new DataView(h.buffer);
  v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,0x21,true);v.setUint32(14,sum,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,name.length,true);h.set(name,30);
  const ch=new Uint8Array(46+name.length),cv=new DataView(ch.buffer);
  cv.setUint32(0,0x02014b50,true);cv.setUint16(4,20,true);cv.setUint16(6,20,true);cv.setUint16(8,0x800,true);cv.setUint16(14,0x21,true);cv.setUint32(16,sum,true);cv.setUint32(20,data.length,true);cv.setUint32(24,data.length,true);cv.setUint16(28,name.length,true);cv.setUint32(42,offset,true);ch.set(name,46);
  chunks.push(h,data);central.push(ch);centralSize+=ch.length;offset+=h.length+data.length;
  if(offset>15_000_000)throw Error('Workbook exceeds the export limit.');
 }
 const end=new Uint8Array(22),ev=new DataView(end.buffer);
 ev.setUint32(0,0x06054b50,true);ev.setUint16(8,files.length,true);ev.setUint16(10,files.length,true);ev.setUint32(12,centralSize,true);ev.setUint32(16,offset,true);
 const out=new Uint8Array(offset+centralSize+22);let at=0;for(const b of [...chunks,...central,end]){out.set(b,at);at+=b.length;}return out;
}
export function buildWorkbook(sheets:readonly WorkbookSheet[]){
 if(!sheets.length||sheets.length>12)throw Error('Invalid sheet count.');
 const names=new Set<string>();
 for(const s of sheets){
  if(!/^[A-Za-z0-9 _-]{1,31}$/.test(s.name)||names.has(s.name.toLowerCase())||s.rows.length>5000)throw Error('Invalid sheet name or row count.');
  names.add(s.name.toLowerCase());
  for(const row of s.rows)if(row.length>50||row.some(c=>typeof c!=='string'||c.length>32767))throw Error('Invalid cell or column limit.');
 }
 const files=[
 {name:'[Content_Types].xml',body:XML+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'+sheets.map((_,i)=>'<Override PartName="/xl/worksheets/sheet'+(i+1)+'.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('')+'</Types>'},
 {name:'_rels/.rels',body:XML+'<Relationships xmlns="'+pkg+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>'},
 {name:'xl/workbook.xml',body:XML+'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets>'+sheets.map((s,i)=>'<sheet name="'+xml(s.name)+'" sheetId="'+(i+1)+'" r:id="rId'+(i+1)+'"/>').join('')+'</sheets></workbook>'},
 {name:'xl/_rels/workbook.xml.rels',body:XML+'<Relationships xmlns="'+pkg+'">'+sheets.map((_,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/worksheet" Target="worksheets/sheet'+(i+1)+'.xml"/>').join('')+'</Relationships>'},
 ...sheets.map((s,i)=>({name:'xl/worksheets/sheet'+(i+1)+'.xml',body:XML+'<worksheet xmlns="'+main+'"><sheetData>'+s.rows.map((row,r)=>'<row r="'+(r+1)+'">'+row.map((c,k)=>'<c r="'+column(k)+(r+1)+'" t="inlineStr"><is><t xml:space="preserve">'+xml(c)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData></worksheet>'}))
 ];
 return zip(files);
}
export function corporateWorkbook(r:CorporateReport){
 const p=r.inputs.profile;
 return buildWorkbook([
 {name:'Report context',rows:[['Field','Value'],['Organisation',p.organisation],['Period start',p.periodStart],['Period end',p.periodEnd],['Boundary',p.boundary],['Boundary explanation',p.boundaryNote],['Registry version',r.registry.version],['Registry hash',r.registry.hash],['Inputs hash',r.inputsHash],['Limitations',r.limits],['Numeric representation','Exact decimal strings; convert to numeric cells only if precision loss is acceptable.'],...r.issues.map(v=>['Coverage issue',v])]},
 {name:'Scope totals',rows:[['Scope basis','Status','tCO2e','GWP basis','Reason','Intensity','Intensity unit','Denominator evidence'],...r.totals.map((m,i)=>[m.basis,m.status,m.value??'UNKNOWN',m.gwpBasis??'UNKNOWN',m.reason,r.intensity[i].value??'UNKNOWN',r.intensity[i].unit??'',r.inputs.denominator.source])]},
 {name:'Facilities',rows:[['Facility','Geography','Basis','Status','tCO2e','GWP basis','Reason'],...r.facilities.flatMap(f=>f.metrics.map(m=>[f.name,f.geography,m.basis,m.status,m.value??'UNKNOWN',m.gwpBasis??'UNKNOWN',m.reason]))]},
 {name:'Evidence and sources',rows:[['Topic','Reference'],...Object.entries(r.inputs.reportingNotes),...r.inputs.source12.map(s=>['Scope 1 and 2 input hash',s.inputsHash]),...(r.inputs.source3?[['Scope 3 input hash',r.inputs.source3.inputsHash]]:[])]},
 {name:'Reduction scenario',rows:[['Field','Value'],...Object.entries(r.inputs.plan),['Target tCO2e',r.target.value??'UNKNOWN'],['Actual reduction percent',r.target.actualReductionPct??'UNKNOWN'],['Reason',r.target.reason]]}
 ]);
}
export function estimateWorkbook(r:EstimateReport){
 return buildWorkbook([
 {name:'Calculation context',rows:[['Field','Value'],['Classification',r.classification],['Subject',r.inputs.subject],['Mode',r.inputs.mode],['Period start',r.inputs.start],['Period end',r.inputs.end],['Boundary',r.inputs.boundary],['Total',r.totalKg??'UNKNOWN'],['Unit',r.outputUnit??'UNKNOWN'],['Reference quantity',r.inputs.referenceQuantity],['Reference unit',r.inputs.referenceUnit],['Per reference unit',r.perReference??'UNKNOWN'],['Inputs hash',r.inputsHash],['Limitations',r.note],['Numeric representation','Exact decimal strings; no formulas.'],...r.issues.map(x=>['Issue',x]),...Object.entries(r.inputs.decisions).map(([k,d])=>[k,d.state+': '+d.note])]},
 {name:'Activities and factors',rows:[['Activity','Stage','Quantity','Unit','Geography','Evidence','Factor','Factor input unit','Factor output unit','Factor geography','Valid from','Valid to','Source','Source URL','Locator','GWP basis','Boundary','Rights note','Allocation percent','Allocation note','Status','kg result','Output unit','Reason'],...r.inputs.lines.map((l,i)=>[l.activity,l.stage,l.quantity,l.unit,l.geography,l.evidence,l.factorValue,l.factorUnit,l.output,l.factorGeography,l.validFrom,l.validTo,l.source,l.sourceUrl,l.locator,l.gwp,l.boundary,l.rights,l.allocation,l.allocationNote,r.lines[i].status,r.lines[i].valueKg??'UNKNOWN',r.lines[i].unit??'UNKNOWN',r.lines[i].reason])]}
 ]);
}
