import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shouldShowWsTasks} from '../src/lib/wsTaskView.ts';
let count=0;
for(const role of ['Admin','Operator','Viewer','Partner','unknown',''])for(const loading of [true,false])for(const ready of [true,false])for(const query of [{},{view:'tasks'},{view:['tasks']},{view:'tasks',contactId:'a'},{view:'tasks',channel:'whatsapp'},{view:'tasks',editor:'full'}]){assert.equal(shouldShowWsTasks(role,loading,ready,query),ready&&!loading&&['Admin','Operator'].includes(role)&&query.view==='tasks'&&!('contactId' in query)&&!('channel' in query)&&!('editor' in query));count++;}
const page=readFileSync('src/pages/ws/inbox/index.tsx','utf8');
assert.ok(page.includes('showTasks ? <Tasks wsMode /> : showEditor'));count++;
const task=readFileSync('src/panels/workspace/task/index.tsx','utf8');
assert.ok(task.includes('wsMode ? wsInboxContactPath(id)'));count++;
assert.ok(task.includes("conversationLink(r.conversationId, 'tk-link')"));count++;
assert.ok(task.includes("conversationLink(r.conversationId, 'tk-mobile-title')"));count++;
console.log('WS task view: '+count+' assertions passed.');
