import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planTranslationBatches, assembleTranslations, utf8Bytes, MAX_BATCH_ITEMS, MAX_BATCH_BYTES, MAX_TEXT_BYTES } from '../src/lib/siteLanguageBatches.ts';

const echo = plan => new Map(plan.batches.flat().map(index => [index, plan.parts[index].text]));
test('all text survives UTF-8 splitting, whitespace and later reply indices', () => {
  const texts=['  first  ', 'বাংলা ভাষা '.repeat(1300), ' '.repeat(12000), 'last', '😀'.repeat(5000), '', 'end'];
  const plan=planTranslationBatches(texts);
  assert.deepEqual(assembleTranslations(plan,echo(plan)),texts);
  const replies=echo(plan);
  replies.set(plan.parts.findIndex(p=>p.text==='last'),'translated last');
  assert.equal(assembleTranslations(plan,replies)[3],'translated last');
  assert.equal(assembleTranslations(plan,replies)[6],'end');
  for(const batch of plan.batches){
    assert.ok(batch.length<=MAX_BATCH_ITEMS);
    assert.ok(batch.every(i=>utf8Bytes(plan.parts[i].text)<=MAX_TEXT_BYTES));
    assert.ok(batch.reduce((n,i)=>n+utf8Bytes(plan.parts[i].text),0)<=MAX_BATCH_BYTES);
  }
});
test('batch count limit and missing or empty translations fail closed',()=>{
  const plan=planTranslationBatches(Array.from({length:65},(_,i)=>'label '+i));
  assert.deepEqual(plan.batches.map(b=>b.length),[30,30,5]);
  const replies=echo(plan);
  replies.delete(plan.batches[0][0]);
  assert.throws(()=>assembleTranslations(plan,replies),/Missing translation part/);
  replies.set(plan.batches[0][0],'');
  assert.throws(()=>assembleTranslations(plan,replies),/Missing translation part/);
});
