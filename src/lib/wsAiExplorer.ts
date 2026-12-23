/** Pure helpers for the MCP Explorer, execution history, health and usage views of /ws/ai. No network, no React, no storage. */
export type FieldKind = 'string' | 'enum' | 'integer' | 'number' | 'boolean' | 'array' | 'json';
export interface SchemaProp {
  type?: string | string[]; enum?: unknown[]; description?: string; minimum?: number; maximum?: number;
  minLength?: number; maxLength?: number; pattern?: string; minItems?: number; maxItems?: number; uniqueItems?: boolean;
  items?: SchemaProp; format?: string; default?: unknown;
}
export interface ObjectSchema { type?: string; properties?: Record<string, SchemaProp>; required?: string[] }
export interface FormField {
  key: string; kind: FieldKind; required: boolean; description: string; options: string[]; hint: string; multiline: boolean;
}
export const MAX_JSON_FIELD_CHARS = 20_000;
export const MAX_PREVIEW_CHARS = 100_000;

function primaryType(t: string | string[] | undefined): string | undefined {
  if (Array.isArray(t)) { const rest = t.filter(x => x !== 'null'); return rest.length === 1 ? rest[0] : undefined; }
  return t;
}
const SCALARS = new Set(['string', 'integer', 'number']);
/** Which control a property gets. Anything this form cannot express safely falls back to a validated JSON editor. */
export function fieldKind(prop: SchemaProp): FieldKind {
  const t = primaryType(prop.type);
  if (Array.isArray(prop.enum) && prop.enum.length && prop.enum.every(e => ['string', 'number', 'boolean'].includes(typeof e))) return 'enum';
  if (t === 'string' || t === 'integer' || t === 'number' || t === 'boolean') return t === 'boolean' ? 'boolean' : (t as FieldKind);
  if (t === 'array') {
    const it = prop.items ? primaryType(prop.items.type) : undefined;
    return it && SCALARS.has(it) ? 'array' : 'json';
  }
  return 'json';
}
function hintFor(prop: SchemaProp, kind: FieldKind): string {
  const p: string[] = [];
  if (kind === 'integer' || kind === 'number') {
    if (prop.minimum !== undefined) p.push(`min ${prop.minimum}`);
    if (prop.maximum !== undefined) p.push(`max ${prop.maximum}`);
  }
  if (kind === 'string') {
    if (prop.minLength !== undefined) p.push(`at least ${prop.minLength} characters`);
    if (prop.maxLength !== undefined) p.push(`at most ${prop.maxLength} characters`);
    if (prop.pattern) p.push(`pattern ${prop.pattern.slice(0, 80)}`);
  }
  if (kind === 'array') {
    p.push('one value per line');
    if (prop.minItems !== undefined) p.push(`at least ${prop.minItems} values`);
    if (prop.maxItems !== undefined) p.push(`at most ${prop.maxItems} values`);
  }
  if (kind === 'json') p.push('JSON');
  return p.join(', ');
}
export function buildFormFields(schema: ObjectSchema | undefined): FormField[] {
  const required = new Set(schema?.required ?? []);
  return Object.entries(schema?.properties ?? {}).map(([key, prop]) => {
    const kind = fieldKind(prop);
    const options = kind === 'enum' ? (prop.enum ?? []).map(String) : kind === 'boolean' ? ['true', 'false'] : [];
    return { key, kind, required: required.has(key), description: prop.description ?? '', options, hint: hintFor(prop, kind), multiline: kind === 'array' || kind === 'json' };
  });
}
function scalar(prop: SchemaProp, text: string, t: string | undefined): { value?: unknown; error?: string } {
  if (Array.isArray(prop.enum) && prop.enum.length) {
    const hit = prop.enum.find(e => String(e) === text);
    return hit === undefined ? { error: 'Choose an allowed value' } : { value: hit };
  }
  if (t === 'integer' || t === 'number') {
    const n = Number(text);
    if (!Number.isFinite(n) || (t === 'integer' && !Number.isInteger(n))) return { error: t === 'integer' ? 'Enter a whole number' : 'Enter a number' };
    if (prop.minimum !== undefined && n < prop.minimum) return { error: `At least ${prop.minimum}` };
    if (prop.maximum !== undefined && n > prop.maximum) return { error: `At most ${prop.maximum}` };
    return { value: n };
  }
  if (t === 'boolean') return text === 'true' || text === 'false' ? { value: text === 'true' } : { error: 'Choose true or false' };
  if (prop.minLength !== undefined && text.length < prop.minLength) return { error: `At least ${prop.minLength} characters` };
  if (prop.maxLength !== undefined && text.length > prop.maxLength) return { error: `At most ${prop.maxLength} characters` };
  if (prop.pattern) {
    let re: RegExp | null = null;
    try { re = new RegExp(prop.pattern); } catch { re = null; }   // an unusable pattern is left to the server, which always validates
    if (re && !re.test(text)) return { error: 'Does not match the required format' };
  }
  return { value: text };
}
/** Turn form text into typed arguments. Empty optional fields are omitted. Returns errors instead of guessing. The server validates again. */
export function buildFormArguments(schema: ObjectSchema | undefined, raw: Record<string, string>): { args: Record<string, unknown>; errors: Record<string, string> } {
  const args: Record<string, unknown> = {};
  const errors: Record<string, string> = {};
  const required = new Set(schema?.required ?? []);
  for (const [key, prop] of Object.entries(schema?.properties ?? {})) {
    const kind = fieldKind(prop);
    const text = (kind === 'array' || kind === 'json' ? raw[key] ?? '' : (raw[key] ?? '').trim());
    if (!text.trim()) { if (required.has(key)) errors[key] = 'Required'; continue; }
    if (kind === 'json') {
      if (text.length > MAX_JSON_FIELD_CHARS) { errors[key] = `At most ${MAX_JSON_FIELD_CHARS} characters`; continue; }
      let v: unknown;
      try { v = JSON.parse(text); } catch (e) { errors[key] = `Not valid JSON: ${(e as Error).message.slice(0, 80)}`; continue; }
      const t = primaryType(prop.type);
      if (t === 'object' && (v === null || typeof v !== 'object' || Array.isArray(v))) { errors[key] = 'Must be a JSON object'; continue; }
      if (t === 'array' && !Array.isArray(v)) { errors[key] = 'Must be a JSON array'; continue; }
      args[key] = v;
    } else if (kind === 'array') {
      const lines = text.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
      const items = prop.items ?? {};
      const it = primaryType(items.type);
      if (prop.minItems !== undefined && lines.length < prop.minItems) { errors[key] = `At least ${prop.minItems} values`; continue; }
      if (prop.maxItems !== undefined && lines.length > prop.maxItems) { errors[key] = `At most ${prop.maxItems} values`; continue; }
      const out: unknown[] = [];
      let bad = '';
      lines.forEach((l, i) => { if (bad) return; const r = scalar(items, l, it); if (r.error) bad = `Line ${i + 1}: ${r.error}`; else out.push(r.value); });
      if (bad) { errors[key] = bad; continue; }
      if (prop.uniqueItems && new Set(out.map(String)).size !== out.length) { errors[key] = 'Values must be unique'; continue; }
      args[key] = out;
    } else {
      const r = scalar(prop, text, kind === 'enum' ? undefined : kind);
      if (r.error) errors[key] = r.error; else args[key] = r.value;
    }
  }
  return { args, errors };
}

/** Idempotency-Key for one run. Retrying the same request reuses it; a new request gets a new one. 36 chars, [A-Za-z0-9-]. */
export function newIdempotencyKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  const b = new Uint8Array(16);
  if (c?.getRandomValues) c.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  return Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
}

// ---- catalog filtering and health ----------------------------------------------------------------------
export interface ExplorerTool {
  name: string; risk: string; roles: string[]; permission: string; needsApproval: boolean; needsMfa: boolean;
  provider?: string; readOnly?: boolean; ratePerMinute?: number;
}
export interface ToolFilters { query: string; provider: string; risk: string; access: 'all' | 'read' | 'write'; approval: boolean; mfa: boolean }
export const NO_TOOL_FILTERS: ToolFilters = { query: '', provider: '', risk: '', access: 'all', approval: false, mfa: false };
export function filterTools<T extends ExplorerTool>(tools: readonly T[], f: ToolFilters): T[] {
  const q = f.query.trim().toLowerCase();
  return tools.filter(t =>
    (!q || `${t.name} ${t.permission} ${t.provider ?? ''}`.toLowerCase().includes(q)) &&
    (!f.provider || (t.provider ?? 'wecare') === f.provider) &&
    (!f.risk || t.risk === f.risk) &&
    (f.access === 'all' || (f.access === 'read' ? t.readOnly !== false : t.readOnly === false)) &&
    (!f.approval || t.needsApproval) && (!f.mfa || t.needsMfa));
}
export const distinct = (values: ReadonlyArray<string | undefined | null>): string[] =>
  Array.from(new Set(values.filter((v): v is string => typeof v === 'string' && v !== ''))).sort();

export type HealthState = 'verified' | 'stale' | 'failing' | 'unverified' | 'unknown';
export interface HealthEntry { id: string; state: HealthState; label: string; at: number | null; latencyMs: number | null; detail: string }
export interface ProbeRow { provider: string; ok: boolean; at: number | null; fresh: boolean; model?: string | null; latencyMs?: number | null; detail?: string }
export interface ProviderLike { id: string; name?: string; status: string; detail?: string }
const HEALTH_LABEL: Record<HealthState, string> = {
  verified: 'Healthy (live probe passed, fresh)', stale: 'Probe passed, but it is old', failing: 'Failing (last probe failed)',
  unverified: 'Not verified', unknown: 'No health data',
};
/** Health comes only from recorded probes and provider status. A stored credential or a catalog entry never reads as healthy. */
export function buildHealthIndex(providers: readonly ProviderLike[], probes: readonly ProbeRow[]): Record<string, HealthEntry> {
  const out: Record<string, HealthEntry> = {};
  for (const p of providers) {
    const state: HealthState = p.status === 'connected' ? 'verified' : p.status === 'failing' ? 'failing' : p.status === 'unknown' ? 'unknown' : 'unverified';
    out[p.id] = { id: p.id, state, label: HEALTH_LABEL[state], at: null, latencyMs: null, detail: p.detail ?? '' };
  }
  for (const r of probes) {
    const state: HealthState = !r.ok ? 'failing' : r.fresh ? 'verified' : 'stale';
    out[r.provider] = { id: r.provider, state, label: HEALTH_LABEL[state], at: r.at ?? null, latencyMs: r.latencyMs ?? null, detail: r.detail ?? '' };
  }
  return out;
}
export function toolHealth(tool: Pick<ExplorerTool, 'provider'>, index: Record<string, HealthEntry>): HealthEntry | null {
  return index[tool.provider ?? 'wecare'] ?? null;
}

// ---- error states ---------------------------------------------------------------------------------------
export type ErrorKind = 'session_expired' | 'step_up' | 'mfa' | 'forbidden' | 'rate_limited' | 'unavailable' | 'not_found' | 'invalid' | 'other';
export interface ClassifiedError { kind: ErrorKind; status: number; code: string; title: string; text: string; retryable: boolean }
/** One readable explanation per HTTP state. The server's short code and (capped, non-sensitive) message are appended for support. */
export function classifyHttpError(status: number, code?: string, message?: string): ClassifiedError {
  const c = typeof code === 'string' ? code.slice(0, 64) : '';
  const m = typeof message === 'string' ? message.slice(0, 200) : '';
  const mk = (kind: ErrorKind, title: string, text: string, retryable: boolean): ClassifiedError =>
    ({ kind, status, code: c, title, text: m && kind !== 'session_expired' ? `${text} (${m})` : text, retryable });
  if (status === 401) return c === 'step_up_required'
    ? mk('step_up', 'Sign in again with your second factor', 'Your sign-in is too old for this action. Sign out, sign in again with your second factor, then retry.', false)
    : mk('session_expired', 'Session expired', 'Your session has expired. Sign in again.', false);
  if (status === 403) return c === 'mfa_required'
    ? mk('mfa', 'Second factor required', 'This tool needs a sign-in that used a second factor (MFA). Sign in again with MFA.', false)
    : mk('forbidden', 'Not allowed', 'Your role or the tool policy does not allow this.', false);
  if (status === 429) return mk('rate_limited', 'Rate limit reached', c.includes('budget') ? 'The AI spend limit is reached. Try again after it resets.' : 'Too many requests. Wait a minute, then retry.', true);
  if (status === 503) return mk('unavailable', c === 'store_unavailable' ? 'Workspace storage unavailable' : 'Service unavailable',
    c === 'store_unavailable' ? 'The workspace storage could not be read. Nothing was changed. Try again in a moment; if it persists, tell an administrator.'
      : 'A required service is unavailable. Nothing was changed. Try again in a moment.', true);
  if (status === 404) return mk('not_found', 'Not deployed', 'The AI Workspace API or this tool is not available in this environment.', false);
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
export interface ResultPreview { text: string; clipped: boolean; totalChars: number }
export function previewJson(data: unknown, max = MAX_PREVIEW_CHARS): ResultPreview {
  const full = JSON.stringify(maskSensitive(data), null, 2) ?? 'null';
  return full.length > max ? { text: full.slice(0, max), clipped: true, totalChars: full.length } : { text: full, clipped: false, totalChars: full.length };
}

// ---- execution history and export ----------------------------------------------------------------------
export interface ExecutionRow { at?: string; tool?: string; mode?: string; decision?: string; outcome?: string; risk?: string; correlationId?: string; costMicroUsd?: number }
/** Export columns are a fixed allow-list. Arguments, prompts, tokens and unknown fields can never reach a file. */
export const EXPORT_COLUMNS = ['at', 'tool', 'mode', 'decision', 'outcome', 'risk', 'costMicroUsd', 'correlationId'] as const;
export interface ExecFilters { query: string; outcome: string; decision: string; risk: string; mode: string }
export const NO_EXEC_FILTERS: ExecFilters = { query: '', outcome: '', decision: '', risk: '', mode: '' };
export function filterExecutions<T extends ExecutionRow>(rows: readonly T[], f: ExecFilters): T[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter(r =>
    (!q || `${r.tool ?? ''} ${r.correlationId ?? ''}`.toLowerCase().includes(q)) &&
    (!f.outcome || r.outcome === f.outcome) && (!f.decision || r.decision === f.decision) &&
    (!f.risk || r.risk === f.risk) && (!f.mode || r.mode === f.mode));
}
export function cleanExecutionRows(rows: readonly ExecutionRow[]): Record<string, string | number>[] {
  return rows.map(r => {
    const o: Record<string, string | number> = {};
    for (const c of EXPORT_COLUMNS) {
      const v = (r as Record<string, unknown>)[c];
      if (v === undefined || v === null) o[c] = '';
      else o[c] = typeof v === 'number' ? v : scrubText(String(v));
    }
    return o;
  });
}
export function executionsToJson(rows: readonly ExecutionRow[]): string { return JSON.stringify(cleanExecutionRows(rows), null, 2); }
function csvCell(v: string | number): string {
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;     // spreadsheet formula guard
  return '"' + s.replace(/"/g, '""') + '"';
}
export function executionsToCsv(rows: readonly ExecutionRow[]): string {
  const clean = cleanExecutionRows(rows);
  return [EXPORT_COLUMNS.map(csvCell).join(','), ...clean.map(r => EXPORT_COLUMNS.map(c => csvCell(r[c])).join(','))].join('\r\n');
}

// ---- usage and budget ----------------------------------------------------------------------------------
export interface UsageModelRow { model: string; calls: number; costMicroUsd: number }
export function normalizeUsage(data: unknown): { rows: UsageModelRow[]; sampled: number; scope: string; totalCostMicroUsd: number } {
  const d = (data && typeof data === 'object' ? data : {}) as { byModel?: Record<string, { calls?: number; costMicroUsd?: number }>; sampled?: number; scope?: string };
  const rows = Object.entries(d.byModel ?? {}).map(([model, v]) => ({ model, calls: Number(v?.calls) || 0, costMicroUsd: Number(v?.costMicroUsd) || 0 }))
    .sort((a, b) => b.costMicroUsd - a.costMicroUsd || a.model.localeCompare(b.model));
  return { rows, sampled: Number(d.sampled) || 0, scope: d.scope === 'all' ? 'all users' : 'your own calls', totalCostMicroUsd: rows.reduce((s, r) => s + r.costMicroUsd, 0) };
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
    const s = Number(spent) || 0; const l = typeof limit === 'number' ? limit : null;
    rows.push({ id, label, spentMicroUsd: s, limitMicroUsd: l, ...budgetState(s, l) });
  };
  if (d.own) add('own-day', 'Your spend today', d.own.spentToday, d.own.dailyLimit);
  if (d.global) {
    add('global-day', 'All users today', d.global.spentToday, d.global.dailyLimit);
    add('global-month', 'All users this month', d.global.spentThisMonth, d.global.monthlyLimit);
  }
  return rows;
}
