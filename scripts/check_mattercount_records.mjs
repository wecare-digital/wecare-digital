import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {rebuildRecord,RECORD_KINDS} from '../src/lib/mattercount/recordModel.ts';
import {emptyScope12Form,buildScope12Inventory,buildScope12ExportRecord} from '../src/lib/greenLedger/scope12.ts';
import {emptyScope3,buildScope3} from '../src/lib/greenLedger/scope3.ts';
import {emptyResourceForm,buildResourceRegister} from '../src/lib/greenLedger/resources.ts';
import {hashCanonical} from '../src/lib/greenLedger/sha256.ts';
import {emptyPermit,emptyPermitForm,buildPermitRegister,buildPermitExportRecord} from '../src/lib/greenLedger/permits.ts';
import {emptyCbamForm,buildCbamPack,buildCbamExportRecord} from '../src/lib/greenLedger/cbam.ts';
const t='2026-01-01T00:00:00.000Z';
const records=[
  buildScope12ExportRecord(buildScope12Inventory(emptyScope12Form(),t)),
  buildScope3(emptyScope3()),
  buildResourceRegister(emptyResourceForm()),
  buildPermitExportRecord(buildPermitRegister(emptyPermitForm(),'2026-01-01',t)),
  buildCbamExportRecord(buildCbamPack(emptyCbamForm(),t))
];
for(const [i,r] of records.entries()){
  const rebuilt=rebuildRecord(r);
  assert.equal(rebuilt.kind,RECORD_KINDS[i]);
  assert.deepEqual(rebuilt.record,r);
  assert.throws(()=>rebuildRecord({...r,inputsHash:'0'.repeat(64)}));
  assert.deepEqual(rebuildRecord(JSON.parse(JSON.stringify(rebuilt.record))),rebuilt);
}
const legacyInputs={...emptyPermitForm(),permits:[{...emptyPermit('P1'),valid_to:'2027-01-24',renewal_lead_days:'60',renewal_target_date:'2027-01-17'}]};
const legacyPermit={...records[3],schemaVersion:'gl-permit-register/1',inputs:legacyInputs,inputsHash:hashCanonical(legacyInputs)};
const migratedPermit=rebuildRecord(legacyPermit).record;
assert.equal(migratedPermit.schemaVersion,'gl-permit-register/2');
assert.equal(migratedPermit.inputs.permits[0].renewal_target_date,'2027-01-17');
assert.ok(!JSON.stringify(migratedPermit).includes('2027-01-24'));
assert.ok(!Object.hasOwn(migratedPermit.inputs.permits[0],'valid_to'));
assert.throws(()=>rebuildRecord({...legacyPermit,inputsHash:'0'.repeat(64)}));
assert.throws(()=>rebuildRecord({schemaVersion:'unknown',inputs:{}}));
assert.throws(()=>rebuildRecord({...records[0],generatedAt:'invalid'}));
assert.throws(()=>rebuildRecord({...records[3],asOf:'invalid'}));
assert.equal(rebuildRecord({...records[1],total:'500',registry:{version:'FAKE',hash:'FAKE'}}).record.total,null);
assert.deepEqual(rebuildRecord({...records[2],missing:['fake']}).record,records[2]);
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const server=read('amplify/functions/core/mattercount/index.mjs');
const panel=read('src/components/mattercount/CloudRecordsPanel.tsx');
assert.ok(server.includes("key(owner,'~record#'")&&server.includes("begins_with(#s,:p)")&&server.includes("stringAttr('~record#')"));
assert.ok(server.includes("PREFIX+owner+'/records/'")&&server.includes("EVIDENCE+owner+'/records/'"));
assert.ok(server.includes('built=rebuildRecord(req.record)')&&server.includes('hash(bytes)===item.sha256.S'));
assert.ok(server.includes("case 'downloadRecordEvidence': return evidenceOperation(owner,")&&server.includes("require(scan==='CLEAN'")&&server.includes('hash(bytes)===row.sha256'));
assert.ok(panel.includes("Authorization:'Bearer '+access")&&panel.includes('restoreSession()')&&panel.includes('epoch.current'));
const cases=read('src/components/mattercount/CasesWorkspace.tsx');
assert.match(cases, /<ConfirmProvider>\s*<CloudRecordsPanel[\s\S]*?\/>\s*<\/ConfirmProvider>/, 'public Cases must provide the private record confirmation dialog');
assert.ok(panel.includes("disabled={busy||scan!=='CLEAN'}")&&panel.includes('fileSha256(pdf)'));
console.log('MatterCount private record rebuild, isolation and evidence contracts passed.');
