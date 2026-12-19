import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveWsPlatformView,canAccessWsPlatform,resolveWsAdminTool} from '../src/lib/wsPlatformAccess.ts';
let count=0;
for(const v of ['settings','architecture','lambda-inventory','code-repo','automation','content']){assert.equal(resolveWsPlatformView(v),v);count++;}
for(const v of [undefined,'','unknown',['code-repo']]){assert.equal(resolveWsPlatformView(v),'settings');count++;}
for(const role of ['Admin','Operator','Viewer','Partner','unknown',''])for(const loading of [true,false]){assert.equal(canAccessWsPlatform(role,loading),role==='Admin'&&!loading);count++;}
const page=readFileSync('src/pages/ws/settings/index.tsx','utf8');
for(const part of ['router.isReady && canAccessWsPlatform(role, loading)','!canViewPlatform ? <p role="alert">','<Architecture embedded','<LambdaInventory embedded','<CodeRepo embedded']){assert.ok(page.includes(part),part);count++;}
const inventory=readFileSync('src/components/workspace/platform/LambdaFunctions.tsx','utf8');
assert.ok(!inventory.includes("background: category === cat ? 'var(--accent)'"));count++;
for(const tool of ['rules','schedules','knowledge']){assert.equal(resolveWsAdminTool('automation',tool),tool);count++;}
for(const tool of ['blog','seo-tools','seo-pages','links']){assert.equal(resolveWsAdminTool('content',tool),tool);count++;}
for(const tool of [undefined,'invalid',['links']]){assert.equal(resolveWsAdminTool('automation',tool),'rules');assert.equal(resolveWsAdminTool('content',tool),'blog');count+=2;}
assert.ok(page.includes('<AdminOperations section={platformView}'));count++;
const operations=readFileSync('src/components/ws/settings/WsAdminOperations.tsx','utf8');
for(const component of ['Rules','Schedules','Knowledge','BlogManager','SeoTools','SeoPages','Links']){assert.ok(operations.includes('<'+component+' embedded'));count++;}
console.log('WS platform: '+count+' assertions passed.');
