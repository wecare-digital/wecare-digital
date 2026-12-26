import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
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
const UI_FILES = ['AiWorkspace', 'AiExplorer', 'AiUsage', 'AiResult', 'AiExecutions', 'AiHealth'];
const ui = UI_FILES.map(n => readFileSync(`src/components/ws/ai/${n}.tsx`, 'utf8')).join('\n');
const ui2 = ['AiChat', 'AiApprovals', 'aiApi'].map(n => readFileSync(`src/components/ws/ai/${n}.tsx`, 'utf8')).join('\n') + ui;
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
// ---- MCP Explorer: schema-driven form, filters, error states, masking, exports, usage (all in src/lib/wsAiAccess.ts) ----
const X = await import('../src/lib/wsAiAccess.ts');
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
const ok = X.buildToolArguments(S, { name: 'abc', n: '3', r: '0.5', on: 'false', mode: 'b', lvl: '2', ids: '1\n2\r\n', tags: 'a\n\nb', obj: '{"k":1}', list: '[1,2]', any: '"s"' });
assert.deepEqual(ok, { args: { name: 'abc', n: 3, r: 0.5, on: false, mode: 'b', lvl: 2, ids: [1, 2], tags: ['a', 'b'], obj: { k: 1 }, list: [1, 2], any: 's' }, errors: {} });
assert.deepEqual(X.buildToolArguments(S, { name: 'abc' }).args, { name: 'abc' }, 'empty optional fields are omitted');
assert.equal(X.buildToolArguments(S, {}).errors.name, 'Required');
const bad = (raw) => X.buildToolArguments(S, { name: 'abc', ...raw }).errors;
for (const [raw, key] of [[{ name: 'A' }, 'name'], [{ name: 'abcdef' }, 'name'], [{ name: 'ab1' }, 'name'], [{ n: '1.5' }, 'n'], [{ n: '0' }, 'n'], [{ n: '10' }, 'n'], [{ r: '-1' }, 'r'], [{ on: 'yes' }, 'on'],
  [{ mode: 'z' }, 'mode'], [{ lvl: '3' }, 'lvl'], [{ ids: '1\n2\n3\n4' }, 'ids'], [{ ids: '1\nx' }, 'ids'], [{ ids: '0' }, 'ids'], [{ ids: '1\n1' }, 'ids'], [{ tags: 'long1' }, 'tags'],
  [{ obj: '[1]' }, 'obj'], [{ obj: '{bad' }, 'obj'], [{ list: '{}' }, 'list'], [{ any: '{' }, 'any'], [{ any: '"' + 'x'.repeat(X.MAX_JSON_FIELD_CHARS) + '"' }, 'any']]) assert.ok(bad(raw)[key], JSON.stringify(raw).slice(0, 60));
assert.deepEqual(X.buildToolArguments({ type: 'object', properties: { p: { type: 'string', pattern: '(' } } }, { p: 'z' }).args, { p: 'z' }, 'an unusable pattern is left to the server');
const T2 = (name, o = {}) => ({ name, risk: 'read', roles: ['Admin'], permission: 'does ' + name, needsApproval: false, needsMfa: false, ...o });
const tl = [T2('ws.a', { provider: 'aws', readOnly: true }), T2('ws.b', { provider: 'aws-secrets', needsMfa: true, risk: 'high' }), T2('ws.c', { readOnly: false, needsApproval: true, risk: 'high' })];
const nf = NO_TOOL_FILTER;
assert.deepEqual(filterTools(tl, { ...nf, approval: true }).map(t => t.name), ['ws.c']);
assert.deepEqual(filterTools(tl, { ...nf, mfa: true, risk: 'high' }).map(t => t.name), ['ws.b']);
assert.deepEqual(filterTools(tl, { ...nf, classification: 'read' }).map(t => t.name), ['ws.a']);
assert.deepEqual(X.distinct(['b', 'a', 'b', '', undefined]), ['a', 'b']);
// Error states: 401 / 403 / 429 / 503 read differently, reuse apiUnavailableMessage, and never claim a change happened.
const ce = (s, c, m) => X.classifyHttpError(s, c, m);
assert.equal(ce(401).kind, 'session_expired'); assert.equal(ce(401).text, apiUnavailableMessage(401)); assert.equal(ce(401, 'step_up_required').kind, 'step_up');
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
// Execution export: allow-listed columns only, secret-looking values scrubbed, formula-safe.
const exr = [
  { at: '2026-12-24T10:00:00Z', tool: 'ws.a', mode: 'direct', decision: 'allowed', outcome: 'ok', risk: 'read', correlationId: 'c-1', costMicroUsd: 5, argsSha256: 'h', token: 'AKIAABCDEFGHIJKLMNOP', secret: 's' },
  { at: '2026-12-24T11:00:00Z', tool: '=cmd()', mode: 'chat', decision: 'denied', outcome: 'error', risk: 'high', correlationId: 'c-2' },
  { at: '2026-12-24T12:00:00Z', tool: 'ws.c', mode: 'direct', decision: 'allowed', outcome: 'ok', risk: 'high', correlationId: 'c-3', detail: 'Bearer abcdefghijklmnop' }];
const clean = X.cleanExecutionRows(exr);
assert.equal(clean.length, 3); assert.deepEqual(Object.keys(clean[0]), [...X.EXPORT_COLUMNS]);
const blob = toJsonExport(clean) + toSafeCsv(clean);
assert.ok(!/argsSha256|AKIA|secret|abcdefghijklmnop|detail/.test(blob), 'no extra fields or secret-looking values reach an export');
const csv = toSafeCsv(clean).split('\r\n');
assert.equal(csv.length, 4); assert.equal(csv[0], '"at","tool","mode","decision","outcome","risk","costMicroUsd","correlationId"');
assert.ok(csv[2].includes(`"'=cmd()"`), 'formula guard in CSV');
// Usage and budget panels.
const un = X.normalizeUsage({ sampled: 3, scope: 'all', byModel: { m1: { calls: 2, costMicroUsd: 10 }, m2: { calls: 1, costMicroUsd: 90 } } });
assert.deepEqual([un.rows.map(r => r.model), un.sampled, un.scope, un.totalCostMicroUsd], [['m2', 'm1'], 3, 'all users', 100]);
assert.deepEqual(X.normalizeUsage(null).rows, []); assert.equal(X.normalizeUsage({ scope: 'own' }).scope, 'your own calls');
assert.deepEqual([X.budgetState(50, 100).state, X.budgetState(80, 100).state, X.budgetState(100, 100).state, X.budgetState(5, null).state, X.budgetState(5, 0).state], ['ok', 'near', 'over', 'no_limit', 'no_limit']);
assert.equal(X.budgetState(150, 100).percent, 150);
const bn = X.normalizeBudget({ own: { spentToday: 5, dailyLimit: 10 }, global: { spentToday: 1, dailyLimit: null, spentThisMonth: 9, monthlyLimit: 9 } });
assert.deepEqual(bn.map(b => [b.id, b.state]), [['own-day', 'ok'], ['global-day', 'no_limit'], ['global-month', 'over']]);
assert.deepEqual(X.normalizeBudget({ available: false }), []);
// One implementation per feature, and the Explorer contracts: shared UI primitives, 202 never auto-approved, results masked and never persisted.
const expl = readFileSync('src/components/ws/ai/AiExplorer.tsx', 'utf8');
const res = readFileSync('src/components/ws/ai/AiResult.tsx', 'utf8');
assert.ok(!/<table|<button/.test(ui2), 'shared Table and Button only');
assert.ok(/status === 202/.test(expl) && /view: 'approvals'/.test(expl) && !/approvals\/decide/.test(expl), '202 shows the pending state and links to Approvals; the Explorer never decides');
assert.ok(/'Idempotency-Key'/.test(expl) && /newId\(\)/.test(expl) && /buildToolArguments/.test(expl) && /buildFormFields/.test(expl));
assert.ok(/Untrusted output/.test(expl) && /server truncated/.test(res) && /Export JSON is turned off/.test(res) && /maskSensitive/.test(res) && /aria-pressed/.test(res), 'untrusted banner, truncation notices, masking and table/JSON toggle live in the one result component');
assert.ok(/AiResult/.test(expl) && !/ResultPreview/.test(expl), 'the Explorer renders the shared AiResult');
for (const gone of ['AiOps', 'download']) assert.ok(!existsSync(`src/components/ws/ai/${gone}.${gone === 'download' ? 'ts' : 'tsx'}`), `${gone} was folded into the shared components`);
assert.ok(!existsSync('src/lib/wsAiExplorer.ts'), 'helpers live only in wsAiAccess.ts');

// Google MCP connect: PKCE S256, fixed redirect, state binding, safe-to-verify filter. The page is an ordinary public OAuth client.
import { s256, redirectUri, authorizeUrl, parseCallback, isSafeToVerify, summarize, describeToolResult, randomToken, MCP_URL } from '../src/lib/googleMcpConnect.ts';
assert.equal(await s256('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM', 'RFC 7636 appendix B vector');
await assert.rejects(() => s256('short'));
assert.equal(redirectUri('https://wecare.digital'), 'https://wecare.digital/ws/ai/');
for (const o of ['http://localhost:3000', 'https://evil.example', 'https://wecare.digital.evil.example']) assert.throws(() => redirectUri(o), o);
const au = new URL(authorizeUrl({ clientId: 'c1', redirectUri: 'https://wecare.digital/ws/ai/', state: 'st', challenge: 'ch' }));
assert.equal(au.searchParams.get('code_challenge_method'), 'S256'); assert.equal(au.searchParams.get('resource'), MCP_URL); assert.equal(au.searchParams.get('response_type'), 'code');
assert.deepEqual(parseCallback({}, 'x'), { kind: 'none' });
assert.deepEqual(parseCallback({ code: 'a', state: 'x' }, 'x'), { kind: 'code', code: 'a' });
assert.equal(parseCallback({ code: 'a', state: 'y' }, 'x').kind, 'error', 'state mismatch is refused');
assert.equal(parseCallback({ code: 'a', state: 'x' }, null).kind, 'error', 'no stored state is refused');
assert.equal(parseCallback({ error: 'access_denied', state: 'x' }, 'x').kind, 'error');
assert.notEqual(randomToken(), randomToken());
assert.equal(isSafeToVerify({ name: 'gtm_list_containers' }), true);
assert.equal(isSafeToVerify({ name: 'gtm_revert_workspace', annotations: { readOnlyHint: false } }), false, 'server marker wins over a harmless-looking name');
assert.equal(isSafeToVerify({ name: 'gtm_list_accounts', annotations: { readOnlyHint: true } }), true);
assert.equal(isSafeToVerify({ name: 'gtm_get_entity', inputSchema: { required: ['id'] } }), false, 'tools with required arguments are never auto-run');
for (const n of ['gtm_create_entity', 'gtm_create_version', 'indexing_publish_url_updated', 'meta_campaign_set_status', 'sinch_rcs_send_text', 'conversion_send']) assert.equal(isSafeToVerify({ name: n }), false, n);
assert.deepEqual(summarize([{ name: 'a', outcome: 'ok', detail: '' }, { name: 'b', outcome: 'failed', detail: '' }, { name: 'c', outcome: 'skipped', detail: '' }]), { ok: 1, failed: 1, skipped: 1, total: 3 });
assert.equal(describeToolResult({ isError: true, content: [{ type: 'text', text: 'Reconnect the connector\nsecret line' }] }).detail, 'Reconnect the connector');
assert.equal(describeToolResult({ content: [{ type: 'text', text: '{"token":"abc"}' }] }).detail, 'Returned data', 'tool output is never echoed on success');
const conn = readFileSync(new URL('../src/components/ws/ai/AiConnections.tsx', import.meta.url), 'utf8');
assert.ok(/code_verifier/.test(conn) && /memoryToken = t/.test(conn) && !/Storage\.setItem\([^)]*TOKEN/.test(conn), 'the access token lives in memory only, never in browser storage');
assert.ok(/sensitivity === 'customer'/.test(conn), 'workspace verify never pulls customer data in bulk');
assert.ok(!/refresh_token/.test(conn.replace(/grant_types: \['authorization_code', 'refresh_token'\]/, '')), 'the browser never stores a refresh token');

// Verify-all chains arguments from earlier results instead of skipping every tool that needs input.
import { planArguments, updateContext, dateWindow } from '../src/lib/googleMcpConnect.ts';
const NOW = new Date('2026-12-24T12:00:00Z');
assert.deepEqual(dateWindow(NOW), { start: '2026-12-17', end: '2026-12-23' });
let cx = {};
cx = updateContext('ga4_list_properties', '{"accountSummaries":[{"propertySummaries":[{"property":"properties/123456789"}]}]}', cx);
cx = updateContext('gsc_list_sites', '{"siteEntry":[{"siteUrl":"sc-domain:wecare.digital"}]}', cx);
assert.equal(updateContext('gsc_list_sites', '{"siteEntry":[{"siteUrl":"android-app://com.wecare.digital/"},{"siteUrl":"https://other.example/"},{"siteUrl":"https://wecare.digital/"}]}', {}).gscSite, 'https://wecare.digital/', 'skips unsupported app properties and prefers wecare.digital');
assert.equal(updateContext('gsc_list_sites', '{"siteEntry":[{"siteUrl":"android-app://com.wecare.digital/"}]}', {}).gscSite, undefined, 'returns undefined when no valid web or domain property exists');
assert.equal(updateContext('gsc_list_sites', '{"siteEntry":[{"siteUrl":"https://example.com/"}]}', {}).gscSite, 'https://example.com/', 'falls back to first valid web property');
cx = updateContext('ads_list_customers', '{"resourceNames":["customers/1234567890"]}', cx);
cx = updateContext('gtm_list_containers', '[{"path":"accounts/9/containers/1","usageContext":["server"]},{"path":"accounts/9/containers/2","usageContext":["web"]}]', cx);
cx = updateContext('gtm_list_workspaces', '[{"path":"accounts/9/containers/2/workspaces/3"}]', cx);
cx = updateContext('gtm_list_entities', '{"items":[{"tagId":"42","name":"x"}]}', cx);
assert.deepEqual(cx, { gaProperty: '123456789', gscSite: 'sc-domain:wecare.digital', adsCustomer: '1234567890', gtmContainer: 'accounts/9/containers/2', gtmWorkspace: 'accounts/9/containers/2/workspaces/3', entityId: '42' });
assert.deepEqual(planArguments({ name: 'ga4_run_report', inputSchema: { required: ['property_id'] } }, cx, NOW), { args: { property_id: '123456789', start_date: '2026-12-17', end_date: '2026-12-23', metrics: ['sessions'], limit: 1 } });
assert.deepEqual(planArguments({ name: 'gtm_get_entity', inputSchema: { required: ['id'] } }, cx, NOW), { args: { workspace_path: cx.gtmWorkspace, kind: 'tags', id: '42' } });
assert.deepEqual(planArguments({ name: 'schema_audit_url', inputSchema: { required: ['url'] } }, {}, NOW), { args: { url: 'https://wecare.digital/' } });
assert.ok('skip' in planArguments({ name: 'ga4_run_report' }, {}, NOW), 'no property means a stated skip, not a guess');
assert.ok('skip' in planArguments({ name: 'gtm_create_entity', inputSchema: { required: ['x'] } }, cx, NOW), 'writes are never run');
assert.ok('skip' in planArguments({ name: 'unknown_tool', inputSchema: { required: ['x'] } }, cx, NOW));
assert.ok(/SELECT customer\.id FROM customer LIMIT 1/.test(JSON.stringify(planArguments({ name: 'ads_search' }, cx, NOW))), 'Ads uses a read-only GAQL query');

// Workspace verify chains Meta ids from earlier hub results; payment/call tools are never given invented ids.
import { updateWsContext, planWsArguments, orderForVerify } from '../src/lib/googleMcpConnect.ts';
let wc = {};
wc = updateWsContext('hub.meta_businesses', { count: 2, rows: [{ id: '1', verification_status: null }, { id: '2', verification_status: 'verified' }] }, wc);
wc = updateWsContext('hub.meta_allowed_assets', { ad_accounts: ['act_506155527842845'], wabas: ['111'] }, wc);
wc = updateWsContext('hub.meta_business_assets', { owned_pages: { rows: [{ id: 'p1' }] }, owned_instagram_accounts: { rows: [{ id: 'ig1' }] }, owned_pixels: { rows: [{ id: 'px1' }] }, owned_product_catalogs: { rows: [{ id: 'c1' }] } }, wc);
assert.deepEqual(wc, { businessId: '2', adAccount: 'act_506155527842845', wabaId: '111', pageId: 'p1', igId: 'ig1', pixelId: 'px1', catalogId: 'c1' });
assert.deepEqual(planWsArguments({ name: 'hub.meta_business_assets', inputSchema: { required: ['business_id'] } }, wc, NOW), { args: { business_id: '2' } });
assert.deepEqual(planWsArguments({ name: 'hub.meta_insights', inputSchema: { required: ['ad_account_id'] } }, wc, NOW), { args: { ad_account_id: 'act_506155527842845', since: '2026-12-17', until: '2026-12-23' } });
assert.deepEqual(planWsArguments({ name: 'hub.meta_waba_templates', inputSchema: { required: ['waba_id'] } }, wc, NOW), { args: { waba_id: '111' } });
assert.ok('skip' in planWsArguments({ name: 'hub.meta_pixel_stats', inputSchema: { required: ['pixel_id'] } }, {}, NOW));
assert.ok('skip' in planWsArguments({ name: 'hub.sinch_rcs_message_status', inputSchema: { required: ['message_id'] } }, wc, NOW), 'no invented message id');
assert.ok('skip' in planWsArguments({ name: 'hub.conversion_reconcile_captured', inputSchema: { required: ['claims'] } }, wc, NOW));
assert.deepEqual(planWsArguments({ name: 'ws.ai_usage_summary' }, {}, NOW), { args: {} });
assert.deepEqual(updateWsContext('hub.maps_places_search', { places: [{ id: 'ChIJx' }] }, {}), { placeId: 'ChIJx' });
assert.deepEqual(planWsArguments({ name: 'hub.maps_place_details', inputSchema: { required: ['place_id'] } }, { placeId: 'ChIJx' }, NOW), { args: { place_id: 'ChIJx' } });
assert.deepEqual(planWsArguments({ name: 'hub.maps_pollen_forecast', inputSchema: { required: ['latitude'] } }, {}, NOW), { args: { latitude: 51.5072, longitude: -0.1276 } });
assert.deepEqual(orderForVerify([{ name: 'hub.meta_pixel_stats' }, { name: 'hub.meta_business_assets' }, { name: 'hub.meta_businesses' }]).map(t => t.name), ['hub.meta_businesses', 'hub.meta_business_assets', 'hub.meta_pixel_stats']);

// All-connections panel: every workspace integration is a verify group; Google services tools get chained inputs.
import { WS_GROUPS, toolsInGroup, groupState } from '../src/lib/googleMcpConnect.ts';
for (const id of ['meta-ads', 'instagram', 'facebook-pages', 'meta-catalogs', 'meta-pixel', 'whatsapp', 'maps', 'bing', 'amadeus', 'seo', 'github', 'gitlab', 'aws', 'workspace', 'payments', 'openai-ads'])
  assert.ok(WS_GROUPS.some(g => g.id === id), id);
assert.deepEqual(toolsInGroup(WS_GROUPS.find(g => g.id === 'whatsapp'), [{ name: 'hub.meta_waba_templates' }, { name: 'hub.meta_allowed_assets' }, { name: 'hub.maps_geocode' }]).map(t => t.name), ['hub.meta_waba_templates', 'hub.meta_allowed_assets']);
assert.equal(groupState([]), 'not-run');
assert.equal(groupState([{ name: 'a', outcome: 'ok', detail: '' }, { name: 'b', outcome: 'skipped', detail: '' }]), 'connected');
assert.equal(groupState([{ name: 'a', outcome: 'ok', detail: '' }, { name: 'b', outcome: 'failed', detail: '' }]), 'partial');
assert.equal(groupState([{ name: 'b', outcome: 'failed', detail: '' }]), 'failing');
let gc = updateContext('bigquery_list_datasets', '{"datasets":[{"datasetId":"wecare_ds","location":"US"}]}', {});
gc = updateContext('bigquery_list_tables', '{"tables":[{"tableId":"events_1"}]}', gc);
gc = updateContext('merchant_list_accounts', '{"accounts":[{"name":"accounts/123456","accountId":"123456"}]}', gc);
assert.deepEqual(planArguments({ name: 'bigquery_table_schema', inputSchema: { required: ['dataset_id'] } }, gc, NOW), { args: { dataset_id: 'wecare_ds', table_id: 'events_1' } });
assert.deepEqual(planArguments({ name: 'merchant_list_products', inputSchema: { required: ['account_id'] } }, gc, NOW), { args: { account_id: '123456' } });
assert.deepEqual(planArguments({ name: 'bigquery_query', inputSchema: { required: ['sql'] } }, gc, NOW), { args: { sql: 'SELECT 1 AS ok', dry_run_only: true } });
assert.ok('skip' in planArguments({ name: 'gbp_list_locations', inputSchema: { required: ['account_id'] } }, {}, NOW));
assert.ok('skip' in planArguments({ name: 'indexing_publish_url_updated', inputSchema: { required: ['url'] } }, gc, NOW), 'writes never run');
console.log('WS AI Workspace: view routing, role gate, schema forms, pagination, safe CSV and shell contracts passed.');
