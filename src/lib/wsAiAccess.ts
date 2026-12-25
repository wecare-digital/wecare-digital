/** Pure helpers for the /ws/ai workspace. No network, no React, so they run in the Node contract checks. */
export type WsAiView = 'chat' | 'tools' | 'executions' | 'approvals' | 'providers' | 'usage' | 'health' | 'connections';
export const WS_AI_VIEWS: ReadonlyArray<{ id: WsAiView; label: string }> = [
  { id: 'chat', label: 'Chat' },
  { id: 'tools', label: 'MCP Explorer' },
  { id: 'executions', label: 'Execution history' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'providers', label: 'Model providers' },
  { id: 'usage', label: 'Usage and audit' },
  { id: 'health', label: 'Integration health' },
  { id: 'connections', label: 'MCP connections' },
];
export function resolveWsAiView(raw: string | string[] | undefined): WsAiView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return WS_AI_VIEWS.some(x => x.id === v) ? (v as WsAiView) : 'chat';
}
/** UI hint only: the API refuses Viewer and Partner chat regardless of what the browser shows. */
export function canUseAiChat(role: string): boolean { return role === 'Admin' || role === 'Operator'; }
/** Only a recorded successful live probe reads as verified. A stored secret never does. */
export function providerStatusLabel(status: string): string {
  switch (status) {
    case 'connected': return 'Verified (live probe passed)';
    case 'configured': return 'Credential present, not verified';
    case 'unverified': return 'Not verified';
    case 'not_configured': return 'Not configured';
    case 'failing': return 'Failing';
    default: return 'Unknown';
  }
}
export function formatMicroUsd(micro: number | null | undefined): string {
  const n = Number(micro ?? 0);
  if (!Number.isFinite(n)) return '$0.00';
  return n < 10_000 ? `$${(n / 1_000_000).toFixed(6).replace(/0+$/, '').replace(/\.$/, '.0')}` : `$${(n / 1_000_000).toFixed(2)}`;
}
export function approvalStatusLabel(status: string): string {
  return ({ pending: 'Waiting for approval', approved: 'Approved, not yet run', rejected: 'Rejected', consumed: 'Approved and used', expired: 'Expired' } as Record<string, string>)[status] ?? 'Unknown';
}
export const REQUEST_ID = /^[A-Za-z0-9_-]{8,64}$/;
export const MAX_CHAT_CHARS = 8000;
/** One poll of GET /ws-ai/chat/status. `delta` is the text after the offset the client sent; `text` is the final text. */
export interface ChatTurnStatus {
  requestId: string; status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled'; done: boolean; offset: number; delta: string; text?: string;
  conversationId?: string | null; saved?: boolean | null; error?: string | null; errorMessage?: string | null; model?: string | null;
  inputTokens?: number; outputTokens?: number; costMicroUsd?: number; pollAfterMs?: number; toolsUsed?: string[];
}
export const CHAT_POLL_MIN_MS = 500;
export const CHAT_POLL_MAX_MS = 3000;
export const CHAT_POLL_GIVE_UP_MS = 6 * 60 * 1000;
/** Back-off between polls: the server hint, stretched by 1.25x after each poll that brought no new text, capped. */
export function nextPollDelay(quietPolls: number, hintMs?: number): number {
  const base = Math.min(CHAT_POLL_MAX_MS, Math.max(CHAT_POLL_MIN_MS, Number.isFinite(hintMs) ? (hintMs as number) : 800));
  return Math.min(CHAT_POLL_MAX_MS, Math.round(base * Math.pow(1.25, Math.max(0, Math.min(quietPolls, 12)))));
}
/** Text to show after a poll: the final text when the turn is done and succeeded, else what is shown plus the new delta. */
export function applyChatStatus(shown: string, s: Pick<ChatTurnStatus, 'done' | 'status' | 'delta' | 'text'>): string {
  if (s.done && typeof s.text === 'string') return s.text;
  return shown + (s.delta || '');
}
export interface ModelProvider { id: string; name: string; status: string; detail: string; enabled: boolean; selectable: boolean; models: string[]; dataClasses: string[] }
/** Pick the first selectable provider/model, or null when none is available (no guessing a model name). */
export function firstSelectable(providers: ReadonlyArray<ModelProvider>): { provider: string; model: string } | null {
  const p = providers.find(x => x.selectable && x.models.length > 0);
  return p ? { provider: p.id, model: p.models[0] } : null;
}
/** UI gate only. The backend re-checks role, MFA, tenant and tool grants on every call. */
export function canOpenAiWorkspace(role: string, loading: boolean): boolean {
  return !loading && (role === 'Admin' || role === 'Operator' || role === 'Viewer');
}

export interface JsonSchemaProp {
  type?: string | string[]; enum?: unknown[]; description?: string; minimum?: number; maximum?: number;
  minLength?: number; maxLength?: number; pattern?: string; minItems?: number; maxItems?: number; uniqueItems?: boolean; items?: JsonSchemaProp;
}
export interface ToolSchema { type: 'object'; properties: Record<string, JsonSchemaProp>; required?: string[] }
export interface AiTool {
  name: string; risk: string; roles: string[]; permission: string;
  needsApproval: boolean; needsMfa: boolean; aiSelectable: boolean; tenantScoped: boolean; inputSchema: ToolSchema;
  provider?: string; version?: string; readOnly?: boolean; timeoutSeconds?: number; ratePerMinute?: number; costClass?: string;
  idempotencyRequired?: boolean; sensitivity?: string; audited?: boolean;
  // Unified registry metadata (older API versions omit these; every reader below has a fallback).
  id?: string; classification?: 'read' | 'write'; outputSchema?: Record<string, unknown>; credentialLocator?: string;
  requiredPermissions?: string[]; healthStatus?: 'ok' | 'degraded' | 'unknown'; lastSuccessAt?: number | null; lastErrorAt?: number | null;
  correlation?: { resultField: string; requestHeader: string };
}
export const ARRAY_DEFAULT_MAX_ITEMS = 50;
export const MAX_JSON_FIELD_CHARS = 20_000;
/** `["string","null"]` reads as string. Several real types read as unknown (undefined), which gets the JSON editor. */
function primaryType(t: string | string[] | undefined): string | undefined {
  if (Array.isArray(t)) { const rest = t.filter(x => x !== 'null'); return rest.length === 1 ? rest[0] : undefined; }
  return t;
}
const SCALAR_TYPES = ['string', 'integer', 'number', 'boolean'];
/** Typed value for one primitive schema type, or an error text. Shared by scalar and array items. */
function parsePrimitive(spec: JsonSchemaProp, text: string): { value?: unknown; error?: string } {
  const t = primaryType(spec.type);
  if (Array.isArray(spec.enum) && spec.enum.length) {
    const hit = spec.enum.find(e => String(e) === text);
    return hit === undefined ? { error: 'Choose an allowed value' } : { value: hit };
  }
  if (t === 'integer' || t === 'number') {
    const n = Number(text);
    if (!Number.isFinite(n) || (t === 'integer' && !Number.isInteger(n))) return { error: 'Enter a number' };
    if (spec.minimum !== undefined && n < spec.minimum) return { error: `At least ${spec.minimum}` };
    if (spec.maximum !== undefined && n > spec.maximum) return { error: `At most ${spec.maximum}` };
    return { value: n };
  }
  if (t === 'boolean') return text === 'true' || text === 'false' ? { value: text === 'true' } : { error: 'Choose true or false' };
  if (spec.minLength !== undefined && text.length < spec.minLength) return { error: `At least ${spec.minLength} characters` };
  if (spec.maxLength !== undefined && text.length > spec.maxLength) return { error: `At most ${spec.maxLength} characters` };
  if (spec.pattern) {
    let re: RegExp | null = null;
    try { re = new RegExp(spec.pattern); } catch { re = null; }   // an unusable pattern is left to the server, which always validates
    if (re && !re.test(text)) return { error: 'Does not match the required format' };
  }
  return { value: text };
}
/** True when the field is an array of primitives (entered one value per line or comma separated). */
export const isPrimitiveArray = (p: JsonSchemaProp): boolean => primaryType(p.type) === 'array' && !!p.items && SCALAR_TYPES.includes(primaryType(p.items.type) ?? '');
export type FieldKind = 'string' | 'enum' | 'integer' | 'number' | 'boolean' | 'array' | 'json';
export interface FormField { key: string; kind: FieldKind; required: boolean; description: string; options: string[]; hint: string; multiline: boolean }
/** Which control a property gets. Anything the form cannot express safely falls back to a validated JSON editor. */
export function fieldKind(prop: JsonSchemaProp): FieldKind {
  if (Array.isArray(prop.enum) && prop.enum.length && prop.enum.every(e => ['string', 'number', 'boolean'].includes(typeof e))) return 'enum';
  const t = primaryType(prop.type);
  if (t === 'string' || t === 'integer' || t === 'number' || t === 'boolean') return t;
  return t === 'array' && isPrimitiveArray(prop) ? 'array' : 'json';
}
function hintFor(prop: JsonSchemaProp, kind: FieldKind): string {
  const p: string[] = [];
  if (kind === 'integer' || kind === 'number') { if (prop.minimum !== undefined) p.push(`min ${prop.minimum}`); if (prop.maximum !== undefined) p.push(`max ${prop.maximum}`); }
  if (kind === 'string') {
    if (prop.minLength !== undefined) p.push(`at least ${prop.minLength} characters`);
    if (prop.maxLength !== undefined) p.push(`at most ${prop.maxLength} characters`);
    if (prop.pattern) p.push(`pattern ${prop.pattern.slice(0, 80)}`);
  }
  if (kind === 'array') {
    p.push('one value per line');
    if (prop.minItems !== undefined) p.push(`at least ${prop.minItems} values`);
    p.push(`at most ${prop.maxItems ?? ARRAY_DEFAULT_MAX_ITEMS} values`);
  }
  if (kind === 'json') p.push('JSON');
  return p.join(', ');
}
/** One descriptor per schema property, in schema order. The form renders these; nothing is hard-coded per tool. */
export function buildFormFields(schema: Pick<ToolSchema, 'properties' | 'required'> | undefined): FormField[] {
  const required = new Set(schema?.required ?? []);
  return Object.entries(schema?.properties ?? {}).map(([key, prop]) => {
    const kind = fieldKind(prop);
    const options = kind === 'enum' ? (prop.enum ?? []).map(String) : kind === 'boolean' ? ['true', 'false'] : [];
    return { key, kind, required: required.has(key), description: prop.description ?? '', options, hint: hintFor(prop, kind), multiline: kind === 'array' || kind === 'json' };
  });
}
/** The decision API answers 401 `step_up_required` when the sign-in is too old (default 15 minutes). */
export function isStepUpRequired(error: string | undefined): boolean { return error === 'step_up_required'; }
export interface ApprovalRow {
  id: string; status: string; requester: string; tool: string; risk: string; resources: string[]; createdAt: number; expiresAt: number;
  approver?: string; mine: boolean; canDecide: boolean;
  /** Redacted canonical rendering of the requested arguments, capped by the API. Plain text: render as text only. */
  argsView?: string;
}

/** Turn text-field values into typed arguments. Empty optional fields are omitted. Returns errors instead of guessing. The server validates again. */
export function buildToolArguments(schema: Pick<ToolSchema, 'properties' | 'required'> | undefined, raw: Record<string, string>): { args: Record<string, unknown>; errors: Record<string, string> } {
  const args: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  const required = new Set(schema?.required ?? []);
  for (const [key, prop] of Object.entries(schema?.properties ?? {})) {
    const kind = fieldKind(prop);
    const text = (raw[key] ?? '').trim();
    if (!text) { if (required.has(key)) errors[key] = 'Required'; continue; }
    if (kind === 'json') {
      if (text.length > MAX_JSON_FIELD_CHARS) { errors[key] = `At most ${MAX_JSON_FIELD_CHARS} characters`; continue; }
      let v: unknown;
      try { v = JSON.parse(text); } catch (e) { errors[key] = `Not valid JSON: ${(e as Error).message.slice(0, 80)}`; continue; }
      const t = primaryType(prop.type);
      if (t === 'object' && (v === null || typeof v !== 'object' || Array.isArray(v))) { errors[key] = 'Must be a JSON object'; continue; }
      if (t === 'array' && !Array.isArray(v)) { errors[key] = 'Must be a JSON array'; continue; }
      args[key] = v;
    } else if (kind === 'array') {
      const parts = text.split(/[\n,]/).map(x => x.trim()).filter(Boolean);
      const max = prop.maxItems ?? ARRAY_DEFAULT_MAX_ITEMS;
      if (prop.minItems !== undefined && parts.length < prop.minItems) { errors[key] = `At least ${prop.minItems} values`; continue; }
      if (parts.length > max) { errors[key] = `At most ${max} values`; continue; }
      const out: unknown[] = [];
      let bad = '';
      for (const part of parts) { const r = parsePrimitive(prop.items!, part); if (r.error) { bad = r.error; break; } out.push(r.value); }
      if (!bad && prop.uniqueItems && new Set(out.map(String)).size !== out.length) bad = 'Values must be unique';
      if (bad) errors[key] = bad; else args[key] = out;
    } else {
      const r = parsePrimitive(prop, text);
      if (r.error) errors[key] = r.error; else args[key] = r.value;
    }
  }
  return { args, errors };
}
export const PAGE_SIZE = 25;
export function pageSlice<T>(rows: readonly T[], page: number, size = PAGE_SIZE): { rows: T[]; pages: number; page: number } {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const p = Math.min(Math.max(0, page), pages - 1);
  return { rows: rows.slice(p * size, p * size + size), pages, page: p };
}

/** CSV cell that cannot run as a spreadsheet formula (leading = + - @ tab CR) and is always quoted. */
export function safeCsvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}
export function toSafeCsv(rows: ReadonlyArray<Record<string, unknown>>): string {
  const cols = Array.from(rows.reduce((set, r) => { Object.keys(r).forEach(k => set.add(k)); return set; }, new Set<string>()));
  return [cols.map(safeCsvCell).join(','), ...rows.map(r => cols.map(c => safeCsvCell(r[c])).join(','))].join('\r\n');
}
/** Find the first array of objects in a tool result so it can be paged and exported. */
export function firstRowSet(data: unknown): { key: string; rows: Record<string, unknown>[] } | null {
  if (Array.isArray(data) && data.every(x => x && typeof x === 'object')) return { key: 'rows', rows: data as Record<string, unknown>[] };
  if (data && typeof data === 'object') {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      if (Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object' && !Array.isArray(x))) return { key: k, rows: v as Record<string, unknown>[] };
    }
  }
  return null;
}
/** Prefer the server's own (non-sensitive) message; fall back to a status-based sentence. */
export async function apiErrorMessage(res: { status: number; json: () => Promise<unknown> }): Promise<string> {
  const body = (await res.json().catch(() => ({}))) as { message?: unknown };
  const base = apiUnavailableMessage(res.status);
  return typeof body.message === 'string' && body.message && res.status !== 404 ? `${base} ${body.message.slice(0, 200)}` : base;
}
export function apiUnavailableMessage(status: number): string {
  if (status === 404) return 'The AI Workspace API is not deployed in this environment. Nothing is connected.';
  if (status === 401) return 'Your session has expired. Sign in again.';
  if (status === 403) return 'Your role does not allow this.';
  if (status === 429) return 'Rate limit reached. Try again shortly.';
  if (status === 503) return 'The workspace storage or a required service is unavailable. Nothing was changed. Try again in a moment.';
  return `The request failed (HTTP ${status}).`;
}

export interface ToolFilter { query: string; provider: string; risk: string; classification: string; approval?: boolean; mfa?: boolean }
export const NO_TOOL_FILTER: ToolFilter = { query: '', provider: '', risk: '', classification: '', approval: false, mfa: false };
const classOf = (t: AiTool): 'read' | 'write' => t.classification ?? (t.readOnly === false || t.risk !== 'read' ? 'write' : 'read');
/** Search plus exact-match filters. Search covers name, provider and permission text; empty filter fields match everything. */
export function filterTools(tools: readonly AiTool[], f: ToolFilter): AiTool[] {
  const q = f.query.trim().toLowerCase();
  return tools.filter(t => (!f.provider || (t.provider ?? 'wecare') === f.provider) && (!f.risk || t.risk === f.risk) && (!f.classification || classOf(t) === f.classification)
    && (!f.approval || t.needsApproval) && (!f.mfa || t.needsMfa)
    && (!q || `${t.name} ${t.provider ?? ''} ${t.permission}`.toLowerCase().includes(q)));
}
export const distinct = (vals: ReadonlyArray<string | undefined>): string[] => Array.from(new Set(vals.filter((v): v is string => !!v))).sort();
/** Health text never claims "healthy" without a recorded success. */
export function healthLabel(t: Pick<AiTool, 'healthStatus' | 'lastSuccessAt'>, now = Date.now()): string {
  const at = typeof t.lastSuccessAt === 'number' ? new Date(t.lastSuccessAt * 1000).toLocaleString() : null;
  if (t.healthStatus === 'ok') return at ? `Last run succeeded (${at})` : 'Last run succeeded';
  if (t.healthStatus === 'degraded') return at ? `Last run failed; last success ${at}` : 'Last run failed; never succeeded';
  void now;
  return 'No recorded run yet';
}
/** A tool that needs approval never runs from the form directly: the UI routes to the existing approvals flow. */
export const approvalRoute = (t: Pick<AiTool, 'needsApproval'>): { view: string } | null => (t.needsApproval ? { view: 'approvals' } : null);
export interface ExecFilter { query: string; outcome: string; decision: string; risk: string }
export const NO_EXEC_FILTER: ExecFilter = { query: '', outcome: '', decision: '', risk: '' };
export function filterExecutions<T extends { tool?: string; correlationId?: string; outcome?: string; decision?: string; risk?: string }>(rows: readonly T[], f: ExecFilter): T[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(r => (!f.outcome || r.outcome === f.outcome) && (!f.decision || r.decision === f.decision) && (!f.risk || r.risk === f.risk)
    && (!q || `${r.tool ?? ''} ${r.correlationId ?? ''}`.toLowerCase().includes(q)));
}
/** JSON text for download. Capped so a huge result cannot freeze the tab. */
export function toJsonExport(value: unknown, maxChars = 2_000_000): string {
  const text = JSON.stringify(value, null, 2) ?? 'null';
  return text.length > maxChars ? text.slice(0, maxChars) : text;
}
/** Bounded view of a JSON value for the tree: depth and children are capped, never the whole payload. */
export const TREE_MAX_DEPTH = 6;
export const TREE_MAX_CHILDREN = 100;
export function treeEntries(value: unknown): Array<[string, unknown]> {
  if (Array.isArray(value)) return value.slice(0, TREE_MAX_CHILDREN).map((v, i) => [String(i), v]);
  if (value && typeof value === 'object') return Object.entries(value as Record<string, unknown>).slice(0, TREE_MAX_CHILDREN);
  return [];
}
/** Provider probe row as returned by ws.provider_probes (result.data.probes). */
export interface ProbeRow { provider: string; ok: boolean; at: number | null; ageSeconds: number | null; fresh: boolean; model?: string | null; latencyMs?: number | null; detail?: string }
/** A probe reads as passing only when it succeeded AND is fresh. */
export function probeLabel(p: ProbeRow): string { return p.ok && p.fresh ? 'Passed (fresh)' : p.ok ? 'Passed, but stale' : 'Failed'; }

// ---- HTTP error states ---------------------------------------------------------------------------------
export type ErrorKind = 'session_expired' | 'step_up' | 'mfa' | 'forbidden' | 'rate_limited' | 'unavailable' | 'not_found' | 'invalid' | 'other';
export interface ClassifiedError { kind: ErrorKind; status: number; code: string; title: string; text: string; retryable: boolean }
/** One distinct, readable state per HTTP status. Base wording comes from apiUnavailableMessage; the server's short code and capped message are appended for support. */
export function classifyHttpError(status: number, code?: string, message?: string): ClassifiedError {
  const c = typeof code === 'string' ? code.slice(0, 64) : '';
  const m = typeof message === 'string' ? message.slice(0, 200) : '';
  const mk = (kind: ErrorKind, title: string, text: string, retryable: boolean): ClassifiedError =>
    ({ kind, status, code: c, title, text: m && kind !== 'session_expired' ? `${text} (${m})` : text, retryable });
  const base = apiUnavailableMessage(status);
  if (status === 401) return isStepUpRequired(c)
    ? mk('step_up', 'Sign in again with your second factor', 'Your sign-in is too old for this action. Sign out, sign in again with your second factor, then retry.', false)
    : mk('session_expired', 'Session expired', base, false);
  if (status === 403) return c === 'mfa_required'
    ? mk('mfa', 'Second factor required', 'This tool needs a sign-in that used a second factor (MFA). Sign in again with MFA.', false)
    : mk('forbidden', 'Not allowed', 'Your role or the tool policy does not allow this.', false);
  if (status === 429) return mk('rate_limited', 'Rate limit reached', c.includes('budget') ? 'The AI spend limit is reached. Try again after it resets.' : 'Too many requests. Wait a minute, then retry.', true);
  if (status === 503) return mk('unavailable', c === 'store_unavailable' ? 'Workspace storage unavailable' : 'Service unavailable', base, true);
  if (status === 404) return mk('not_found', 'Not deployed', base, false);
  if (status === 400 || status === 422) return mk('invalid', 'Request rejected', 'The server rejected the arguments.', false);
  return mk('other', `Request failed (HTTP ${status})`, 'The request failed.', status >= 500);
}
// ---- output hygiene ------------------------------------------------------------------------------------
const SENSITIVE_KEY = /(secret|password|passwd|token|authorization|api[_-]?key|private[_-]?key|credential|cookie|session)/i;
const SECRET_TEXT: RegExp[] = [
  /AKIA[0-9A-Z]{16}/g, /\bBearer\s+[A-Za-z0-9._~+/=-]{10,}/gi, /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]*/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g, /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
];
export const HIDDEN = '[hidden]';
export function scrubText(s: string): string { return SECRET_TEXT.reduce((acc, re) => acc.replace(re, HIDDEN), s); }
/** Defence in depth: the API already redacts. Anything that still looks like a secret is hidden before it is shown or exported. */
export function maskSensitive(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 12) return HIDDEN;
  if (Array.isArray(value)) return value.map(v => maskSensitive(v, depth + 1));
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SENSITIVE_KEY.test(k) && v !== null && v !== undefined && v !== '' ? HIDDEN : maskSensitive(v, depth + 1)]));
}
// ---- execution export ----------------------------------------------------------------------------------
/** Export columns are a fixed allow-list. Arguments, prompts, tokens and unknown fields can never reach a file. */
export const EXPORT_COLUMNS = ['at', 'tool', 'mode', 'decision', 'outcome', 'risk', 'costMicroUsd', 'correlationId'] as const;
export function cleanExecutionRows(rows: ReadonlyArray<object>): Record<string, string | number>[] {
  return rows.map(r => {
    const o: Record<string, string | number> = {};
    for (const c of EXPORT_COLUMNS) {
      const v = (r as Record<string, unknown>)[c];
      o[c] = v === undefined || v === null ? '' : typeof v === 'number' ? v : scrubText(String(v));
    }
    return o;
  });
}
// ---- usage and budget ----------------------------------------------------------------------------------
export interface UsageModelRow { model: string; calls: number; costMicroUsd: number }
export function normalizeUsage(data: unknown): { rows: UsageModelRow[]; sampled: number; scope: string; totalCostMicroUsd: number } {
  const d = (data && typeof data === 'object' ? data : {}) as { byModel?: Record<string, { calls?: number; costMicroUsd?: number }>; sampled?: number; scope?: string };
  const rows = Object.entries(d.byModel ?? {}).map(([model, v]) => ({ model, calls: Number(v?.calls) || 0, costMicroUsd: Number(v?.costMicroUsd) || 0 }))
    .sort((a, b) => b.costMicroUsd - a.costMicroUsd || a.model.localeCompare(b.model));
  return { rows, sampled: Number(d.sampled) || 0, scope: d.scope === 'all' ? 'all users' : 'your own calls', totalCostMicroUsd: rows.reduce((t, r) => t + r.costMicroUsd, 0) };
}
export interface BudgetRow { id: string; label: string; spentMicroUsd: number; limitMicroUsd: number | null; percent: number | null; state: 'ok' | 'near' | 'over' | 'no_limit' }
export function budgetState(spent: number, limit: number | null | undefined): Pick<BudgetRow, 'percent' | 'state'> {
  if (typeof limit !== 'number' || !Number.isFinite(limit) || limit <= 0) return { percent: null, state: 'no_limit' };
  const percent = Math.max(0, Math.round((spent / limit) * 100));
  return { percent, state: spent >= limit ? 'over' : percent >= 80 ? 'near' : 'ok' };
}
export function normalizeBudget(data: unknown): BudgetRow[] {
  const d = (data && typeof data === 'object' ? data : {}) as Record<string, { spentToday?: number; dailyLimit?: number | null; spentThisMonth?: number; monthlyLimit?: number | null } | undefined>;
  const rows: BudgetRow[] = [];
  const add = (id: string, label: string, spent: unknown, limit: unknown) => {
    const sp = Number(spent) || 0; const l = typeof limit === 'number' ? limit : null;
    rows.push({ id, label, spentMicroUsd: sp, limitMicroUsd: l, ...budgetState(sp, l) });
  };
  if (d.own) add('own-day', 'Your spend today', d.own.spentToday, d.own.dailyLimit);
  if (d.global) {
    add('global-day', 'All users today', d.global.spentToday, d.global.dailyLimit);
    add('global-month', 'All users this month', d.global.spentThisMonth, d.global.monthlyLimit);
  }
  return rows;
}
