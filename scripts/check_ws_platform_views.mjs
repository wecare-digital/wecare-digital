import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolveWsPlatformView,canAccessWsPlatform} from '../src/lib/wsPlatformAccess.ts';
let count=0;
for(const v of ['settings','architecture','lambda-inventory','code-repo']){assert.equal(resolveWsPlatformView(v),v);count++;}
for(const v of [undefined,'','unknown',['code-repo']]){assert.equal(resolveWsPlatformView(v),'settings');count++;}
for(const role of ['Admin','Operator','Viewer','Partner','unknown',''])for(const loading of [true,false]){assert.equal(canAccessWsPlatform(role,loading),role==='Admin'&&!loading);count++;}
const page=readFileSync('src/pages/ws/settings/index.tsx','utf8');
for(const part of ['router.isReady && canAccessWsPlatform(role, loading)','!canViewPlatform ? <p role="alert">','<Architecture embedded','<LambdaInventory embedded','<CodeRepo embedded']){assert.ok(page.includes(part),part);count++;}
const inventory=readFileSync('src/components/workspace/platform/LambdaFunctions.tsx','utf8');
assert.ok(!inventory.includes("background: category === cat ? 'var(--accent)'"));count++;
console.log('WS platform: '+count+' assertions passed.');
