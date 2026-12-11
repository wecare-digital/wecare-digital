import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {blankEstimate,blankLine,buildEstimate,importEstimate,reviewDossier,PREVIEW_FACTORS,ESTIMATE_SCHEMA} from '../src/lib/mattercount/factorEstimate.ts';
import {rebuildRecord} from '../src/lib/mattercount/recordModel.ts';
import {PRODUCTION_BUNDLE} from '../src/lib/greenLedger/registry/productionBundle.ts';
const make=(i=0)=>({...blankEstimate(),subject:'Illustrative UK activity',start:'2026-01-01',end:'2026-12-31',boundary:'Example only',rightsConfirmed:true,lines:[{...blankLine('L1'),...PREVIEW_FACTORS[i].fields,quantity:'1000',unit:PREVIEW_FACTORS[i].fields.factorUnit,geography:'GB',evidence:'Example activity quantity'}]});
const copy=x=>JSON.parse(JSON.stringify(x));
const r=buildEstimate(make());assert.equal(r.totalKg,'182.31');assert.equal(r.outputUnit,'kgCO2e');
assert.equal(buildEstimate(make(2)).totalKg,'130.96');
const india=make(1);india.start='2025-01-01';india.end='2025-12-31';india.lines[0].geography='IN';assert.equal(buildEstimate(india).totalKg,'670');assert.equal(buildEstimate(india).outputUnit,'kgCO2e');assert.ok(india.lines[0].boundary.includes('Not a CEA grid factor'));
for(const mutate of [x=>x.lines[0].unit='kWh (net CV)',x=>x.lines[0].geography='IN',x=>x.start='2025-12-31',x=>x.rightsConfirmed=false,x=>x.lines[0].quantity='',x=>x.lines[0].sourceUrl='',x=>x.lines[0].gwp='unknown']){const f=make();mutate(f);assert.equal(buildEstimate(f).totalKg,null);}
const q=make();q.lines[0].quantity='0';assert.equal(buildEstimate(q).totalKg,'0');
const co=make();Object.assign(co.lines[0],{output:'tCO2',factorValue:'0.5',gwp:'CO2 only'});assert.equal(buildEstimate(co).totalKg,'500000');assert.equal(buildEstimate(co).outputUnit,'kgCO2');
const product=make();product.mode='cradle_to_gate';product.referenceQuantity='10';product.referenceUnit='product units';product.coverageConfirmed=true;product.decisions.materials={state:'not_applicable',note:'Illustrative example only'};product.decisions.production={state:'included',note:'Illustrative gas consumption'};product.lines[0].allocation='50';product.lines[0].allocationNote='Illustrative physical allocation';
const p=buildEstimate(product);assert.equal(p.totalKg,'91.155');assert.equal(p.perReference,'9.1155');
const dup=copy(product);dup.lines.push({...dup.lines[0],id:'L2'});assert.equal(buildEstimate(dup).totalKg,null);
const wrong=copy(product);wrong.lines[0].stage='use';assert.equal(buildEstimate(wrong).totalKg,null);
assert.equal(importEstimate(JSON.stringify({...r,totalKg:'999'})).totalKg,'182.31');
assert.throws(()=>importEstimate(JSON.stringify({...r,inputsHash:'bad'})));
assert.equal(rebuildRecord(r).kind,'estimate');assert.equal(rebuildRecord({...r,totalKg:'999',classification:'APPROVED'}).record.totalKg,'182.31');assert.equal(rebuildRecord(r).record.classification,'CALCULATION_ESTIMATE');assert.equal(PRODUCTION_BUNDLE.entries.filter(e=>PREVIEW_FACTORS.some(p=>p.id===e.id)).length,0);
assert.equal(reviewDossier(r).status,'PENDING_INDEPENDENT_REVIEW');assert.equal(reviewDossier(r).proposals[0].checks.rights,false);assert.equal(r.schemaVersion,ESTIMATE_SCHEMA);
console.log('MatterCount estimate arithmetic, applicability, product coverage, and registry separation passed.');

// An open confirmation must not carry another account's private data across disconnect/reconnect.
const panel=readFileSync(new URL('../src/components/mattercount/CloudRecordsPanel.tsx',import.meta.url),'utf8');
for(const [start,end] of [['const usePending=','const openInTool='],['const openInTool=','const pickAttachments=']]){const block=panel.slice(panel.indexOf(start),panel.indexOf(end));assert.match(block,/const serial=epoch\.current,access=token\.current;check\(access\)/);assert.match(block,/await confirm[\s\S]+if\(serial!==epoch\.current\)return;check\(access\)/);}

import {scope12Draft,scope3Draft,documentDraft} from '../src/lib/mattercount/estimateHandoff.ts';
import {emptyActivity,emptyScope12Form} from '../src/lib/greenLedger/scope12.ts';
import {emptyScope3,emptyScope3Line} from '../src/lib/greenLedger/scope3.ts';
const af=emptyScope12Form();af.context.organisation='SYN org';af.context.geography='IN';const al={...emptyActivity('L1'),quantity:'123',unit:'litre',energy_type:'diesel',data_source:'Invoice',category:'stationary_combustion'};assert.equal(scope12Draft(af,al).lines[0].quantity,'123');assert.equal(scope12Draft(af,al).rightsConfirmed,false);const sf=emptyScope3();const sl={...emptyScope3Line('L1',4,sf.context),quantity:'12',unit:'tonne-km',geography:'IN'};assert.equal(scope3Draft(sf,sl).lines[0].unit,'tonne-km');const pdf=documentDraft({page:1,raw:'1,23,456.25',unit:'kWh',passage:'Consumption'},'a'.repeat(64));assert.equal(pdf.lines[0].quantity,'123456.25');assert.throws(()=>documentDraft({page:1,raw:'12,34',unit:'kWh',passage:'bad'},'a'.repeat(64)));assert.throws(()=>documentDraft({page:1,raw:'100',unit:'kgCO2e',passage:'not activity'},'a'.repeat(64)));
