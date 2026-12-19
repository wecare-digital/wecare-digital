import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveWsCollectView, resolveWsPaymentSection, canAccessWsCollectView} from '../src/lib/wsCollectAccess.ts';
const views = ['create','log','vault','records','framework','gst','timing'];
let count=0;
for(const view of views) {
  assert.equal(resolveWsCollectView(view),view); count++;
  for(const role of ['Admin','Operator','Viewer','Partner','unknown','']) {
    assert.equal(canAccessWsCollectView(role,true,view),false); count++;
    const expected = role==='Admin' || (['Operator','Viewer'].includes(role) && !['gst','timing'].includes(view));
    assert.equal(canAccessWsCollectView(role,false,view),expected); count++;
  }
}
for(const raw of [undefined,'','bogus',['gst'],['vault','records']]) {assert.equal(resolveWsCollectView(raw),'create'); count++;}
for(const raw of ['collect','vault','contribute',undefined,['vault'],'unknown']) {assert.equal(resolveWsPaymentSection(raw),raw==='vault'||raw==='contribute'?raw:'collect');count++;}
const page=readFileSync('src/pages/ws/collect/index.tsx','utf8');
for(const snippet of ['permitted && tab === "records"','permitted && tab === "gst"','permitted && tab === "timing"','permitted && tab === "framework"','<InvoiceRecords embedded','timingHref="/ws/collect?view=timing"','backHref="/ws/collect?view=vault"','shallow: true','router.isReady && canAccessWsCollectView']) {assert.ok(page.includes(snippet),snippet); count++;}
console.log('WS Collect views: '+count+' route, role and mount assertions passed.');
