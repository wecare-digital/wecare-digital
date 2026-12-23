import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildToolArguments, canOpenAiWorkspace, firstRowSet, pageSlice, resolveWsAiView, safeCsvCell, toSafeCsv, apiUnavailableMessage,
} from '../src/lib/wsAiAccess.ts';

// Views fall back to the Explorer; unknown values never select a hidden view.
assert.equal(resolveWsAiView(undefined), 'tools');
assert.equal(resolveWsAiView('providers'), 'providers');
assert.equal(resolveWsAiView(['usage']), 'usage');
assert.equal(resolveWsAiView('admin'), 'tools');
// UI gate: staff roles only; Partner, unknown and loading are refused (the backend is the real gate).
for (const [role, loading, want] of [['Admin',false,true],['Operator',false,true],['Viewer',false,true],['Partner',false,false],['',false,false],['Admin',true,false],['admin',false,false]])
  assert.equal(canOpenAiWorkspace(role, loading), want, `${role}/${loading}`);
// Form arguments are typed and bounded; nothing is guessed.
const schema = { type: 'object', required: ['n'], properties: { n: { type: 'integer', minimum: 1, maximum: 10 }, s: { type: 'string', enum: ['a','b'] }, b: { type: 'boolean' } } };
assert.deepEqual(buildToolArguments(schema, { n: '5', s: 'a', b: 'true' }), { args: { n: 5, s: 'a', b: true }, errors: {} });
assert.deepEqual(buildToolArguments(schema, { n: '5' }).args, { n: 5 });
assert.equal(buildToolArguments(schema, {}).errors.n, 'Required');
for (const bad of [{ n: '1.5' }, { n: 'x' }, { n: '0' }, { n: '11' }, { n: '2', s: 'z' }, { n: '2', b: 'yes' }]) assert.ok(Object.keys(buildToolArguments(schema, bad).errors).length, JSON.stringify(bad));
// Pagination clamps.
const rows = Array.from({ length: 60 }, (_, i) => ({ i }));
assert.deepEqual([pageSlice(rows, 0).rows.length, pageSlice(rows, 0).pages, pageSlice(rows, 99).page, pageSlice(rows, -5).page, pageSlice([], 3).pages], [25, 3, 2, 0, 1]);
// Safe export: formula injection neutralised, quotes escaped, objects serialised.
assert.equal(safeCsvCell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
for (const lead of ['+1', '-1', '@a', '\tx']) assert.ok(safeCsvCell(lead).startsWith(`"'`), lead);
assert.equal(safeCsvCell(null), '""');
assert.equal(toSafeCsv([{ a: 1, b: '=1+1' }, { a: 2, c: { x: 1 } }]).split('\r\n')[0], '"a","b","c"');
assert.deepEqual(firstRowSet({ providers: [{ id: 1 }] })?.key, 'providers');
assert.equal(firstRowSet({ n: 1 }), null);
assert.match(apiUnavailableMessage(404), /not deployed/);
assert.match(apiUnavailableMessage(401), /expired/);
// Contracts on the shell and page.
const ws = readFileSync('src/components/ws/WsShell.tsx', 'utf8');
assert.ok(ws.includes("id: 'ai', label: 'AI', href: '/ws/ai'"));
assert.equal((ws.match(/\{ id: '/g) || []).length >= 8, true);
const page = readFileSync('src/pages/ws/ai.tsx', 'utf8');
assert.ok(page.includes('noindex') && page.includes('canOpenAiWorkspace'));
const ui = readFileSync('src/components/ws/ai/AiWorkspace.tsx', 'utf8');
assert.ok(!/localStorage|sessionStorage|caches\./.test(ui), 'tool results are never persisted client-side');
assert.ok(/role="alert"/.test(ui) && /role="status"/.test(ui) && /AbortController/.test(ui), 'error, loading and cancel states exist');
console.log('WS AI Workspace: view routing, role gate, schema forms, pagination, safe CSV and shell contracts passed.');
