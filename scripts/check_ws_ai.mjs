import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildToolArguments, canOpenAiWorkspace, canUseAiChat, providerStatusLabel, formatMicroUsd, approvalStatusLabel, firstSelectable, REQUEST_ID, WS_AI_VIEWS, apiErrorMessage, firstRowSet, pageSlice, resolveWsAiView, safeCsvCell, toSafeCsv, apiUnavailableMessage, nextPollDelay, applyChatStatus, CHAT_POLL_MIN_MS, CHAT_POLL_MAX_MS,
  filterTools, NO_TOOL_FILTER, healthLabel, filterExecutions, toJsonExport, treeEntries, probeLabel, approvalRoute, isPrimitiveArray, TREE_MAX_CHILDREN,
} from '../src/lib/wsAiAccess.ts';

// Views fall back to the Explorer; unknown values never select a hidden view.
assert.equal(resolveWsAiView(undefined), 'chat');
for (const v of WS_AI_VIEWS) assert.equal(resolveWsAiView(v.id), v.id);
assert.equal(resolveWsAiView('providers'), 'providers');
assert.equal(resolveWsAiView(['usage']), 'usage');
assert.equal(resolveWsAiView('admin'), 'chat');
// UI gate: staff roles only; Partner, unknown and loading are refused (the backend is the real gate).
for (const [role, loading, want] of [['Admin',false,true],['Operator',false,true],['Viewer',false,true],['Partner',false,false],['',false,false],['Admin',true,false],['admin',false,false]])
  assert.equal(canOpenAiWorkspace(role, loading), want, `${role}/${loading}`);
// Chat gate is a hint only (Admin/Operator); Viewer and Partner are refused server-side.
for (const [role, want] of [['Admin', true], ['Operator', true], ['Viewer', false], ['Partner', false], ['', false]]) assert.equal(canUseAiChat(role), want, role);
// Provider status never reads as healthy without a passed live probe.
assert.equal(providerStatusLabel('connected'), 'Verified (live probe passed)');
for (const st of ['configured', 'unverified', 'not_configured', 'failing', 'unknown', 'operational', '']) assert.ok(!/verified \(live/i.test(providerStatusLabel(st)) && !/operational|healthy|connected/i.test(providerStatusLabel(st)), st);
assert.equal(providerStatusLabel('configured'), 'Credential present, not verified');
assert.deepEqual([formatMicroUsd(0), formatMicroUsd(600), formatMicroUsd(2_500_000), formatMicroUsd(NaN)], ['$0.0', '$0.0006', '$2.50', '$0.00']);
assert.equal(approvalStatusLabel('pending'), 'Waiting for approval');
assert.equal(approvalStatusLabel('weird'), 'Unknown');
// Model choice comes only from server-reported selectable providers; nothing is hard-coded.
const prov = (id, selectable, models) => ({ id, name: id, status: 'x', detail: '', enabled: true, selectable, models, dataClasses: [] });
assert.equal(firstSelectable([prov('a', false, ['m1']), prov('b', true, [])]), null);
assert.deepEqual(firstSelectable([prov('a', false, ['m1']), prov('b', true, ['m2', 'm3'])]), { provider: 'b', model: 'm2' });
assert.ok(REQUEST_ID.test('abc-1234_X') && !REQUEST_ID.test('short') && !REQUEST_ID.test('has space 123'));
assert.equal(await apiErrorMessage({ status: 403, json: async () => ({ message: 'you are not on the approver list' }) }), 'Your role does not allow this. you are not on the approver list');
assert.equal(await apiErrorMessage({ status: 404, json: async () => ({ message: 'x' }) }).then(m => /not deployed/.test(m)), true);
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
// Chat polling: back-off grows with quiet polls, stays inside [min, max], ignores a hostile server hint.
assert.equal(nextPollDelay(0, 800), 800);
assert.ok(nextPollDelay(3, 800) > nextPollDelay(1, 800));
for (const [q, h] of [[0, 1], [50, 800], [-3, 800], [2, NaN], [2, undefined], [0, 10 ** 9]]) { const d = nextPollDelay(q, h); assert.ok(d >= CHAT_POLL_MIN_MS && d <= CHAT_POLL_MAX_MS, `${q}/${h}/${d}`); }
// Progressive text: deltas append, the final text replaces what was shown, a failed turn keeps what arrived.
assert.equal(applyChatStatus('He', { done: false, status: 'running', delta: 'llo' }), 'Hello');
assert.equal(applyChatStatus('Hel', { done: true, status: 'completed', delta: '', text: 'Hello' }), 'Hello');
assert.equal(applyChatStatus('Hel', { done: true, status: 'failed', delta: 'lo' }), 'Hello');
assert.equal(applyChatStatus('Hel', { done: true, status: 'cancelled', delta: '', text: 'Hel' }), 'Hel');
// Registry metadata: filters, health text, arrays of primitives, exports, bounded tree.
const T = (name, provider, risk, extra = {}) => ({ name, provider, risk, roles: [], permission: `perm ${name}`, needsApproval: risk !== 'read', needsMfa: false, aiSelectable: false, tenantScoped: false, inputSchema: { type: 'object', properties: {} }, ...extra });
const cat = [T('a.read', 'aws', 'read'), T('g.read', 'google', 'read'), T('g.write', 'google', 'write', { classification: 'write' }), T('old.tool', undefined, 'read')];
assert.deepEqual(filterTools(cat, { ...NO_TOOL_FILTER, provider: 'google' }).map(t => t.name), ['g.read', 'g.write']);
assert.deepEqual(filterTools(cat, { ...NO_TOOL_FILTER, classification: 'write' }).map(t => t.name), ['g.write']);
assert.deepEqual(filterTools(cat, { ...NO_TOOL_FILTER, risk: 'read', provider: 'wecare' }).map(t => t.name), ['old.tool']);
assert.deepEqual(filterTools(cat, { ...NO_TOOL_FILTER, query: ' PERM G.' }).map(t => t.name), ['g.read', 'g.write']);
assert.match(healthLabel({ healthStatus: 'unknown', lastSuccessAt: null }), /No recorded run/);
assert.match(healthLabel({ healthStatus: 'degraded', lastSuccessAt: null }), /never succeeded/);
assert.match(healthLabel({ healthStatus: 'ok', lastSuccessAt: 1800000000 }), /succeeded/);
assert.deepEqual(approvalRoute({ needsApproval: true }), { view: 'approvals' });
assert.equal(approvalRoute({ needsApproval: false }), null);
const arr = { type: 'object', properties: { ids: { type: 'array', items: { type: 'integer', minimum: 1 }, maxItems: 3 }, tags: { type: 'array', items: { type: 'string', enum: ['x', 'y'] } }, o: { type: 'array', items: { type: 'object' } } } };
assert.ok(isPrimitiveArray(arr.properties.ids) && !isPrimitiveArray(arr.properties.o));
assert.deepEqual(buildToolArguments(arr, { ids: '1, 2\n3' }), { args: { ids: [1, 2, 3] }, errors: {} });
assert.equal(buildToolArguments(arr, { ids: '1,2,3,4' }).errors.ids, 'At most 3 values');
assert.equal(buildToolArguments(arr, { ids: '1,0' }).errors.ids, 'At least 1');
assert.equal(buildToolArguments(arr, { tags: 'x,z' }).errors.tags, 'Choose an allowed value');
assert.ok(buildToolArguments(arr, { o: 'a' }).errors.o);
assert.equal(buildToolArguments({ type: 'object', properties: { s: { type: 'string', maxLength: 3 } } }, { s: 'abcd' }).errors.s, 'At most 3 characters');
const ex = [{ tool: 'a.read', outcome: 'ok', decision: 'allowed', risk: 'read', correlationId: 'c1' }, { tool: 'g.write', outcome: 'not_run', decision: 'denied', risk: 'write', correlationId: 'c2' }];
assert.equal(filterExecutions(ex, { query: '', outcome: 'ok', decision: '', risk: '' }).length, 1);
assert.equal(filterExecutions(ex, { query: 'C2', outcome: '', decision: 'denied', risk: 'write' }).length, 1);
assert.equal(filterExecutions(ex, { query: 'zz', outcome: '', decision: '', risk: '' }).length, 0);
assert.deepEqual(JSON.parse(toJsonExport({ a: [1] })), { a: [1] });
assert.ok(toJsonExport({ s: 'x'.repeat(100) }, 20).length === 20);
assert.equal(treeEntries(Array.from({ length: 500 }, (_, i) => i)).length, TREE_MAX_CHILDREN);
assert.deepEqual(treeEntries(5), []);
assert.equal(probeLabel({ provider: 'p', ok: true, fresh: false, at: 1, ageSeconds: 9 }), 'Passed, but stale');
assert.equal(probeLabel({ provider: 'p', ok: false, fresh: true, at: 1, ageSeconds: 9 }), 'Failed');
assert.ok(WS_AI_VIEWS.some(v => v.id === 'health'));
// Contracts on the shell and page.
const ws = readFileSync('src/components/ws/WsShell.tsx', 'utf8');
assert.ok(ws.includes("id: 'ai', label: 'AI', href: '/ws/ai'"));
assert.equal((ws.match(/\{ id: '/g) || []).length >= 8, true);
const page = readFileSync('src/pages/ws/ai.tsx', 'utf8');
assert.ok(page.includes('noindex') && page.includes('canOpenAiWorkspace'));
const ui = readFileSync('src/components/ws/ai/AiWorkspace.tsx', 'utf8');
const ui2 = ['AiChat', 'AiApprovals', 'aiApi', 'AiResult', 'AiExecutions', 'AiHealth'].map(n => readFileSync(`src/components/ws/ai/${n}.tsx`, 'utf8')).join('\n') + ui;
assert.ok(!/localStorage|sessionStorage|caches\.|indexedDB/.test(ui2), 'chat text and tool results are never persisted client-side');
assert.ok(/cache: 'no-store'/.test(readFileSync('src/components/ws/ai/aiApi.tsx', 'utf8')), 'API reads and writes opt out of HTTP caching');
assert.ok(!/dangerouslySetInnerHTML|innerHTML/.test(ui2), 'model output is rendered as text only');
const approvals = readFileSync('src/components/ws/ai/AiApprovals.tsx', 'utf8');
assert.ok(/role|ariaLabel/.test(approvals) && /useConfirm/.test(approvals), 'approval inbox is labelled and confirms before approving');
const settings = readFileSync('src/pages/ws/settings/index.tsx', 'utf8');
assert.ok(settings.includes("platformView==='ai-approvals' && <AiApprovals />"), 'approval inbox is part of Settings, not a parallel admin');
assert.ok(/aria-live="polite"/.test(readFileSync('src/components/ws/ai/AiChat.tsx', 'utf8')) && /role="log"/.test(readFileSync('src/components/ws/ai/AiChat.tsx', 'utf8')), 'chat log is announced');
assert.ok(/role="alert"/.test(ui) && /role="status"/.test(ui) && /AbortController/.test(ui), 'error, loading and cancel states exist');
const chatSrc = readFileSync('src/components/ws/ai/AiChat.tsx', 'utf8');
assert.ok(/\/ws-ai\/chat\/status\?requestId=/.test(chatSrc) && /nextPollDelay/.test(chatSrc) && /CHAT_POLL_GIVE_UP_MS/.test(chatSrc), 'chat polls the status route with back-off and a give-up limit');
assert.ok(/\/ws-ai\/chat\/cancel/.test(chatSrc) && !/ctl\.abort\(\);\s*await postJson\('\/ws-ai\/chat\/cancel/.test(chatSrc), 'cancel asks the server and keeps polling for the settled result');
console.log('WS AI Workspace: view routing, role gate, schema forms, pagination, safe CSV and shell contracts passed.');
