import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildToolArguments, canOpenAiWorkspace, canUseAiChat, providerStatusLabel, formatMicroUsd, approvalStatusLabel, firstSelectable, REQUEST_ID, WS_AI_VIEWS, apiErrorMessage, firstRowSet, pageSlice, resolveWsAiView, safeCsvCell, toSafeCsv, apiUnavailableMessage, nextPollDelay, applyChatStatus, CHAT_POLL_MIN_MS, CHAT_POLL_MAX_MS,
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
// Contracts on the shell and page.
const ws = readFileSync('src/components/ws/WsShell.tsx', 'utf8');
assert.ok(ws.includes("id: 'ai', label: 'AI', href: '/ws/ai'"));
assert.equal((ws.match(/\{ id: '/g) || []).length >= 8, true);
const page = readFileSync('src/pages/ws/ai.tsx', 'utf8');
assert.ok(page.includes('noindex') && page.includes('canOpenAiWorkspace'));
const ui = ['AiWorkspace', 'AiExplorer', 'AiOps'].map(n => readFileSync(`src/components/ws/ai/${n}.tsx`, 'utf8')).join('\n');
const ui2 = ['AiChat', 'AiApprovals', 'aiApi'].map(n => readFileSync(`src/components/ws/ai/${n}.tsx`, 'utf8')).join('\n') + ui + readFileSync('src/components/ws/ai/download.ts', 'utf8');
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
// ---- MCP Explorer: schema-driven form, filters, health, errors, exports (src/lib/wsAiExplorer.ts) ----
const X = await import('../src/lib/wsAiExplorer.ts');
const kinds = Object.fromEntries(X.buildFormFields({ type: 'object', required: ['a'], properties: {
  a: { type: 'string' }, b: { type: 'string', enum: ['x', 'y'] }, c: { type: 'integer' }, d: { type: 'number' }, e: { type: 'boolean' },
  f: { type: 'array', items: { type: 'string' } }, g: { type: 'object' }, h: { type: 'array', items: { type: 'object' } }, i: {}, j: { type: ['string', 'null'] }, k: { type: 'integer', enum: [1, 2] } } }).map(f => [f.key, f.kind]));
assert.deepEqual(kinds, { a: 'string', b: 'enum', c: 'integer', d: 'number', e: 'boolean', f: 'array', g: 'json', h: 'json', i: 'json', j: 'string', k: 'enum' });
assert.equal(X.buildFormFields({ type: 'object', required: ['a'], properties: { a: { type: 'string' } } })[0].required, true);
assert.deepEqual(X.buildFormFields(undefined), []);
const S = { type: 'object', required: ['name'], properties: {
  name: { type: 'string', minLength: 2, maxLength: 5, pattern: '^[a-z]+$' }, n: { type: 'integer', minimum: 1, maximum: 9 }, r: { type: 'number', minimum: 0 },
  on: { type: 'boolean' }, mode: { type: 'string', enum: ['a', 'b'] }, lvl: { type: 'integer', enum: [1, 2] },
  ids: { type: 'array', minItems: 1, maxItems: 3, uniqueItems: true, items: { type: 'integer', minimum: 1 } }, tags: { type: 'array', items: { type: 'string', maxLength: 3 } },
  obj: { type: 'object' }, list: { type: 'array' }, any: {} } };
const ok = X.buildFormArguments(S, { name: 'abc', n: '3', r: '0.5', on: 'false', mode: 'b', lvl: '2', ids: '1\n2\r\n', tags: 'a\n\nb', obj: '{"k":1}', list: '[1,2]', any: '"s"' });
assert.deepEqual(ok, { args: { name: 'abc', n: 3, r: 0.5, on: false, mode: 'b', lvl: 2, ids: [1, 2], tags: ['a', 'b'], obj: { k: 1 }, list: [1, 2], any: 's' }, errors: {} });
assert.deepEqual(X.buildFormArguments(S, { name: 'abc' }).args, { name: 'abc' }, 'empty optional fields are omitted');
assert.equal(X.buildFormArguments(S, {}).errors.name, 'Required');
const bad = (raw) => X.buildFormArguments(S, { name: 'abc', ...raw }).errors;
for (const [raw, key] of [[{ name: 'A' }, 'name'], [{ name: 'abcdef' }, 'name'], [{ name: 'ab1' }, 'name'], [{ n: '1.5' }, 'n'], [{ n: '0' }, 'n'], [{ n: '10' }, 'n'], [{ r: '-1' }, 'r'], [{ on: 'yes' }, 'on'],
  [{ mode: 'z' }, 'mode'], [{ lvl: '3' }, 'lvl'], [{ ids: '1\n2\n3\n4' }, 'ids'], [{ ids: '1\nx' }, 'ids'], [{ ids: '0' }, 'ids'], [{ ids: '1\n1' }, 'ids'], [{ tags: 'long1' }, 'tags'],
  [{ obj: '[1]' }, 'obj'], [{ obj: '{bad' }, 'obj'], [{ list: '{}' }, 'list'], [{ any: '{' }, 'any'], [{ any: '"' + 'x'.repeat(X.MAX_JSON_FIELD_CHARS) + '"' }, 'any']]) assert.ok(bad(raw)[key], JSON.stringify(raw).slice(0, 60));
assert.match(bad({ ids: '1\nx' }).ids, /^Line 2/);
assert.deepEqual(X.buildFormArguments({ type: 'object', properties: { p: { type: 'string', pattern: '(' } } }, { p: 'z' }).args, { p: 'z' }, 'an unusable pattern is left to the server');
const k1 = X.newIdempotencyKey(), k2 = X.newIdempotencyKey();
assert.ok(REQUEST_ID.test(k1) && k1 !== k2, 'Idempotency-Key is unique and passes the API key format');
const T = (name, o = {}) => ({ name, risk: 'read', roles: ['Admin'], permission: 'does ' + name, needsApproval: false, needsMfa: false, ...o });
const tl = [T('ws.a', { provider: 'aws', readOnly: true }), T('ws.b', { provider: 'aws-secrets', needsMfa: true, risk: 'high' }), T('ws.c', { readOnly: false, needsApproval: true, risk: 'high' })];
const nf = X.NO_TOOL_FILTERS;
assert.equal(X.filterTools(tl, nf).length, 3);
assert.deepEqual(X.filterTools(tl, { ...nf, query: 'WS.B' }).map(t => t.name), ['ws.b']);
assert.deepEqual(X.filterTools(tl, { ...nf, provider: 'aws' }).map(t => t.name), ['ws.a']);
assert.deepEqual(X.filterTools(tl, { ...nf, provider: 'wecare' }).map(t => t.name), ['ws.c']);
assert.deepEqual(X.filterTools(tl, { ...nf, risk: 'high' }).map(t => t.name), ['ws.b', 'ws.c']);
assert.deepEqual(X.filterTools(tl, { ...nf, access: 'write' }).map(t => t.name), ['ws.c']);
assert.deepEqual(X.filterTools(tl, { ...nf, access: 'read' }).map(t => t.name), ['ws.a', 'ws.b']);
assert.deepEqual(X.filterTools(tl, { ...nf, approval: true }).map(t => t.name), ['ws.c']);
assert.deepEqual(X.filterTools(tl, { ...nf, mfa: true, risk: 'high' }).map(t => t.name), ['ws.b']);
assert.deepEqual(X.distinct(['b', 'a', 'b', '', undefined, null]), ['a', 'b']);
// Health: only a recorded passing probe reads as healthy; a credential or stale probe never does.
const hx = X.buildHealthIndex([{ id: 'p1', status: 'connected' }, { id: 'p2', status: 'configured' }, { id: 'p3', status: 'failing' }, { id: 'p4', status: 'weird' }],
  [{ provider: 'p5', ok: true, at: 5, fresh: true, latencyMs: 90 }, { provider: 'p1', ok: true, at: 1, fresh: false }, { provider: 'p6', ok: false, at: 1, fresh: true }]);
assert.deepEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6'].map(i => hx[i].state), ['stale', 'unverified', 'failing', 'unverified', 'verified', 'failing']);
assert.equal(X.toolHealth({ provider: 'p5' }, hx).latencyMs, 90);
assert.equal(X.toolHealth({ provider: 'nope' }, hx), null);
assert.equal(X.toolHealth({}, hx), null);
// Error states: 401 / 403 / 429 / 503 read differently and never claim a change happened.
const ce = (s, c, m) => X.classifyHttpError(s, c, m);
assert.equal(ce(401).kind, 'session_expired'); assert.equal(ce(401, 'step_up_required').kind, 'step_up');
assert.equal(ce(403).kind, 'forbidden'); assert.equal(ce(403, 'mfa_required').kind, 'mfa');
assert.equal(ce(429, 'rate_limited').kind, 'rate_limited'); assert.equal(ce(429).retryable, true);
const e503 = ce(503, 'store_unavailable', 'Workspace storage could not be read (AccessDeniedException).');
assert.equal(e503.kind, 'unavailable'); assert.equal(e503.title, 'Workspace storage unavailable'); assert.match(e503.text, /Nothing was changed/); assert.match(e503.text, /AccessDeniedException/); assert.equal(e503.retryable, true);
assert.equal(new Set([401, 403, 429, 503].map(s => ce(s).title)).size, 4);
assert.equal(ce(404).kind, 'not_found'); assert.equal(ce(500).retryable, true); assert.ok(ce(503, 'x', 'm'.repeat(999)).text.length < 600);
assert.match(apiUnavailableMessage(503), /unavailable/);
// Untrusted output is masked before it is shown or exported.
const masked = X.maskSensitive({ id: 1, apiKey: 'k', nested: { password: 'p', token: '', list: [{ client_secret: 's' }] }, note: 'use Bearer abcdefghijklmnop and AKIAABCDEFGHIJKLMNOP now' });
assert.equal(masked.apiKey, X.HIDDEN); assert.equal(masked.nested.password, X.HIDDEN); assert.equal(masked.nested.token, ''); assert.equal(masked.nested.list[0].client_secret, X.HIDDEN);
assert.ok(!/abcdefghijklmnop|AKIAABCDEFGHIJKLMNOP/.test(masked.note) && masked.id === 1);
assert.equal(X.scrubText('eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.sig'), X.HIDDEN);
const pv = X.previewJson({ a: 'x'.repeat(50) }, 20);
assert.equal(pv.clipped, true); assert.equal(pv.text.length, 20); assert.ok(pv.totalChars > 20);
assert.equal(X.previewJson({ a: 1 }).clipped, false); assert.equal(X.previewJson(undefined).text, 'null');
// History filters and export: allow-listed columns only, formula-safe, built from rows already in memory.
const ex = [
  { at: '2026-12-24T10:00:00Z', tool: 'ws.a', mode: 'direct', decision: 'allowed', outcome: 'ok', risk: 'read', correlationId: 'c-1', costMicroUsd: 5, argsSha256: 'h', token: 'AKIAABCDEFGHIJKLMNOP', secret: 's' },
  { at: '2026-12-24T11:00:00Z', tool: '=cmd()', mode: 'chat', decision: 'denied', outcome: 'error', risk: 'high', correlationId: 'c-2' },
  { at: '2026-12-24T12:00:00Z', tool: 'ws.c', mode: 'direct', decision: 'allowed', outcome: 'ok', risk: 'high', correlationId: 'c-3', detail: 'Bearer abcdefghijklmnop' }];
const xf = X.NO_EXEC_FILTERS;
assert.equal(X.filterExecutions(ex, xf).length, 3);
assert.deepEqual(X.filterExecutions(ex, { ...xf, outcome: 'ok' }).map(r => r.correlationId), ['c-1', 'c-3']);
assert.deepEqual(X.filterExecutions(ex, { ...xf, decision: 'denied' }).map(r => r.correlationId), ['c-2']);
assert.deepEqual(X.filterExecutions(ex, { ...xf, risk: 'high', mode: 'direct' }).map(r => r.correlationId), ['c-3']);
assert.deepEqual(X.filterExecutions(ex, { ...xf, query: 'C-2' }).map(r => r.correlationId), ['c-2']);
const json = JSON.parse(X.executionsToJson(ex));
assert.equal(json.length, 3); assert.deepEqual(Object.keys(json[0]), [...X.EXPORT_COLUMNS]);
const blob = X.executionsToJson(ex) + X.executionsToCsv(ex);
assert.ok(!/argsSha256|AKIA|secret|abcdefghijklmnop|detail/.test(blob), 'no extra fields or secret-looking values reach an export');
const csv = X.executionsToCsv(ex).split('\r\n');
assert.equal(csv.length, 4); assert.equal(csv[0], '"at","tool","mode","decision","outcome","risk","costMicroUsd","correlationId"');
assert.ok(csv[2].includes(`"'=cmd()"`), 'formula guard in CSV'); assert.equal(X.executionsToCsv([]).split('\r\n').length, 1);
// Usage and budget panels.
const un = X.normalizeUsage({ sampled: 3, scope: 'all', byModel: { m1: { calls: 2, costMicroUsd: 10 }, m2: { calls: 1, costMicroUsd: 90 } } });
assert.deepEqual([un.rows.map(r => r.model), un.sampled, un.scope, un.totalCostMicroUsd], [['m2', 'm1'], 3, 'all users', 100]);
assert.deepEqual(X.normalizeUsage(null).rows, []); assert.equal(X.normalizeUsage({ scope: 'own' }).scope, 'your own calls');
assert.deepEqual([X.budgetState(50, 100).state, X.budgetState(80, 100).state, X.budgetState(100, 100).state, X.budgetState(5, null).state, X.budgetState(5, 0).state], ['ok', 'near', 'over', 'no_limit', 'no_limit']);
assert.equal(X.budgetState(150, 100).percent, 150);
const bn = X.normalizeBudget({ own: { spentToday: 5, dailyLimit: 10 }, global: { spentToday: 1, dailyLimit: null, spentThisMonth: 9, monthlyLimit: 9 } });
assert.deepEqual(bn.map(b => [b.id, b.state]), [['own-day', 'ok'], ['global-day', 'no_limit'], ['global-month', 'over']]);
assert.deepEqual(X.normalizeBudget({ available: false }), []);
// Explorer contracts: shared UI primitives only, one Idempotency-Key per run, 202 never auto-approved, results never persisted.
const expl = readFileSync('src/components/ws/ai/AiExplorer.tsx', 'utf8');
assert.ok(!/<table|<button/.test(ui2), 'shared Table and Button only');
assert.ok(/status === 202/.test(expl) && /view: 'approvals'/.test(expl) && !/approvals\/decide/.test(expl), '202 shows the pending state and links to Approvals; the Explorer never decides');
assert.ok(/'Idempotency-Key'/.test(expl) && /newIdempotencyKey/.test(expl));
assert.ok(/Untrusted output/.test(expl) && /server truncated/.test(expl) && /Display shortened/.test(expl), 'untrusted banner and both truncation indicators');
console.log('WS AI Workspace: view routing, role gate, schema forms, pagination, safe CSV and shell contracts passed.');
