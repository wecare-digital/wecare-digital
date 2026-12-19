import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { canUseFullWsEditor, shouldShowFullWsEditor } from '../src/lib/wsInboxEditorMode.ts';
let checks = 0;
const eq = (actual, expected) => { assert.equal(actual, expected); checks++; };
for (const role of ['Admin', 'Operator', 'Viewer', 'Partner', 'unknown', '']) {
  for (const loading of [true, false]) for (const ready of [true, false]) {
    const allowed = !loading && (role === 'Admin' || role === 'Operator');
    eq(canUseFullWsEditor(role, loading), allowed);
    for (const query of [{}, {editor:'full'}, {editor:['full']}, {editor:'full',contactId:'a'}, {editor:'full',contactId:[]}, {editor:'full',channel:'whatsapp'}]) {
      eq(shouldShowFullWsEditor(role, loading, ready, query), allowed && ready && query.editor === 'full' && !('contactId' in query) && !('channel' in query));
    }
  }
}
const read = path => readFileSync(path, 'utf8');
const inbox = read('src/components/ws/inbox/InboxView.tsx');
assert.match(inbox, /\.ib-bubble\.out\{\s*background:var\(--public-action-secondary-fill\); color:var\(--text\);/);
assert.match(inbox, /\.ib-time\{ font-size:12px; color:var\(--text-muted\); \}/);
assert.ok(!inbox.includes('background:var(--accent,#1a1a1a); color:#fff'));
assert.match(inbox, /background:var\(--lime\); color:var\(--text\); cursor:pointer;/);
const page = read('src/pages/ws/inbox/index.tsx');
assert.ok(page.includes('showEditor ? <FullInbox user={user} embedded channel="whatsapp" /> : <InboxView />'));
assert.ok(page.includes('shouldShowFullWsEditor(role, loading, router.isReady, router.query)'));
const full = read('src/panels/workspace/engage/inbox/index.tsx');
assert.ok(full.includes('history.messages.filter(m => m.contactId === exactContactId)'));
for (const feature of ['LocationSendComposer','ContactMessageComposer','TemplateSender','openTts','handleMediaSelect','setComposer( \'pay\' )','quickReplies']) assert.ok(full.includes(feature), feature);
const template = read('src/components/TemplateSender.tsx');
assert.ok(!template.includes('background: #1a1a1a; color: #fff'));
assert.ok(template.includes('background: var(--public-action-secondary-fill)'));
const tokens = read('src/styles/tokens.css');
const token = name => tokens.match(new RegExp('--' + name + ':\\s*(#[0-9a-f]{6});', 'i'))?.[1];
const luminance = hex => {
  assert.ok(hex, 'Expected a canonical hex token');
  const rgb = hex.slice(1).match(/../g).map(value => parseInt(value, 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
};
for (const bg of ['surface', 'public-action-secondary-fill', 'lime']) for (const fg of ['text', 'text-secondary']) {
  assert.ok((luminance(token(bg)) + 0.05) / (luminance(token(fg)) + 0.05) >= 4.5, bg + ' / ' + fg + ' contrast');
}
console.log('WS light Inbox/editor: ' + checks + ' role/query cases, light surface and existing editor source contracts passed.');

await import('./check_light_conditional_surfaces.mjs');

await import('./check_ws_task_view.mjs');
