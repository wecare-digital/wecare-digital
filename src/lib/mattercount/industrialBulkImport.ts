/** Browser-only bounded CSV/XLSX import for the owner-scoped industrial workspace. No network or persistence. */
import {blankEnergy,blankSite,blankSupplier,buildIndustrial,MAX_ROWS,MAX_SITES,MAX_SUPPLIERS} from './industrialWorkspace.ts';
import type {EnergyActivity,IndustrialForm,IndustrialSite,SupplierMaterial} from './industrialWorkspace.ts';
import {UNITS} from './factorEstimate.ts';

export type BulkKind='facilities'|'energy'|'suppliers';
export type BulkColumn={key:string;label:string;required?:boolean};
export const BULK_COLUMNS:Record<BulkKind,readonly BulkColumn[]>={
 facilities:[
  {key:'name',label:'Facility name',required:true},{key:'geography',label:'Geography',required:true},
  {key:'included',label:'Included (yes/no)'},{key:'note',label:'Coverage and exclusion explanation',required:true},
  {key:'energy',label:'Energy coverage'},{key:'water',label:'Water coverage'},{key:'waste',label:'Waste coverage'}],
 energy:[
  {key:'site',label:'Facility',required:true},{key:'activity',label:'Consumed energy activity',required:true},
  {key:'quantity',label:'Quantity',required:true},{key:'unit',label:'Unit',required:true},
  {key:'start',label:'Start date YYYY-MM-DD',required:true},{key:'end',label:'End date YYYY-MM-DD',required:true},
  {key:'reference',label:'Source evidence',required:true}],
 suppliers:[
  {key:'site',label:'Receiving facility',required:true},{key:'supplier',label:'Supplier',required:true},
  {key:'material',label:'Material',required:true},{key:'geography',label:'Production geography',required:true},
  {key:'quantity',label:'Quantity',required:true},{key:'unit',label:'Unit',required:true},
  {key:'start',label:'Start date YYYY-MM-DD',required:true},{key:'end',label:'End date YYYY-MM-DD',required:true},
  {key:'declaration',label:'Supplier evidence',required:true},{key:'state',label:'Collection status'}]
};
export type BulkTable={headers:string[];rows:string[][];sheet:string};
export type BulkIssue={row:number;message:string};
export type BulkPreview={kind:BulkKind;total:number;valid:number;issues:BulkIssue[];sample:Record<string,string>[];next:IndustrialForm|null};
const MAX_FILE=2_000_000,MAX_XML=8_000_000,MAX_ROWS_FILE=500,MAX_COLS=60;
const decoder=new TextDecoder('utf-8',{fatal:true});
const cap=(s:string)=>s.trim().toLowerCase().replace(/[^a-z0-9]+/g,'');
const aliases:Record<string,string[]>={name:['facility','facilityname','site','sitename'],geography:['country','geographycode','location'],site:['facility','facilityname','receivingfacility'],activity:['energysource','consumedenergyactivity','energyactivity'],quantity:['amount','volume','purchasedquantity'],unit:['units','quantityunit'],start:['startdate','periodstart','from'],end:['enddate','periodend','to'],reference:['evidence','source','sourceevidence'],declaration:['supplierdeclaration','supplierevidence','evidence'],included:['inboundary','boundaryincluded'],note:['coverage','coverageexplanation'],state:['collectionstatus']};
export function guessBulkMapping(kind:BulkKind,headers:readonly string[]){
 const used=new Set<string>(),map:Record<string,string>={};
 for(const field of BULK_COLUMNS[kind]){
  const names=[field.key,field.label,...(aliases[field.key]||[])].map(cap);
  const found=headers.find(h=>!used.has(h)&&names.includes(cap(h)));
  map[field.key]=found||'';if(found)used.add(found);
 }
 return map;
}
export function parseBulkCsv(input:string):BulkTable{
 if(input.length>MAX_XML)throw Error('Import text exceeds the size limit.');
 const rows:string[][]=[];let row:string[]=[],cell='',quoted=false,afterQuote=false;
 const s=input.replace(/^\uFEFF/,'');
 for(let i=0;i<s.length;i++){
  const c=s[i];
  if(quoted){if(c==='"'&&s[i+1]==='"'){cell+='"';i++;}else if(c==='"'){quoted=false;afterQuote=true;}else cell+=c;continue;}
  if(afterQuote&&c!==' '&&c!=='\t'&&c!==','&&c!=='\r'&&c!=='\n')throw Error('Invalid text after a quoted CSV field.');
  if(c==='"'&&!afterQuote){if(cell.trim())throw Error('Invalid quote in CSV field.');cell='';quoted=true;continue;}
  if(c===','){row.push(cell);cell='';afterQuote=false;continue;}
  if(c==='\n'||c==='\r'){
   if(c==='\r'&&s[i+1]==='\n')i++;
   row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
   row=[];cell='';afterQuote=false;
   if(rows.length>MAX_ROWS_FILE+1)throw Error('More than 500 data rows.');
   continue;
  }
  if(!afterQuote)cell+=c;
 }
 if(quoted)throw Error('Unclosed CSV quote.');
 row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
 return table(rows,'CSV');
}
function table(rows:string[][],sheet:string):BulkTable{
 if(!rows.length)throw Error('The selected sheet is empty.');
 if(rows.length-1>MAX_ROWS_FILE||rows.some(r=>r.length>MAX_COLS))throw Error('Import exceeds the row or column limit.');
 const headers=rows[0].map(s=>s.trim().replace(/^\uFEFF/,''));
 if(!headers.length||headers.some(h=>!h)||new Set(headers.map(cap)).size!==headers.length)throw Error('Headers must be non-empty and unique.');
 return {headers,rows:rows.slice(1).filter(r=>r.some(c=>c.trim())),sheet};
}
const XML_ENTITY=/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g;
function xmlDecode(s:string){return s.replace(XML_ENTITY,(_,e:string)=>e==='amp'?'&':e==='lt'?'<':e==='gt'?'>':e==='quot'?'"':e==='apos'?"'":String.fromCodePoint(e.startsWith('#x')?parseInt(e.slice(2),16):parseInt(e.slice(1),10)));}
function attr(tag:string,k:string){const m=tag.match(new RegExp('(?:\\s|^)'+k.replace(':','\\:')+'="([^"]*)"'));return m?xmlDecode(m[1]):'';}
function xmlCheck(s:string){if(/<!DOCTYPE|<!ENTITY/i.test(s))throw Error('XML entities are not allowed in Excel files.');}
function textTags(xml:string){return [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m=>xmlDecode(m[1])).join('');}
function columnIndex(ref:string){const s=(ref.match(/^[A-Z]+/)||[])[0];if(!s)return -1;let n=0;for(const c of s)n=n*26+c.charCodeAt(0)-64;return n-1;}
function excelDateStyles(xml:string):Set<number>{
 xmlCheck(xml);
 const formats=new Map<number,string>();
 for(const m of xml.matchAll(/<numFmt(?=[\s/>])([^>]*?)\/>/g)){
  const id=Number(attr(m[1],'numFmtId')),fmt=attr(m[1],'formatCode');
  if(Number.isInteger(id))formats.set(id,fmt);
 }
 const block=xml.match(/<cellXfs(?:\s[^>]*)?>([\s\S]*?)<\/cellXfs>/)?.[1]||'';
 const styles=new Set<number>();
 const xfs=[...block.matchAll(/<xf(?=[\s/>])([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/g)];
 xfs.forEach((m,i)=>{
  const id=Number(attr(m[1],'numFmtId'));
  const fmt=(formats.get(id)||'').replace(/"[^"]*"|\\.|\\[[^\]]*\]/g,'').toLowerCase();
  if([14,15,16,17,22,27,28,29,30,31,32,33,34,35,36,50,51,52,53,54,55,56,57,58].includes(id)||(/y/.test(fmt)&&/[md]/.test(fmt)))styles.add(i);
 });
 return styles;
}
function excelDateSerial(s:string,epoch1904:boolean){
 const n=Number(s);
 if(!/^\d+(?:\.0+)?$/.test(s)||!Number.isSafeInteger(n)||n>(epoch1904?2957003:2958465)||n<(epoch1904?0:1)||(!epoch1904&&n===60))throw Error('Unsupported Excel date serial. Use a YYYY-MM-DD date.');
 const utc=(epoch1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30))+n*86400000;
 return new Date(utc).toISOString().slice(0,10);
}
function parseSheet(xml:string,shared:string[],dateStyles:Set<number>,epoch1904:boolean):string[][]{
 xmlCheck(xml);const result:string[][]=[];
 const rows=[...xml.matchAll(/<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/g)];
 if(rows.length>MAX_ROWS_FILE+1)throw Error('More than 500 data rows.');
 for(const r of rows){
  const cells:string[]=[];
  const parts=[...r[1].matchAll(/<c(?=[\s>])([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)];
  if(parts.length>MAX_COLS)throw Error('Too many Excel columns.');
  for(const c of parts){
   const index=columnIndex(attr(c[1],'r'));
   const col=index>=0?index:cells.length;
   if(col>=MAX_COLS)throw Error('Excel columns exceed the import limit.');
   const body=c[2]||'';
   if(/<f(?:\s|>)/.test(body))throw Error('Formula cells cannot be imported. Paste formula results as values first.');
   const typ=attr(c[1],'t');
   const val=(body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)||[])[1]||'';
   if(typ==='e')throw Error('Excel error cells cannot be imported.');
   let value=typ==='inlineStr'?textTags(body):typ==='s'?shared[Number(val)]:xmlDecode(val);
   if(value===undefined)throw Error('Invalid Excel shared-string reference.');
   if(dateStyles.has(Number(attr(c[1],'s')||'0'))&&typ!=='inlineStr'&&typ!=='s'&&typ!=='str'&&val)value=excelDateSerial(val,epoch1904);
   cells[col]=value;
  }
  if(cells.some(v=>v?.trim()))result.push(Array.from({length:cells.length},(_,i)=>cells[i]||''));
 }
 return result;
}
function readU16(d:DataView,p:number){if(p<0||p+2>d.byteLength)throw Error('Truncated XLSX archive.');return d.getUint16(p,true);}
function readU32(d:DataView,p:number){if(p<0||p+4>d.byteLength)throw Error('Truncated XLSX archive.');return d.getUint32(p,true);}
async function unzip(bytes:Uint8Array){
 const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let end=-1;for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65558);p--)if(readU32(d,p)===0x06054b50){end=p;break;}
 if(end<0)throw Error('Not an XLSX ZIP archive.');
 const count=readU16(d,end+10),size=readU32(d,end+12),start=readU32(d,end+16);
 if(count>256||size>bytes.length||start+size>bytes.length)throw Error('Excel archive has invalid directory limits.');
 const files=new Map<string,string>();let p=start,total=0;
 for(let i=0;i<count;i++){
  if(readU32(d,p)!==0x02014b50)throw Error('Invalid Excel archive directory.');
  const flags=readU16(d,p+8),method=readU16(d,p+10),compressed=readU32(d,p+20),plain=readU32(d,p+24);
  const n=readU16(d,p+28),extra=readU16(d,p+30),comment=readU16(d,p+32),offset=readU32(d,p+42);
  if(p+46+n+extra+comment>bytes.length||flags&1||![0,8].includes(method))throw Error('Encrypted or unsupported XLSX entry.');
  const name=decoder.decode(bytes.slice(p+46,p+46+n));p+=46+n+extra+comment;
  if(name.includes('..')||name.startsWith('/')||name.includes('\\'))throw Error('Invalid Excel archive path.');
  total+=plain;if(total>MAX_XML)throw Error('Excel content exceeds the 8 MB limit.');
  if(!/^(xl\/workbook\.xml|xl\/_rels\/workbook\.xml\.rels|xl\/sharedStrings\.xml|xl\/styles\.xml|xl\/worksheets\/[^/]+\.xml)$/.test(name))continue;
  if(readU32(d,offset)!==0x04034b50)throw Error('Truncated XLSX file entry.');
  const localN=readU16(d,offset+26),localExtra=readU16(d,offset+28),from=offset+30+localN+localExtra;
  if(from+compressed>bytes.length)throw Error('Truncated XLSX payload.');
  const src=bytes.slice(from,from+compressed);
  let data:Uint8Array;
  if(method===0)data=src;
  else{
   if(typeof DecompressionStream==='undefined')throw Error('This browser does not support XLSX decompression; use CSV.');
   const stream=new Blob([Uint8Array.from(src)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
   const reader=stream.getReader(),parts:Uint8Array[]=[];let len=0;
   while(true){const chunk=await reader.read();if(chunk.done)break;len+=chunk.value.length;if(len>MAX_XML){await reader.cancel();throw Error('Expanded Excel content exceeds the limit.');}parts.push(chunk.value);}
   data=new Uint8Array(len);let at=0;for(const chunk of parts){data.set(chunk,at);at+=chunk.length;}
  }
  if(data.length!==plain)throw Error('XLSX entry size mismatch.');
  files.set(name,decoder.decode(data));
 }
 return files;
}
export async function parseBulkXlsx(bytes:Uint8Array):Promise<BulkTable>{
 if(bytes.length>MAX_FILE)throw Error('Choose a CSV or XLSX file up to 2 MB.');
 const files=await unzip(bytes);
 const book=files.get('xl/workbook.xml');
 if(!book)throw Error('The XLSX workbook is missing.');
 xmlCheck(book);
 const sharedXml=files.get('xl/sharedStrings.xml')||'';
 xmlCheck(sharedXml);
 const shared=[...sharedXml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(m=>textTags(m[1]));
 const first=(book.match(/<sheet(?=[\s>])([^>]*?)\/>/)||[])[1]||'';
 const relation=attr(first,'r:id');
 const relXml=files.get('xl/_rels/workbook.xml.rels')||'';
 const item=[...relXml.matchAll(/<Relationship(?=[\s>])([^>]*?)\/>/g)].find(m=>attr(m[1],'Id')===relation);
 const target=item?attr(item[1],'Target'):'worksheets/sheet1.xml';
 if(!target||target.includes('..')||target.includes('\\'))throw Error('Unsafe Excel sheet reference.');
 // OOXML relationships may be relative (worksheets/sheet1.xml) or absolute
 // (/xl/worksheets/sheet1.xml), as written by Excel and openpyxl.
 const path=target.startsWith('/xl/worksheets/')?target.slice(1):target.startsWith('xl/worksheets/')?target:target.startsWith('worksheets/')?'xl/'+target:'';
 if(!/^xl\/worksheets\/[^/]+\.xml$/.test(path))throw Error('Unsafe Excel sheet reference.');
 const sheet=files.get(path);
 if(!sheet)throw Error('The first Excel worksheet could not be read.');
 const dateStyles=excelDateStyles(files.get('xl/styles.xml')||'');
 const epoch1904=/<workbookPr(?=[\s/>])[^>]*date1904="(?:1|true)"/.test(book);
 return table(parseSheet(sheet,shared,dateStyles,epoch1904),attr(first,'name')||'Sheet 1');
}
export async function readBulkFile(file:File):Promise<BulkTable>{
 if(file.size>MAX_FILE)throw Error('Choose a CSV or XLSX file up to 2 MB.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(/\.csv$/i.test(file.name))return parseBulkCsv(decoder.decode(bytes));
 if(/\.xlsx$/i.test(file.name))return parseBulkXlsx(bytes);
 throw Error('Choose a .csv or .xlsx file. The older .xls format is not supported.');
}
function iso(s:string){return /^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;}
function key(s:string){return s.trim().toLowerCase().replace(/\s+/g,' ');}
function value(row:string[],head:string[],col:string){return col?String(row[head.indexOf(col)]||'').trim():'';}
export function previewBulkImport(kind:BulkKind,table:BulkTable,mapping:Record<string,string>,current:IndustrialForm):BulkPreview{
 const issues:BulkIssue[]=[];const add=(row:number,message:string)=>{if(issues.length<100)issues.push({row,message});};
 const fields=BULK_COLUMNS[kind],chosen=fields.map(f=>mapping[f.key]).filter(Boolean);
 for(const f of fields)if(f.required&&!mapping[f.key])add(1,'Map the required column: '+f.label+'.');
 if(new Set(chosen).size!==chosen.length)add(1,'A source column cannot be assigned twice.');
 if(chosen.some(c=>!table.headers.includes(c)))add(1,'Mapped column is missing from the sheet.');
 if(issues.length)return {kind,total:table.rows.length,valid:0,issues,sample:[],next:null};
 const next:IndustrialForm={...current,sites:[...current.sites],energy:[...current.energy],suppliers:[...current.suppliers],coverageConfirmed:false};
 const sample:Record<string,string>[]=[];
 const ids=new Set([...next.sites,...next.energy,...next.suppliers].map(r=>r.id));
 const nextId=(prefix:string)=>{let i=1;while(ids.has(prefix+i))i++;const id=prefix+i;ids.add(id);return id;};
 const known=new Set(next.sites.filter(s=>s.included).map(s=>key(s.name)));
 const signatures=new Set<string>();
 const existing=kind==='facilities'?next.sites:kind==='energy'?next.energy:next.suppliers;
 const signature=(r:Record<string,string>)=>kind==='facilities'?key(r.name):kind==='energy'?[r.site,r.activity,r.quantity,r.unit,r.start,r.end,r.reference].map(key).join('|'):[r.site,r.supplier,r.material,r.quantity,r.unit,r.start,r.end,r.declaration].map(key).join('|');
 for(const e of existing){const obj=e as unknown as Record<string,string>;signatures.add(signature(obj));}
 const max=kind==='facilities'?MAX_SITES:kind==='energy'?MAX_ROWS:MAX_SUPPLIERS;
 if(existing.length+table.rows.length>max)add(1,'This import exceeds the '+max+' record limit for '+kind+'.');
 table.rows.forEach((row,i)=>{
  const line=i+2,record:Record<string,string>={};
  fields.forEach(f=>record[f.key]=value(row,table.headers,mapping[f.key]||''));
  if(sample.length<10)sample.push(record);
  for(const f of fields)if(f.required&&!record[f.key])add(line,f.label+' is required.');
  for(const f of fields)if(record[f.key].length>(kind==='facilities'&&f.key==='note'?500:['reference','declaration'].includes(f.key)?300:['quantity'].includes(f.key)?40:120))add(line,f.label+' exceeds the field limit.');
  if(kind==='facilities'){
   const inc=record.included.toLowerCase();
   if(inc&&!['yes','no','true','false','1','0'].includes(inc))add(line,'Included must be yes or no.');
   for(const field of ['energy','water','waste'])if(record[field]&&!['unassessed','recorded','not_applicable'].includes(record[field]))add(line,field+' coverage must be unassessed, recorded or not_applicable.');
  }else{
   if(!/^(0|[0-9]+)(\.[0-9]+)?$/.test(record.quantity))add(line,'Quantity must be a non-negative decimal, not a formula or expression.');
   for(const f of ['start','end'])if(!iso(record[f]))add(line,f+' must be a real YYYY-MM-DD date (enter ISO text in Excel).');
   if(record.start&&record.end&&record.start>record.end)add(line,'Start date must be on or before end date.');
   if(!known.has(key(record.site)))add(line,'Receiving facility must already exist and be included in this workspace.');
   if(kind==='energy'&&!['kWh','MWh','MJ','GJ'].includes(record.unit))add(line,'Energy unit must be kWh, MWh, MJ or GJ.');
   if(kind==='suppliers'){
    if(!UNITS.includes(record.unit as typeof UNITS[number]))add(line,'Unknown supplier quantity unit.');
    if(record.state&&!['requested','received','clarification','reviewed_internally'].includes(record.state))add(line,'Invalid supplier collection status.');
   }
  }
  const sign=signature(record);
  if(signatures.has(sign))add(line,'Duplicate record in this import or existing workspace.');
  signatures.add(sign);
  if(kind==='facilities'){
   const site:IndustrialSite={...blankSite(nextId('F'),record.geography),name:record.name,geography:record.geography,included:!['no','false','0'].includes(record.included.toLowerCase()),note:record.note,energy:(record.energy||'unassessed') as IndustrialSite['energy'],water:(record.water||'unassessed') as IndustrialSite['water'],waste:(record.waste||'unassessed') as IndustrialSite['waste']};
   next.sites.push(site);if(site.included)known.add(key(site.name));
  }else if(kind==='energy'){
   const energy:EnergyActivity={...blankEnergy(nextId('E')),site:record.site,activity:record.activity,quantity:record.quantity,unit:record.unit as EnergyActivity['unit'],start:record.start,end:record.end,reference:record.reference};
   next.energy.push(energy);
  }else{
   const supplier:SupplierMaterial={...blankSupplier(nextId('S')),site:record.site,supplier:record.supplier,material:record.material,geography:record.geography,quantity:record.quantity,unit:record.unit as SupplierMaterial['unit'],start:record.start,end:record.end,declaration:record.declaration,state:(record.state||'requested') as SupplierMaterial['state']};
   next.suppliers.push(supplier);
  }
 });
 if(!issues.length){
  try{const normalized=buildIndustrial(next).inputs;return {kind,total:table.rows.length,valid:table.rows.length,issues,sample,next:normalized};}
  catch(e){add(1,e instanceof Error?e.message:'The import did not pass industrial record validation.');}
 }
 return {kind,total:table.rows.length,valid:0,issues,sample,next:null};
}
