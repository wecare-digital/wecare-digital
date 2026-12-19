import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveWsRequestView,canAccessWsRequestTools} from '../src/lib/wsRequestAccess.ts';
let checks=0;
for(const view of ['requests','flow-docs','shipments','whatsapp-logs']) {assert.equal(resolveWsRequestView(view),view);checks++;}
for(const view of [undefined,'','invalid',['flow-docs']]) {assert.equal(resolveWsRequestView(view),'requests');checks++;}
for(const role of ['Admin','Operator','Viewer','Partner','unknown','']) for(const loading of [true,false]) {assert.equal(canAccessWsRequestTools(role,loading),role==='Admin'&&!loading);checks++;}
const page=readFileSync('src/pages/ws/request.tsx','utf8');
for(const fragment of ['router.isReady && canAccessWsRequestTools(role,loading)','view===\'requests\' && <RequestWorkspace compact','view===\'flow-docs\' && <CustomerDropDocs','view===\'shipments\' && <ShipmentTrackingPanel','inboxHref="/ws/inbox"']){assert.ok(page.includes(fragment),fragment);checks++;}
const shared=readFileSync('src/components/workspace/service/RequestWorkspace.tsx','utf8');
assert.ok(shared.includes('href={compact ? "/ws/collect?view=vault" : "/ws/operations/payments?view=vault"}'));checks++;
console.log('WS Request tools: '+checks+' assertions passed.');
