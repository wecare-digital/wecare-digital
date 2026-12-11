import assert from 'node:assert/strict';
import {deflateRawSync} from 'node:zlib';
import {buildWorkbook} from '../src/lib/mattercount/workbookExport.ts';
import {blankIndustrial,blankSite,buildIndustrial,importIndustrial,industrialWorkbook} from '../src/lib/mattercount/industrialWorkspace.ts';
import {BULK_COLUMNS,guessBulkMapping,parseBulkCsv,parseBulkXlsx,previewBulkImport} from '../src/lib/mattercount/industrialBulkImport.ts';

const header=['Facility','Geography','Included','Coverage and exclusion explanation','Energy coverage','Water coverage','Waste coverage'];
const row=['Plant A','IN','yes','Metered site','recorded','unassessed','unassessed'];
const csv=parseBulkCsv('\uFEFF'+header.join(',')+'\r\n"Plant A",IN,yes,"Metered, site",recorded,unassessed,unassessed\r\n');
assert.equal(csv.rows.length,1);
assert.equal(csv.rows[0][3],'Metered, site');
assert.throws(()=>parseBulkCsv('A,A\n1,2'),/unique/);
assert.throws(()=>parseBulkCsv('Name\n"unterminated'),/Unclosed/);
const xl=await parseBulkXlsx(buildWorkbook([{name:'Facilities',rows:[header,row]}]));
assert.deepEqual(xl.headers,header);
assert.deepEqual(xl.rows,[row]);

/* A conventional Excel producer uses an absolute /xl/worksheets/... relationship
   and deflate-compressed OOXML entries, unlike the application's own stored ZIP export. */
function realExcelFixture(absoluteTarget='/xl/worksheets/sheet1.xml',columns=header,values=row,excelDates=false){
 const entries=[
  ['xl/workbook.xml','<workbook><sheets><sheet name="Facilities" r:id="rId1"/></sheets></workbook>'],
  ['xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="rId1" Target="'+absoluteTarget+'"/></Relationships>'],
  ['xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="1">'+columns.map((v,i)=>'<c r="'+String.fromCharCode(65+i)+'1" t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row><row r="2">'+values.map((v,i)=>excelDates&&(i===4||i===5)?'<c r="'+String.fromCharCode(65+i)+'2" s="1"><v>'+v+'</v></c>':'<c r="'+String.fromCharCode(65+i)+'2" t="inlineStr"><is><t>'+v+'</t></is></c>').join('')+'</row></sheetData></worksheet>'],
  ...(excelDates?[['xl/styles.xml','<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>']]:[])
 ];
 const local=[],central=[];let offset=0;
 const crcTable=Array.from({length:256},(_,v)=>{for(let n=0;n<8;n++)v=(v&1)?(0xedb88320^(v>>>1)):v>>>1;return v>>>0;});
 const crc=bytes=>{let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
 for(const [name,xml] of entries){
  const nameBytes=Buffer.from(name),raw=Buffer.from(xml),body=deflateRawSync(raw),sum=crc(raw);
  const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50,0);h.writeUInt16LE(20,4);h.writeUInt16LE(8,8);h.writeUInt32LE(sum,14);h.writeUInt32LE(body.length,18);h.writeUInt32LE(raw.length,22);h.writeUInt16LE(nameBytes.length,26);
  const c=Buffer.alloc(46);c.writeUInt32LE(0x02014b50,0);c.writeUInt16LE(20,4);c.writeUInt16LE(20,6);c.writeUInt16LE(8,10);c.writeUInt32LE(sum,16);c.writeUInt32LE(body.length,20);c.writeUInt32LE(raw.length,24);c.writeUInt16LE(nameBytes.length,28);c.writeUInt32LE(offset,42);
  local.push(h,nameBytes,body);central.push(c,nameBytes);offset+=h.length+nameBytes.length+body.length;
 }
 const centralSize=central.reduce((n,b)=>n+b.length,0),end=Buffer.alloc(22);
 end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10);end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...local,...central,end]);
}
const genuineXlsx=await parseBulkXlsx(realExcelFixture());
assert.deepEqual(genuineXlsx.headers,header);
assert.deepEqual(genuineXlsx.rows,[row]);
await assert.rejects(parseBulkXlsx(realExcelFixture('/xl/../evil.xml')),/Unsafe Excel sheet reference/);

// Native Excel date cells use numeric serial values plus a date number format.
const datesHeaders=['Facility','Consumed energy activity','Quantity','Unit','Start date YYYY-MM-DD','End date YYYY-MM-DD','Source evidence'];
const datesRow=['Plant A','Electricity','1000','kWh','46023','46387','Synthetic meter'];
const nativeDates=await parseBulkXlsx(realExcelFixture('/xl/worksheets/sheet1.xml',datesHeaders,datesRow,true));
assert.equal(nativeDates.rows[0][4],'2026-01-01');
assert.equal(nativeDates.rows[0][5],'2026-12-31');
const map=guessBulkMapping('facilities',xl.headers);
assert.equal(map.name,'Facility');
assert.equal(map.note,'Coverage and exclusion explanation');
const blank=blankIndustrial();
const p=previewBulkImport('facilities',xl,map,blank);
assert.equal(p.valid,1);assert.equal(p.issues.length,0);
assert.equal(p.next.sites[0].name,'Plant A');
assert.equal(p.next.coverageConfirmed,false);
const p2=previewBulkImport('facilities',xl,map,p.next);
assert.equal(p2.next,null);
assert.ok(p2.issues.some(x=>x.message.includes('Duplicate')));
assert.equal(blank.sites.length,0);
const insufficient=previewBulkImport('facilities',xl,{name:'Facility'},blank);
assert.ok(insufficient.issues.some(x=>x.message.includes('Map the required column')));
const current={...blankIndustrial(),sites:[{...blankSite('F1','IN'),name:'Plant A',note:'Evidence',energy:'recorded'}]};
const energyHeaders=['Facility','Consumed energy activity','Quantity','Unit','Start date YYYY-MM-DD','End date YYYY-MM-DD','Source evidence'];
const energyRows=[['Plant A','Electricity','1000','kWh','2026-01-01','2026-12-31','Meter 001']];
const energyTable=parseBulkCsv(energyHeaders.join(',')+'\n'+energyRows[0].join(','));
const e=previewBulkImport('energy',energyTable,guessBulkMapping('energy',energyTable.headers),current);
assert.equal(e.valid,1);
assert.equal(e.next.energy[0].quantity,'1000');
assert.equal(e.next.energy[0].site,'Plant A');
const err=previewBulkImport('energy',{...energyTable,rows:[energyRows[0].map((s,i)=>i===2?'-2':s)]},guessBulkMapping('energy',energyTable.headers),current);
assert.equal(err.next,null);
assert.ok(err.issues.some(x=>x.message.includes('non-negative decimal')));
const missingSite=previewBulkImport('energy',energyTable,guessBulkMapping('energy',energyTable.headers),blank);
assert.ok(missingSite.issues.some(x=>x.message.includes('already exist')));
const supplierHeaders=['Receiving facility','Supplier','Material','Production geography','Quantity','Unit','Start date YYYY-MM-DD','End date YYYY-MM-DD','Supplier evidence','Collection status'];
const supplierTable=parseBulkCsv(supplierHeaders.join(',')+'\nPlant A,SYN supplier,Steel,IN,20,tonne,2026-01-01,2026-12-31,invoice-1,received');
const sp=previewBulkImport('suppliers',supplierTable,guessBulkMapping('suppliers',supplierTable.headers),current);
assert.equal(sp.valid,1);assert.equal(sp.next.suppliers[0].supplier,'SYN supplier');
assert.equal(sp.next.suppliers[0].state,'received');
assert.equal(sp.next.suppliers[0].rights,'');
assert.equal(sp.next.coverageConfirmed,false);
assert.equal(BULK_COLUMNS.suppliers.some(c=>c.key==='factor'),false);
// End-to-end synthetic pilot: import facilities, energy from genuine compressed
// Excel date cells, and supplier declarations, then build + export a report.
const pilot=blankIndustrial();
pilot.profile={organisation:'SYN Pilot Ltd',periodStart:'2026-01-01',periodEnd:'2026-12-31',geography:'IN',boundary:'operational_control',boundaryNote:'Synthetic industrial test boundary'};
const importedSites=previewBulkImport('facilities',xl,guessBulkMapping('facilities',xl.headers),pilot);
assert.ok(importedSites.next);
assert.equal(importedSites.next.sites.length,1);
assert.equal(importedSites.next.coverageConfirmed,false);
const importedEnergy=previewBulkImport('energy',nativeDates,guessBulkMapping('energy',nativeDates.headers),importedSites.next);
assert.ok(importedEnergy.next);
assert.equal(importedEnergy.next.energy[0].start,'2026-01-01');
assert.equal(importedEnergy.next.energy[0].end,'2026-12-31');
const importedSuppliers=previewBulkImport('suppliers',supplierTable,guessBulkMapping('suppliers',supplierTable.headers),importedEnergy.next);
assert.ok(importedSuppliers.next);
assert.equal(importedSuppliers.next.suppliers.length,1);
const declared={...importedSuppliers.next,coverageConfirmed:true};
const pilotReport=buildIndustrial(declared);
assert.equal(pilotReport.metrics.find(m=>m.key==='energy').value,'1');
assert.equal(pilotReport.metrics.find(m=>m.key==='scope1').value,null);
assert.equal(pilotReport.suppliers[0].ready,true);
assert.equal(pilotReport.inputsHash,importIndustrial(JSON.stringify(pilotReport)).inputsHash);
const pilotExcel=industrialWorkbook(pilotReport);
assert.equal(pilotExcel[0],0x50);
assert.equal(pilotExcel[1],0x4b);
assert.ok(pilotExcel.length>1200);
assert.equal(previewBulkImport('energy',nativeDates,guessBulkMapping('energy',nativeDates.headers),declared).next,null);
assert.equal(declared.coverageConfirmed,true);
const mixed=previewBulkImport('energy',{...energyTable,rows:[energyRows[0],energyRows[0].map((v,i)=>i===2?'-10':v)]},guessBulkMapping('energy',energyTable.headers),importedSites.next);
assert.equal(mixed.next,null);
assert.equal(mixed.valid,0);
assert.equal(importedSites.next.energy.length,0);
console.log('MatterCount CSV/XLSX bounded import, mapping, duplicate, invalid-row and atomic preview checks passed.');
