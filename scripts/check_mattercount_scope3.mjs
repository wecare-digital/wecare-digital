import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildScope3,emptyScope3,emptyScope3Line,SCOPE3_CATEGORIES,availableScope3Factors,exportScope3Csv,exportScope3Json,importScope3} from '../src/lib/greenLedger/scope3.ts';
import {buildResourceRegister,emptyResourceForm,emptyResourceRow,resourcesCsv,importResources} from '../src/lib/greenLedger/resources.ts';
import {bundleHashOf,checkBundle} from '../src/lib/greenLedger/registry/loader.ts';
import {PRODUCTION_BUNDLE} from '../src/lib/greenLedger/registry/productionBundle.ts';
const clone=x=>JSON.parse(JSON.stringify(x));
assert.deepEqual(SCOPE3_CATEGORIES.map(c=>c.id),Array.from({length:15},(_,i)=>i+1));
assert.equal(checkBundle(PRODUCTION_BUNDLE,'production').length,0);
const empty=buildScope3(emptyScope3());
assert.equal(empty.total,null);assert.equal(empty.categories.length,15);assert.equal(empty.categories.every(c=>c.value===null),true);
assert.equal(importScope3(exportScope3Json(empty)).inputsHash,empty.inputsHash);
const factor={id:'SYN-S3-01',version:'1',name:'Synthetic arithmetic only',publisher:'Test fixture',jurisdiction:'TEST',sector:'TEST',activity_type:'scope3/1/material',gas:'CO2e',scope:'3',scope3_category:1,unit_in:'kg',unit_out:'kgCO2e',factor_value:'2.5',factor_unit:'kgCO2e/kg',gwp_basis:'TEST-GWP',calculation_method:'TEST',calculation_method_version:'1',boundary:'Test cradle-to-gate only',geography:'TEST',valid_from:'2026-01-01',valid_to:'2026-12-31',publication_date:'2026-01-01',source_url:'https://example.invalid/test',source_document:'Synthetic fixture',source_locator:'Line 1',licence:'Test only',redistribution_allowed:'yes',commercial_use_allowed:'yes',derivative_use_allowed:'yes',retrieval_date:'2026-01-01',last_reviewed_at:'2026-01-01',review_owner:'Test only',superseded_by:null,uncertainty:null,data_quality:'Synthetic fixture',notes:'Never ship',status:'ACTIVE',synthetic:true};
const bundle=entries=>{const b={schema:'green-ledger-registry-bundle/1',bundleVersion:'SYN-test',entries};return {...b,bundleHash:bundleHashOf(b)}};
const b=bundle([factor]);assert.equal(checkBundle(b,'test').length,0);assert.ok(checkBundle(b,'production').some(x=>x.code==='SYNTHETIC_IN_PRODUCTION'));
const form=emptyScope3();form.context={organisation:'SYN organisation',periodStart:'2026-01-01',periodEnd:'2026-12-31',boundary:'operational_control',boundaryNote:'Test site only'};
form.categories=form.categories.map(c=>({...c,state:c.id===1?'included':'not_applicable',note:'Synthetic declared decision'}));
form.lines=[{...emptyScope3Line('L1',1,form.context),facility:'SYN site',activity:'Synthetic material',geography:'TEST',quantity:'1000',unit:'kg',source:'Synthetic activity',evidence:'held',reference:'Synthetic invoice',factorId:factor.id,factorVersion:factor.version}];
assert.equal(availableScope3Factors(b).length,0);
assert.equal(buildScope3(form,b).total,null);
const good=buildScope3(form,b,true);assert.equal(good.total,'2.5');assert.equal(good.lineResults[0].value,'2.5');assert.equal(good.lineResults[0].factor.source_locator,'Line 1');
assert.equal(good.categories[1].value,null);assert.equal(good.categories[1].reason,'Not applicable (user-declared).');
const variants=[
  ['wrong geography',f=>f.lines[0].geography='IN'],['missing quantity',f=>f.lines[0].quantity=''],['wrong unit',f=>f.lines[0].unit='litre'],
  ['missing record',f=>f.lines[0].evidence='missing'],['missing boundary',f=>f.context.boundary=''],
  ['unassessed category',f=>f.categories[2].state='unassessed'],['excluded category',f=>f.categories[2].state='excluded'],
  ['not applicable with records',f=>f.categories[0].state='not_applicable'],['no coverage note',f=>f.categories[0].note=''],
  ['outside period',f=>f.lines[0].periodStart='2025-12-01'],['duplicate activity',f=>f.lines.push({...f.lines[0],id:'L2'})],
  ['mismatched category',f=>f.lines[0].category=2],
];
for(const [name,change] of variants){const f=clone(form);change(f);assert.equal(buildScope3(f,b,true).total,null,name);}
for(const [name,change] of [
 ['licence',e=>e.redistribution_allowed='unknown'],['expired',e=>e.valid_to='2026-06-30'],['wrong scope',e=>e.scope='2'],['wrong category',e=>e.scope3_category=2],['wrong activity type',e=>e.activity_type='scope3/2/material'],['wrong gas unit',e=>e.unit_out='kgCO2'],['negative factor',e=>e.factor_value='-1'],
]){const f=clone(factor);change(f);assert.equal(buildScope3(form,bundle([f]),true).total,null,name);}
const zero=clone(form);zero.lines[0].quantity='0';assert.equal(buildScope3(zero,b,true).total,'0');
const enormous=clone(form);enormous.lines[0].quantity='9999999999999999999999999999999999999999';assert.equal(buildScope3(enormous,b,true).lineResults[0].status,'KNOWN');
const wrong=clone(form);wrong.lines[0].quantity='-1';assert.throws(()=>buildScope3(wrong,b,true));
const dup=clone(form);dup.categories[1].id=1;assert.throws(()=>buildScope3(dup,b,true));
const tampered=JSON.parse(exportScope3Json(good));tampered.total='0';tampered.lineResults[0].value='0';assert.equal(importScope3(JSON.stringify(tampered)).total,null);tampered.inputs.lines[0].quantity='9';assert.throws(()=>importScope3(JSON.stringify(tampered)),/checksum/);
const csvForm=clone(form);csvForm.lines[0].facility='=SUM(1,2)';const csv=exportScope3Csv(buildScope3(csvForm));assert.ok(csv.includes("'=SUM(1,2)"));assert.ok(csv.includes('UNKNOWN'));
const resource=emptyResourceForm();resource.organisation='SYN';resource.start='2026-01-01';resource.end='2026-12-31';
resource.rows=[{...emptyResourceRow('R1',resource),site:'SYN site',kind:'water_withdrawal',material:'Borewell',quantity:'0',unit:'cubic metre',source:'SYN meter',evidence:'held'}];
const register=buildResourceRegister(resource);assert.equal(register.inputs.rows[0].quantity,'0');assert.equal(register.missing[0].items.length,0);assert.equal(importResources(JSON.stringify(register)).inputsHash,register.inputsHash);
const invalid=clone(resource);invalid.rows[0].unit='kg';assert.throws(()=>buildResourceRegister(invalid));
const missing=clone(resource);missing.rows[0].quantity='';assert.ok(buildResourceRegister(missing).missing[0].items.includes('quantity'));assert.ok(resourcesCsv(buildResourceRegister(missing)).includes('UNKNOWN'));
const rdup=clone(resource);rdup.rows.push({...rdup.rows[0],id:'R2'});assert.equal(buildResourceRegister(rdup).duplicateIds.length,2);
const stale=clone(register);stale.inputs.rows[0].quantity='12';assert.throws(()=>importResources(JSON.stringify(stale)),/checksum/);
for(const p of ['src/components/greenLedger/Scope3Inventory.tsx','src/components/greenLedger/ResourceLedger.tsx','src/components/mattercount/MatterCountOverview.tsx']){
  const s=readFileSync(new URL('../'+p,import.meta.url),'utf8');
  assert.doesNotMatch(s,/\b(fetch|XMLHttpRequest|localStorage|sessionStorage|indexedDB)\s*\(/,p+' local-only contract');
  assert.doesNotMatch(s,/<(?:h1|main)\b/);
}
console.log('MatterCount Scope 3 and resource registry contracts passed.');
