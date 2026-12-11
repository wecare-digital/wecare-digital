// Release-time evidence gate. A checked-in assertion does not substitute for the actual independent review.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {hashCanonical} from '../src/lib/greenLedger/sha256.ts';
import {checkBundle} from '../src/lib/greenLedger/registry/loader.ts';
const read=p=>JSON.parse(readFileSync(new URL('../'+p,import.meta.url),'utf8'));
const bundle=read('src/lib/greenLedger/registry/bundle.json');
const approvals=read('src/lib/greenLedger/registry/approvals.json');
assert.deepEqual(checkBundle(bundle,'production'),[]);
assert.equal(approvals.schema,'mattercount-factor-approvals/1');
assert.ok(Array.isArray(approvals.entries));
const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const https=s=>typeof s==='string'&&/^https:\/\/[^\s]+$/.test(s);
const identity=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{1,79}$/.test(s)&&!/(^|[-_.])(synthetic|test|bot|placeholder|ai)([-_.]|$)/i.test(s);
export function validateApprovals(entries,records){
 const expected=new Map(entries.map(e=>[e.id+'@'+e.version,e]));
 const seen=new Set();
 for(const a of records){
  const key=a.factorId+'@'+a.factorVersion;
  assert.ok(!seen.has(key),'Duplicate approval '+key);seen.add(key);
  const e=expected.get(key);assert.ok(e,'Approval must match a registry entry: '+key);
  assert.equal(a.factorHash,hashCanonical(e),'Approval is not pinned to the factor content: '+key);
  assert.ok(identity(a.preparer)&&identity(a.reviewer)&&a.preparer.toLowerCase()!==a.reviewer.toLowerCase(),'Distinct human preparer and reviewer required: '+key);
  assert.ok(iso(a.reviewedAt)&&a.reviewedAt===e.last_reviewed_at&&a.reviewedAt>=e.retrieval_date,'Review date mismatch: '+key);
  assert.equal(e.review_owner,a.reviewer,'Registry reviewer differs: '+key);
  assert.ok(https(a.reviewEvidenceUrl)&&https(a.licenceEvidenceUrl)&&https(a.sourceEvidenceUrl),'Review, licence and source evidence links required: '+key);
  assert.ok(typeof a.sourceSha256==='string'&&/^[a-f0-9]{64}$/.test(a.sourceSha256),'Source file SHA-256 required: '+key);
  assert.ok(typeof a.validityDecision==='string'&&a.validityDecision.trim().length>=20,'Validity decision required: '+key);
  assert.ok(typeof a.attribution==='string'&&a.attribution.trim().length>=10,'Attribution required: '+key);
  for(const k of ['sourceValue','unit','geography','boundary','gwp','method','validity','rights'])assert.equal(a.checks?.[k],true,'Review check '+k+' missing: '+key);
  if(e.status==='ACTIVE'||e.status==='DEPRECATED'||e.status==='SUPERSEDED'){
   for(const k of ['commercial_use_allowed','derivative_use_allowed','redistribution_allowed'])assert.equal(e[k],'yes','Rights not approved: '+key);
   assert.ok(!/^(-|unknown$|unspecified$)/i.test(e.factor_value)&&!/^unknown$|^unspecified$/i.test(e.gwp_basis),'Unresolved value or GWP basis: '+key);
  }
 }
 for(const e of entries)assert.ok(seen.has(e.id+'@'+e.version),'Missing publication review for '+e.id+'@'+e.version);
}
validateApprovals(bundle.entries,approvals.entries);
// Exercise the gate with non-production fixtures; never insert these into the bundle.
const e={id:'FIXTURE',version:'1',last_reviewed_at:'2026-12-11',retrieval_date:'2026-12-10',review_owner:'reviewer-two',factor_value:'1',gwp_basis:'Fixture basis',status:'ACTIVE',commercial_use_allowed:'yes',derivative_use_allowed:'yes',redistribution_allowed:'yes'};
const a={factorId:e.id,factorVersion:e.version,factorHash:hashCanonical(e),preparer:'preparer-one',reviewer:'reviewer-two',reviewedAt:e.last_reviewed_at,reviewEvidenceUrl:'https://example.invalid/review',licenceEvidenceUrl:'https://example.invalid/terms',sourceEvidenceUrl:'https://example.invalid/source',sourceSha256:'a'.repeat(64),validityDecision:'Synthetic validity decision only.',attribution:'Fixture attribution',checks:Object.fromEntries(['sourceValue','unit','geography','boundary','gwp','method','validity','rights'].map(k=>[k,true]))};
validateApprovals([e],[a]);assert.throws(()=>validateApprovals([e],[]));assert.throws(()=>validateApprovals([e],[{...a,preparer:a.reviewer}]));assert.throws(()=>validateApprovals([{...e,factor_value:'2'}],[a]));assert.throws(()=>validateApprovals([e],[{...a,checks:{...a.checks,rights:false}}]));
console.log('MatterCount factor publication evidence gate passed; '+bundle.entries.length+' production factors.');
