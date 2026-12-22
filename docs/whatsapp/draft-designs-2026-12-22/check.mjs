#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const read=p=>JSON.parse(fs.readFileSync(path.join(root,p),'utf8'));
const idx=read('index.json');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'../../../src/content/whatsappFlowAssets.json'),'utf8'));
const rows=idx.categories.flatMap(c=>read(c.file));
assert.equal(rows.length,56);
assert.equal(new Set(rows.map(r=>r.flowId)).size,56);
assert.equal(rows.filter(r=>r.paymentPolicy==='FREE').length,4);
assert.equal(read('visa-destinations.json').length,250);
assert.equal(new Set(read('visa-destinations.json').map(x=>x.sku)).size,250);
for(const r of rows){
 const current=manifest.current.find(x=>x.flowId===r.flowId);
 assert.ok(current&&current.status==='DRAFT'&&current.flowName===r.flowName&&current.displaySku===r.sku,r.flowName);
 assert.equal(r.expectedStatus,'DRAFT');
 assert.equal(r.flowJson.version,'7.3');
 assert.deepEqual(r.flowJson.screens.map(s=>s.id),['START','DETAILS','PREFERENCES','REVIEW','CONFIRMATION']);
 const fields=[...r.details,...r.preferences];
 assert.equal(new Set(fields.map(x=>x.key)).size,fields.length);
 assert.ok(fields.every(x=>x.label.length<=20),r.flowName);
 assert.ok(r.details.length>0&&r.preferences.length>0);
 const terminal=r.flowJson.screens.at(-1);
 assert.equal(terminal.terminal,true);
 const action=terminal.layout.children.at(-1)['on-click-action'];
 assert.equal(action.name,'complete');
 assert.equal(action.payload.flow_id,r.flowId);
 assert.equal(action.payload.sku,r.sku);
 assert.ok(fields.every(x=>action.payload[x.key]==='${data.'+x.key+'}'));
 assert.ok(r.flowJson.screens.every(x=>x.title.length<=30));
}
console.log('56 distinct draft identities, five screens each, SKU bindings, four free intents and 250 visa SKUs validated. Meta schema/endpoint validation still required.');
