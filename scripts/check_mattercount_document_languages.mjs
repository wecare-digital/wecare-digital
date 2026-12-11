import assert from 'node:assert/strict';
import {documentCandidates,documentDigits} from '../src/lib/mattercount/documentCandidates.ts';
import {documentDraft} from '../src/lib/mattercount/estimateHandoff.ts';
const hindi='बिजली उपयोग १,२३४.५० kWh';
const bengali='বিদ্যুৎ ব্যবহার ১,২৩৪.৫০ kWh';
for(const source of [hindi,bengali,'Electricity use 1,234.50 kWh']){
 const rows=documentCandidates([source]);assert.equal(rows.length,1);assert.equal(documentDigits(rows[0].raw),'1,234.50');assert.ok(source.includes(rows[0].raw));assert.ok(rows[0].passage.includes(rows[0].raw));
 const draft=documentDraft(rows[0],'a'.repeat(64));assert.equal(draft.lines[0].quantity,'1234.5');assert.equal(draft.lines[0].unit,'kWh');assert.equal(draft.rightsConfirmed,false);assert.equal(draft.subject,'');
}
assert.equal(documentCandidates(['-१२३ kWh']).length,0);
assert.throws(()=>documentDraft({page:1,raw:'১২,৩৪',unit:'kWh',passage:'ambiguous'},'b'.repeat(64)));
console.log('MatterCount multilingual digit normalization, raw evidence preservation and manual handoff checks passed.');
